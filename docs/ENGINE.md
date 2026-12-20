# Local engine guide

The engine is a small FastAPI process that wraps Meta's DeFormer checkpoints and listens only on `127.0.0.1` (default port `8765`). The web UI and the Tauri shell both talk to it over HTTP.

## Files

```
engine/
├─ server.py              FastAPI app: jobs, health, checkpoint downloads, CORS, ffmpeg decode, persistence
├─ runner.py              DeFormer loading + progress-aware overlap-add separation
├─ requirements.txt       Engine web-stack dependencies (torch installed separately)
├─ checkpoints.json       Checkpoint URLs, SHA-256 hashes and sizes
├─ vendor/DeFormer/       Official DeFormer package source (CC-BY-NC 4.0)
├─ .venv/                 Python 3.12 virtualenv (created by setup, gitignored)
└─ .data/                 Checkpoints, jobs, logs (gitignored)
   ├─ checkpoints/        deformer_*.pt
   ├─ jobs/<job-id>/      job.json + stems/*.wav (inputs are deleted after each job)
   ├─ engine.log          Uvicorn/engine log (desktop-launched engine)
   ├─ setup.log           First-run setup log (desktop-launched setup)
   ├─ setup-console.log   Raw stdout/stderr of the PowerShell setup process
   ├─ setup-status.json   First-run setup progress polled by the desktop app
   └─ setup-complete      Written only after setup and the smoke test succeed
```

In an installed Windows build, this writable copy lives at
`%LOCALAPPDATA%\studio.deformer.desktop\engine` and is refreshed from the bundled
`resources\engine` on each app update. The Python environment and checkpoints stay in place across updates.

## Setup

### Installed Windows app (automatic)

The installer bundles a pinned `uv.exe` and `scripts/bootstrap-engine.ps1`. Click **Start engine** in the desktop app; on first run it:

1. Creates `engine/.venv` with a uv-managed Python 3.12.
2. Detects `nvidia-smi`: installs `torch==2.11.0+cu128` + `torchaudio==2.11.0+cu128` and optional `triton-windows==3.9.0.post30` when an NVIDIA GPU is present, otherwise the CPU wheels (`torch==2.11.0`, `torchaudio==2.11.0`).
3. Installs FastAPI/Uvicorn/SoundFile/NumPy plus `imageio-ffmpeg` (used when `ffmpeg` is not on PATH).
4. Installs the bundled `vendor/DeFormer` package without dependencies.
5. Downloads `deformer_s.pt` from Hugging Face into `.data/checkpoints` and verifies its SHA-256 from `checkpoints.json`.
6. Runs a smoke import and starts the engine.

More checkpoints (`DeFormer-M`, `DeFormer paper`, `DeFormer paper + adv`) can be downloaded later from the app itself: press **Download** on the missing checkpoint in the **Engine** face, or select it in the **Load** checkpoint module where the main key turns into **Download**. Progress, cancellation and checksum verification are handled by the engine's `/api/models/*` endpoints.

Progress is written to `setup-status.json`; the UI polls the `engine_setup_status` command. Auto-start on launch never initiates this download — only a click on **Start engine** does. If setup is interrupted or fails after the virtualenv was created, clicking **Start engine** again resumes it; the virtualenv is not treated as ready until `setup-complete` exists. Set `DEFORMER_UV` to override the bundled installer, or `DEFORMER_PYTHON` / `DEFORMER_ENGINE_DIR` to use an existing prepared environment.

### Development checkout

```powershell
# Windows, NVIDIA GPU (CUDA 12.8 wheels, torch/torchaudio 2.11.0, default deformer_s.pt)
pwsh -File scripts/setup-engine.ps1

# Windows, CPU only
pwsh -File scripts/setup-engine.ps1 -Cpu

# More checkpoints later: press Download on the checkpoint in the app (Engine v0.2.0+),
# or fetch one from the terminal:
pwsh -File scripts/setup-engine.ps1 -Model deformer_m.pt -SkipVenv
```

