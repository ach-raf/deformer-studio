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
3. For your own songs, press the **Engine** mode key and click **Start engine**. On first run the app downloads a private Python 3.12 environment, PyTorch (CUDA 12.8 when an NVIDIA GPU is detected, otherwise CPU), the engine stack and the default **DeFormer-S** checkpoint (several GB on NVIDIA, less on CPU; internet required, one time) into `%LOCALAPPDATA%\studio.deformer.desktop\engine`. No admin rights are needed.
4. On the **Load** face, drop a WAV, FLAC, OGG, MP3, M4A or supported video file on the platter — or press **Choose a file** / **Separate 12 stems** — and the separation starts on the local engine.

An NVIDIA GPU with 10 GB+ VRAM is strongly recommended for real separation; CPU inference works but is much slower. Windows 10/11 x64 is required (the installer bootstraps WebView2 if it is missing). Each release includes a `.sha256` checksum next to the installer.

## What you get

The interface is a **DeFormer DM-12**: a pale celadon, twelve-channel tabletop de-mixer with deep petrol hardware keys, signal-red accents, a recessed scope screen and five hardware mode keys — **Load, Mix, Takes, Engine, Manual**.

- **Load face** - the input bay: drop a song on the platter (or tap it), **Load demo** / **Choose a file**, a **Recent takes** tray listing the session on the platter and the newest saved takes with one-click **Open in Mix** (and **All takes** for the full list), a signal map showing one stereo mix fanning out into twelve labelled traces, the checkpoint module (four model keys + readout, with a **Download** key for missing checkpoints), the local engine module (status, input → windows → stems flow, overlap/batch keys, **Separate 12 stems**), and the "Twelve, not four." well with twelve keep toggles.
- **Built-in 12-stem demo session** — “Twelvefold Drive”, a 20-second original piece synthesized in the browser. It uses the same buffers, waveforms, transport, mixer and export code as a real separation, so the whole app works with zero setup. Demo sessions are always tagged **Demo edition** on the scope.
- **Real DeFormer engine** — a small FastAPI service on `127.0.0.1:8765` that runs the official DeFormer checkpoints (`S`, `M`, `paper`, `paper+adv`) on CUDA or CPU, with progress, cancellation, job history and persistence. The Engine key LED doubles as an engine lamp (mint online, amber busy, red offline).
- **Twelve-strip mixer (Mix face)** - a recessed scope showing all twelve stems' real waveform peaks at once as stacked colour lanes on one shared timeline (click to seek, drag across to set a loop, click a lane code to focus that stem, master VU) with an **All 12 / Focus** trace key to switch to the large single-stem waveform, transport keys, scene keys, twelve vertical channel strips (colour cap focuses the stem; fader, LED meter, dB readout, pan, Mute/Solo, quick single-stem WAV take) and a practice rail.
- **Practice tools** — loop region (drag across the scope wave, the Loop key, or “2 bars”), tape speed 0.50×–1.25×, transpose ±7 semitones, click track with editable BPM, keyboard shortcuts.
- **Listening scenes** — Full mix, Rhythm, Band, Cinematic, Voice + strings, plus a Custom chip when you solo by hand.
- **Export** — the output bay: mixdown WAV or a stem-pack ZIP, 16-bit PCM / 24-bit PCM / 32-bit float, whole song or loop region, optional −1 dBFS mixdown normalization. Native Save dialog in Tauri; regular download on the web.
- **Takes** - saved separations from the local engine: reopen in Mix or delete without re-running the model; the demo card is always there. The **Load** face's Recent takes tray surfaces the newest ones automatically once the engine is online.
- **Engine** - compare the four checkpoints with the numbers from Meta's model card, pick the default, download missing checkpoints in-app with live progress (cancel/retry; SHA-256 verified from Hugging Face, CC-BY-NC 4.0), manage the engine connection and URL, and read the sources under the hood.
- **Manual** — three moves, the first five minutes, transport/export details, keyboard shortcuts, the twelve-stem glossary and DeFormer facts.
- **Working state** — a running separation takes over the Mix face with a recessed progress scope, the twelve stem slots filling as windows finish, and honest timing notes.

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

