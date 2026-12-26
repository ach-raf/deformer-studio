"""Rust + CUDA DeFormer runner.

The heavy lifting (model loading, STFT/iSTFT, axial attention, overlap-add, stem
writing) is done by the prebuilt ``deformer`` Rust CLI (mryolkis/deformer,
CC-BY-NC 4.0) in ``engine/bin``. This module only supervises that process:
it resolves the binary and checkpoint, streams progress lines back to the
engine API, maps cancellation to process termination, and moves the written
stems into the job's ``stems`` folder.
"""
from __future__ import annotations

import logging
import os
import queue
import re
import shutil
import subprocess
import sys
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Optional

logger = logging.getLogger("deformer.runner")

STEM_ORDER = [
    "drums",
    "bass",
    "vocals",
    "piano",
    "ac_guitar",
    "e_guitar",
    "wind",
    "pitched_perc",
    "keys",
    "sitar",
    "sfx",
    "strings",
]

MODEL_FILES: dict[str, str] = {
    "deformer_m": "deformer_m.pt",
    "deformer_s": "deformer_s.pt",
    "deformer_paper": "deformer_paper.pt",
    "deformer_paper_adv": "deformer_paper_adv.pt",
}

MODEL_LABELS: dict[str, str] = {
    "deformer_m": "DeFormer-M",
    "deformer_s": "DeFormer-S",
    "deformer_paper": "DeFormer paper",
    "deformer_paper_adv": "DeFormer paper + adv",
}

# Libraries the Rust binary needs (pinned CUDA 12.1.1 / cuDNN 9.1 redistributables).
# It downloads any missing ones into its own cache on the first separation; this
# list mirrors src/cuda/packages.rs so health can say whether that download is needed.
CUDA_LIBRARY_FILES: dict[str, tuple[str, ...]] = {
    "CUDA Runtime": ("cudart64_12.dll",),
    "NVRTC": ("nvrtc-builtins64_121.dll", "nvrtc64_120_0.dll"),
    "cuBLAS": ("cublasLt64_12.dll", "cublas64_12.dll"),
    "cuFFT": ("cufft.dll", "cufft64_11.dll"),
    "cuDNN": (
        "cudnn64_9.dll",
        "cudnn_graph64_9.dll",
        "cudnn_ops64_9.dll",
        "cudnn_adv64_9.dll",
        "cudnn_cnn64_9.dll",
        "cudnn_heuristic64_9.dll",
        "cudnn_engines_precompiled64_9.dll",
        "cudnn_engines_runtime_compiled64_9.dll",
    ),
}

_BATCH_LINE = re.compile(r"^\[(\d+)/(\d+)\]\s+.*\s+·\s+(?:CUDA|CPU)\s+·\s+(\d+)(?:[–-](\d+))?/(\d+)\s*$")
_DOWNLOAD_LINE = re.compile(r"^Downloading\s+(.+?)\s+·\s+(\d+)\s+/\s+(\d+)\s+MiB\s*$")
_INSTALL_LINE = re.compile(r"^Installing\s+(.+?)\s*…\s*$")
_LOADING_LINE = re.compile(r"^Loading\s+.+\s+·\s+(?:CUDA|CPU)\s*$")

_CREATE_NO_WINDOW = 0x0800_0000 if sys.platform == "win32" else 0


class SeparationCancelled(Exception):
    """Raised when a job is cancelled by the user."""


class EngineSetupError(RuntimeError):
    """Raised when the engine cannot run because a dependency, GPU or checkpoint is missing."""


@dataclass
class SeparationResult:
    duration: float
    sample_rate: int
    windows_total: int


def _cuda_cache_dir() -> Path:
    if sys.platform == "win32":
        base = os.environ.get("LOCALAPPDATA")
        if base:
            return Path(base) / "DeFormer" / "cuda-12.1.1-cudnn-9.1"
        return Path.home() / "AppData" / "Local" / "DeFormer" / "cuda-12.1.1-cudnn-9.1"
    base = os.environ.get("XDG_CACHE_HOME")
    root = Path(base) if base and os.path.isabs(base) else Path.home() / ".cache"
    return root / "DeFormer" / "cuda-12.1.1-cudnn-9.1"


