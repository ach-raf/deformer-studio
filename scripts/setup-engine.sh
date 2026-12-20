#!/usr/bin/env bash
# DeFormer Studio engine setup for Linux / macOS.
# Usage: bash scripts/setup-engine.sh [model-file] [--cpu]
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENGINE="$ROOT/engine"
VENV="$ENGINE/.venv"
MODEL="${1:-deformer_s.pt}"
CPU="${2:-}"

cd "$ENGINE"
if ! command -v uv >/dev/null 2>&1; then
  echo "uv is required. Install it from https://docs.astral.sh/uv/ and re-run." >&2
  exit 1
fi

echo "==> Creating Python 3.12 virtualenv"
uv venv "$VENV" --python 3.12
PY="$VENV/bin/python"

echo "==> Installing PyTorch and torchaudio"
if [ "$CPU" = "--cpu" ] || [ "${DEFORMER_CPU:-}" = "1" ]; then
  uv pip install --python "$PY" "torch==2.11.0" "torchaudio==2.11.0" --index-url "https://download.pytorch.org/whl/cpu"
else
  uv pip install --python "$PY" "torch==2.11.0" "torchaudio==2.11.0"
fi

echo "==> Installing engine web stack"
uv pip install --python "$PY" "fastapi>=0.115" "uvicorn>=0.30" "python-multipart>=0.0.9" "soundfile>=0.12" "numpy>=1.24" "imageio-ffmpeg>=0.5"

echo "==> Installing vendored DeFormer"
uv pip install --python "$PY" --no-deps -e "$ENGINE/vendor/DeFormer"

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
"$PY" -c "import torch, fastapi, soundfile, imageio_ffmpeg; print('torch', torch.__version__, '| cuda:', torch.cuda.is_available())"
echo "Engine ready. Start with: pnpm engine"