Requirements: Python 3.12, [uv](https://docs.astral.sh/uv/), and an NVIDIA GPU for comfortable speed. `ffmpeg` on PATH is optional: the engine falls back to the binary bundled with the `imageio-ffmpeg` package for MP3/M4A/video input.

```powershell
# Windows: creates engine/.venv, installs PyTorch + engine deps, downloads and verifies deformer_s.pt
pwsh -File scripts/setup-engine.ps1
# Want the highest-quality (slower) checkpoint as well?
pwsh -File scripts/setup-engine.ps1 -Model deformer_m.pt -SkipVenv

# Start the engine, then keep it running while you use the app
pnpm engine
```

```bash
# Linux / macOS
bash scripts/setup-engine.sh              # installs deformer_s.pt
pnpm engine
```

Then press **Recheck connection** on the **Engine** face (or refresh the app). The status pill and the Engine key LED turn green. Pick a checkpoint and stems to keep on the **Load** face, drop a song on the platter, and watch the working state on the **Mix** face while DeFormer works through its 4-second windows.

Use `-Cpu` on Windows (or pass `--cpu` / set `DEFORMER_CPU=1` on Unix) for a CPU-only PyTorch build. Install more checkpoints any time from the app - select a missing checkpoint on **Load** or press **Download** on its row on the **Engine** face (engine v0.2.0+) - or with `pwsh -File scripts/setup-engine.ps1 -Model deformer_m.pt -SkipVenv`. Checkpoint URLs and SHA-256 checksums live in [`engine/checkpoints.json`](engine/checkpoints.json).

### Engine configuration

| Variable | Default | Purpose |
|---|---|---|
| `DEFORMER_PORT` | `8765` | Port the local engine binds on `127.0.0.1` |
| `DEFORMER_DEVICE` | auto (`cuda` if available) | `cuda`, `cuda:0`, or `cpu` |
| `DEFORMER_ALLOWED_ORIGINS` | local dev + Tauri origins | Comma-separated CORS allowlist; set this when hosting the web build on another domain |
| `DEFORMER_CHECKPOINT_DIR` | `engine/.data/checkpoints` | Where `.pt` checkpoints live |
| `DEFORMER_DATA_DIR` | `engine/.data` | Jobs, converted inputs, logs |
| `DEFORMER_MAX_UPLOAD_MB` | `1024` | Maximum upload size |
| `DEFORMER_SLOT_CHUNK` | auto by VRAM | Slots decoded per pass in low-memory mode (`2` on 12 GB cards; `full` forces the reference forward) |
| `DEFORMER_ATTN_CHUNK` | `16` | Frequency/time rows per axial-attention chunk in the De-Mix bottleneck |
| `DEFORMER_MLP_CHUNK` | `24` | Frequency slices per expand/MLP/contract chunk |
| `DEFORMER_FUSION_CHUNK` | `64` | Frequency rows per decoder fusion chunk |
| `DEFORMER_FAST_ATTENTION` | `1` | Fused QK-RMSNorm + FIS-RoPE attention in the projection dtype (faster, rounding-level difference from reference); `0` restores the reference attention exactly |
| `DEFORMER_COMPILE_NORM` | `auto` | `torch.compile` (Inductor/Triton) of the fused norm+RoPE on CUDA with `triton` installed and ≥10 GB VRAM; `0` disables, falls back to eager on any failure |
| `DEFORMER_PYTHON` | engine `.venv` Python | Python interpreter the desktop app launches |
| `DEFORMER_ENGINE_DIR` | app data folder (installed) / `engine` (checkout) | Engine folder override |
| `DEFORMER_UV` | bundled `uv.exe` | Installer used by first-run setup |
| `VITE_DEFORMER_ENGINE_URL` | `http://127.0.0.1:8765` | Default engine URL baked into a web build |

### Performance and memory

DeFormer is small in parameters but heavy in compute: every 4-second window expands the latent into 12 slot streams (≈388k tokens) and runs them through 6 (DeFormer-S) or 12 (DeFormer-M) axial-attention blocks of width 512/768, then decodes the slots. That is tens of TFLOPs per window, so speed is bound by GPU compute, not by the 176 MB / 582 MB checkpoint size.

Four optimizations are in the engine:

1. **Chunked low-memory forward** (`low_memory_forward`) — the reference forward keeps whole-batch activations and exceeds 12 GB on DeFormer-M (and hits 9.5 GB peak on DeFormer-S), so the independent frequency/time axes of the bottleneck attention/MLP and the decoder fusion layers are processed in chunks, and slots are decoded in groups of 2–4. It keeps the reference's physical tensor layout for the residual stream. With reference attention, chunking matches the reference to ~1e-7 relative on a miniature DeFormer (`scripts/verify_engine.py`).
2. **Fused norm+RoPE attention** (`engine/fast_attention.py`, adapted from upstream DeFormer PR #5) — under bf16 autocast the reference `JointAttention` promotes queries and keys to fp32 for QK-RMSNorm and FIS-RoPE and then casts them back; the fused path applies both in bf16 (only reductions and rotary factors in fp32). It is the single biggest win for the long attention sequences: S 6.3 → 4.4 s, M 16–18 → 12.3 s per window, with rounding-level output differences.
3. **Compiled norm+RoPE** — when `triton` is installed and the GPU has ≥10 GB VRAM, that fused norm+RoPE runs through `torch.compile`: S 4.4 → 3.6 s, M 12.3 → 10.3 s per window, at the cost of about 2 GB extra workspace and a few seconds of one-time compilation on the first window. It falls back to eager fused attention when Triton is absent or compilation fails. Compiling whole attention blocks was slower on this GPU (8.9 s/window for S), so only the norm+RoPE is compiled.
4. **Subset decoding** — when you keep fewer than 12 stems, the decoder only runs those slots (the De-Mix bottleneck still evaluates all 12 because slots attend to each other). Decoding 4 stems instead of 12 saves ~19% on DeFormer-S (3.6 vs 4.5 s). Batch size 2+ gave under 3% speedup and doubles VRAM, so batch 1 is the default.

Measured on the development machine's RTX 3060 12 GB (torch 2.11.0+cu128, 4-second windows, batch 1, best of 3):

| Checkpoint | Time per window | Peak allocated | Peak reserved | 2-minute song (59 windows, 50% overlap) |
|---|---|---|---|---|
| DeFormer-S (default) | **~3.6 s** | 4.1 GB | 5.3 GB | **~3.6 min** |
| DeFormer-M | **~10.3 s** | 6.1 GB | 7.4 GB | ~10.1 min |

- Without compiled norm+RoPE (no Triton, or VRAM under 10 GB): DeFormer-S ~4.4 s, 2.2 GB / 3.0 GB; DeFormer-M ~12.3 s, 3.8 GB / 5.0 GB.
- Progress from the first working build: DeFormer-S 6.3 s → 3.6 s (1.75×), DeFormer-M 16–18 s → 10.3 s (~1.6×). The default checkpoint is DeFormer-S, so a 2-minute song went from ~16 minutes to ~3.6 minutes (~4.5×); choosing **Fast (25% overlap)** instead of Balanced drops 59 windows to 40, giving ~2.4 minutes with DeFormer-S.
- Overlap is the other big lever: 50% overlap runs up to two windows per 4 seconds of audio; 25% overlap uses ~⅓ fewer windows (“Fast”, slightly harder joins), 75% costs 50% more (“Fine”).
- The unmodified reference path hit 9.5 GB allocated / 13.4 GB reserved for S and thrashed shared memory for 8+ minutes on M without completing a window. Chunk sizes are tunable with the `DEFORMER_*_CHUNK` variables above. FP16 instead of BF16 gave no speedup, and bf16-resident bottleneck buffers saved only ~1.5% (not used).

```powershell
# Verify chunked, fused-attention and subset-decode paths vs the reference (miniature model on CPU, a few seconds)
engine\.venv\Scripts\python.exe scripts\verify_engine.py
# Benchmark on your GPU (set DEFORMER_FAST_ATTENTION=0 / DEFORMER_COMPILE_NORM=0 to measure ablations)
engine\.venv\Scripts\python.exe scripts\benchmark_engine.py --model deformer_s --chunk 2 --attn-chunk 16 --mlp-chunk 24 --fusion-chunk 64
```

## Desktop app (Tauri v2)

```bash
pnpm install
pnpm engine                      # optional: or let the desktop app install/launch the engine
pnpm desktop:dev                 # Tauri dev window, auto-starts engine/.venv if present
pnpm desktop:build               # Windows installer (.exe) in src-tauri/target/release/bundle/nsis
```

`desktop:build` fetches the pinned `uv.exe` automatically (see `scripts/fetch-uv.mjs`) and builds the NSIS installer. The Rust side (`src-tauri/src/engine.rs`) handles:

- **Engine lifecycle** — `start_engine` resolves the engine folder (explicit `DEFORMER_ENGINE_DIR`, project checkout in development, or the per-user app data folder for installed builds), copies the bundled engine sources into place on first run/update, starts `uvicorn server:app` on `127.0.0.1` without a console window, logs to `engine.log`, and does not spawn a duplicate if one is already listening.
- **First-run engine setup** — when the installed app has no `.venv`, clicking **Start engine** launches the bundled `scripts/bootstrap-engine.ps1` with the bundled `uv.exe`. It installs a private Python 3.12, PyTorch (CUDA 12.8 if `nvidia-smi` is present, otherwise CPU), the engine dependencies and `deformer_s.pt`, writes progress to `setup-status.json`, and the UI polls `engine_setup_status`. Automatic startup never starts this multi-GB download on its own.
- **Shutdown** — stops the engine (and any in-progress setup) this app instance launched when the window closes.
- **Native export** — `save_export_file` writes a base64-decoded WAV/ZIP to the path chosen in the native save dialog.

The installer bundles `uv.exe`, the engine source, the vendored DeFormer package and the bootstrap script; it does not bundle Python, PyTorch or checkpoint weights. On Linux/macOS, use the source setup (`scripts/setup-engine.sh`) and `pnpm desktop:dev`; release builds are currently produced for Windows.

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
  AudioEngine (Web Audio, 12 buses, transport, native-loop sync, click)
  demoSession (OfflineAudioContext synth) · waveform peaks · WAV/ZIP export
  EngineClient (upload progress via XHR, polling, stem download)
        │ Tauri invoke (optional)             │ fetch http://127.0.0.1:8765
  src-tauri (Rust)                           engine/ (FastAPI)
    window shell · engine lifecycle            jobs, CORS allowlist, ffmpeg decode
    first-run setup + native save              DeFormer runner on CUDA/CPU
                                                    │
                                               vendored DeFormer + checkpoints
```

### Engine API

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/health` | Device, GPU, torch/CUDA, ffmpeg, available checkpoints, paths |
| `GET` | `/api/jobs` | Newest jobs first (up to 60) |
| `POST` | `/api/jobs` | Multipart: `file`, `model`, `overlap`, `batch_size`, `stems` (JSON array) → `202 {job_id}` |
| `GET` | `/api/jobs/{id}` | Status, stage, progress, window counts, error, duration, stems |
| `POST` | `/api/jobs/{id}/cancel` | Requests cancellation between overlap-add batches or stem writes |
| `DELETE` | `/api/jobs/{id}` | Removes job metadata and its stem files |
| `GET` | `/api/jobs/{id}/stems/{stem}.wav` | 24-bit WAV stem (only when finished) |

Only one job runs at a time so GPU memory stays predictable. Jobs persist as `engine/.data/jobs/<id>/job.json`; interrupted jobs are marked as error on the next engine start. Uploaded inputs are decoded with ffmpeg (or the bundled `imageio-ffmpeg` binary) when needed and deleted after completion. See [`docs/ENGINE.md`](docs/ENGINE.md) for the full engine guide.

The engine's runner (`engine/runner.py`) mirrors `deformer.inference.Separator.separate_tensor` — same window starts, floored Hann overlap-add, resampling, mono-to-stereo handling — and adds per-batch progress and cancellation checks. It uses the chunked low-memory forward, fused/compiled attention norm+RoPE and subset decoding described above.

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
- **How new is the architecture?** Very new: the paper and code appeared four days before this app's build, so there are no third-party ports, distilled variants or speed-optimized forks to borrow from yet. It is also not built from nothing — its band-split sparse convolutional encoder/decoder comes from SCNet (ICASSP 2024), and its attention uses RoPE-style positional encoding (the RoFormer line); DeFormer's own contributions are the **De-Mix bottleneck** (expanding one mixture latent into 12 slot streams that interact through axial time/frequency attention) and the **Fusion decoder** (a shared decoder with per-slot readouts and a per-slot final up-sampler). The first community inference optimizations were upstream PR #4 (low-memory) and PR #5 (fused attention), both opened on 20 Dec 2026; `engine/fast_attention.py` is adapted from PR #5.
- Why the first build was slow: the reference path keeps fp32 residual tensors and whole-batch activations, which exceed 12 GB and thrash shared memory on a consumer card; and under autocast the attention still promotes Q/K to fp32 for norm and rotary embedding on every long-sequence call. The optimizations above fix both. Further gains would need lower-precision quantized matmuls (not done: quality risk) or a smaller/retrained model, since the remaining time is real tensor-core work in attention and MLP.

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
                     ProcessingView, ExportDialog, ModelsView, LibraryView, GuideView, EngineModal, ...
  lib/               audioEngine, demoSession, wav, engineClient, storage, tauri, format, waveform
  data/stems.ts      Stem metadata, colors, presets, model catalog
  styles.css         Design tokens + all component styles (responsive)
engine/              FastAPI engine, runner, vendored DeFormer, checkpoints manifest, local data (gitignored)
src-tauri/           Rust/Tauri v2 shell, capabilities, icons, engine lifecycle + first-run setup
scripts/             setup-engine.ps1/.sh, bootstrap-engine.ps1, fetch-uv.mjs, start-engine.ps1/.mjs, smoke tests, benchmarks
tests/               Vitest unit tests (WAV encoding, mixdown, stem packs, helpers)
docs/                DESIGN.md, ENGINE.md, screenshots/
.github/workflows/   ci.yml, release.yml
```

## Verify

```bash
pnpm typecheck        # tsc -b
pnpm test             # Vitest: WAV encoder, mixdown rules, stem pack ZIP, helpers
pnpm check            # typecheck + tests + production web build
pnpm smoke            # Playwright-driven UI smoke test (needs Chrome/Edge and `pnpm dev`)
pnpm smoke:engine     # end-to-end real DeFormer job via the local engine (engine must be running; uses DeFormer-S)
engine/.venv/Scripts/python.exe scripts/verify_engine.py      # chunked / fused-attention / subset decode vs reference
engine/.venv/Scripts/python.exe scripts/benchmark_engine.py   # per-window time + VRAM on your GPU
cd src-tauri && cargo check
```

`pnpm smoke` walks every DM-12 face: Load (platter, signal map, checkpoint/engine keys, stem toggles, drag veil, MIX refusal), Mix (click-seek and drag-loop on the scope, play/pause, focus, solo/mute, scene keys, fader keyboard + double-click reset, practice rail, quick stem take), the output bay (mixdown WAV + 2-stem ZIP downloads), Takes, Engine, Manual, the offline engine dialog, a mocked online engine (online Load/Engine/Takes, a running separation and its cancellation) and horizontal-overflow checks at 390 px and 768 px.

## Known limits & next steps

- **Tape speed is not pitch-preserving.** Speed and transpose both change `playbackRate`; the Manual explains that speed follows the tape rule. True time-stretch is future work.
- BPM is manual for real songs (96 BPM demo preset; 100 BPM default for real jobs). Tempo/key/chord detection, MIDI export, recording and karaoke are not included.
- 32-bit float export keeps samples above 0 dBFS; 16/24-bit exports clip at full scale unless “Normalize mixdown” is enabled.
- Long songs are held decoded in memory for instant mixing; very long tracks use lots of RAM.
- DeFormer is still compute-heavy on consumer GPUs: on an RTX 3060 12 GB, DeFormer-S takes ~3.6 s and DeFormer-M ~10.3 s per 4-second window — roughly 2 minutes (S) or 6.5 minutes (M) of GPU time per minute of audio at 50% overlap, i.e. ~3.6 min for a 2-minute song with the default S, or ~2.4 min with 25% overlap. An H100-class GPU is what Meta benchmarked on. For long songs, keep DeFormer-S and consider 25% overlap.
- The first-run engine installer always downloads DeFormer-S. DeFormer-M and the paper checkpoints can be added later as `.pt` files in the checkpoint folder shown in the app.
- Quantized (INT8/FP8) inference and pitch-preserving time-stretch are not implemented; FP8 also needs newer tensor cores than an RTX 3060.
- No cloud inference, accounts, URL importing, or batch queue. One local job at a time.
- Prebuilt installers are currently Windows-only; other platforms run from source.

## Licence

- **This application code:** MIT (see `LICENSE`).
- **DeFormer code and model weights:** CC-BY-NC 4.0, © Meta Platforms, Inc. and affiliates. The vendored copy under `engine/vendor/DeFormer` keeps its original licence. Not for commercial use without permission from the licensors. `engine/fast_attention.py` is adapted from DeFormer PR #5 and remains under CC-BY-NC 4.0 as well.
- **Triton for Windows (`triton-windows`)** is installed by setup as an optional dependency for compiled attention (MIT).
- **Third-party dependencies:** see `THIRD_PARTY_NOTICES.md`. Model weights are not distributed here.

Only process audio you have the right to use.
