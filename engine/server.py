"""DeFormer Studio local engine — a localhost-only FastAPI wrapper around the Rust DeFormer CLI.

The HTTP API owns uploads, jobs, progress, checkpoint downloads and stem serving.
Inference is delegated to the bundled Rust + CUDA binary (``engine/bin/deformer``).

Start with:
    engine/.venv/Scripts/python.exe -m uvicorn server:app --host 127.0.0.1 --port 8765
from the ``engine/`` directory, or ``python server.py``.
"""
from __future__ import annotations

import copy
import hashlib
import json
import logging
import os
import shutil
import subprocess
import threading
import time
import urllib.request
import uuid
from pathlib import Path
from typing import Any, Optional

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse

from runner import (
    MODEL_FILES,
    MODEL_LABELS,
    STEM_ORDER,
    DeFormerRunner,
    EngineSetupError,
    SeparationCancelled,
)

ENGINE_VERSION = "0.3.1"
ENGINE_DIR = Path(__file__).resolve().parent
DATA_DIR = Path(os.environ.get("DEFORMER_DATA_DIR", str(ENGINE_DIR / ".data"))).resolve()
CHECKPOINT_DIR = Path(os.environ.get("DEFORMER_CHECKPOINT_DIR", str(DATA_DIR / "checkpoints"))).resolve()
MANIFEST_PATH = Path(os.environ.get("DEFORMER_CHECKPOINT_MANIFEST", str(ENGINE_DIR / "checkpoints.json"))).resolve()
JOBS_DIR = DATA_DIR / "jobs"
MAX_UPLOAD_BYTES = int(float(os.environ.get("DEFORMER_MAX_UPLOAD_MB", "1024")) * 1024 * 1024)
ALLOWED_EXTENSIONS = {
    ".wav",
    ".flac",
    ".ogg",
    ".oga",
    ".mp3",
    ".m4a",
    ".aac",
    ".opus",
    ".aiff",
    ".aif",
    ".wma",
    ".mp4",
    ".mov",
    ".mkv",
    ".webm",
}
# Formats the Rust CLI (symphonia) decodes itself; everything else is converted by ffmpeg first.
DIRECT_AUDIO_EXTENSIONS = {".wav", ".flac", ".ogg", ".mp3", ".m4a", ".aac"}
TERMINAL_STATUSES = {"done", "error", "cancelled"}
ACTIVE_STATUSES = {"queued", "loading", "separating", "finalizing"}
# Progress marks kept on a running job: the UI averages the latest completed windows into
# its time estimate, so older marks are dropped once this many are recorded.
WINDOW_TIMELINE_LIMIT = 64

logging.basicConfig(
    level=os.environ.get("DEFORMER_LOG_LEVEL", "INFO").upper(),
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)
logger = logging.getLogger("deformer.engine")

DEFAULT_ORIGINS = [
    "http://localhost:1420",
    "http://127.0.0.1:1420",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
    "tauri://localhost",
    "http://tauri.localhost",
    "https://tauri.localhost",
]


def allowed_origins() -> list[str]:
    raw = os.environ.get("DEFORMER_ALLOWED_ORIGINS", "").strip()
    if not raw:
        return DEFAULT_ORIGINS
    origins = [item.strip() for item in raw.split(",") if item.strip()]
    logger.info("CORS allowlist from DEFORMER_ALLOWED_ORIGINS: %s", origins)
    return origins


def find_ffmpeg() -> Optional[str]:
    candidate = os.environ.get("DEFORMER_FFMPEG", "").strip() or "ffmpeg"
    path = shutil.which(candidate)
    if not path:
        try:
            import imageio_ffmpeg

            path = imageio_ffmpeg.get_ffmpeg_exe()
            logger.info("ffmpeg not on PATH; using the binary bundled with imageio-ffmpeg: %s", path)
        except Exception as error:
            logger.warning(
                "ffmpeg was not found on PATH and imageio-ffmpeg is unavailable (%s). "
                "WAV, FLAC and OGG still work; MP3/M4A/video uploads need ffmpeg.",
                error,
            )
            return None
    try:
        result = subprocess.run([path, "-version"], capture_output=True, text=True, timeout=8, check=False)
        if result.returncode == 0:
            logger.info("ffmpeg ready: %s", result.stdout.splitlines()[0] if result.stdout else path)
            return path
        logger.warning("ffmpeg at %s returned exit code %s.", path, result.returncode)
    except (OSError, subprocess.SubprocessError) as error:
        logger.warning("ffmpeg check failed at %s: %s", path, error)
    return None