```bash
# Linux / macOS (PyTorch wheel selected by uv; pass --cpu for CPU-only)
bash scripts/setup-engine.sh              # default deformer_s.pt
bash scripts/setup-engine.sh deformer_m.pt
```

The setup script:

1. Creates `engine/.venv` with Python 3.12 (uv if available, otherwise `python -m venv`).
2. Installs `torch` + `torchaudio` from PyTorch's index, then FastAPI/Uvicorn/SoundFile/NumPy/imageio-ffmpeg.
3. Installs `engine/vendor/DeFormer` editable without dependencies.
4. Downloads the chosen checkpoint into `engine/.data/checkpoints/` and verifies its SHA-256 from `engine/checkpoints.json`.
5. Runs a smoke import and prints whether CUDA is available.

Python 3.12 is recommended. DeFormer's own environment uses PyTorch 2.15 + CUDA 13.2 on an H100 for its paper evaluation; this app pins torch/torchaudio 2.11.0 so CUDA 12.8 and CPU wheels are available for a broad range of local machines. Any torch >= 2.6 should work.

## Run

```powershell
pwsh -File scripts/start-engine.ps1            # Windows
# or cross-platform
pnpm engine
# or directly
cd engine
.venv\Scripts\python.exe -m uvicorn server:app --host 127.0.0.1 --port 8765
```

Useful environment variables:

| Variable | Default | Notes |
|---|---|---|
| `DEFORMER_PORT` | `8765` | Change both the engine port and the URL in the UI if you move it |
| `DEFORMER_DEVICE` | auto | `cpu`, `cuda`, `cuda:0` |
| `DEFORMER_DATA_DIR` | `engine/.data` | Jobs + default checkpoints dir |
| `DEFORMER_CHECKPOINT_DIR` | `<data>/checkpoints` | Checkpoint directory |
| `DEFORMER_CHECKPOINT_MANIFEST` | `engine/checkpoints.json` | Manifest of checkpoint URLs, SHA-256 checksums and sizes used by in-app downloads |
| `DEFORMER_ALLOWED_ORIGINS` | local dev + Tauri origins | Comma-separated exact origins; no wildcard by default |
| `DEFORMER_MAX_UPLOAD_MB` | `1024` | Upload limit |
| `DEFORMER_FFMPEG` | `ffmpeg` | Path to the ffmpeg binary |
| `DEFORMER_LOG_LEVEL` | `INFO` | Python logging level |
| `DEFORMER_SLOT_CHUNK` | auto by VRAM | Slots decoded per pass (`2` under 15 GB VRAM, `3` 15–22 GB, `4` 22–38 GB, `0`/`full` = reference forward on 38 GB+). Low-memory mode is used when `0 < chunk < 12` |
| `DEFORMER_ATTN_CHUNK` | `16` | Frequency rows (time attention) / time frames (frequency attention) per axial-attention chunk |
| `DEFORMER_MLP_CHUNK` | `24` | Frequency slices per bottleneck expand/MLP/contract chunk |
| `DEFORMER_FUSION_CHUNK` | `64` | Frequency rows per decoder fusion chunk |
| `DEFORMER_FAST_ATTENTION` | `1` | `1`/`on` applies QK-RMSNorm and FIS-RoPE fused in the projection dtype (one bf16 pass instead of fp32 promotion); `0` restores the reference attention exactly |
| `DEFORMER_COMPILE_NORM` | `auto` | `auto`/`1` runs the fused norm+RoPE through `torch.compile` (Inductor/Triton) on CUDA when `triton` is importable and the GPU has ≥10 GB VRAM; adds ~2 GB workspace memory, about 15% faster per window; `0`/`off` disables. Falls back to eager fused attention if compilation fails |

Default CORS origins: `http://localhost:1420`, `http://127.0.0.1:1420`, `http://localhost:5173`, `http://127.0.0.1:5173`, `http://localhost:4173`, `http://127.0.0.1:4173`, `tauri://localhost`, `http://tauri.localhost`, `https://tauri.localhost`.

## API

### `GET /api/health`

