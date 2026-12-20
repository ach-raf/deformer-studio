"""Fused QK-RMSNorm + FIS-RoPE attention for faster DeFormer inference.

Adapted from DeFormer PR #5 ("Add fast attention for inference" by 0xDELUXA,
https://github.com/facebookresearch/DeFormer/pull/5) for the local engine's chunked
runner. Upstream DeFormer code is CC-BY-NC 4.0.

Why it is faster: under bf16 autocast ``JointAttention`` promotes queries and keys to
fp32 for QK-RMSNorm and FIS-RoPE and then casts them back for the attention kernel.
On long sequences those extra fp32 tensors and copies cost more than attention
itself. Here the norm scale is folded into the rotary factors and both are applied
in the dtype of the projections (only the norms and factors are computed in fp32),
so the outputs differ from the reference only by rounding.
"""
from __future__ import annotations

import contextlib
import functools
import logging
import os
import typing as tp

import torch
import torch.nn.functional as F

from deformer.model.layers import JointAttention, RMSNorm

logger = logging.getLogger("deformer.engine.fast_attention")

_COMPILED_NORM_ROTATE = None
_COMPILE_CHECKED = False


def _swap_pairs(x: torch.Tensor) -> torch.Tensor:
    """Swap adjacent channels: (x0, x1, x2, x3, ...) -> (x1, x0, x3, x2, ...)."""
    return x.unflatten(-1, (-1, 2)).flip(-1).flatten(-2)


def _norm_rotate(x: torch.Tensor, norm: RMSNorm, cos: torch.Tensor, sin: torch.Tensor) -> torch.Tensor:
    """``RotaryEmbedding.rotate(norm(x), cos, sin)`` for x [B, H, L, head_dim], in the dtype of x."""
    mean_square = torch.linalg.vector_norm(x, dim=-1, keepdim=True, dtype=torch.float32).square() / x.shape[-1]
    sign = torch.ones_like(norm.scale)
    sign[0::2] = -1
    direct = (norm.scale * cos).to(x.dtype)
    crossed = (_swap_pairs(norm.scale) * sign * sin).to(x.dtype)
    x = x * torch.rsqrt(mean_square + norm.eps).to(x.dtype)
    return (x * direct).addcmul_(_swap_pairs(x), crossed)


def _compile_enabled() -> bool:
    raw = os.environ.get("DEFORMER_COMPILE_NORM", "auto").strip().lower()
    return raw not in ("0", "off", "false", "no")


def _norm_rotate_dispatch(x: torch.Tensor, norm: RMSNorm, cos: torch.Tensor, sin: torch.Tensor) -> torch.Tensor:
    """Use a torch.compile'd norm+RoPE on CUDA when Triton is installed; otherwise eager."""
    global _COMPILED_NORM_ROTATE, _COMPILE_CHECKED
    if _COMPILED_NORM_ROTATE is None and not _COMPILE_CHECKED:
        _COMPILE_CHECKED = True
        if x.is_cuda and _compile_enabled():
            try:
                import triton  # noqa: F401

                vram_gb = torch.cuda.get_device_properties(x.device).total_memory / (1024 ** 3)
                if vram_gb < 10.0:
                    # Inductor's workspace and kernel buffers add ~2 GB; keep low-VRAM cards on the eager fused path.
                    logger.info(
                        "torch.compile norm+RoPE skipped on a %.1f GB GPU (needs about 10 GB for headroom); using eager fused attention.",
                        vram_gb,
                    )
                else:
                    # Every attention block shares the same code object with several (batch, length) shapes.
                    torch._dynamo.config.cache_size_limit = max(torch._dynamo.config.cache_size_limit, 64)
                    if hasattr(torch._dynamo.config, "recompile_limit"):
                        torch._dynamo.config.recompile_limit = max(torch._dynamo.config.recompile_limit, 64)
                    _COMPILED_NORM_ROTATE = torch.compile(_norm_rotate)
                    logger.info("Compiling fused attention norm+RoPE with torch.compile (Triton %s).", triton.__version__)
            except Exception as error:  # Triton missing or torch.compile unavailable: keep the eager fused kernel.
                logger.warning("torch.compile norm+RoPE unavailable (%s); using eager fused attention.", error)
                _COMPILED_NORM_ROTATE = None
        else:
            logger.info("torch.compile norm+RoPE disabled or not on CUDA; using eager fused attention.")
    if _COMPILED_NORM_ROTATE is not None:
        try:
            return _COMPILED_NORM_ROTATE(x, norm, cos, sin)
        except Exception as error:  # e.g. Triton compiler failure on this driver: fall back, never fail the job.
            logger.warning("Compiled norm+RoPE failed at runtime (%s); falling back to eager fused attention.", error)
            _COMPILED_NORM_ROTATE = None
    return _norm_rotate(x, norm, cos, sin)


def _forward(self: JointAttention, x: torch.Tensor, ids: torch.Tensor) -> torch.Tensor:
    """``JointAttention.forward`` with the fused norm and rotation."""
    B, L, C = x.shape
    q, k, v = self.qkv(x).view(B, L, 3, self.num_heads, self.head_dim).permute(2, 0, 3, 1, 4)
    cos, sin = self.rope(ids)
    q = _norm_rotate_dispatch(q, self.q_norm, cos, sin)
    k = _norm_rotate_dispatch(k, self.k_norm, cos, sin)
    o = F.scaled_dot_product_attention(q, k, v)
    return self.out(o.transpose(1, 2).reshape(B, L, C))


@contextlib.contextmanager
def fast_attention(model) -> tp.Iterator[object]:
    """Use the fused attention of every ``JointAttention`` inside the context; restored on exit."""
    layers = [m for m in model.modules() if isinstance(m, JointAttention)]
    try:
        for layer in layers:
            layer.forward = functools.partial(_forward, layer)
        yield model
    finally:
        for layer in layers:
            vars(layer).pop("forward", None)