FFMPEG_PATH = find_ffmpeg()
RUNNER = DeFormerRunner(CHECKPOINT_DIR, os.environ.get("DEFORMER_DEVICE") or None)

_jobs: dict[str, dict[str, Any]] = {}
_jobs_lock = threading.RLock()
_cancel_events: dict[str, threading.Event] = {}
_active_job_id: Optional[str] = None
_last_persist: dict[str, float] = {}

# Checkpoint downloads requested from the app (Engine panel / Load face).
MODEL_DOWNLOAD_ACTIVE = {"queued", "downloading", "verifying"}
_model_downloads: dict[str, dict[str, Any]] = {}
_model_download_cancel: dict[str, threading.Event] = {}
_model_downloads_lock = threading.RLock()


class DownloadCancelled(Exception):
    """Raised when a checkpoint download is cancelled by the user."""


def _load_checkpoint_manifest() -> dict[str, dict[str, Any]]:
    try:
        raw = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        logger.error("Could not read checkpoint manifest %s: %s", MANIFEST_PATH, error)
        return {}
    if not isinstance(raw, dict):
        logger.error("Checkpoint manifest %s is not a JSON object.", MANIFEST_PATH)
        return {}
    return {str(key): value for key, value in raw.items() if isinstance(value, dict)}


def _cleanup_partial_downloads() -> None:
    try:
        CHECKPOINT_DIR.mkdir(parents=True, exist_ok=True)
        for part in CHECKPOINT_DIR.glob("*.pt.part"):
            part.unlink(missing_ok=True)
            logger.info("Removed stale partial checkpoint download %s.", part.name)
    except OSError as error:
        logger.warning("Could not clean stale checkpoint downloads in %s: %s", CHECKPOINT_DIR, error)


def _download_snapshot(model_id: str) -> dict[str, Any]:
    file_name = MODEL_FILES[model_id]
    target = CHECKPOINT_DIR / file_name
    installed = target.is_file()
    with _model_downloads_lock:
        state = copy.deepcopy(_model_downloads.get(model_id, {}))
    status = state.get("status", "idle")
    if installed and status not in MODEL_DOWNLOAD_ACTIVE:
        status = "installed"
    downloaded = state.get("downloaded_bytes", 0)
    if status == "installed":
        downloaded = target.stat().st_size
    return {
        "id": model_id,
        "file": file_name,
        "label": MODEL_LABELS.get(model_id, model_id),
        "status": status,
        "progress": 100.0 if status == "installed" else float(state.get("progress", 0.0)),
        "downloaded_bytes": downloaded,
        "total_bytes": state.get("total_bytes"),
        "error": state.get("error"),
        "started_at": state.get("started_at"),
        "finished_at": state.get("finished_at"),
    }


def _update_download(model_id: str, **fields: Any) -> None:
    with _model_downloads_lock:
        state = _model_downloads.setdefault(model_id, {})
        state.update(fields)


