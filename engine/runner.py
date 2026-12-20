"""DeFormer model loading and progress-aware separation for the local engine.

The separation loop mirrors ``deformer.inference.Separator.separate_tensor`` (same
window starts, floored Hann weights, overlap-add accumulation), adding a callback
after every batch of windows and a cancellation check between batches.
"""
from __future__ import annotations

import contextlib
import logging
import os
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Optional, Sequence

import numpy as np
import soundfile as sf
import torch
import torch.nn.functional as F

from fast_attention import fast_attention

logger = logging.getLogger("deformer.engine.runner")


def _fast_attention_enabled() -> bool:
    raw = os.environ.get("DEFORMER_FAST_ATTENTION", "1").strip().lower()
    return raw not in ("0", "off", "false", "no")


def _fast_attention_context(model):
    """Fused QK-norm + RoPE attention (faster, rounding-level difference vs reference).

    Disable with ``DEFORMER_FAST_ATTENTION=0`` to get the reference attention exactly.
    """
    if not _fast_attention_enabled():
        return contextlib.nullcontext(model)
    return fast_attention(model)


# Output order is the checkpoint order. Keep in sync with src/data/stems.ts.
STEM_ORDER: tuple[str, ...] = (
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
)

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


class SeparationCancelled(Exception):
    """Raised when a job is cancelled between overlap-add batches."""


class EngineSetupError(RuntimeError):
    """Raised when the engine cannot run because a dependency or checkpoint is missing."""


@dataclass
class StemResult:
    stems: dict[str, np.ndarray]  # name -> float32 [channels, samples]
    sample_rate: int
    duration: float
    windows_total: int


@torch.no_grad()
def _bottleneck_in_chunks(model, latent: torch.Tensor, attn_chunk: int = 0, mlp_chunk: int = 0) -> torch.Tensor:
    """DeFormer's De-Mix bottleneck with chunked activations [B, C, Fr, T] -> [B, K, Fr, T, C].

    Each ``AxialJointBlock`` runs time attention independently for every frequency
    bin (batch B*Fr), frequency attention independently for every time frame
    (batch B*T), and a position-wise MLP. Chunking those independent axes, plus the
    expand/contract projections, is mathematically identical to the reference
    ``DeMixBottleneck.forward`` but keeps peak VRAM to a few gigabytes instead of
    spilling into shared GPU memory on 12 GB cards.
    """
    bottleneck = model.bottleneck
    blocks = bottleneck.blocks
    B, C, Fr, T = latent.shape
    K = bottleneck.n_slots
    width = bottleneck.width
    if attn_chunk <= 0:
        attn_chunk = int(os.environ.get("DEFORMER_ATTN_CHUNK", "16") or 16)
    if mlp_chunk <= 0:
        mlp_chunk = int(os.environ.get("DEFORMER_MLP_CHUNK", "24") or 24)
    attn_chunk = max(1, attn_chunk)
    mlp_chunk = max(1, mlp_chunk)

    embed = bottleneck.embed.view(1, K, 1, 1, width)  # [1, K, 1, 1, W], broadcasts over Fr/T

    # Expand every latent position into K slot streams, chunked over frequency.
    # Keep the same physical memory layout as the reference: the broadcast add
    # `+ embed` in DeFormer leaves h with [B, T, K, Fr, W] physical strides, and
    # bf16 GEMM rounding in `contract` can differ by 1 ULP for another layout.
    h = None
    for f0 in range(0, Fr, mlp_chunk):
        f1 = min(Fr, f0 + mlp_chunk)
        n = f1 - f0
        part = bottleneck.expand(latent[:, :, f0:f1].permute(0, 2, 3, 1)).view(B, n, T, K, width)
        part = part.permute(0, 3, 1, 2, 4) + embed  # fp32 after adding the fp32 slot embedding
        if h is None:
            h = torch.empty((B, T, K, Fr, width), dtype=part.dtype, device=part.device).permute(0, 2, 3, 1, 4)
        h[:, :, f0:f1] = part
        del part

    for block in blocks:
        # Time attention: rows are independent across (batch, frequency).
        for f0 in range(0, Fr, attn_chunk):
            f1 = min(Fr, f0 + attn_chunk)
            n = f1 - f0
            part = h[:, :, f0:f1].permute(0, 2, 1, 3, 4).reshape(B * n, K * T, width)
            res = block.time_attn(part)
            h[:, :, f0:f1] = res.reshape(B, n, K, T, width).permute(0, 2, 1, 3, 4)
            del part, res
        # Frequency attention: rows are independent across (batch, time).
        for t0 in range(0, T, attn_chunk):
            t1 = min(T, t0 + attn_chunk)
            n = t1 - t0
            part = h[:, :, :, t0:t1].permute(0, 3, 1, 2, 4).reshape(B * n, K * Fr, width)
            res = block.freq_attn(part)
            h[:, :, :, t0:t1] = res.reshape(B, n, K, Fr, width).permute(0, 2, 3, 1, 4)
            del part, res
        # Position-wise MLP, chunked over frequency.
        for f0 in range(0, Fr, mlp_chunk):
            f1 = min(Fr, f0 + mlp_chunk)
            h[:, :, f0:f1] = block.mlp(h[:, :, f0:f1])

    # Contract back to trunk width with the per-slot channel affine (FiLM), chunked.
    channels = bottleneck.contract.out_features
    slots = None
    scale = bottleneck.affine_scale.view(1, K, 1, 1, channels)
    shift = bottleneck.affine_shift.view(1, K, 1, 1, channels)
    for f0 in range(0, Fr, mlp_chunk):
        f1 = min(Fr, f0 + mlp_chunk)
        part = bottleneck.contract(h[:, :, f0:f1]) * scale + shift  # fp32 via promotion, like reference
        if slots is None:
            slots = part.new_empty((B, K, Fr, T, channels))
        slots[:, :, f0:f1] = part
        del part
    del h
    assert slots is not None
    return slots


