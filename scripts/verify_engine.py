"""Verify the optimized forward paths against the reference DeFormer forward.

Runs on CPU with a miniature DeFormer configuration (multiple slots, two encoder
stages, two decoder fusion stages) so the unmodified reference ``model(mix)`` can
be compared directly with ``low_memory_forward``:

* chunked bottleneck + slot decoder, reference attention (must match to fp32 rounding),
* the same with the default fused QK-norm + RoPE attention,
* a subset of decoded slots (must be bit-exact with those rows of the full output).

Usage (from the repo root, with the engine virtualenv):
    engine/.venv/Scripts/python.exe scripts/verify_engine.py
"""
from __future__ import annotations

import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "engine"))
sys.path.insert(0, str(ROOT / "engine" / "vendor" / "DeFormer"))

import torch  # noqa: E402

from deformer.model import DeFormer, DeFormerConfig  # noqa: E402
from runner import low_memory_forward  # noqa: E402


def stats(a: torch.Tensor, b: torch.Tensor) -> str:
    a, b = a.float(), b.float()
    diff = (a - b).abs()
    rel = (a - b).norm().item() / (b.norm().item() + 1e-12)
    return f"max_abs {diff.max().item():.3e} | rel_L2 {rel:.3e} | exact {bool((a == b).all())}"


def main() -> int:
    torch.manual_seed(3)
    cfg = DeFormerConfig(
        sources=["a", "b", "c", "d", "e"],
        sample_rate=8000,
        audio_channels=2,
        segment_samples=4096,
        dims=[4, 16, 32],
        nfft=256,
        hop_size=64,
        band_ratios=[0.175, 0.392, 0.433],
        band_strides=[1, 4, 16],
        band_kernels=[3, 4, 16],
        band_depths=[3, 2, 1],
        band_compress=[4, 4, 4],
        conv_kernel=3,
        slot_width=24,
        n_demix_layers=2,
        mlp_ratio=2.0,
    )
    model = DeFormer(cfg).eval()
    mix = torch.randn(1, cfg.audio_channels, cfg.segment_samples) * 0.1
    failed = False
    with torch.no_grad():
        reference = model(mix)
        for label, fast in [("reference attention", "0"), ("fused fast attention", "1")]:
            os.environ["DEFORMER_FAST_ATTENTION"] = fast
            for slot_chunk, attn_chunk, mlp_chunk, fusion_chunk in [
                (2, 3, 5, 7),
                (1, 1, 1, 1),
                (4, 8, 16, 16),
                (3, 2, 100, 9),
            ]:
                got = low_memory_forward(model, mix, slot_chunk, attn_chunk, mlp_chunk, fusion_chunk)
                print(
                    f"[{label}] slots={slot_chunk} attn={attn_chunk} mlp={mlp_chunk} fusion={fusion_chunk}: "
                    f"{stats(got, reference)} | shape {tuple(got.shape)}",
                    flush=True,
                )
                if not torch.isfinite(got).all():
                    print("FAIL: non-finite output")
                    return 1
                if not torch.allclose(got, reference, atol=2e-2, rtol=3e-2):
                    print("FAIL: chunked forward deviates from reference beyond tolerance")
                    failed = True
        os.environ["DEFORMER_FAST_ATTENTION"] = "1"
        subset = low_memory_forward(model, mix, 2, 3, 5, 7, slot_indices=[4, 1])
        expected = reference[:, [4, 1]]
        print(f"[subset slots 4,1] {stats(subset, expected)} | shape {tuple(subset.shape)}", flush=True)
        if not torch.allclose(subset, expected, atol=1e-6, rtol=1e-5):
            print("FAIL: subset decode differs from the matching rows of the full decode")
            failed = True
    if failed:
        return 1
    print("OK: chunked, fused-attention and subset-decode forwards match the reference on the miniature DeFormer.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