def _download_checkpoint(model_id: str, file_name: str, meta: dict[str, Any], cancel_event: threading.Event) -> None:
    url = str(meta.get("url") or "").strip()
    expected = str(meta.get("sha256") or "").strip().lower()
    if not url:
        message = f"The checkpoint manifest has no download URL for {file_name}."
        logger.error("Model download %s failed: %s", model_id, message)
        _update_download(model_id, status="error", error=message, finished_at=_now())
        return
    target = CHECKPOINT_DIR / file_name
    part = CHECKPOINT_DIR / f"{file_name}.part"
    digest = hashlib.sha256()
    downloaded = 0
    total: Optional[int] = int(meta.get("size_mb") or 0) * 1024 * 1024 or None
    started = time.perf_counter()
    try:
        CHECKPOINT_DIR.mkdir(parents=True, exist_ok=True)
        part.unlink(missing_ok=True)
        _update_download(
            model_id,
            status="downloading",
            progress=0.0,
            downloaded_bytes=0,
            total_bytes=total,
            error=None,
            started_at=_now(),
            finished_at=None,
        )
        request = urllib.request.Request(url, headers={"User-Agent": f"DeFormer-Studio/{ENGINE_VERSION}"})
        last_report = 0.0
        logger.info("Downloading %s from %s to %s.", file_name, url, target)
        with urllib.request.urlopen(request, timeout=60) as response, part.open("wb") as handle:
            length = response.headers.get("Content-Length")
            if length and length.isdigit():
                total = int(length)
            elif not total:
                total = int(meta.get("size_mb") or 0) * 1024 * 1024 or None
            _update_download(model_id, total_bytes=total)
            while True:
                if cancel_event.is_set():
                    raise DownloadCancelled()
                chunk = response.read(256 * 1024)
                if not chunk:
                    break
                handle.write(chunk)
                digest.update(chunk)
                downloaded += len(chunk)
                now = time.monotonic()
                if now - last_report >= 0.25:
                    last_report = now
                    progress = round(min(99.9, downloaded / total * 100), 1) if total else 0.0
                    _update_download(model_id, progress=progress, downloaded_bytes=downloaded)
        if cancel_event.is_set():
            raise DownloadCancelled()
        _update_download(model_id, status="verifying", progress=100.0, downloaded_bytes=downloaded)
        actual = digest.hexdigest().lower()
        if expected and actual != expected:
            raise EngineSetupError(
                f"Checksum mismatch for {file_name}: expected {expected[:12]}…, got {actual[:12]}…. "
                "The partial file was discarded; try the download again."
            )
        if downloaded == 0:
            raise EngineSetupError(f"The server returned an empty file for {file_name}.")
        part.replace(target)
        _update_download(
            model_id,
            status="installed",
            progress=100.0,
            downloaded_bytes=downloaded,
            total_bytes=total or downloaded,
            finished_at=_now(),
        )
        logger.info(
            "Checkpoint %s downloaded (%.1f MB in %.1fs) and verified (sha256 %s).",
            file_name,
            downloaded / 1e6,
            time.perf_counter() - started,
            actual[:12],
        )
    except DownloadCancelled:
        part.unlink(missing_ok=True)
        _update_download(model_id, status="cancelled", progress=0.0, downloaded_bytes=0, finished_at=_now(), error=None)
        logger.info("Model download %s was cancelled.", model_id)
    except Exception as error:  # keep the engine alive and report the real error to the UI
        part.unlink(missing_ok=True)
        _update_download(model_id, status="error", error=str(error), finished_at=_now())
        logger.error("Model download %s failed: %s", model_id, error)
    finally:
        with _model_downloads_lock:
            _model_download_cancel.pop(model_id, None)


# ────────────────────────────── job persistence ──────────────────────────────


def _now() -> float:
    return time.time()


def _job_dir(job_id: str) -> Path:
    return JOBS_DIR / job_id


def _job_json_path(job_id: str) -> Path:
    return _job_dir(job_id) / "job.json"


def _write_job_snapshot(snapshot: dict[str, Any]) -> None:
    path = _job_json_path(snapshot["id"])
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(".json.tmp")
    temp.write_text(json.dumps(snapshot, ensure_ascii=False, indent=2), encoding="utf-8")
    temp.replace(path)


def _load_jobs() -> None:
    JOBS_DIR.mkdir(parents=True, exist_ok=True)
    if not JOBS_DIR.is_dir():
        return
    for job_file in sorted(JOBS_DIR.glob("*/job.json")):
        try:
            job = json.loads(job_file.read_text(encoding="utf-8"))
            job_id = job.get("id") or job_file.parent.name
            job["id"] = job_id
            if job.get("status") in ACTIVE_STATUSES:
                job["status"] = "error"
                job["stage"] = "Interrupted"
                job["error"] = "The engine stopped before this job finished. Please run the separation again."
                _write_job_snapshot(job)
            _jobs[job_id] = job
        except (OSError, json.JSONDecodeError) as error:
            logger.warning("Skipping unreadable job file %s: %s", job_file, error)
    logger.info("Loaded %d saved job(s) from %s.", len(_jobs), JOBS_DIR)


def _snapshot(job_id: str) -> dict[str, Any]:
    with _jobs_lock:
        job = _jobs.get(job_id)
        if job is None:
            raise HTTPException(status_code=404, detail=f"Job '{job_id}' was not found.")
        return copy.deepcopy(job)