@torch.no_grad()
def low_memory_forward(
    model,
    mix: torch.Tensor,
    slot_chunk: int,
    attn_chunk: int = 0,
    mlp_chunk: int = 0,
    fusion_chunk: int = 0,
    slot_indices: Optional[Sequence[int]] = None,
) -> torch.Tensor:
    """Run DeFormer's forward pass while chunking the bottleneck and slot decoder.

    DeFormer's reference forward folds all K=12 slots onto the batch axis for the
    shared decoder and keeps whole-batch attention/MLP activations in the De-Mix
    bottleneck, so peak VRAM reaches ~9.5 GB for DeFormer-S and far more for
    DeFormer-M. Here the bottleneck's independent axes are chunked and the twelve
    slots are decoded in small groups (each slot uses the same shared decoder and
    its own readout), giving the same mathematical result with a fraction of the
    memory. ``mix`` is [B, C, L] with L == cfg.segment_samples.

    ``slot_indices`` optionally limits decoding to those slot ids (in that order);
    the De-Mix bottleneck still computes all K slots, since slots attend to each
    other there, but the per-slot decoder stages are skipped for the others.
    """
    cfg = model.cfg
    B, _, L = mix.shape
    if L != cfg.segment_samples:
        raise ValueError(f"low_memory_forward expects {cfg.segment_samples} samples, got {L}")
    pad = cfg.stft_padding()
    spec = model._stft(F.pad(mix, (0, pad)))
    with model._body_autocast(spec), _fast_attention_context(model):
        latent, levels = model._encode(spec)
        slots = _bottleneck_in_chunks(model, latent, attn_chunk, mlp_chunk)  # [B, K, Fr, T, C]
        stems_spec = _decode_slots_in_chunks(model, slots, levels, slot_chunk, fusion_chunk, slot_indices)
    return model._istft(stems_spec, B)[..., :L]