```json
{
  "status": "ok",
  "version": "0.2.0",
  "device": "cuda",
  "gpu": "NVIDIA GeForce RTX 3060",
  "vram_gb": 12.0,
  "torch": "2.11.0+cu128",
  "cuda": "12.8",
  "ffmpeg": true,
  "stems": ["drums", "bass", "vocals", "piano", "ac_guitar", "e_guitar", "wind", "pitched_perc", "keys", "sitar", "sfx", "strings"],
  "active_job_id": null,
  "setup": { "checkpoints_dir": "...", "data_dir": "...", "install": "...", "start": "..." },
  "models": [
    { "id": "deformer_s", "file": "deformer_s.pt", "label": "DeFormer-S", "available": true, "size_bytes": 184163829 },
    { "id": "deformer_m", "file": "deformer_m.pt", "label": "DeFormer-M", "available": false, "size_bytes": 610106807 }
  ]
}
```

### `GET /api/models/downloads`

Returns the download state of every checkpoint in `MODEL_FILES`, whether or not a download was ever started:

```json
{
  "downloads": [
    { "id": "deformer_m", "file": "deformer_m.pt", "label": "DeFormer-M", "status": "downloading", "progress": 42.5,
      "downloaded_bytes": 247463936, "total_bytes": 582000000, "error": null, "started_at": 1797807249.9, "finished_at": null },
    { "id": "deformer_s", "file": "deformer_s.pt", "label": "DeFormer-S", "status": "installed", "progress": 100.0,
      "downloaded_bytes": 184163829, "total_bytes": 176000000, "error": null, "started_at": null, "finished_at": null }
  ]
}
```

Statuses: `idle`, `queued`, `downloading`, `verifying`, `installed`, `error`, `cancelled`. A checkpoint that exists in the checkpoint folder is always reported `installed`.

### `POST /api/models/{model_id}/download`

Starts a background download of that checkpoint from the URL in `checkpoints.json` (`Deformer-S` is installed by first-run setup; the other three are fetched on demand). Returns `202` with the download state, `200` when it is already installed (no-op), or `404` for an unknown model. Calling it again while a download is running returns the current state. The file streams to `<file>.part` in the checkpoint folder, is verified against the manifest SHA-256, and only then atomically renamed to `<file>.pt` — a partial or corrupt file is never visible to the runner. Failed checksum verification discards the partial file and reports `status: "error"`. Stale `.part` files are removed when the engine starts.

### `POST /api/models/{model_id}/download/cancel`

Signals the download's cancel event; the worker removes the `.part` file and reports `status: "cancelled"`. Returns `{"download": {...}}`.

### `POST /api/jobs`

`multipart/form-data`:

| Field | Type | Notes |
|---|---|---|
| `file` | file | WAV, FLAC, OGG (direct), or MP3/M4A/AAC/OPUS/AIFF/WMA/MP4/MOV/MKV/WEBM via ffmpeg |
| `model` | string | `deformer_m`, `deformer_s`, `deformer_paper`, `deformer_paper_adv` (default `deformer_s`) |
| `overlap` | float | 0–0.875, default 0.5 |
| `batch_size` | int | 1–4, default 1 |
| `stems` | JSON array | Optional subset of stem names; omitted means all twelve. Unselected slots are skipped in the decoder (the De-Mix bottleneck still computes all twelve, since slots attend to each other there) |

Returns `202 {"job_id": "..."}`. Only one job may be active at a time; a second gets `409`. Missing checkpoint → `400` with the setup command. Unsupported type → `400`. Too large → `413`.

### `GET /api/jobs/{id}` and `GET /api/jobs`

Job shape (fields become populated as the job progresses):

```json
{
  "id": "a1b2c3d4e5f6",
  "status": "separating",
  "stage": "Separating · window 4 of 9",
  "progress": 44.2,
  "filename": "song.wav",
  "title": "song",
  "model": "deformer_m",
  "model_label": "DeFormer-M",
  "overlap": 0.5,
  "batch_size": 1,
  "created_at": 1797770000.0,
  "started_at": 1797770000.4,
  "finished_at": null,
  "duration": 20.0,
  "sample_rate": 44100,
  "stems": ["drums", "..."],
  "error": null,
  "windows_total": 9,
  "windows_done": 4,
  "device": "cuda",
  "bytes": 5300000
}
```