def update_job(job_id: str, *, persist: bool = True, **fields: Any) -> dict[str, Any]:
    with _jobs_lock:
        job = _jobs.get(job_id)
        if job is None:
            raise KeyError(job_id)
        job.update(fields)
        snapshot = copy.deepcopy(job)
        should_persist = persist
        if not should_persist:
            now = time.monotonic()
            if now - _last_persist.get(job_id, 0.0) > 1.5:
                should_persist = True
                _last_persist[job_id] = now
        if should_persist:
            try:
                _write_job_snapshot(snapshot)
            except OSError as error:
                logger.error("Could not persist metadata for job %s: %s", job_id, error)
        return snapshot


def _cleanup_inputs(job_dir: Path) -> None:
    for name in ("input.wav", "input.flac", "input.ogg", "input.oga", "input.mp3", "input.m4a", "input.aac", "input.opus", "input.aiff", "input.aif", "input.wma", "input.mp4", "input.mov", "input.mkv", "input.webm"):
        path = job_dir / name
        if path.exists():
            try:
                path.unlink()
            except OSError as error:
                logger.warning("Could not remove temporary input %s: %s", path, error)
    converted = job_dir / "converted.wav"
    if converted.exists():
        try:
            converted.unlink()
        except OSError as error:
            logger.warning("Could not remove converted input %s: %s", converted, error)


def _run_ffmpeg(input_path: Path, output_path: Path) -> None:
    if not FFMPEG_PATH:
        raise EngineSetupError(
            "This file type needs ffmpeg to decode, but ffmpeg was not found. Install ffmpeg and put it on PATH, or upload WAV, FLAC or OGG."
        )
    command = [
        FFMPEG_PATH,
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        str(input_path),
        "-vn",
        "-ac",
        "2",
        "-ar",
        "44100",
        "-c:a",
        "pcm_f32le",
        str(output_path),
    ]
    logger.info("Decoding with ffmpeg: %s -> 44.1 kHz stereo WAV", input_path.name)
    started = time.perf_counter()
    result = subprocess.run(command, capture_output=True, text=True, timeout=1800, check=False)
    if result.returncode != 0 or not output_path.exists():
        detail = (result.stderr or result.stdout or "").strip().splitlines()
        message = detail[-1] if detail else f"ffmpeg exited with code {result.returncode}"
        logger.error("ffmpeg failed for %s: %s", input_path.name, message)
        raise EngineSetupError(f"Could not decode the uploaded audio: {message}")
    logger.info("ffmpeg decode finished in %.2fs (%.1f MB)", time.perf_counter() - started, output_path.stat().st_size / 1e6)