@torch.no_grad()
def _fusion_layer_in_chunks(fusion, x: torch.Tensor, skip: torch.Tensor, chunk: int) -> torch.Tensor:
    """JointFusionLayer with its independent frequency rows processed in chunks.

    Reference ``_fuse`` folds ``B * Fr`` rows into the batch, so full-resolution
    skip stages allocate large attention/MLP activations. Rows are independent, so
    chunking over Fr is mathematically identical with a small memory footprint.
    """
    B, C, Fr, T = x.shape
    out = torch.empty_like(x)
    for f0 in range(0, Fr, chunk):
        f1 = min(Fr, f0 + chunk)
        n = f1 - f0
        h = torch.stack([x[:, :, f0:f1], skip[:, :, f0:f1]], dim=1)
        h = h.permute(0, 3, 1, 4, 2).reshape(B * n, 2 * T, C)
        h = fusion.mlp(fusion.attn(h))
        h = h.view(B * n, 2, T, C).permute(0, 2, 1, 3).reshape(B * n, T, 2 * C)
        h = fusion.proj(h).view(B, n, T, C).permute(0, 3, 1, 2)
        out[:, :, f0:f1] = h
    return out


@torch.no_grad()
def _decode_slots_in_chunks(
    model,
    slots: torch.Tensor,
    levels: list,
    slot_chunk: int,
    fusion_chunk: int = 0,
    slot_indices: Optional[Sequence[int]] = None,
) -> torch.Tensor:
    """Decode [B, K, Fr, T, C] slot latents in chunks -> specs ordered [B*n, 2C, F, T].

    ``slot_indices`` selects which slot ids to decode and in what order (default all).
    """
    B, K = slots.shape[0], slots.shape[1]
    fusions = model.fusions
    upsamplers = model.upsamplers
    readout = upsamplers[-1]
    if not hasattr(readout, "slots") or len(readout.slots) != K:
        raise RuntimeError("Unexpected DeFormer readout layout; cannot chunk slot decoding.")
    level_list = list(reversed(levels))
    if len(fusions) != len(upsamplers) or len(level_list) != len(upsamplers):
        raise RuntimeError("Unexpected DeFormer decoder depth; cannot chunk slot decoding.")
    if fusion_chunk <= 0:
        fusion_chunk = int(os.environ.get("DEFORMER_FUSION_CHUNK", "64") or 64)
    fusion_chunk = max(1, fusion_chunk)
    indices = list(range(K)) if slot_indices is None else [int(i) for i in slot_indices]
    if not indices:
        raise ValueError("slot_indices must name at least one slot")
    for index in indices:
        if index < 0 or index >= K:
            raise ValueError(f"slot index {index} out of range for {K} slots")

    step = max(1, min(int(slot_chunk), len(indices)))
    full_specs = []
    for start in range(0, len(indices), step):
        group = indices[start : start + step]
        count = len(group)
        x = slots[:, group].permute(0, 1, 4, 2, 3).flatten(0, 1)  # [B*count, C, Fr, T]
        for layer, (fusion, upsample, (skip, sizes, sizes_in)) in enumerate(zip(fusions, upsamplers, level_list)):
            skip_rows = skip.repeat_interleave(count, dim=0)
            if fusion_chunk < skip_rows.shape[2]:
                x = _fusion_layer_in_chunks(fusion, x, skip_rows, fusion_chunk)
            else:
                x = fusion(x, skip_rows)
            if layer == len(upsamplers) - 1:
                # Final PerSlotReadout has K slot-specific up-samplers. Route each slot in this
                # chunk through its own readout weights instead of reshaping all K at once.
                slot_outputs = []
                for b in range(B):
                    for j in range(count):
                        slot_k = group[j]
                        item = x[b * count + j : b * count + j + 1]  # [1, C, Fr, T]
                        slot_outputs.append(readout.slots[slot_k](item, sizes, sizes_in))  # [1, 2C, F, T]
                x = torch.cat(slot_outputs, dim=0)  # order: b-major, then slot j
            else:
                x = upsample(x, sizes, sizes_in)
        full_specs.append(x.reshape(B, count, *x.shape[1:]))
    return torch.cat(full_specs, dim=1).reshape(B * len(indices), *full_specs[0].shape[2:])