def _query_nvidia_gpu() -> tuple[Optional[str], Optional[float]]:
    try:
        result = subprocess.run(
            ["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader,nounits"],
            capture_output=True,
            text=True,
            timeout=8,
            check=False,
        )
    except (OSError, subprocess.SubprocessError) as error:
        logger.warning("Could not query nvidia-smi: %s", error)
        return None, None
    if result.returncode != 0:
        logger.warning("nvidia-smi exited with %s: %s", result.returncode, (result.stderr or "").strip())
        return None, None
    first = next((line.strip() for line in result.stdout.splitlines() if line.strip()), "")
    if not first:
        logger.warning("nvidia-smi returned no GPU rows.")
        return None, None
    parts = [part.strip() for part in first.split(",")]
    name = parts[0] if parts else None
    vram_gb: Optional[float] = None
    if len(parts) > 1:
        try:
            vram_gb = round(float(parts[1]) / 1024.0, 1)
        except ValueError:
            logger.warning("Could not parse nvidia-smi memory value: %r", parts[1])
    return name, vram_gb


def _wav_info(path: Path) -> tuple[int, float]:
    """Return (sample_rate, duration) for a written stem, using soundfile."""
    try:
        import soundfile as sf

        info = sf.info(str(path))
        return int(info.samplerate), float(info.frames) / float(info.samplerate)
    except Exception as error:  # soundfile raises several runtime error types
        logger.warning("Could not read audio info from %s: %s", path, error)
        raise EngineSetupError(f"The Rust engine wrote an unreadable stem file ({path.name}): {error}") from error


def _kill_process_tree(process: subprocess.Popen[str]) -> None:
    if process.poll() is not None:
        return
    pid = process.pid
    if sys.platform == "win32":
        try:
            subprocess.run(
                ["taskkill.exe", "/PID", str(pid), "/T", "/F"],
                capture_output=True,
                timeout=10,
                check=False,
                creationflags=_CREATE_NO_WINDOW,
            )
        except (OSError, subprocess.SubprocessError) as error:
            logger.warning("taskkill failed for deformer process %s: %s", pid, error)
    else:
        try:
            process.terminate()
        except (OSError, subprocess.SubprocessError) as error:
            logger.warning("Could not terminate deformer process %s: %s", pid, error)
    try:
        process.wait(timeout=5)
    except subprocess.TimeoutExpired:
        logger.warning("Deformer process %s did not exit after kill; killing hard.", pid)
        try:
            process.kill()
        except OSError as error:
            logger.warning("Could not kill deformer process %s: %s", pid, error)
        process.wait(timeout=5)


