# Local engine guide

DeFormer Studio 0.3 splits the engine in two:

- **Inference** runs in the **Rust + CUDA DeFormer CLI** (CC-BY-NC 4.0). On Windows the bundled `engine/bin/deformer.exe` is a modified build of [`mryolkis/deformer`](https://github.com/mryolkis/deformer) `v0.1.1-rc.5` with a clean FP16 tensor-core fast path (FP32 promotion every K=32) and is committed to the repo so installers always bundle it; on Linux x86-64 `scripts/fetch-engine.mjs` still downloads the pinned upstream release and verifies its SHA-256.
- **The localhost API** is a small FastAPI process (`server.py`) that owns uploads, the single job queue, progress, checkpoint downloads, stem serving and CORS. Python is only a thin wrapper now — **PyTorch, torchaudio and Triton are no longer installed**. `runner.py` spawns the Rust CLI per job, streams its progress lines and moves the written stems into the job folder.

The web UI and the Tauri shell both talk to the wrapper over HTTP on `127.0.0.1` (default port `8765`).

## Files

```
engine/
├─ server.py             FastAPI app: jobs, health, checkpoint downloads, CORS, ffmpeg decode, persistence
├─ runner.py             Rust CLI supervisor: spawn, progress parsing, cancellation, stem move
├─ requirements.txt      Wrapper dependencies only (FastAPI, Uvicorn, SoundFile, NumPy, imageio-ffmpeg, python-multipart)
├─ checkpoints.json      Checkpoint URLs, SHA-256 hashes and sizes
├─ bin/                  bundled Windows engine committed to git: deformer.exe, deformer.version, LICENSE, NOTICE (Linux binary gitignored)
├─ .venv/                small Python 3.12 wrapper environment (created by setup, gitignored)
└─ .data/                checkpoints, jobs, logs (gitignored)
   ├─ checkpoints/        deformer_*.pt
   ├─ jobs/<job-id>/      job.json + stems/*.wav (inputs and .rust-out are deleted after each job)
   ├─ runtime-backend     "rust-0.3.0" — written by the desktop bootstrap; marks a migrated install
   ├─ engine.log          Uvicorn/engine log (desktop-launched engine)
   ├─ setup.log           First-run setup/migration log (desktop-launched setup)
   ├─ setup-console.log   Raw stdout/stderr of the PowerShell setup process
   ├─ setup-status.json   First-run setup progress polled by the desktop app
   └─ setup-complete      Written only after setup and the smoke test succeed
```

In an installed Windows build, this writable copy lives at
`%LOCALAPPDATA%\studio.deformer.desktop\engine` and is refreshed from the bundled
`resources\engine` on each app update. Checkpoints, saved takes and the CUDA cache stay in place across updates.

The Rust engine keeps its own NVIDIA runtime cache at
`%LOCALAPPDATA%\DeFormer\cuda-12.1.1-cudnn-9.1` on Windows (or `~/.cache/DeFormer/cuda-12.1.1-cudnn-9.1` on Linux). On first separation it downloads the missing pinned CUDA 12.1.1 / cuDNN 9.1 libraries (~1.3 GB total on a machine without a CUDA toolkit) from NVIDIA's redistribution archives, verifies them and extracts only the DLLs it needs.

## Setup

### Installed Windows app (automatic)

The installer bundles `uv.exe`, the Rust engine binary, the engine wrapper sources, `checkpoints.json` and `scripts/bootstrap-engine.ps1` (as `engine/bootstrap.ps1`). Click **Start engine** in the desktop app; on first run — or when updating from 0.1/0.2 — it:

1. **Migrates old installs:** if `.venv` exists without the `rust-0.3.0` runtime marker (the old PyTorch environment) or old `vendor/` / `fast_attention.py` files remain, it removes them, logs the freed size and reports *Cleaning old engine files* in the activity strip. Checkpoints, saved takes and the uv-managed Python under `.data/python` are kept.
2. Creates a small private Python 3.12 virtualenv in `engine/.venv` and installs `requirements.txt` (FastAPI, Uvicorn, python-multipart, SoundFile, NumPy, imageio-ffmpeg — about 70 MB, **no PyTorch**).
3. Downloads `deformer_s.pt` from Hugging Face into `.data/checkpoints` (skipped if a valid existing file passes the SHA-256 check) and reports live progress (`Downloading deformer_s.pt · 80 / 176 MB`).
4. Verifies the checkpoint checksum, runs `deformer.exe --version` and a wrapper import smoke test, writes `runtime-backend` and `setup-complete`, and marks setup ready.

Progress is written to `setup-status.json` with state, stage, message and percent; the UI polls `engine_setup_status` and mirrors it in the persistent **activity strip** at the bottom of every face. Automatic startup on launch never initiates downloads or deletes anything on its own: an old 0.2 install shows an **Engine update ready** notice in the strip and a storage card in the Engine panel until the user clicks **Start engine** or **Remove old files**.

More checkpoints (`DeFormer-M`, `DeFormer paper`, `DeFormer paper + adv`) can be downloaded later from the app itself: press **Download** on the missing checkpoint in the **Engine** face, or select it in the **Load** checkpoint module where the main key turns into **Download**. Progress, cancellation and checksum verification are handled by the engine's `/api/models/*` endpoints and shown in the activity strip even if you switch faces.

The **Engine storage** card in the Engine panel shows disk usage (engine runtime, checkpoints, saved takes, CUDA cache), lists any leftover legacy items with their paths and sizes, and offers **Remove old files · frees X**. That Tauri command refuses while an engine process is running/listening and never touches checkpoints, takes or the current runtime.

### Development checkout

```powershell
# Windows: fetches the Rust engine binary, recreates a small wrapper venv if needed, installs deformer_s.pt
pwsh -File scripts/setup-engine.ps1
pwsh -File scripts/setup-engine.ps1 -Model deformer_m.pt -SkipVenv

# Then start the engine (or run the desktop app, which starts engine/.venv automatically in dev)
pnpm engine
```

```bash
# Linux x86-64
bash scripts/setup-engine.sh
pnpm engine
```

`scripts/setup-engine.ps1` runs `node scripts/fetch-engine.mjs`, deletes an old PyTorch venv if it detects `site-packages/torch` (plus `engine/vendor` and `engine/fast_attention.py`), creates `engine/.venv` with uv (or `python -m venv`), installs `requirements.txt`, downloads and verifies the chosen checkpoint, then smoke-tests `deformer --version` and the wrapper imports. The dev script does not write `.data/runtime-backend`; that marker is only used by the installed app bootstrap.

Requirements for real separation: an NVIDIA GPU with compute capability 8.0 or newer (RTX 20-series+) and a current driver, plus internet access on first use for the Rust engine's CUDA runtime download. There is no CPU inference path.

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
| `DEFORMER_DATA_DIR` | `engine/.data` | Jobs + default checkpoints dir |
| `DEFORMER_CHECKPOINT_DIR` | `<data>/checkpoints` | Checkpoint directory |
| `DEFORMER_CHECKPOINT_MANIFEST` | `engine/checkpoints.json` | Manifest of checkpoint URLs, SHA-256 checksums and sizes used by in-app downloads |
| `DEFORMER_ALLOWED_ORIGINS` | local dev + Tauri origins | Comma-separated exact origins; no wildcard by default |
| `DEFORMER_MAX_UPLOAD_MB` | `1024` | Upload limit |
| `DEFORMER_BIN` | `engine/bin/deformer(.exe)` | Override the Rust CLI binary |
| `DEFORMER_FFMPEG` | `ffmpeg` | Path to the ffmpeg binary (only formats the Rust engine does not decode natively) |
| `DEFORMER_LOG_LEVEL` | `INFO` | Python logging level |

`DEFORMER_DEVICE` is still read by the desktop shell but ignored by the runner (whose backend is CUDA-only; it logs a warning if set to `cpu`).

Default CORS origins: `http://localhost:1420`, `http://127.0.0.1:1420`, `http://localhost:5173`, `http://127.0.0.1:5173`, `http://localhost:4173`, `http://127.0.0.1:4173`, `tauri://localhost`, `http://tauri.localhost`, `https://tauri.localhost`.

## API

### `GET /api/health`

```json
{
  "status": "ok",
  "version": "0.3.2",
  "backend": "rust-cuda",
  "device": "cuda",
  "gpu": "NVIDIA GeForce RTX 3060",
  "vram_gb": 12.0,
  "runtime": "deformer 0.1.1-rc.5",
  "cuda": "12.1 / cuDNN 9.1",
  "ffmpeg": true,
  "stems": ["drums", "bass", "vocals", "piano", "ac_guitar", "e_guitar", "wind", "pitched_perc", "keys", "sitar", "sfx", "strings"],
  "active_job_id": null,
  "setup": {
    "checkpoints_dir": "...",
    "data_dir": "...",
    "install": "...",
    "start": "...",
    "engine_binary": "...\\engine\\bin\\deformer.exe",
    "engine_version": "0.1.1-rc.5",
    "cuda_ready": true,
    "cuda_cache_dir": "C:\\Users\\...\\AppData\\Local\\DeFormer\\cuda-12.1.1-cudnn-9.1"
  },
  "models": [
    { "id": "deformer_s", "file": "deformer_s.pt", "label": "DeFormer-S", "available": true, "size_bytes": 184163829 },
    { "id": "deformer_m", "file": "deformer_m.pt", "label": "DeFormer-M", "available": false, "size_bytes": null }
  ]
}
```

`device` is `"cpu"` only when `nvidia-smi` reports no GPU; the Rust engine still cannot separate in that state and jobs return a clear error. `setup.cuda_ready` mirrors the Rust binary's missing-library check (cache directory, binary directory and `PATH`); when false, the next separation prints the download progress and the UI shows it.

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

Starts a background download of that checkpoint from the URL in `checkpoints.json`. Returns `202` with the download state, `200` when it is already installed (no-op), or `404` for an unknown model. Calling it again while a download is running returns the current state. The file streams to `<file>.part` in the checkpoint folder, is verified against the manifest SHA-256, and only then atomically renamed to `<file>.pt`. Failed checksum verification discards the partial file and reports `status: "error"`. Stale `.part` files are removed when the engine starts.

### `POST /api/models/{model_id}/download/cancel`

Signals the download's cancel event; the worker removes the `.part` file and reports `status: "cancelled"`. Returns `{"download": {...}}`.

### `POST /api/jobs`

`multipart/form-data`:

| Field | Type | Notes |
|---|---|---|
| `file` | file | WAV, FLAC, OGG, MP3, M4A, AAC are passed directly to the Rust engine (symphonia); OPUS/AIFF/WMA/MP4/MOV/MKV/WEBM are decoded by ffmpeg to 44.1 kHz stereo float WAV first |
| `model` | string | `deformer_m`, `deformer_s`, `deformer_paper`, `deformer_paper_adv` (default `deformer_s`) |
| `overlap` | float | 0-0.875, default 0.5 |
| `batch_size` | int | 1-16 accepted by the Rust CLI; the UI offers 1/2/4 and defaults to 1, which was fastest and lowest-VRAM on the RTX 3060 (batch 2/4 slower). The Rust CLI also reduces it to fit available VRAM |
| `stems` | JSON array | Optional subset of stem names; omitted means all twelve. Unselected slots are skipped in the decoder readout (the De-Mix bottleneck still computes all twelve) |

Returns `202 {"job_id": "..."}`. Only one job may be active at a time; a second gets `409`. Missing checkpoint -> `400`. Unsupported type -> `400`. Too large -> `413`.

### `GET /api/jobs/{id}` and `GET /api/jobs`

Job shape (fields become populated as the job progresses):

```json
{
  "id": "a1b2c3d4e5f6",
  "status": "loading",
  "stage": "Downloading CUDA runtime · cuDNN 264 / 732 MiB",
  "progress": 3.4,
  "filename": "song.wav",
  "title": "song",
  "model": "deformer_s",
  "model_label": "DeFormer-S",
  "overlap": 0.5,
  "batch_size": 1,
  "created_at": 1797770000.0,
  "started_at": 1797770000.4,
  "finished_at": null,
  "duration": 9.27,
  "sample_rate": 44100,
  "stems": ["drums", "..."],
  "error": null,
  "windows_total": 4,
  "windows_done": 2,
  "window_timeline": [
    { "done": 0, "at": 1797770001.0 },
    { "done": 1, "at": 1797770003.8 },
    { "done": 2, "at": 1797770006.6 }
  ],
  "download": {
    "kind": "cuda", "label": "cuDNN", "action": "downloading",
    "downloaded_bytes": 276824064, "total_bytes": 701497344, "progress": 39.4, "detail": "264 / 732 MiB"
  },
  "device": "cuda",
  "bytes": 5300000
}
```

Statuses: `queued -> loading -> separating -> finalizing -> done`, or `error` / `cancelled`. Progress mapping: prepare/CUDA-download/model-load 1-6%, overlap-add windows 6-92%, stem writing 93-100%. `download` is non-null only while the Rust engine is downloading/installing the one-time CUDA runtime on a job; `action` is `downloading`, `installing` or `waiting`, and `progress` is the CUDA download percent (null when indeterminate).

`window_timeline` is recorded while `status` is `separating` (the latest 64 marks; cleared to `null` on terminal jobs). The Rust CLI prints a batch line when that batch starts, so each new `done` mark arrives at the exact time the previous batch's windows finished. The app averages the latest 8 completed windows (whole batches) into a per-window time and projects `windows_total - windows_done` windows forward from the latest mark, ticking down with the clock; upload, ffmpeg decoding, model loading, kernel compilation and the one-time CUDA download happen before the first mark and never inflate the estimate. Before a window completes the UI says "measuring speed…" instead of guessing; if the current batch overruns the projection it says "still working…" / "almost done…" instead of counting below zero.

### `POST /api/jobs/{id}/cancel`

Sets the job's cancel event. The runner checks it every ~200 ms while reading the CLI output, stops the Rust process tree (`taskkill /T /F` on Windows, `terminate()` on Unix), deletes `.rust-out` and temporary inputs, and sets status `cancelled`.

### `DELETE /api/jobs/{id}`

Deletes the job folder and stem files. Refused with `409` while the job is active.

### `GET /api/jobs/{id}/stems/{stem}.wav`

Returns the 32-bit float WAV written by the Rust engine for a finished job. Only stems listed in that job can be fetched.

## What the runner does

1. Direct WAV/FLAC/OGG/MP3/M4A/AAC inputs go straight to the Rust CLI (symphonia decodes them and preserves the original sample rate). Other accepted formats are converted by ffmpeg to 44.1 kHz stereo float WAV first.
2. `DeFormerRunner.separate_file` resolves `engine/bin/deformer(.exe)` (or `DEFORMER_BIN`) and the local checkpoint `.pt`, then spawns:

   ```
   deformer.exe <input> --ckpt <deformer_s.pt> -o <job>/.rust-out --overlap <o> --batch-size <b> --overwrite [--stems a,b,...]
   ```

3. A reader thread forwards the CLI's stderr lines. The runner recognises:
   - `Downloading <name> · <mib> / <total> MiB` and `Installing <name>…` / `Checking CUDA…` -> structured `download` progress on the job (one-time NVIDIA CUDA runtime setup);
   - `Loading <checkpoint> · CUDA` -> `loading` stage;
   - `[1/1] input.wav · CUDA · 5–8/59` -> windows range -> `windows_done` / `windows_total` and 6–92% progress;
   - `Error: …` / `Caused by:` -> user-facing error message (driver missing / GPU too old / interrupted download / raw detail).
4. On exit code 0 it marks the job `finalizing`, moves the selected `<stem>.wav` files from `.rust-out/input/` into `<job>/stems/`, reads sample rate/duration with SoundFile and deletes `.rust-out`.
5. Cancellation checks `cancel_event` between lines; cancellation kills the process tree and raises `SeparationCancelled`.
6. The Rust CLI performs the actual overlap-add: 4-second windows, hop = window × (1 - overlap), floored Hann window, flush last window, duplicate-window dedup inside a batch, output at the input's sample rate.

## Performance notes (RTX 3060 12 GB)

- DeFormer-S: ~2.80 s network per 4-second window + ~1.0 s job startup (model load + file write); a 9.3 s clip with 4 windows took ~12.2 s wall; a 2-minute song at 50% overlap (59 windows) is about 2.8 minutes, or ~1.9 minutes at 25% overlap.
- DeFormer-M is roughly 3× slower per window than S.
- Subset decoding (`--stems drums,bass,vocals,keys`) took ~10.5 s vs ~12.2 s for the same 4-window clip with all 12 stems.
- Peak total GPU usage observed was ~3.4 GB (desktop included; ≈2.4 GB above idle) at batch 1. Batch 2 and batch 4 were slower on the RTX 3060 (15.9 s vs 12.2 s for the same 4-window clip) and raised peak total GPU usage to 4.3 GB / 6.0 GB, so keep batch 1 on 8–12 GB cards.
- The first separation on a machine downloads ~1.3 GB of NVIDIA libraries and compiles kernels once (~30 s observed after the cache was populated). Later jobs reuse both.

## Time estimate

The working state's "about … left" figure comes from measured separation progress, not from upload-to-now elapsed time: the engine timestamps each completed batch in `window_timeline`, the app averages the most recent 8 completed windows (or all of them on short jobs) into a per-window time, and projects the remaining windows forward from the latest timestamp. Upload, decoding, model loading, kernel compilation and the one-time CUDA download happen before the first timeline mark and never inflate the estimate. The detail line shows the measured `s/window` next to the window counter; before the first window completes the UI says "measuring speed…".

## Troubleshooting

| Symptom | Fix |
|---|---|
| UI stays on "Demo mode · engine offline" | Is `pnpm engine` running? Check `http://127.0.0.1:8765/api/health`. In a hosted web build, check the origin is in `DEFORMER_ALLOWED_ORIGINS` and the engine URL in Engine matches. In the installed desktop app, open **Engine** and click **Start engine**. |
| Engine update needed after updating from 0.2 | Click **Start engine** (the bottom strip says *Engine update ready*). It removes the old PyTorch environment, creates the small wrapper env, keeps checkpoints and takes. Or open **Engine** → **Engine storage** → **Remove old files** first to see the freed size. |
| First-run setup failed | Open **Engine**: the error and log path are shown under the status. Read `setup.log` (and `setup-console.log` for raw process output) in `%LOCALAPPDATA%\studio.deformer.desktop\engine\.data`; common causes are no internet access, a proxy blocking Hugging Face, or a missing `bin/deformer.exe`. Click **Start engine** again to resume. |
| First separation shows "Downloading CUDA runtime" | Expected once per machine: the Rust engine fetches its pinned NVIDIA CUDA 12.1 / cuDNN 9.1 libraries (~1.3 GB) into `%LOCALAPPDATA%\DeFormer\cuda-12.1.1-cudnn-9.1`. Live progress appears in the activity strip and on the MIX working state. If it fails mid-download, run the separation again; already-installed packages are reused. |
| "The one-time NVIDIA runtime download was interrupted" | Network timeout while downloading a CUDA package from NVIDIA. Retry the separation; packages already extracted are kept. |
| "No NVIDIA driver was found" / "compute capability 8.0" | The Rust engine needs an NVIDIA RTX 20-series or newer GPU (compute capability 8.0+) with a current driver. There is no CPU fallback in 0.3. |
| `checkpoint is not installed` | Select the checkpoint on **Load** or **Engine** and press its **Download** key (fetches from Hugging Face and verifies SHA-256), or run `pwsh -File scripts/setup-engine.ps1 -Model deformer_s.pt`. |
| CUDA out of memory / shared memory spill | Keep batch size 1, close other GPU apps, use DeFormer-S or 25% overlap. The Rust CLI reduces `--batch-size` automatically to fit free VRAM. |
| First separation is much slower than later ones | One-time CUDA library download (if missing) plus one-time kernel compilation (~30 s observed). Later jobs reuse both. |
| MP3/M4A/video rejected | MP3/M4A/AAC/WAV/FLAC/OGG work directly. OPUS/AIFF/WMA/MP4/MOV/MKV/WEBM need ffmpeg on PATH or the `imageio-ffmpeg` wheel in the wrapper env. |
| Deleted wrong folder / want previous files back | The cleanup only removes `.venv`, `vendor/` and `fast_attention.py` — never `checkpoints/` or `jobs/`. Deleting a job from Takes is also the only way stem files are removed. |
| Setup interrupted by closing the app | The app stops its setup child on exit. Reopen it and click **Start engine**; existing packages/downloads and checkpoints are reused (the checkpoint download resumes from `.part` via curl `-C -`). |
| Job interrupted | Jobs interrupted by an engine stop are marked failed on next start; run them again. |