def _run_job(job_id: str, input_path: Path, extension: str, selected_stems: list[str]) -> None:
    global _active_job_id
    job_dir = _job_dir(job_id)
    cancel_event = _cancel_events[job_id]
    label = MODEL_LABELS.get(_jobs[job_id]["model"], _jobs[job_id]["model"])
    window_marks: list[dict[str, Any]] = []
    last_window_mark_done: Optional[int] = None
    try:
        update_job(
            job_id,
            status="loading",
            stage="Preparing audio",
            progress=1.0,
            started_at=_now(),
            device=RUNNER.device,
            download=None,
        )
        wav_path = input_path
        if extension not in DIRECT_AUDIO_EXTENSIONS:
            converted = job_dir / "converted.wav"
            _run_ffmpeg(input_path, converted)
            wav_path = converted

        if cancel_event.is_set():
            raise SeparationCancelled()

        def on_stage(stage: str, progress: float) -> None:
            if stage == "loading_model":
                update_job(job_id, status="loading", stage=f"Loading {label}", progress=progress, download=None)
            elif stage == "separating":
                update_job(job_id, status="separating", stage="Separating in 4-second windows", progress=progress)
            elif stage == "finalizing":
                update_job(job_id, status="finalizing", stage="Writing stems", progress=max(progress, 93.0), download=None)

        def on_download(info: Optional[dict[str, Any]]) -> None:
            if info is None:
                update_job(job_id, persist=False, download=None)
                return
            fraction = info.get("progress")
            mapped = 1.5 + (2.5 * (float(fraction) / 100.0) if isinstance(fraction, (int, float)) else 0.0)
            action = info.get("action")
            name = info.get("label") or "CUDA runtime"
            if action == "downloading":
                stage = f"Downloading CUDA runtime · {name} {info.get('detail', '')}".strip()
            elif action == "installing":
                stage = f"Installing CUDA runtime · {name}"
            else:
                stage = "Waiting for another DeFormer process to install CUDA"
            update_job(
                job_id,
                persist=False,
                status="loading",
                stage=stage,
                progress=round(mapped, 1),
                download=info,
            )
            logger.info("Job %s: %s", job_id, stage)

        def on_windows(done: int, total: int) -> None:
            nonlocal last_window_mark_done
            done = max(0, min(int(done), int(total)))
            if done != last_window_mark_done:
                # The Rust CLI prints a batch line when that batch starts, so the arrival time of
                # each new `done` value is the exact finish time of the windows before it.
                last_window_mark_done = done
                window_marks.append({"done": done, "at": _now()})
                if len(window_marks) > WINDOW_TIMELINE_LIMIT:
                    del window_marks[: len(window_marks) - WINDOW_TIMELINE_LIMIT]
            mapped = 6.0 + 86.0 * (done / max(1, total))
            update_job(
                job_id,
                persist=False,
                status="separating",
                stage=f"Separating · window {done} of {total}",
                progress=round(mapped, 1),
                windows_done=done,
                windows_total=total,
                window_timeline=list(window_marks),
                download=None,
            )

        model_id = _jobs[job_id]["model"]
        overlap = float(_jobs[job_id].get("overlap", 0.5))
        batch_size = int(_jobs[job_id].get("batch_size", 1))
        result = RUNNER.separate_file(
            wav_path=wav_path,
            stems_dir=job_dir / "stems",
            model_id=model_id,
            overlap=overlap,
            batch_size=batch_size,
            selected_stems=selected_stems,
            on_stage=on_stage,
            on_windows=on_windows,
            cancel_event=cancel_event,
            on_download=on_download,
        )
        update_job(
            job_id,
            status="done",
            stage="Done",
            progress=100.0,
            finished_at=_now(),
            duration=result.duration,
            sample_rate=result.sample_rate,
            stems=selected_stems,
            windows_total=result.windows_total,
            windows_done=result.windows_total,
            window_timeline=None,
            download=None,
            error=None,
        )
        logger.info("Job %s finished: %s (%d stems, %.1fs).", job_id, _jobs[job_id]["filename"], len(selected_stems), result.duration)
    except SeparationCancelled:
        logger.info("Job %s was cancelled.", job_id)
        update_job(job_id, status="cancelled", stage="Cancelled", finished_at=_now(), window_timeline=None, error=None)
    except EngineSetupError as error:
        logger.error("Job %s setup error: %s", job_id, error)
        update_job(job_id, status="error", stage="Failed", finished_at=_now(), window_timeline=None, error=str(error))
    except Exception as error:  # keep the engine alive and report the real error to the UI
        logger.exception("Job %s failed unexpectedly.", job_id)
        update_job(job_id, status="error", stage="Failed", finished_at=_now(), window_timeline=None, error=f"Separation failed: {error}")
    finally:
        _cleanup_inputs(job_dir)
        with _jobs_lock:
            if _active_job_id == job_id:
                _active_job_id = None
            _cancel_events.pop(job_id, None)


# ──────────────────────────────── FastAPI app ────────────────────────────────


