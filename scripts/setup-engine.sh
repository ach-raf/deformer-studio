#!/usr/bin/env bash
# DeFormer Studio engine setup for Linux x86-64.
# Usage: bash scripts/setup-engine.sh [model-file]
#
# Inference runs in the bundled Rust + CUDA binary (engine/bin/deformer, fetched from the
# pinned mryolkis/deformer release). Python is only the localhost job API wrapper.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENGINE="$ROOT/engine"
VENV="$ENGINE/.venv"
MODEL="${1:-deformer_s.pt}"

echo "==> Fetching the pinned DeFormer Rust engine binary"
node "$ROOT/scripts/fetch-engine.mjs"
if [ ! -x "$ENGINE/bin/deformer" ]; then
  echo "The Rust engine binary was not found at engine/bin/deformer." >&2
  exit 1
fi

if ! command -v nvidia-smi >/dev/null 2>&1; then
  echo "WARNING: nvidia-smi was not found. The Rust CUDA engine needs an NVIDIA RTX 20-series or newer GPU." >&2
fi

if ! command -v uv >/dev/null 2>&1; then
  echo "uv is required. Install it from https://docs.astral.sh/uv/ and re-run." >&2
  exit 1
fi

cd "$ENGINE"
# Remove an old PyTorch virtualenv (0.1/0.2) and obsolete vendored Python package.
if [ -d "$VENV/lib" ] && compgen -G "$VENV/lib/python*/site-packages/torch" >/dev/null; then
  echo "==> Removing old Python/PyTorch engine environment"
  rm -rf "$VENV"
fi
rm -rf "$ENGINE/vendor" "$ENGINE/fast_attention.py"

echo "==> Creating Python 3.12 virtualenv (small wrapper env, no PyTorch)"
uv venv "$VENV" --python 3.12
PY="$VENV/bin/python"

echo "==> Installing the engine wrapper dependencies"
uv pip install --python "$PY" -r "$ENGINE/requirements.txt"

mkdir -p "$ENGINE/.data/checkpoints"
echo "==> Fetching and verifying $MODEL"
"$PY" - "$ENGINE/checkpoints.json" "$MODEL" "$ENGINE/.data/checkpoints" <<'PY'
import hashlib
import json
import sys
import urllib.request
from pathlib import Path

manifest_path, model, target_dir = sys.argv[1:4]
meta = json.loads(Path(manifest_path).read_text(encoding="utf-8"))[model]
target = Path(target_dir) / model
partial = target.with_suffix(target.suffix + ".part")


def digest(path: Path) -> str:
    sha = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            sha.update(chunk)
    return sha.hexdigest()


if target.exists() and digest(target) != meta["sha256"]:
    print(f"Existing {model} failed checksum verification; downloading it again.")
    target.unlink()
if not target.exists():
    print(f"Downloading {model} ({meta['size_mb']} MB) from Hugging Face")
    with urllib.request.urlopen(meta["url"]) as response, partial.open("wb") as handle:
        while chunk := response.read(1024 * 1024):
            handle.write(chunk)
    actual = digest(partial)
    if actual != meta["sha256"]:
        partial.unlink(missing_ok=True)
        raise SystemExit(f"Checksum mismatch for {model} (got {actual})")
    partial.replace(target)
print(f"Checksum verified for {model}")
PY

echo "==> Smoke test"
"$ENGINE/bin/deformer" --version
"$PY" -c "import fastapi, soundfile, imageio_ffmpeg; print('engine wrapper ready (no PyTorch needed)')"
echo "Engine ready. Start with: pnpm engine"
echo "The first separation downloads ~1.3 GB of NVIDIA CUDA runtime libraries once into ~/.cache/DeFormer."