class ProgressSeparator:
    """A thin wrapper around DeFormer's Separator with progress callbacks."""

    def __init__(self, separator) -> None:
        self.separator = separator
        self.cfg = separator.cfg
        self.model = separator.model
        self.overlap = separator.overlap
        self.batch_size = separator.batch_size
        self.slot_chunk = 0  # 0 = reference full-batch decode; 1..K-1 = low-memory chunked slot decode

    def _window_starts(self, n_samples: int) -> list[int]:
        seg = self.cfg.segment_samples
        hop = max(1, int(round(seg * (1 - self.overlap))))
        starts = list(range(0, max(n_samples - seg, 0) + 1, hop))
        if starts[-1] + seg < n_samples:
            starts.append(n_samples - seg)
        return starts

    @torch.no_grad()
    def separate(
        self,
        wav: torch.Tensor,
        sample_rate: int,
        stems: Sequence[str],
        on_windows: Optional[Callable[[int, int], None]] = None,
        cancel_event: Optional[threading.Event] = None,
    ) -> tuple[dict[str, np.ndarray], int]:
        """Separate [C, N] at ``sample_rate`` into the requested stems as float32 arrays."""
        import torchaudio

        sample_rate = int(sample_rate)
        wav = wav.float().reshape(-1, wav.shape[-1])
        if wav.shape[0] == 1 and self.cfg.audio_channels == 2:
            logger.info("Mono input duplicated to stereo for DeFormer (trained on stereo).")
            wav = wav.repeat(2, 1)
        elif wav.shape[0] > self.cfg.audio_channels:
            wav = wav[: self.cfg.audio_channels]
        n_in = wav.shape[-1]
        if sample_rate != self.cfg.sample_rate:
            logger.info("Resampling input %s Hz -> %s Hz for DeFormer.", sample_rate, self.cfg.sample_rate)
            wav = torchaudio.functional.resample(wav, sample_rate, self.cfg.sample_rate)
        wav = wav.cpu()
        names = list(stems)
        for name in names:
            if name not in self.cfg.sources:
                raise ValueError(f"Unknown stem requested: {name}")
        if not names:
            raise ValueError("No stems requested")
        slot_indices = [self.cfg.sources.index(name) for name in names]
        all_slots = list(range(len(self.cfg.sources)))

        seg = self.cfg.segment_samples
        n = wav.shape[-1]
        wav_padded = torch.nn.functional.pad(wav, (0, max(0, seg - n)))
        starts = self._window_starts(wav_padded.shape[-1])
        total = len(starts)
        weight = torch.hann_window(seg, periodic=True).clamp_min(1e-2)
        acc = torch.zeros(len(names), wav_padded.shape[0], wav_padded.shape[-1])
        norm = torch.zeros(wav_padded.shape[-1])
        device = next(self.model.parameters()).device

        logger.info(
            "Overlap-add separation: %.2fs audio, %d windows of %.1fs, overlap %.2f, batch %d, %d/%d stems, device %s",
            n / self.cfg.sample_rate,
            total,
            seg / self.cfg.sample_rate,
            self.overlap,
            self.batch_size,
            len(names),
            len(all_slots),
            device,
        )
        for i in range(0, total, self.batch_size):
            if cancel_event is not None and cancel_event.is_set():
                raise SeparationCancelled()
            batch = starts[i : i + self.batch_size]
            chunks = torch.stack([wav_padded[:, s : s + seg] for s in batch]).to(device)
            use_chunked = 0 < self.slot_chunk < len(all_slots) and hasattr(self.model, "_encode") and hasattr(self.model, "_decode")
            if use_chunked:
                requested = None if slot_indices == all_slots else slot_indices
                out = low_memory_forward(self.model, chunks, self.slot_chunk, slot_indices=requested).float().cpu()
            else:
                with _fast_attention_context(self.model):
                    out = self.model(chunks).float().cpu()
                out = out[:, slot_indices]
            for s, stem_tensor in zip(batch, out):
                acc[..., s : s + seg] += stem_tensor * weight
                norm[s : s + seg] += weight
            if on_windows is not None:
                on_windows(min(total, i + len(batch)), total)

        mixed = (acc / norm.clamp_min(1e-8))[..., :n]
        result: dict[str, np.ndarray] = {}
        for index, name in enumerate(names):
            signal = mixed[index]
            if sample_rate != self.cfg.sample_rate:
                signal = torchaudio.functional.resample(signal, self.cfg.sample_rate, sample_rate)
            signal = signal[..., :n_in].contiguous().cpu().numpy().astype(np.float32, copy=False)
            result[name] = signal
        return result, total