def create_app() -> FastAPI:
    _load_jobs()
    _cleanup_partial_downloads()
    application = FastAPI(title="DeFormer Studio Engine", version=ENGINE_VERSION)
    application.add_middleware(
        CORSMiddleware,
        allow_origins=allowed_origins(),
        allow_credentials=False,
        allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
        allow_headers=["*"],
    )

    @application.get("/api/health")
    def health() -> dict[str, Any]:
        with _jobs_lock:
            active = _active_job_id
        runtime = RUNNER.runtime_info()
        return {
            "status": "ok",
            "version": ENGINE_VERSION,
            "backend": "rust-cuda",
            "device": "cuda" if RUNNER.gpu_name else "cpu",
            "gpu": RUNNER.gpu_name,
            "vram_gb": round(RUNNER.vram_gb, 1) if RUNNER.vram_gb else None,
            "runtime": runtime["label"] or "deformer (missing)",
            "cuda": "12.1 / cuDNN 9.1",
            "ffmpeg": FFMPEG_PATH is not None,
            "stems": list(STEM_ORDER),
            "active_job_id": active,
            "setup": {
                "checkpoints_dir": str(CHECKPOINT_DIR),
                "data_dir": str(DATA_DIR),
                "install": "pwsh -File scripts/setup-engine.ps1",
                "start": "pwsh -File scripts/start-engine.ps1",
                "engine_binary": runtime["binary"],
                "engine_version": runtime["version"],
                "cuda_ready": runtime["cuda_ready"],
                "cuda_cache_dir": runtime["cuda_cache_dir"],
            },
            "models": RUNNER.models_info(),
        }

    @application.get("/api/models/downloads")
    def list_model_downloads() -> dict[str, Any]:
        return {"downloads": [_download_snapshot(model_id) for model_id in MODEL_FILES]}

    @application.post("/api/models/{model_id}/download", status_code=202)
    def start_model_download(model_id: str) -> JSONResponse:
        if model_id not in MODEL_FILES:
            raise HTTPException(status_code=404, detail=f"Unknown model '{model_id}'. Choose one of: {', '.join(MODEL_FILES)}.")
        file_name = MODEL_FILES[model_id]
        if (CHECKPOINT_DIR / file_name).is_file():
            logger.info("Checkpoint download for %s skipped: already installed.", model_id)
            return JSONResponse(status_code=200, content=_download_snapshot(model_id))
        with _model_downloads_lock:
            existing = _model_downloads.get(model_id)
            if existing and existing.get("status") in MODEL_DOWNLOAD_ACTIVE:
                logger.info("Checkpoint download for %s is already running.", model_id)
                return JSONResponse(status_code=202, content=_download_snapshot(model_id))
            meta = _load_checkpoint_manifest().get(file_name)
            if not meta:
                raise HTTPException(status_code=500, detail=f"The checkpoint manifest has no entry for {file_name}.")
            cancel_event = threading.Event()
            _model_download_cancel[model_id] = cancel_event
            _model_downloads[model_id] = {
                "status": "queued",
                "progress": 0.0,
                "downloaded_bytes": 0,
                "total_bytes": int(meta.get("size_mb") or 0) * 1024 * 1024 or None,
                "error": None,
                "started_at": _now(),
                "finished_at": None,
            }
        thread = threading.Thread(
            target=_download_checkpoint,
            args=(model_id, file_name, meta, cancel_event),
            name=f"deformer-download-{model_id}",
            daemon=True,
        )
        thread.start()
        logger.info("Checkpoint download queued for %s (%s).", model_id, file_name)
        return JSONResponse(status_code=202, content=_download_snapshot(model_id))

    @application.post("/api/models/{model_id}/download/cancel")
    def cancel_model_download(model_id: str) -> dict[str, Any]:
        if model_id not in MODEL_FILES:
            raise HTTPException(status_code=404, detail=f"Unknown model '{model_id}'. Choose one of: {', '.join(MODEL_FILES)}.")
        with _model_downloads_lock:
            event = _model_download_cancel.get(model_id)
            if event is not None:
                event.set()
                logger.info("Cancel requested for checkpoint download %s.", model_id)
        return {"download": _download_snapshot(model_id)}

    @application.get("/api/jobs")
    def list_jobs() -> dict[str, Any]:
        with _jobs_lock:
            jobs = sorted((copy.deepcopy(j) for j in _jobs.values()), key=lambda j: j.get("created_at", 0), reverse=True)
        return {"jobs": jobs[:60]}

    @application.get("/api/jobs/{job_id}")
    def get_job(job_id: str) -> dict[str, Any]:
        return _snapshot(job_id)

    @application.post("/api/jobs", status_code=202)
    async def create_job(
        file: UploadFile = File(...),
        model: str = Form("deformer_s"),
        overlap: float = Form(0.5),
        batch_size: int = Form(1),
        stems: Optional[str] = Form(None),
    ) -> JSONResponse:
        global _active_job_id
        if model not in MODEL_FILES:
            raise HTTPException(status_code=400, detail=f"Unknown model '{model}'. Choose one of: {', '.join(MODEL_FILES)}.")
        checkpoint = CHECKPOINT_DIR / MODEL_FILES[model]
        if not checkpoint.is_file():
            raise HTTPException(
                status_code=400,
                detail=(
                    f"The {MODEL_FILES[model]} checkpoint is not installed yet. "
                    f"Download it from the Engine panel in the app, run scripts/setup-engine.ps1 -Model {MODEL_FILES[model]}, "
                    f"or place the file in {CHECKPOINT_DIR}."
                ),
            )
        if not (0.0 <= overlap <= 0.875):
            raise HTTPException(status_code=400, detail="overlap must be between 0 and 0.875 (0.5 is the DeFormer default).")
        if not (1 <= batch_size <= 4):
            raise HTTPException(status_code=400, detail="batch_size must be between 1 and 4.")

        requested: list[str] = []
        if stems:
            try:
                raw = json.loads(stems)
            except json.JSONDecodeError as error:
                raise HTTPException(status_code=400, detail="stems must be a JSON array of stem names.") from error
            if not isinstance(raw, list) or not all(isinstance(s, str) for s in raw):
                raise HTTPException(status_code=400, detail="stems must be a JSON array of stem names.")
            invalid = [s for s in raw if s not in STEM_ORDER]
            if invalid:
                raise HTTPException(status_code=400, detail=f"Unknown stem(s): {', '.join(invalid)}.")
            requested = [s for s in STEM_ORDER if s in set(raw)]
        selected = requested or list(STEM_ORDER)

        filename = Path(file.filename or "upload").name[:200] or "upload"
        extension = Path(filename).suffix.lower()
        if extension not in ALLOWED_EXTENSIONS:
            raise HTTPException(
                status_code=400,
                detail=f"Unsupported file type '{extension or 'unknown'}'. Use WAV, FLAC, OGG, MP3, M4A, AAC, OPUS, AIFF, WMA, MP4, MOV, MKV or WEBM.",
            )
        if extension not in DIRECT_AUDIO_EXTENSIONS and FFMPEG_PATH is None:
            raise HTTPException(
                status_code=400,
                detail=f"{extension} files need ffmpeg to decode, and ffmpeg was not found on this machine. Upload WAV, FLAC, OGG, MP3, M4A or AAC, or install ffmpeg.",
            )

        job_id = uuid.uuid4().hex[:12]
        job_dir = _job_dir(job_id)
        job_dir.mkdir(parents=True, exist_ok=False)
        destination = job_dir / f"input{extension}"

        with _jobs_lock:
            if _active_job_id is not None and _active_job_id in _jobs and _jobs[_active_job_id].get("status") in ACTIVE_STATUSES:
                shutil.rmtree(job_dir, ignore_errors=True)
                raise HTTPException(
                    status_code=409,
                    detail="Another separation is already running. Wait for it to finish (only one job runs at a time to keep GPU memory predictable).",
                )

        total_written = 0
        try:
            with destination.open("wb") as target:
                while True:
                    chunk = await file.read(1024 * 1024)
                    if not chunk:
                        break
                    total_written += len(chunk)
                    if total_written > MAX_UPLOAD_BYTES:
                        raise HTTPException(
                            status_code=413,
                            detail=f"The file is larger than the {MAX_UPLOAD_BYTES // (1024 * 1024)} MB upload limit.",
                        )
                    target.write(chunk)
        except HTTPException:
            shutil.rmtree(job_dir, ignore_errors=True)
            raise
        except OSError as error:
            shutil.rmtree(job_dir, ignore_errors=True)
            logger.exception("Upload write failed for %s", filename)
            raise HTTPException(status_code=500, detail=f"Could not store the upload on disk: {error}") from error
        finally:
            await file.close()

        if total_written == 0:
            shutil.rmtree(job_dir, ignore_errors=True)
            raise HTTPException(status_code=400, detail="The uploaded file was empty.")

        title = Path(filename).stem.replace("_", " ").strip() or "Untitled track"
        job: dict[str, Any] = {
            "id": job_id,
            "status": "queued",
            "stage": "Queued",
            "progress": 0.0,
            "filename": filename,
            "title": title,
            "model": model,
            "model_label": MODEL_LABELS[model],
            "overlap": overlap,
            "batch_size": batch_size,
            "created_at": _now(),
            "started_at": None,
            "finished_at": None,
            "duration": None,
            "sample_rate": None,
            "stems": selected,
            "error": None,
            "windows_total": None,
            "windows_done": None,
            "window_timeline": [],
            "download": None,
            "device": RUNNER.device,
            "bytes": total_written,
        }
        cancel_event = threading.Event()
        with _jobs_lock:
            if _active_job_id is not None and _active_job_id in _jobs and _jobs[_active_job_id].get("status") in ACTIVE_STATUSES:
                shutil.rmtree(job_dir, ignore_errors=True)
                raise HTTPException(
                    status_code=409,
                    detail="Another separation started while this file was uploading. Wait for it to finish, then try again.",
                )
            _jobs[job_id] = job
            _cancel_events[job_id] = cancel_event
            _active_job_id = job_id
            _write_job_snapshot(job)
        logger.info(
            "Accepted job %s: %s (%.1f MB), model=%s, overlap=%.3f, batch=%d, stems=%d, extension=%s",
            job_id,
            filename,
            total_written / 1e6,
            model,
            overlap,
            batch_size,
            len(selected),
            extension,
        )
        thread = threading.Thread(target=_run_job, args=(job_id, destination, extension, selected), name=f"deformer-job-{job_id}", daemon=True)
        thread.start()
        return JSONResponse(status_code=202, content={"job_id": job_id})

    @application.post("/api/jobs/{job_id}/cancel")
    def cancel_job(job_id: str) -> dict[str, Any]:
        with _jobs_lock:
            job = _jobs.get(job_id)
            if job is None:
                raise HTTPException(status_code=404, detail=f"Job '{job_id}' was not found.")
            if job.get("status") in TERMINAL_STATUSES:
                return copy.deepcopy(job)
            event = _cancel_events.get(job_id)
            if event is not None:
                event.set()
            job["stage"] = "Cancelling…"
            snapshot = copy.deepcopy(job)
            _write_job_snapshot(snapshot)
        logger.info("Cancel requested for job %s.", job_id)
        return snapshot

    @application.delete("/api/jobs/{job_id}")
    def delete_job(job_id: str) -> dict[str, Any]:
        global _active_job_id
        with _jobs_lock:
            job = _jobs.get(job_id)
            if job is None:
                raise HTTPException(status_code=404, detail=f"Job '{job_id}' was not found.")
            if job.get("status") in ACTIVE_STATUSES:
                raise HTTPException(status_code=409, detail="Cancel the job before deleting it.")
            del _jobs[job_id]
            if _active_job_id == job_id:
                _active_job_id = None
        target = _job_dir(job_id)
        if target.exists():
            shutil.rmtree(target, ignore_errors=False)
        logger.info("Deleted job %s and its files.", job_id)
        return {"ok": True}

    @application.get("/api/jobs/{job_id}/stems/{filename}")
    def get_stem(job_id: str, filename: str) -> FileResponse:
        if not filename.endswith(".wav"):
            raise HTTPException(status_code=404, detail="Stem files are served as .wav.")
        stem = filename[:-4]
        with _jobs_lock:
            job = _jobs.get(job_id)
            if job is None:
                raise HTTPException(status_code=404, detail=f"Job '{job_id}' was not found.")
            allowed = list(job.get("stems") or [])
            status = job.get("status")
        if status != "done":
            raise HTTPException(status_code=409, detail=f"Job '{job_id}' is not finished (status: {status}).")
        if stem not in STEM_ORDER or stem not in allowed:
            raise HTTPException(status_code=404, detail=f"Stem '{stem}' is not part of this job.")
        path = (_job_dir(job_id) / "stems" / f"{stem}.wav").resolve()
        allowed_root = (_job_dir(job_id) / "stems").resolve()
        if allowed_root not in path.parents or not path.is_file():
            logger.error("Stem file missing for job %s: %s", job_id, path)
            raise HTTPException(status_code=404, detail=f"The stem file for '{stem}' is missing on disk.")
        return FileResponse(path, media_type="audio/wav", filename=f"{stem}.wav")

    return application


app = create_app()


if __name__ == "__main__":
    import uvicorn

    host = os.environ.get("DEFORMER_HOST", "127.0.0.1")
    port = int(os.environ.get("DEFORMER_PORT", "8765"))
    uvicorn.run(app, host=host, port=port, log_level=os.environ.get("DEFORMER_LOG_LEVEL", "info").lower())