Statuses: `queued → loading → separating → finalizing → done`, or `error` / `cancelled`. Progress mapping: prepare/load 1–6%, overlap-add windows 6–92%, stem writing 93–100%.

### `POST /api/jobs/{id}/cancel`

Sets the job's cancel event. The runner checks between batches and before writing each stem, then removes temporary inputs and sets status `cancelled`.

### `DELETE /api/jobs/{id}`

Deletes the job folder and stem files. Refused with `409` while the job is active.

### `GET /api/jobs/{id}/stems/{stem}.wav`

Returns the 24-bit PCM WAV for a finished job. Only stems listed in that job can be fetched.

## What the runner does

1. Direct WAV/FLAC/OGG inputs are read by SoundFile; everything else is converted by ffmpeg to 44.1 kHz stereo float WAV first.
2. The model is loaded lazily and cached by `(model, device)`; switching checkpoints frees the previous one and empties the CUDA cache. Unless the card has 38 GB+ VRAM (or `DEFORMER_SLOT_CHUNK=full`), the runner enables the low-memory forward:
   - **Bottleneck chunking** (`_bottleneck_in_chunks`): time attention is independent per frequency bin, frequency attention is independent per time frame, and the MLP/expand/contract are position-wise, so those batch axes are processed in chunks (16 rows for attention, 24 frequency slices for MLP/contract). The residual tensor is allocated with the same `[B, T, K, Fr, W]` physical strides as the reference so the final contraction rounds identically.
   - **Slot-chunked decoder** (`_decode_slots_in_chunks`, `_fusion_layer_in_chunks`): the shared decoder is run on 2–4 of the 12 slot latents at a time, decoder fusion layers are chunked by frequency rows, and each slot is routed through its own `PerSlotReadout.slots[k]` up-sampler. When the request lists a subset of stems, only those slots are decoded (`slot_indices`); the bottleneck still evaluates all 12 because its attention mixes slots.
   - **Fused attention norm+RoPE** (`engine/fast_attention.py`): under autocast the reference `JointAttention` promotes queries and keys to fp32 for QK-RMSNorm and FIS-RoPE and casts them back for the attention kernel. The fused path folds the norm scale into the rotary factors and applies both in the projection dtype (only reductions/factors in fp32), roughly halving attention elementwise work. Disable with `DEFORMER_FAST_ATTENTION=0` for bit-identical reference attention.
   - **Compiled norm+RoPE** (`DEFORMER_COMPILE_NORM`, default auto): the fused norm+RoPE is wrapped in `torch.compile` (Inductor/Triton) when `triton` is importable and the GPU has ≥10 GB VRAM. The first window pays a few seconds of compilation; results differ only by rounding (comparable to the fused attention itself). If Triton is missing or compilation fails at runtime, the runner logs a warning and keeps the eager fused path.
   - Measured on an RTX 3060 12 GB (4 s windows, batch 1): DeFormer-S **≈ 3.6 s/window**, ~4.1 GB peak allocated / ~5.3 GB reserved; DeFormer-M **≈ 10.3 s/window**, ~6.1 GB peak / ~7.4 GB reserved. Without the compiled norm+RoPE (no Triton or <10 GB GPU): S ≈ 4.4 s and 2.2/3.0 GB; M ≈ 12.3 s and 3.8/5.0 GB. Before attention optimization (chunked reference attention): S ≈ 6.3 s, M ≈ 16–18 s. The unmodified full reference path hit 9.5 GB allocated / 13.4 GB reserved for S and thrashed shared memory for 8+ minutes on M without completing a window. `torch.compile` of whole attention blocks was tried and was slower (8.9 s/window for S); batching 2 windows and larger chunks gave <3%, so both stay off by default.
3. Audio is separated with the same overlap-add algorithm as `deformer.inference.Separator.separate_tensor`: 4-second windows, hop = window × (1 − overlap), floored Hann weights, last window flush with the end, accumulate and divide by realized weights.
4. Output stems are written as 24-bit PCM WAV at the input's sample rate, resampled back if the input was not 44.1 kHz.
5. Temporary inputs are removed. `job.json` and the stems remain for the Library, until deleted.

