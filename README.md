# DeFormer Studio

[![Latest release](https://img.shields.io/github/v/release/ach-raf/deformer-studio?label=release)](https://github.com/ach-raf/deformer-studio/releases/latest)
[![CI](https://github.com/ach-raf/deformer-studio/actions/workflows/ci.yml/badge.svg)](https://github.com/ach-raf/deformer-studio/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A local-first **12-stem music workstation** for Meta's [DeFormer](https://github.com/facebookresearch/DeFormer) model — built as a web app and a Windows desktop app (Tauri v2).

One finished stereo song goes in. Twelve instrument families come out: **drums, bass, vocals, piano, acoustic guitar, electric guitar, wind, pitched percussion, keys, sitar, SFX and strings**. Then you mix, solo, loop, slow down, transpose and export — all without an account or a cloud queue.

![DeFormer DM-12 — Load face](docs/screenshots/landing.png)

> DeFormer Studio is an independent, unofficial interface. It is not affiliated with or endorsed by Meta. DeFormer code and weights are CC-BY-NC 4.0 (non-commercial); this repository ships no weights.

## Download for Windows

**[Download the latest Windows installer (.exe)](https://github.com/ach-raf/deformer-studio/releases/latest)** — one file, no Python or developer tools required.

1. Run `DeFormer-Studio_<version>_x64-setup.exe` and launch **DeFormer Studio**.
2. The built-in **Twelvefold Drive** demo works immediately, offline, with the full mixer, practice tools and export.
3. For your own songs, press the **Engine** mode key and click **Start engine**. On first run the app downloads a small Python 3.12 wrapper runtime (no PyTorch) and the default **DeFormer-S** checkpoint (~176 MB) into `%LOCALAPPDATA%\studio.deformer.desktop\engine`. Inference runs in the bundled **Rust + CUDA** engine binary (`engine/bin/deformer.exe`). Everything is visible in the **activity strip** at the bottom of the app — stage, current download, byte counts and progress bars. No admin rights are needed.
4. The first separation downloads about 1.3 GB of NVIDIA CUDA runtime libraries once (into `%LOCALAPPDATA%\DeFormer\cuda-12.1.1-cudnn-9.1`) and prepares the Rust kernels; the activity strip shows that download live too. Later separations skip it.
5. On the **Load** face, drop a WAV, FLAC, OGG, MP3, M4A or supported video file on the platter — or press **Choose a file** / **Separate 12 stems** — and the separation starts on the local engine.

Updating from 0.2 keeps your checkpoints and saved takes, replaces the multi-GB PyTorch virtualenv with the small wrapper environment and deletes the old Python engine files. Before that first Start engine, the **Engine storage** card shows exactly what can be removed and how much space it frees, with a one-click **Remove old files** key.

An **NVIDIA RTX 20-series or newer GPU** (compute capability 8.0+) with a current NVIDIA driver is required for real separation. DeFormer-S is comfortable on 8–12 GB cards (about 2.4 GB above idle at batch 1). The demo works without a GPU; CPU inference is no longer supported. Windows 10/11 x64 is required (the installer bootstraps WebView2 if it is missing). Each release includes a `.sha256` checksum next to the installer.

## What you get

The interface is a **DeFormer DM-12**: a pale celadon, twelve-channel tabletop de-mixer with deep petrol hardware keys, signal-red accents, a recessed scope screen and five hardware mode keys — **Load, Mix, Takes, Engine, Manual**.

- **Load face** - the input bay: drop a song on the platter (or tap it), **Load demo** / **Choose a file**, a **Recent takes** tray listing the session on the platter and the newest saved takes with one-click **Open in Mix** (and **All takes** for the full list), a signal map showing one stereo mix fanning out into twelve labelled traces, the checkpoint module (four model keys + readout, with a **Download** key for missing checkpoints), the local engine module (status, input → windows → stems flow, overlap/batch keys, **Separate 12 stems**), and the "Twelve, not four." well with twelve keep toggles.
- **Built-in 12-stem demo session** — “Twelvefold Drive”, a 20-second original piece synthesized in the browser. It uses the same buffers, waveforms, transport, mixer and export code as a real separation, so the whole app works with zero setup. Demo sessions are always tagged **Demo edition** on the scope.
- **Real DeFormer engine** — a small FastAPI service on `127.0.0.1:8765` that drives the bundled Rust + CUDA DeFormer engine with the official checkpoints (`S`, `M`, `paper`, `paper+adv`), with progress, cancellation, job history and persistence. The Engine key LED doubles as an engine lamp (mint online, amber busy, red offline).
- **Activity strip** — a persistent bottom shelf on the DM-12 device that appears whenever the engine is doing background work: first-run setup and legacy-file cleanup, checkpoint downloads, the one-time CUDA runtime download, and the running separation. Each row has a label, detail, progress bar/percent and the relevant actions (Engine / View / Cancel); it stays visible on every face.
- **Engine storage** — the ENGINE panel shows disk usage (runtime, checkpoints, saved takes, CUDA cache) and lists any leftover Python/PyTorch files from 0.2 with their size, a one-click cleanup and the exact paths.
- **Twelve-strip mixer (Mix face)** - a recessed scope showing all twelve stems' real waveform peaks at once as stacked colour lanes on one shared timeline (click to seek, drag across to set a loop, click a lane code to focus that stem, master VU) with an **All 12 / Focus** trace key to switch to the large single-stem waveform, transport keys, scene keys, twelve vertical channel strips (colour cap focuses the stem; fader, LED meter, dB readout, pan, Mute/Solo, quick single-stem WAV take) and a practice rail.
- **Practice tools** — loop region (drag across the scope wave, the Loop key, or “2 bars”), tape speed 0.50×–1.25×, transpose ±7 semitones, click track with editable BPM, keyboard shortcuts.
- **Listening scenes** — Full mix, Rhythm, Band, Cinematic, Voice + strings, plus a Custom chip when you solo by hand.
- **Export** — the output bay: mixdown WAV or a stem-pack ZIP, 16-bit PCM / 24-bit PCM / 32-bit float, whole song or loop region, optional −1 dBFS mixdown normalization. Native Save dialog in Tauri; regular download on the web.
- **Takes** - saved separations from the local engine: reopen in Mix or delete without re-running the model; the demo card is always there. The **Load** face's Recent takes tray surfaces the newest ones automatically once the engine is online.
- **Engine** - compare the four checkpoints with the numbers from Meta's model card, pick the default, download missing checkpoints in-app with live progress (cancel/retry; SHA-256 verified from Hugging Face, CC-BY-NC 4.0), manage the engine connection and URL, and read the sources under the hood.
- **Manual** — three moves, the first five minutes, transport/export details, keyboard shortcuts, the twelve-stem glossary and DeFormer facts.
- **Working state** - a running separation takes over the Mix face with a recessed progress scope, the twelve stem slots filling as windows finish, a measured seconds-per-window rate and an "about … left" estimate projected only from completed separation windows (not upload or startup time).

![DeFormer DM-12 — Mix face](docs/screenshots/studio.png)

## Run from source (web + demo, no model needed)

Requirements: Node.js 24+, pnpm 11+.

```bash
pnpm install
pnpm dev
# open http://127.0.0.1:1420
```

Press **Load demo** on the Load face. That is the entire setup. The Engine key LED and the local engine module read offline until you start the engine on the Engine face.

## Real separation from source

Requirements: Node.js 24+ (runs the engine-binary fetch), Python 3.12 with [uv](https://docs.astral.sh/uv/) (wrapper environment only — no PyTorch), and an **NVIDIA RTX 20-series or newer GPU** with a current driver. `ffmpeg` on PATH is optional: the engine falls back to the binary bundled with the `imageio-ffmpeg` package for AIFF/WMA/video input (WAV, FLAC, OGG, MP3, M4A and AAC are decoded directly by the Rust engine).

```powershell
# Windows: fetches the pinned Rust engine binary into engine/bin, creates a small engine/.venv
# (FastAPI + audio helpers, no PyTorch/GPU wheels), downloads and verifies deformer_s.pt
pwsh -File scripts/setup-engine.ps1
# Want the highest-quality (slower) checkpoint as well?
pwsh -File scripts/setup-engine.ps1 -Model deformer_m.pt -SkipVenv

# Start the engine, then keep it running while you use the app
pnpm engine
```

```bash
# Linux x86-64: fetches the Rust engine binary, creates the small wrapper env, installs deformer_s.pt
bash scripts/setup-engine.sh
pnpm engine
```

The first separation downloads the NVIDIA CUDA 12.1 / cuDNN 9.1 runtime libraries (~1.3 GB) into `%LOCALAPPDATA%\DeFormer` on Windows (`~/.cache/DeFormer` on Linux) and compiles the Rust CUDA kernels once. `node scripts/fetch-engine.mjs` fetches and SHA-256-verifies the prebuilt engine from the pinned [mryolkis/deformer](https://github.com/mryolkis/deformer) release (`v0.1.1-rc.5`).

Then press **Recheck connection** on the **Engine** face (or refresh the app). The status pill and the Engine key LED turn green. Pick a checkpoint and stems to keep on the **Load** face, drop a song on the platter, and watch the working state on the **Mix** face while DeFormer works through its 4-second windows.

Install more checkpoints any time from the app - select a missing checkpoint on **Load** or press **Download** on its row on the **Engine** face (engine v0.2.0+) - or with `pwsh -File scripts/setup-engine.ps1 -Model deformer_m.pt -SkipVenv`. Checkpoint URLs and SHA-256 checksums live in [`engine/checkpoints.json`](engine/checkpoints.json).

### Engine configuration

| Variable | Default | Purpose |
|---|---|---|
| `DEFORMER_PORT` | `8765` | Port the local engine binds on `127.0.0.1` |
| `DEFORMER_ALLOWED_ORIGINS` | local dev + Tauri origins | Comma-separated CORS allowlist; set this when hosting the web build on another domain |
| `DEFORMER_CHECKPOINT_DIR` | `engine/.data/checkpoints` | Where `.pt` checkpoints live |
| `DEFORMER_DATA_DIR` | `engine/.data` | Jobs, converted inputs, logs |
| `DEFORMER_MAX_UPLOAD_MB` | `1024` | Maximum upload size |
| `DEFORMER_BIN` | `engine/bin/deformer.exe` | Override the Rust DeFormer CLI binary path |
| `DEFORMER_PYTHON` | engine `.venv` Python | Python interpreter the desktop app launches (wrapper API only) |
| `DEFORMER_ENGINE_DIR` | app data folder (installed) / `engine` (checkout) | Engine folder override |
| `DEFORMER_UV` | bundled `uv.exe` | Installer used by first-run setup |
| `VITE_DEFORMER_ENGINE_URL` | `http://127.0.0.1:8765` | Default engine URL baked into a web build |

`DEFORMER_DEVICE` is accepted for compatibility but the Rust engine is CUDA-only.

### Performance and memory

DeFormer is small in parameters but heavy in compute: every 4-second window expands the latent into 12 slot streams (≈388k tokens) and runs them through 6 (DeFormer-S) or 12 (DeFormer-M) axial-attention blocks of width 512/768, then decodes the slots. That is tens of TFLOPs per window, so speed is bound by GPU compute, not by the 176 MB / 582 MB checkpoint size.

DeFormer Studio 0.3 hands inference to the prebuilt **Rust + CUDA port** ([mryolkis/deformer](https://github.com/mryolkis/deformer), `v0.1.1-rc.5`, CC-BY-NC 4.0). It uses hand-written CUDA kernels (`mma.sync` BF16 tensor cores), cuBLASLt, cuFFT, cuDNN and NVRTC instead of PyTorch, reads the official `.pt` checkpoints directly, writes 32-bit float WAV stems and overlaps windows on the GPU. Its author reports outputs matching PyTorch bit-for-bit with the same cuFFT version and ~1.27 s per 4-second DeFormer-S window on an RTX 4070. DeFormer Studio only supervises the CLI process (arguments, stderr progress parsing, cancellation by process-tree stop, moving stems into the job folder).

Measured on the development machine's **RTX 3060 12 GB** (`deformer 0.1.1-rc.5`, 44.1 kHz, 12 stems, batch 1, warm run after the first one-time kernel compile):

| Checkpoint | Network time per 4 s window | Job startup (load + write) | 9.3 s clip, 4 windows | 2-minute song (59 windows, 50% overlap) |
|---|---|---|---|---|
| DeFormer-S (default) | **~2.80 s** | ~1.0 s | **~12.2 s** wall | **~2.8 min** |
| Old Python/PyTorch engine (0.2, same RTX 3060) | ~3.57 s | ~0 s (model kept warm in the server) | ~14.3 s forward | ~3.6 min |

- The upstream 1.27 s/window figure is for an RTX 4070, which is substantially faster than an RTX 3060; on this machine the Rust engine is about **1.3× faster per window** than the 0.2 PyTorch engine (2.80 vs 3.57 s). A 2-minute song drops from ~3.6 min to ~2.8 min; choosing **Fast (25% overlap)** drops 59 windows to 40, giving ~1.9 min.
- `--stems` subset decoding (keeping fewer than 12 stems) skips the other readouts in the shared decoder; keeping 4 stems instead of 12 took ~10.5 s vs ~12.2 s for the same 4-window clip. The De-Mix bottleneck still evaluates all twelve slots.
- Each job starts a fresh Rust CLI process, so a one-window (4 s) clip takes ~3.8 s wall including ~1 s startup vs ~3.6 s for the already-loaded PyTorch engine. Longer songs amortize that startup.
- The very first Rust engine run on a machine also compiles its kernels once (~30 s observed after the CUDA cache was populated). That happens inside the first job after the one-time CUDA runtime download.
- On the 12 GB RTX 3060, batch 1 kept total `nvidia-smi` GPU usage around 3.4 GB (desktop included; ≈2.4 GB above idle) — far below the old PyTorch path's 4.95 GB reserved. Batch 2 and batch 4 were **slower** on this card (15.9 s vs 12.2 s for the same 4-window clip) and raised peak GPU usage to 4.3 GB / 6.0 GB, so batch 1 stays the default for 8–12 GB cards.
- **Overlap** is still a big lever: 50% overlap runs up to two windows per 4 seconds of audio; 25% uses ~⅓ fewer windows (“Fast”, slightly harder joins); 75% costs 50% more (“Fine”).
- The Rust engine downloads its pinned NVIDIA CUDA 12.1.1 / cuDNN 9.1 DLLs from NVIDIA's redistribution archives into its own cache on first use and verifies them against pinned SHA-256 hashes. The localhost wrapper environment no longer installs PyTorch, torchaudio or Triton (saving several GB and minutes of first-run time).

```powershell
# Fetch / verify the pinned Rust engine binary (already bundled in the Windows installer)
node scripts/fetch-engine.mjs
# Run a separation directly with the Rust CLI
engine\bin\deformer.exe song.wav --ckpt engine\.data\checkpoints\deformer_s.pt --batch-size 1 -o shots\rust-out --overwrite
```

## Desktop app (Tauri v2)

```bash
pnpm install
pnpm engine                      # optional: or let the desktop app install/launch the engine
pnpm desktop:dev                 # Tauri dev window, auto-starts engine/.venv if present
pnpm desktop:build               # Windows installer (.exe) in src-tauri/target/release/bundle/nsis
```

`desktop:build` fetches the pinned `uv.exe` and the pinned Rust engine binary automatically (see `scripts/fetch-uv.mjs` and `scripts/fetch-engine.mjs`) and builds the NSIS installer. The Rust side (`src-tauri/src/engine.rs`) handles:

- **Engine lifecycle** — `start_engine` resolves the engine folder (explicit `DEFORMER_ENGINE_DIR`, project checkout in development, or the per-user app data folder for installed builds), copies the bundled engine sources and `bin/deformer.exe` into place on first run/update, removes obsolete Python-engine files (`vendor`, `fast_attention.py`), starts `uvicorn server:app` on `127.0.0.1` without a console window, logs to `engine.log`, and does not spawn a duplicate if one is already listening.
- **First-run engine setup and migration** — when the installed app has no ready `.venv` (or carries an old 0.1/0.2 PyTorch environment without the `rust-0.3.0` runtime marker), clicking **Start engine** launches the bundled `scripts/bootstrap-engine.ps1` with the bundled `uv.exe`. It removes the old Python/PyTorch environment and lists the freed size, creates a small private Python 3.12 wrapper environment (FastAPI, SoundFile, imageio-ffmpeg — no PyTorch), installs + verifies `deformer_s.pt` with live download progress, and writes progress to `setup-status.json`; the UI polls `engine_setup_status` and mirrors every step in the bottom activity strip. Automatic startup never starts downloads on its own; an existing 0.2 install instead gets an **Engine update ready** notice in the strip and a storage card.
- **Legacy cleanup** — `engine_storage_status` reports disk usage (engine runtime, checkpoints, saved takes, CUDA cache) and lists leftover Python/PyTorch items from 0.2; `cleanup_legacy_engine` removes only those old files (refuses while an engine is running/listening; never touches checkpoints or takes) and reports the freed bytes. The ENGINE panel exposes both.
- **Shutdown** — stops the engine (and any in-progress setup) this app instance launched when the window closes.
- **Native export** — `save_export_file` writes a base64-decoded WAV/ZIP to the path chosen in the native save dialog.

The installer bundles `uv.exe`, the engine sources, the prebuilt Rust engine binary (`engine/bin/deformer.exe` with its `LICENSE`/`NOTICE`) and the bootstrap script; it does not bundle Python, PyTorch, CUDA runtime libraries or checkpoint weights. On Linux x86-64, use the source setup (`scripts/setup-engine.sh`, which fetches the Linux Rust binary) and `pnpm desktop:dev`; release builds are currently produced for Windows.

## Web deployment

```bash
pnpm build                       # static site in dist/
# host dist/ on any static host
```

The demo session, mixer and exports are fully client-side. For real separation from a hosted page, users run the local engine and you either:

1. bake your default engine URL with `VITE_DEFORMER_ENGINE_URL` and allow your site's origin on the engine with `DEFORMER_ALLOWED_ORIGINS=https://your.app`, or
2. let them set the engine URL from **Engine → Engine URL** (stored in `localStorage`).

The engine has no authentication and binds localhost only. Treat it as a local helper, not an internet-facing API.

## Releases

Releases are automated by [`.github/workflows/release.yml`](.github/workflows/release.yml). Push a version tag that matches `package.json` (for example `git tag v0.1.0 && git push origin v0.1.0`), or run the workflow manually with the tag as input. The workflow:

1. installs dependencies and runs `pnpm check`;
2. fetches the pinned `uv.exe`;
3. builds the NSIS installer with Tauri;
4. uploads the installer and its `.sha256` checksum as workflow artifacts;
5. publishes a GitHub Release named after the tag with `DeFormer-Studio_<version>_x64-setup.exe` attached.

CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs typecheck, unit tests, the production web build and `cargo check` on every push and pull request to `master`.

## How it works

```
React + Vite (src/)
  faces: Load · Mix · Takes · Engine · Manual (DM-12 device shell + service panels)
  ActivityStrip · EngineStorageCard (persistent background feedback + cleanup)
  AudioEngine (Web Audio, 12 buses, transport, native-loop sync, click)
  demoSession (OfflineAudioContext synth) · waveform peaks · WAV/ZIP export
  EngineClient (upload progress via XHR, polling, stem download)
        │ Tauri invoke (optional)             │ fetch http://127.0.0.1:8765
  src-tauri (Rust)                           engine/ (FastAPI wrapper, slim)
    window shell · engine lifecycle            jobs, CORS allowlist, ffmpeg decode
    first-run setup/migration · cleanup        runner.py supervises the Rust CLI
    native save · storage status                     │ spawn engine/bin/deformer.exe
                                                Rust + CUDA engine (mryolkis/deformer)
                                                     │
                                                checkpoints/*.pt + CUDA cache
```

### Engine API

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/health` | Engine version/backend, GPU/VRAM, Rust runtime label, CUDA cache status, ffmpeg, available checkpoints, paths |
| `GET` | `/api/jobs` | Newest jobs first (up to 60) |
| `POST` | `/api/jobs` | Multipart: `file`, `model`, `overlap`, `batch_size`, `stems` (JSON array) → `202 {job_id}` |
| `GET` | `/api/jobs/{id}` | Status, stage, progress, window counts, `download` (one-time CUDA runtime progress), error, duration, stems |
| `POST` | `/api/jobs/{id}/cancel` | Stops the Rust engine process tree and cleans temporary files |
| `DELETE` | `/api/jobs/{id}` | Removes job metadata and its stem files |
| `GET` | `/api/jobs/{id}/stems/{stem}.wav` | 32-bit float WAV stem (only when finished) |
| `GET` | `/api/models/downloads` | Checkpoint download states (0.2.0+) |
| `POST` | `/api/models/{id}/download` | Start/observe a checkpoint download (0.2.0+) |
| `POST` | `/api/models/{id}/download/cancel` | Cancel a checkpoint download (0.2.0+) |

Only one job runs at a time so GPU memory stays predictable. Jobs persist as `engine/.data/jobs/<id>/job.json`; interrupted jobs are marked as error on the next engine start. Uploaded inputs are decoded with ffmpeg (or the bundled `imageio-ffmpeg` binary) only for formats the Rust engine does not read directly, and are deleted after completion. See [`docs/ENGINE.md`](docs/ENGINE.md) for the full engine guide.

The runner (`engine/runner.py`) spawns `engine/bin/deformer.exe <input> --ckpt <checkpoint.pt> -o <job>/.rust-out --overlap … --batch-size … [--stems …] --overwrite`, parses its stderr lines for batch windows and first-run CUDA download/install progress, maps cancellation to a process-tree kill, and moves the twelve written stems into `stems/<stem>.wav`.

## DeFormer facts used in the app

From the official repository, model card and paper (arXiv:2612.27220):

| Checkpoint | Parameters | File | cSDR All (internal) | No-VDB |
|---|---|---|---|---|
| DeFormer-M | 152.5M | 582 MB | 7.88 dB | 5.66 dB |
| DeFormer-S | 46.0M | 176 MB | 7.36 dB | 5.24 dB |
| DeFormer paper + adv | 155.8M | 594 MB | 6.96 dB | 4.57 dB |
| DeFormer paper | 155.8M | 594 MB | 6.56 dB | 4.08 dB |

- Output order: `drums, bass, vocals, piano, ac_guitar, e_guitar, wind, pitched_perc, keys, sitar, sfx, strings`.
- Model input/output: 44.1 kHz stereo, 4-second windows; any song length via overlap-add.
- Weights: `huggingface.co/facebook/DeFormer`, CC-BY-NC 4.0. SHA-256 checksums are verified by the setup scripts and the desktop bootstrap.
- Paper: *DeFormer: Latent-Based Music Source Separation Beyond Four Stems*, Or Tal & Yossi Adi, ICLR 2027 (arXiv:2612.27220, submitted 16 Dec 2026).
- **How new is the architecture?** Very new: the paper and code appeared four days before this app's first build. It is not built from nothing — its band-split sparse convolutional encoder/decoder comes from SCNet (ICASSP 2024), and its attention uses RoPE-style positional encoding (the RoFormer line); DeFormer's own contributions are the **De-Mix bottleneck** (expanding one mixture latent into 12 slot streams that interact through axial time/frequency attention) and the **Fusion decoder** (a shared decoder with per-slot readouts and a per-slot final up-sampler). Community inference work followed within days: upstream PR #4 (low-memory) and #5 (fused attention), plus independent ports — **mryolkis/deformer** (Rust + CUDA, used by this app since 0.3), openmirlab/deformer-infer (PyTorch packaging), Apple MLX ports and an INT8 GPTQ experiment for DeFormer-M. No newer official checkpoint or finetune exists yet.
- Why the Rust port is faster than the first PyTorch engine: it runs the whole network in BF16 tensor-core kernels with cuBLASLt/cuFFT/cuDNN and keeps weights compressed to BF16/FP32 as needed, without PyTorch dispatch, autocast promotion or chunked Python-side high-memory activations. Further big gains would need lower-precision quantized matmuls (not done for S; quality risk) or a smaller/retrained model, since the remaining time is real tensor-core work in attention and MLP.

## Research: what the category does

We looked at Moises, LALAL.AI, UVR6, StemDeck, StemCut and AudioShake/StemRoller before designing the experience. Full notes are in [`docs/DESIGN.md`](docs/DESIGN.md). Summary:

- **Moises** leads with practice features (chords, pitch, tempo, metronome, 27 stem types, mobile apps) and cloud convenience.
- **LALAL.AI** offers wide format support, previews, a network picker, and a desktop app, billed in processing minutes/credits.
- **UVR6** is the free local engineering tool: model downloads, ensembles, a CLI, audio tools, themes.
- **StemDeck / StemCut** show the appetite for local-first, no-account tools with a DAW-style practice mixer and DAW-pack export.
- **Gap:** nobody gives DeFormer's 12 stems a first-class, inviting home. DeFormer Studio does: twelve channel strips with a focused-stem scope and practice tools, an instant playable demo, a local engine with zero accounts, and honest labeling of what is (and isn't) DeFormer output.

## Project layout

```
src/                 React + TypeScript app
  components/        TopBar, Landing, SignalMap, EngineBay, Studio, ChannelStrip, ScopeWave, TransportBar,
                     ProcessingView, ActivityStrip, EngineStorageCard, ExportDialog, ModelsView, LibraryView,
                     GuideView, EngineModal, ...
  lib/               audioEngine, demoSession, wav, engineClient, activity, storage, tauri, format, waveform
  data/stems.ts      Stem metadata, colors, presets, model catalog
  styles.css         Design tokens + all component styles (responsive)
engine/              FastAPI wrapper, Rust-CLI runner, checkpoints manifest, local data (gitignored);
  bin/               fetched Rust engine binary + LICENSE/NOTICE (gitignored; fetched by scripts/fetch-engine.mjs)
src-tauri/           Rust/Tauri v2 shell, capabilities, icons, engine lifecycle, setup/migration, cleanup
scripts/             setup-engine.ps1/.sh, bootstrap-engine.ps1, fetch-uv.mjs, fetch-engine.mjs, start-engine.*, smoke tests
tests/               Vitest unit tests (WAV encoding, mixdown, stem packs, helpers, activity model)
docs/                DESIGN.md, ENGINE.md, screenshots/
.github/workflows/   ci.yml, release.yml
```

## Verify

```bash
pnpm typecheck        # tsc -b
pnpm test             # Vitest: WAV encoder, mixdown rules, stem pack ZIP, helpers, activity model
pnpm check            # typecheck + tests + production web build
node scripts/fetch-engine.mjs   # fetch + SHA-256 verify the pinned Rust engine into engine/bin
pnpm smoke            # Playwright-driven UI smoke test (needs Chrome/Edge and `pnpm dev`)
pnpm smoke:engine     # end-to-end real DeFormer job via the local engine (engine must be running; uses DeFormer-S)
cd src-tauri && cargo check
```

`pnpm smoke` walks every DM-12 face: Load (platter, signal map, checkpoint/engine keys, stem toggles, drag veil, MIX refusal), Mix (click-seek and drag-loop on the scope, play/pause, focus, solo/mute, scene keys, fader keyboard + double-click reset, practice rail, quick stem take), the output bay (mixdown WAV + 2-stem ZIP downloads), Takes, Engine, Manual, the offline engine dialog, a mocked online engine (online Load/Engine/Takes, a running separation and its cancellation) and horizontal-overflow checks at 390 px and 768 px.

## Known limits & next steps

- **Tape speed is not pitch-preserving.** Speed and transpose both change `playbackRate`; the Manual explains that speed follows the tape rule. True time-stretch is future work.
- BPM is manual for real songs (96 BPM demo preset; 100 BPM default for real jobs). Tempo/key/chord detection, MIDI export, recording and karaoke are not included.
- 32-bit float export keeps samples above 0 dBFS; 16/24-bit exports clip at full scale unless “Normalize mixdown” is enabled.
- Long songs are held decoded in memory for instant mixing; very long tracks use lots of RAM.
- DeFormer is still compute-heavy on consumer GPUs: on an RTX 3060 12 GB the Rust CUDA engine takes ~2.8 s per 4-second window for DeFormer-S (plus ~1 s job startup) and DeFormer-M is roughly 3× slower — about ~2.8 min for a 2-minute song with the default S at 50% overlap, or ~1.9 min at 25% overlap. An RTX 4070-class GPU (where upstream measures ~1.27 s/window) or newer is needed for sub-2-second windows. For long songs, keep DeFormer-S and consider 25% overlap.
- **NVIDIA RTX 20-series or newer (compute capability 8.0+) with a current driver is required.** The Rust backend has no CPU path; the demo, mixer and export still work without a GPU.
- A job spawns the Rust CLI per separation, so single-window (4 s) files pay ~1 s startup and are roughly as fast as the old warm PyTorch engine; longer songs benefit from the faster per-window rate.
- The first separation on a machine downloads ~1.3 GB of NVIDIA CUDA runtime libraries and compiles kernels once (~30 s observed); later jobs skip both.
- The first-run engine installer always downloads DeFormer-S. DeFormer-M and the paper checkpoints can be added later from the Engine panel or as `.pt` files in the checkpoint folder shown in the app.
- Quantized (INT8/FP8) inference and pitch-preserving time-stretch are not implemented; FP8 also needs newer tensor cores than an RTX 3060.
- No cloud inference, accounts, URL importing, or batch queue. One local job at a time.
- Prebuilt installers are currently Windows-only; Linux x86-64 can run from source (the Rust release ships a Linux CUDA binary); macOS is unsupported.

## Licence

- **This application code:** MIT (see `LICENSE`).
- **DeFormer code and model weights:** CC-BY-NC 4.0, © Meta Platforms, Inc. and affiliates. Not for commercial use without permission from the licensors.
- **DeFormer for Rust** (`mryolkis/deformer`, the prebuilt `engine/bin/deformer` binary bundled in the installer, fetched from the pinned release): CC-BY-NC 4.0; its `LICENSE` and `NOTICE` ship beside the binary in `engine/bin`. It is an independent Rust + CUDA adaptation of Meta's DeFormer inference code, not endorsed by Meta.
- **NVIDIA CUDA runtime / cuDNN redistributables:** downloaded by the Rust engine on first separation directly from NVIDIA's redistribution archives under NVIDIA's terms; not bundled.
- **uv (`uv.exe` bundled in the Windows installer)** creates the small wrapper Python environment (MIT / Apache-2.0). Python 3.12 is a uv-managed runtime (PSF License).
- **Third-party dependencies:** see `THIRD_PARTY_NOTICES.md`. Model weights and CUDA libraries are not distributed here.

Only process audio you have the right to use.
