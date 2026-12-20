"""Benchmark DeFormer forward passes and verify the chunked-slot decoder on your GPU.

Usage (from the engine virtualenv):
    engine/.venv/Scripts/python.exe scripts/benchmark_engine.py --model deformer_s --chunk 2
    engine/.venv/Scripts/python.exe scripts/benchmark_engine.py --model deformer_s --chunk 0 --compare

--chunk 0 is the reference full-slot decode from DeFormer (needs a very large GPU; the
reference forward OOMs on 12 GB cards). --compare checks that the chunked output matches
the reference (max/mean absolute difference and relative L2). The first call includes
one-time torch.compile warm-up of the fused norm+RoPE when Triton is available; set
DEFORMER_COMPILE_NORM=0 or DEFORMER_FAST_ATTENTION=0 to measure those ablations.
"""
from __future__ import annotations

import argparse
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "engine"))

import torch  # noqa: E402

from runner import MODEL_FILES, low_memory_forward  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", default="deformer_s", choices=sorted(MODEL_FILES))
    parser.add_argument("--chunk", type=int, default=2, help="slots per decode pass; 0 = reference full decode")
    parser.add_argument("--attn-chunk", type=int, default=16, help="frequency/time rows per axial attention chunk")
    parser.add_argument("--mlp-chunk", type=int, default=24, help="frequency slices per expand/MLP/contract chunk")
    parser.add_argument("--fusion-chunk", type=int, default=64, help="frequency rows per decoder fusion chunk")
    parser.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu")
    parser.add_argument("--compare", action="store_true", help="also run the reference forward and compare outputs")
    parser.add_argument("--seed", type=int, default=7)
    args = parser.parse_args()

    from deformer import load_model

    ckpt = ROOT / "engine" / ".data" / "checkpoints" / MODEL_FILES[args.model]
    if not ckpt.is_file():
        print(f"Checkpoint not found: {ckpt}")
        return 1
    print(f"Loading {args.model} from {ckpt.name} on {args.device} …")
    model = load_model(str(ckpt), device=args.device)
    seg = model.cfg.segment_samples
    torch.manual_seed(args.seed)
    mix = torch.randn(1, 2, seg, device=args.device) * 0.1

    if torch.cuda.is_available() and args.device.startswith("cuda"):
        torch.cuda.reset_peak_memory_stats()
    started = time.perf_counter()
    with torch.no_grad():
        out = (
            low_memory_forward(model, mix, args.chunk, args.attn_chunk, args.mlp_chunk, args.fusion_chunk)
            if args.chunk > 0
            else model(mix)
        )
    if args.device.startswith("cuda"):
        torch.cuda.synchronize()
    elapsed = time.perf_counter() - started
    peak_alloc = torch.cuda.max_memory_allocated() / 1024**3 if torch.cuda.is_available() and args.device.startswith("cuda") else 0.0
    peak_reserved = torch.cuda.max_memory_reserved() / 1024**3 if torch.cuda.is_available() and args.device.startswith("cuda") else 0.0
    print(f"chunk={args.chunk} attn={args.attn_chunk} mlp={args.mlp_chunk} forward time: {elapsed:.2f}s | peak allocated {peak_alloc:.2f} GB | peak reserved {peak_reserved:.2f} GB | output {tuple(out.shape)} finite={torch.isfinite(out).all().item()}")

    if args.compare and args.chunk > 0:
        if args.device.startswith("cuda"):
            torch.cuda.empty_cache()
        with torch.no_grad():
            reference = model(mix)
        diff = (out - reference).abs()
        denom = reference.float().norm().item() + 1e-12
        rel = (out.float() - reference.float()).norm().item() / denom
        print(f"compare vs reference: max abs diff {diff.max().item():.3e} | mean abs diff {diff.mean().item():.3e} | relative L2 {rel:.3e}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