## Testing the engine directly

```bash
# While the engine is running:
curl http://127.0.0.1:8765/api/health

curl -X POST http://127.0.0.1:8765/api/jobs ^
  -F "file=@song.wav" -F "model=deformer_s" -F "overlap=0.5" -F "batch_size=1"

curl http://127.0.0.1:8765/api/jobs/<job_id>
curl -o drums.wav http://127.0.0.1:8765/api/jobs/<job_id>/stems/drums.wav

# Through the UI: pnpm smoke:engine (engine must be running; uploads shots/test-mixdown.wav)
# Equivalence check (miniature model on CPU: chunked, fused-attention and subset decode vs reference)
engine/.venv/Scripts/python.exe scripts/verify_engine.py
# GPU benchmark (S is the default; add DEFORMER_FAST_ATTENTION=0 / DEFORMER_COMPILE_NORM=0 to measure ablations)
engine/.venv/Scripts/python.exe scripts/benchmark_engine.py --model deformer_s --chunk 2 --attn-chunk 16 --mlp-chunk 24 --fusion-chunk 64
```

## Troubleshooting

| Symptom | Fix |
|---|---|
| UI stays on “Demo mode · engine offline” | Is `pnpm engine` running? Check `http://127.0.0.1:8765/api/health`. In a hosted web build, check the origin is in `DEFORMER_ALLOWED_ORIGINS` and the engine URL in Models matches. In the installed desktop app, open **Engine & models** and click **Start engine**. |
| First-run setup failed | Open **Engine & models**: the error and log path are shown under the status. Read `setup.log` (and `setup-console.log` for raw process output) in `%LOCALAPPDATA%\studio.deformer.desktop\engine\.data`; the usual cause is no internet access or a proxy blocking PyTorch/Hugging Face. Click **Start engine** again to resume. |
| `checkpoint is not installed` | Select the checkpoint on the **Load** or **Engine** face and press its **Download** key (engine v0.2.0+ fetches it from Hugging Face and verifies the SHA-256). With an older engine, restart/update it; as a fallback run `pwsh -File scripts/setup-engine.ps1 -Model deformer_s.pt` or place the `.pt` file in the checkpoint folder shown under Engine. |
| CUDA out of memory | Low-memory chunking is automatic under 38 GB. Keep batch size 1, close other GPU apps, try DeFormer-S or 25% overlap, set `DEFORMER_COMPILE_NORM=0` (saves ~2 GB of workspace), or lower `DEFORMER_SLOT_CHUNK` to 1 and `DEFORMER_ATTN_CHUNK`/`DEFORMER_MLP_CHUNK` to 8/12; `DEFORMER_DEVICE=cpu` always works (slowly). |
| First job of a session is slower | It loads the checkpoint and, on 10 GB+ CUDA GPUs with Triton installed, compiles the norm+RoPE kernel for each shape (a few seconds). Later jobs in the same engine session reuse the compiled kernels. Set `DEFORMER_COMPILE_NORM=0` to skip compilation entirely. |
| `No solution found ... torch` during setup | Use the script's matching torch/torchaudio versions (2.11.0, CUDA 12.8) or pass `-Cpu`. |
| MP3/M4A/video rejected | Install ffmpeg and make sure `ffmpeg` is on PATH, or make sure `imageio-ffmpeg` installed (the engine falls back to its bundled binary); WAV/FLAC/OGG always work. |
| Desktop app cannot start engine | In development, run the setup script so `engine/.venv` exists. In the installed app, check `%LOCALAPPDATA%\studio.deformer.desktop\engine\.data\engine.log` and `setup.log`; set `DEFORMER_PYTHON`/`DEFORMER_ENGINE_DIR` to use a prepared environment. |
| Setup interrupted when closing the app | The app stops its setup process and its children on exit. Reopen it and click **Start engine**; existing downloads and installed packages are reused. |
| Job interrupted | Jobs interrupted by an engine stop are marked failed on next start; run them again. |