class DeFormerRunner:
    """Owns the loaded checkpoint(s) and runs separations one at a time."""

    def __init__(self, checkpoints_dir: Path, device: Optional[str] = None) -> None:
        self.checkpoints_dir = Path(checkpoints_dir)
        self._lock = threading.Lock()
        self._separator = None
        self._loaded_key: Optional[tuple[str, str]] = None
        self._requested_device = device
        self.torch_version = torch.__version__
        self.cuda_available = bool(torch.cuda.is_available())
        self.cuda_version = getattr(torch.version, "cuda", None)
        requested = (device or ("cuda" if self.cuda_available else "cpu")).lower()
        if requested.startswith("cuda") and not self.cuda_available:
            logger.warning("CUDA was requested but is not available; falling back to CPU.")
            requested = "cpu"
        self.device = requested
        self.gpu_name: Optional[str] = None
        self.vram_gb: Optional[float] = None
        if self.cuda_available and self.device.startswith("cuda"):
            self.gpu_name = torch.cuda.get_device_name(0)
            try:
                self.vram_gb = torch.cuda.get_device_properties(0).total_memory / (1024 ** 3)
            except Exception as error:  # pragma: no cover - only on unusual CUDA setups
                logger.warning("Could not read CUDA device memory: %s", error)
            logger.info(
                "CUDA ready: %s (%s, %.1f GB VRAM), torch %s, cuda %s",
                self.gpu_name,
                self.device,
                self.vram_gb or 0.0,
                self.torch_version,
                self.cuda_version,
            )
        else:
            logger.info("Running on CPU with torch %s. Separation will be slower.", self.torch_version)

    def _choose_slot_chunk(self, model_id: str) -> int:
        """How many of the twelve slots to decode per pass (lower = less VRAM, more sequential compute)."""
        raw = os.environ.get("DEFORMER_SLOT_CHUNK", "").strip().lower()
        if raw in ("full", "off"):
            return 0
        if raw.isdigit():
            return int(raw)
        if not self.device.startswith("cuda"):
            # Even on CPU, chunking keeps peak RAM reasonable on ordinary machines.
            return 2
        vram = self.vram_gb or 0.0
        # Decoder activations scale with the slot batch: full decode is only comfortable on very large cards.
        if vram >= 38:
            return 0
        if vram >= 22:
            return 4
        if vram >= 15:
            return 3
        return 2

    def model_label(self, model_id: str) -> str:
        return MODEL_LABELS.get(model_id, model_id)

    def checkpoint_path(self, model_id: str) -> Path:
        return self.checkpoints_dir / MODEL_FILES[model_id]

    def models_info(self) -> list[dict]:
        items: list[dict] = []
        for model_id, filename in MODEL_FILES.items():
            path = self.checkpoints_dir / filename
            available = path.is_file()
            items.append(
                {
                    "id": model_id,
                    "file": filename,
                    "label": self.model_label(model_id),
                    "available": available,
                    "size_bytes": path.stat().st_size if available else None,
                }
            )
        return items

    def _load_separator(self, model_id: str, overlap: float, batch_size: int) -> ProgressSeparator:
        key = (model_id, self.device)
        if self._separator is not None and self._loaded_key == key:
            self._separator.overlap = overlap
            self._separator.batch_size = batch_size
            self._separator.slot_chunk = self._choose_slot_chunk(model_id)
            return self._separator

        checkpoint = self.checkpoint_path(model_id)
        if not checkpoint.is_file():
            raise EngineSetupError(
                f"The checkpoint {checkpoint.name} is not in {self.checkpoints_dir}. "
                f"Run scripts/setup-engine.ps1 -Model {checkpoint.name} or place the file there from huggingface.co/facebook/DeFormer."
            )
        if model_id not in MODEL_FILES:
            raise EngineSetupError(f"Unknown model '{model_id}'.")

        import gc

        from deformer import Separator, load_model

        # Free the previous checkpoint before loading a new one, so 12 GB cards stay comfortable.
        if self._separator is not None:
            logger.info("Switching checkpoint; unloading %s from %s.", self._loaded_key, self.device)
            self._separator = None
            self._loaded_key = None
            gc.collect()
            if self.cuda_available:
                torch.cuda.empty_cache()

        started = time.perf_counter()
        logger.info("Loading %s on %s from %s", model_id, self.device, checkpoint)
        model = load_model(str(checkpoint), device=self.device)
        separator = Separator(model, overlap=overlap, batch_size=batch_size)
        self._separator = ProgressSeparator(separator)
        self._separator.slot_chunk = self._choose_slot_chunk(model_id)
        self._loaded_key = key
        elapsed = time.perf_counter() - started
        chunk = self._separator.slot_chunk
        decode_mode = (
            "reference full forward"
            if chunk == 0
            else f"chunked low-memory forward ({chunk} slot(s) per decode pass)"
        )
        attention_mode = "fused norm+RoPE attention" if _fast_attention_enabled() else "reference attention"
        logger.info("Loaded %s in %.2fs (device %s, %s, %s).", model_id, elapsed, self.device, decode_mode, attention_mode)
        return self._separator

    def separate_file(
        self,
        wav_path: Path,
        stems_dir: Path,
        model_id: str,
        overlap: float,
        batch_size: int,
        selected_stems: Sequence[str],
        on_stage: Optional[Callable[[str, float], None]] = None,
        on_windows: Optional[Callable[[int, int], None]] = None,
        cancel_event: Optional[threading.Event] = None,
    ) -> StemResult:
        """Load the model, separate a 44.1 kHz stereo WAV, and write PCM24 stem WAVs."""
        if model_id not in MODEL_FILES:
            raise EngineSetupError(f"Unknown model '{model_id}'.")
        stems = [s for s in STEM_ORDER if s in set(selected_stems)] if selected_stems else list(STEM_ORDER)
        if not stems:
            raise EngineSetupError("No valid stems were selected.")

        # soundfile reads WAV/FLAC/OGG; the server converts everything else with ffmpeg.
        data, sample_rate = sf.read(str(wav_path), dtype="float32", always_2d=True)
        wav = torch.from_numpy(np.ascontiguousarray(data.T))
        duration = float(wav.shape[-1]) / float(sample_rate)
        logger.info("Input ready: %s, %.2fs at %s Hz, %d channel(s)", wav_path.name, duration, sample_rate, wav.shape[0])

        with self._lock:
            if on_stage:
                on_stage("loading_model", 4.0)
            separator = self._load_separator(model_id, overlap, batch_size)
            if cancel_event is not None and cancel_event.is_set():
                raise SeparationCancelled()
            if on_stage:
                on_stage("separating", 6.0)

            def report(done: int, total: int) -> None:
                if on_windows:
                    on_windows(done, total)

            started = time.perf_counter()
            separated, windows_total = separator.separate(
                wav,
                sample_rate,
                stems,
                on_windows=report,
                cancel_event=cancel_event,
            )
            elapsed = time.perf_counter() - started
            logger.info(
                "Separation finished in %.1fs (%.2fx realtime) for %d stems, %d windows.",
                elapsed,
                duration / elapsed if elapsed > 0 else 0.0,
                len(stems),
                windows_total,
            )

            if on_stage:
                on_stage("finalizing", 93.0)
            stems_dir.mkdir(parents=True, exist_ok=True)
            for index, name in enumerate(stems):
                if cancel_event is not None and cancel_event.is_set():
                    raise SeparationCancelled()
                signal = separated[name]  # [C, N]
                path = stems_dir / f"{name}.wav"
                # Write 24-bit PCM: mathematically lossless for playback practicalities and ~40% smaller than float32.
                sf.write(str(path), signal.T, sample_rate, subtype="PCM_24")
                logger.info("Wrote stem %s (%d frames, %.1f MB)", path.name, signal.shape[-1], path.stat().st_size / 1e6)
                if on_stage:
                    on_stage("finalizing", 93.0 + 7.0 * (index + 1) / len(stems))
            return StemResult(stems=separated, sample_rate=int(sample_rate), duration=duration, windows_total=windows_total)