class DeFormerRunner:
    """Runs DeFormer jobs through the bundled Rust + CUDA CLI."""

    def __init__(self, checkpoints_dir: Path, device: Optional[str] = None) -> None:
        self.checkpoints_dir = Path(checkpoints_dir)
        self.engine_dir = Path(__file__).resolve().parent
        self._explicit_device = device
        self._binary = self._resolve_binary()
        self._version = self._read_version()
        self._gpu, self._vram_gb = _query_nvidia_gpu()
        self._cuda_cache = _cuda_cache_dir()
        self.device = "cuda" if self._gpu else "cpu"
        self.gpu_name = self._gpu
        self.vram_gb = self._vram_gb
        logger.info(
            "Rust engine backend: binary=%s version=%s gpu=%s vram=%sGB device=%s",
            self._binary,
            self._version,
            self._gpu,
            self._vram_gb,
            self.device,
        )
        if self._explicit_device and self._explicit_device.lower().startswith("cpu"):
            logger.warning(
                "DEFORMER_DEVICE=%s ignored: the Rust CUDA backend needs an NVIDIA GPU with compute capability 8.0+.",
                self._explicit_device,
            )
        if not self._binary:
            logger.error("DeFormer Rust binary not found. Run `node scripts/fetch-engine.mjs` or reinstall the app.")
        if not self._gpu:
            logger.warning("nvidia-smi is unavailable; separations will fail until an NVIDIA GPU and driver are present.")

    # ── discovery ──────────────────────────────────────────────────────────

    def _resolve_binary(self) -> Optional[Path]:
        explicit = os.environ.get("DEFORMER_BIN", "").strip()
        names = ["deformer.exe", "deformer"] if sys.platform == "win32" else ["deformer", "deformer.exe"]
        candidates: list[Path] = []
        if explicit:
            candidates.append(Path(explicit))
        for name in names:
            candidates.append(self.engine_dir / "bin" / name)
            candidates.append(self.engine_dir / ".rust" / name)
        for candidate in candidates:
            if candidate.is_file():
                return candidate
        if explicit:
            logger.error("DEFORMER_BIN is set to %s but no file exists there.", explicit)
        return None

    def _read_version(self) -> Optional[str]:
        if not self._binary:
            return None
        try:
            result = subprocess.run(
                [str(self._binary), "--version"],
                capture_output=True,
                text=True,
                timeout=8,
                check=False,
                creationflags=_CREATE_NO_WINDOW,
            )
        except (OSError, subprocess.SubprocessError) as error:
            logger.warning("Could not read the DeFormer Rust engine version: %s", error)
            return None
        if result.returncode != 0:
            logger.warning(
                "DeFormer Rust engine --version exited with %s: %s",
                result.returncode,
                (result.stderr or result.stdout or "").strip(),
            )
            return None
        return (result.stdout or result.stderr or "").strip() or None

    def _library_available(self, filename: str) -> bool:
        if (self._cuda_cache / filename).is_file():
            return True
        if self._binary and (self._binary.parent / filename).is_file():
            return True
        # shutil.which() ignores .dll files on Windows because PATHEXT usually omits them,
        # so walk PATH directly (mirrors the Rust binary's own availability check).
        for entry in os.environ.get("PATH", "").split(os.pathsep):
            if entry and (Path(entry) / filename).is_file():
                return True
        return False

    def cuda_runtime_status(self) -> dict[str, Any]:
        missing: list[str] = []
        for package, files in CUDA_LIBRARY_FILES.items():
            if package == "cuFFT":
                # cuFFT is satisfied by either local name (cufft.dll or cufft64_11.dll).
                if not any(self._library_available(name) for name in files):
                    missing.append(files[0])
                continue
            for filename in files:
                if not self._library_available(filename):
                    missing.append(filename)
        return {
            "ready": not missing,
            "cache_dir": str(self._cuda_cache),
            "missing": missing,
        }

    def runtime_info(self) -> dict[str, Any]:
        cuda = self.cuda_runtime_status()
        version = (self._version or "").removeprefix("deformer ").strip() or None
        return {
            "binary": str(self._binary) if self._binary else None,
            "binary_present": self._binary is not None,
            "version": version,
            "label": self._version,
            "cuda_ready": cuda["ready"],
            "cuda_cache_dir": cuda["cache_dir"],
            "cuda_missing": cuda["missing"],
        }

    def checkpoint_path(self, model_id: str) -> Path:
        return self.checkpoints_dir / MODEL_FILES[model_id]

    def models_info(self) -> list[dict[str, Any]]:
        items: list[dict[str, Any]] = []
        for model_id, filename in MODEL_FILES.items():
            path = self.checkpoints_dir / filename
            available = path.is_file()
            items.append(
                {
                    "id": model_id,
                    "file": filename,
                    "label": MODEL_LABELS[model_id],
                    "available": available,
                    "size_bytes": path.stat().st_size if available else None,
                }
            )
        return items

    # ── separation ─────────────────────────────────────────────────────────

    def separate_file(
        self,
        *,
        wav_path: Path,
        stems_dir: Path,
        model_id: str,
        overlap: float,
        batch_size: int,
        selected_stems: list[str],
        on_stage: Callable[[str, float], None],
        on_windows: Callable[[int, int], None],
        cancel_event: threading.Event,
        on_download: Optional[Callable[[Optional[dict[str, Any]]], None]] = None,
    ) -> SeparationResult:
        if model_id not in MODEL_FILES:
            raise EngineSetupError(f"Unknown model '{model_id}'.")
        if not self._binary:
            raise EngineSetupError(
                "The DeFormer Rust engine binary is missing. Run `node scripts/fetch-engine.mjs` in a checkout, or reinstall DeFormer Studio."
            )
        checkpoint = self.checkpoint_path(model_id)
        if not checkpoint.is_file():
            raise EngineSetupError(f"The {MODEL_FILES[model_id]} checkpoint is not installed yet.")
        if not self._gpu:
            raise EngineSetupError(
                "DeFormer 0.3 uses the Rust CUDA engine and needs an NVIDIA GPU (compute capability 8.0 or newer, RTX 20-series+) with a current NVIDIA driver. nvidia-smi was not found or reported no GPU."
            )

        stems = [stem for stem in STEM_ORDER if stem in set(selected_stems)] if selected_stems else list(STEM_ORDER)
        if not stems:
            raise EngineSetupError("No valid stems were selected.")

        stems_dir.mkdir(parents=True, exist_ok=True)
        out_root = stems_dir.parent / ".rust-out"
        if out_root.exists():
            shutil.rmtree(out_root, ignore_errors=True)
        out_root.mkdir(parents=True, exist_ok=True)
        input_stem = Path(wav_path).stem

        command = [
            str(self._binary),
            str(Path(wav_path).resolve()),
            "--ckpt",
            str(checkpoint.resolve()),
            "-o",
            str(out_root.resolve()),
            "--overlap",
            f"{float(overlap):g}",
            "--batch-size",
            str(int(batch_size)),
            "--overwrite",
        ]
        if len(stems) < len(STEM_ORDER):
            command.extend(["--stems", ",".join(stems)])

        logger.info(
            "Starting Rust engine: model=%s overlap=%.3f batch=%d stems=%d input=%s",
            model_id,
            overlap,
            batch_size,
            len(stems),
            Path(wav_path).name,
        )
        started = time.perf_counter()
        popen_kwargs: dict[str, Any] = {}
        if sys.platform == "win32":
            popen_kwargs["creationflags"] = _CREATE_NO_WINDOW
        process = subprocess.Popen(
            command,
            cwd=str(stems_dir.parent),
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
            bufsize=1,
            **popen_kwargs,
        )
        logger.info("Rust engine process started (pid %d).", process.pid)

        line_queue: "queue.Queue[Optional[str]]" = queue.Queue()

        def reader() -> None:
            try:
                assert process.stdout is not None
                for line in iter(process.stdout.readline, ""):
                    line_queue.put(line.rstrip("\r\n"))
            except Exception as error:  # surface unexpected pipe errors in the log, then close the queue
                logger.warning("Rust engine output reader stopped: %s", error)
            finally:
                line_queue.put(None)

        thread = threading.Thread(target=reader, name="deformer-stdout", daemon=True)
        thread.start()

        windows_total = 0
        last_download: Optional[dict[str, Any]] = None
        error_lines: list[str] = []
        stage_started = False

        def emit_download(info: Optional[dict[str, Any]]) -> None:
            nonlocal last_download
            if last_download == info:
                return
            last_download = info
            if on_download:
                on_download(info)

        def handle_line(line: str) -> None:
            nonlocal windows_total, stage_started
            text = line.strip()
            if not text:
                return
            batch = _BATCH_LINE.match(text)
            if batch:
                _index, _count, start_s, end_s, total_s = batch.groups()
                start = int(start_s)
                end = int(end_s) if end_s else start
                total = int(total_s)
                windows_total = total
                emit_download(None)
                if not stage_started:
                    stage_started = True
                    on_stage("separating", 6.0)
                # The line is printed when a batch starts, so windows before it are already done.
                on_windows(max(0, min(start - 1, total)), total)
                return
            download = _DOWNLOAD_LINE.match(text)
            if download:
                name, mib_s, total_s = download.groups()
                mib = int(mib_s)
                total_mib = int(total_s)
                emit_download(
                    {
                        "kind": "cuda",
                        "label": name,
                        "action": "downloading",
                        "downloaded_bytes": mib * 1024 * 1024,
                        "total_bytes": total_mib * 1024 * 1024,
                        "progress": round(mib / total_mib * 100.0, 1) if total_mib else None,
                        "detail": f"{mib} / {total_mib} MiB",
                    }
                )
                logger.info("Rust engine downloading %s: %s", name, text)
                return
            install = _INSTALL_LINE.match(text)
            if install:
                name = install.group(1)
                emit_download(
                    {
                        "kind": "cuda",
                        "label": name,
                        "action": "installing",
                        "downloaded_bytes": None,
                        "total_bytes": None,
                        "progress": None,
                        "detail": "extracting NVIDIA libraries",
                    }
                )
                logger.info("Rust engine installing %s.", name)
                return
            if text.startswith("Another instance is installing CUDA"):
                emit_download(
                    {
                        "kind": "cuda",
                        "label": "CUDA runtime",
                        "action": "waiting",
                        "downloaded_bytes": None,
                        "total_bytes": None,
                        "progress": None,
                        "detail": "waiting for another DeFormer process",
                    }
                )
                return
            if text.startswith("Checking CUDA"):
                on_stage("loading_model", 1.5)
                return
            if _LOADING_LINE.match(text):
                emit_download(None)
                on_stage("loading_model", 4.0)
                return
            if text.startswith("Error:") or error_lines:
                error_lines.append(text)
                return
            if " -> " in text and text.count(" -> ") == 1:
                logger.info("Rust engine output: %s", text)
                return
            logger.warning("Rust engine: %s", text)

        try:
            on_stage("loading_model", 1.0)
            while True:
                if cancel_event.is_set():
                    logger.info("Cancel requested; stopping Rust engine process %d.", process.pid)
                    _kill_process_tree(process)
                    raise SeparationCancelled()
                try:
                    line = line_queue.get(timeout=0.2)
                except queue.Empty:
                    if process.poll() is not None and line_queue.empty():
                        break
                    continue
                if line is None:
                    break
                handle_line(line)
            return_code = process.wait()

            if cancel_event.is_set():
                raise SeparationCancelled()
            if return_code != 0:
                detail = " | ".join(error_lines[-6:]).strip()
                if not detail:
                    detail = f"exit code {return_code}"
                logger.error("Rust engine failed (rc=%s): %s", return_code, detail)
                if "Install the NVIDIA driver" in detail:
                    detail = "No NVIDIA driver was found. Install or update the NVIDIA driver; the Rust engine needs an NVIDIA GPU with compute capability 8.0+."
                elif "compute capability 8.0" in detail:
                    detail = "This NVIDIA GPU is too old for the Rust engine: compute capability 8.0 or newer (RTX 20-series+) is required."
                elif "timeout" in detail.lower() and any(token in detail for token in ("cuDNN", "NVIDIA", "CUDA", "NVRTC", "cuBLAS", "cuFFT")):
                    detail = f"The one-time NVIDIA runtime download was interrupted ({detail}). Try the separation again."
                else:
                    detail = f"DeFormer Rust engine failed: {detail}"
                raise EngineSetupError(detail)

            if windows_total:
                on_windows(windows_total, windows_total)
            on_stage("finalizing", 95.0)
            produced_dir = out_root / input_stem
            moved: list[str] = []
            for stem in stems:
                source = produced_dir / f"{stem}.wav"
                if not source.is_file():
                    raise EngineSetupError(f"The Rust engine finished without writing the {stem} stem (expected {source.name}).")
                destination = stems_dir / f"{stem}.wav"
                shutil.move(str(source), str(destination))
                moved.append(stem)

            sample_rate, duration = _wav_info(stems_dir / f"{moved[0]}.wav")
            logger.info(
                "Rust engine finished in %.2fs: %d stems, %.2fs audio at %d Hz, %d windows.",
                time.perf_counter() - started,
                len(moved),
                duration,
                sample_rate,
                windows_total,
            )
            return SeparationResult(duration=duration, sample_rate=sample_rate, windows_total=windows_total)
        finally:
            if process.poll() is None:
                _kill_process_tree(process)
            thread.join(timeout=2)
            emit_download(None)
            shutil.rmtree(out_root, ignore_errors=True)
