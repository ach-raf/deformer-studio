# DeFormer Studio — product brief, research, and design

Design notes for the v0.1 release · 2026-12-20 · updated for the DeFormer DM-12 redesign

## 1. What we are building

**DeFormer Studio** is a 12-stem music workstation for the web and desktop (Tauri v2). It wraps Meta's
[DeFormer](https://github.com/facebookresearch/DeFormer) model in a focused, beautiful app that takes a stereo
song from "one file" to "twelve parts I can actually play with, learn from, and export."

Two ways to run it:

| | **Demo Studio** (any browser, zero setup) | **Local DeFormer engine** (desktop or web + engine) |
|---|---|---|
| Audio | Original 20-second 12-stem synthesized session, generated in the browser | Any local audio/video the engine's ffmpeg can decode |
| Separation | None claimed — the session ships pre-separated to make every mixer feature playable | Real DeFormer checkpoints (`M`, `S`, `paper`, `paper+adv`) on CUDA or CPU |
| Works offline | Yes, once the web app is loaded | Yes, model + engine live on your machine |
| Privacy | Nothing leaves the browser | Audio is posted only to `127.0.0.1` |

The app never pretends demo playback is DeFormer output. A **Demo edition** tag is always visible in the MIX scope while a demo session is open.

## 2. What DeFormer actually gives us

- One stereo mixture → **12 instrument-family stems in a single pass**:
  `drums, bass, vocals, piano, ac_guitar, e_guitar, wind, pitched_perc, keys, sitar, sfx, strings`.
- 44.1 kHz stereo, 4-second windows, overlap-add for any song length (mono is duplicated to stereo; other rates are resampled).
- Checkpoints: `deformer_m.pt` (152.5M params, 581.8 MB, best open release, 7.88 mean cSDR internal),
  `deformer_s.pt` (46.0M, 175.6 MB, fastest), `deformer_paper.pt` / `deformer_paper_adv.pt` (155.8M, paper models).
- Weights are **CC-BY-NC 4.0** (research / non-commercial) and are not redistributed in this repo; the setup script
  downloads them from `huggingface.co/facebook/DeFormer` and verifies the published SHA-256 checksums.
- Paper: *DeFormer: Latent-Based Music Source Separation Beyond Four Stems*, arXiv:2612.27220, ICLR 2027.

## 3. What the category does (and what we take from it)

| Product | Strengths worth matching | Gap we exploit |
|---|---|---|
| **Moises** | Practice suite: 27 stem types, pitch/tempo, chords, loops, metronome, polished mobile + web | Account + subscription, cloud processing, 12-stem granularity locked behind higher tiers |
| **LALAL.AI** | Huge format support, previews before full split, model picker, stem mixer, desktop app | Credit/minute model, cloud-first, limited free downloads |
| **UVR6** | Free, local, model catalog, ensemble, 14 audio tools, themes, CLI | Engineering-tool aesthetic, heavy setup, 4-stem focus |
| **StemDeck** | Local-first, DAW-style waveform mixer, mute/solo/faders, practice modes, guide mode | 6 stems, Demucs-class model, feature-dense interface |
| **StemCut** | Musician-first copy, clear 3-step flow, DAW pack export, karaoke presets | 4–6 stems, macOS-first |
| **AudioShake / StemRoller** | Batch workflow, fast cloud or local stems | Less emphasis on an inviting in-app listening/practice experience |

**Table stakes we ship:** drag-drop import, progress with real status, twelve channel strips with a focused-stem scope,
per-stem mute/solo/volume/pan, loop region, speed + transpose, metronome, listening scenes, mixdown and stems export,
checkpoint picker, saved takes, setup docs.

**Differentiators:**
1. **Twelve strips, not "other".** Every DeFormer stem gets its own colour cap, code, strip, scope trace and export.
2. **A studio you can try in one click.** The built-in 12-stem demo session works with no model, no account, no GPU.
3. **Honest local-first architecture.** Real DeFormer runs in a small FastAPI engine on `127.0.0.1`; the same web UI
   runs in a browser or inside Tauri, and Tauri can launch the engine for you.
4. **Looks like a studio instrument, not a SaaS dashboard.** A pale-celadon twelve-channel tabletop de-mixer — the
   **DeFormer DM-12** — with deep petrol keycaps, inset wells, a recessed petrol-black scope screen and signal-red
   keys. Depth comes from real elevation layers (raised body, sunken wells, recessed screen, keys that sink when
   pressed), not from flat cards.

## 4. Experience design — DeFormer DM-12

The direction is **DM-12**, a twelve-channel tabletop de-mixer. Form comes from the content: DeFormer turns one song
into twelve outputs, so the interface is one device with twelve strips and five hardware mode keys, not a web page
with tabs. Mockups and the direction record live in `design-mockups/` (gitignored).

- **Kind:** tabletop hardware instrument. Every surface is a layer — dark studio desk → pale celadon device body
  (raised, with a bottom edge) → inset wells → recessed petrol-black scope screen → raised deep-petrol keycaps and
  fader caps that sink into the body when pressed.
- **Palette — Celadon / Signal Red:** desk `oklch(0.205 0.023 205)`, celadon body `oklch(0.845 0.029 172)`, inset
  well `oklch(0.785 0.026 172)`, strip `oklch(0.875 0.024 172)`, petrol keys `oklch(0.275 0.02 205)`, ink text
  `oklch(0.215 0.016 205)`, signal red `oklch(0.57 0.221 27)` for primary keys and pressed LEDs, mint
  (`oklch(0.82 0.16 155)`) for online / loop LEDs, amber `oklch(0.82 0.15 80)` for busy states; scope screen
  `oklch(0.155 0.04 205)` with chalk traces `oklch(0.935 0.04 172)`. The twelve stem colours live on strip caps, the
  legend and the signal map. CSS tokens: `--signal`, `--signal-hi`, `--chalk`, `--mint`, `--amber`; keycap class
  modifier `.signal`.
- **Type:** **Barlow Condensed** (700–800) for keycaps, strip caps and section headings, **Barlow** for UI copy,
  **IBM Plex Mono** for readouts, scope labels and small print — all self-hosted via Fontsource.
- **Brand mark:** dark petrol rounded square `#11333a` with twelve chalk radial ticks `#f1f6f4` around a signal-red
  hub `#e02b20`; the same geometry drives `public/favicon.svg` and the Tauri app icons.
- **Navigation:** one device top with the `DEFORMER DM-12` plate, engine host readout and five hardware mode keys —
  **Load, Mix, Takes, Engine, Manual** — with an LED on the active face. The Engine key LED doubles as a live engine
  lamp (mint online, amber starting/checking, red offline).
- **LOAD face:** input bay with platter (tap to choose or drop a file on it), **Load demo** and **Choose a file**
  keys, plus a **Recent takes** tray: the session on the platter and the newest openable saved separations from
  the local engine (title, length, stems, model, relative time, quick **Open in Mix**), with **All takes** opening
  the Takes face. The tray loads as soon as the engine is online, not only when Takes is opened. Signal-map scope
  with one mix fanning into twelve labelled traces; checkpoint module (four model keys plus cSDR/params/download
  readout — a missing checkpoint shows a **Download** key with live progress, retry and cancel, and the local engine
  module's main key turns into **Download DeFormer-M** until it is installed); local engine module (status, input →
  windows → 12 stems flow, overlap and batch keys, **Separate 12 stems**); and the “Twelve, not four.” well with
  twelve keep toggles (All 12) and four facts.
- **MIX face:** recessed scope (timecode / session meta, **All 12 / Focus** trace keys, master VU). The default
  **All 12** view stacks every stem's real decoded peaks as colour bar traces on one shared timeline — twelve
  focusable lane codes (DRM … STR) on the left, one playhead and one loop region across all lanes; clicking a code
  focuses that stem, clicking the lanes seeks and dragging ≥6 px sets a loop. **Focus** brings back the large
  single-stem bar waveform. Then the control row (rewind, Play/Pause, Loop, scene keys, Export) → twelve vertical
  channel strips (colour cap focuses the stem and its lane; vertical fader, LED meter, dB readout, pan, M/S keys,
  quick stem take) → practice rail (loop 2 bars / Clear, speed, transpose, click + BPM).
- **Working state:** a separation takes over the MIX face with a recessed progress scope, twelve stem slots that
  light as windows finish, and honest copy about window timing; errors and cancellation stay on the same face.
- **Service panels:** **Takes** (summary tiles, demo card, saved jobs with reopen/delete, offline empty state),
  **Engine** (four checkpoint rows with Installed badges and an inline **Download** key + progress/cancel/retry on
  missing checkpoints, engine setup block, Engine URL form, three explainer cards, sources and licence), **Manual**
  (three moves, first five minutes, transport/loop/click definitions, exports, shortcuts, DeFormer notes and
  twelve-stem glossary).
- **Dialogs:** the output bay (mixdown / stem pack ZIP, 16/24/32-bit, whole song or loop, normalise) and the engine
  setup dialog share the celadon hardware-dialog style over a dimmed scrim.
- **Motion:** keys lose their bottom edge and sink 2–3 px on press; live meter bars and the demo progress readout
  animate; processing slots pulse as they light. All motion is disabled under `prefers-reduced-motion`.
- **Responsive:** desktop pins the device to the viewport (760–920 px tall). ≤1080 px the device grows with the page
  and strips become a horizontal snap scroller; ≤720 px modules stack; ≤380 px mode keys wrap. Verified 0 px
  horizontal overflow from 320 to 1440 px across every face and dialog.

## 5. Architecture

```
┌──────────────────────── React + Vite (src/) ─────────────────────────┐
│ faces: Load / Mix / Takes / Engine / Manual (DM-12 device shell)      │
│ audio: AudioEngine (Web Audio, 12 buses, transport, loop, click)      │
│        demoSession (OfflineAudioContext synth) · waveform peaks       │
│        export (WAV encoder + fflate zip)                              │
│ engineClient (REST, upload progress, polling)                         │
└───────────────▲───────────────────────────────────┬──────────────────┘
                │ Tauri invoke (desktop only)        │ fetch (localhost)
      ┌─────────┴────────┐                 ┌─────────▼──────────────┐
      │ src-tauri (Rust) │  spawn / stop   │ engine/ (FastAPI)      │
      │ window shell     │────────────────▶│ jobs · ffmpeg decode   │
      │ dialog + save    │                 │ DeFormer runner (CUDA) │
      └──────────────────┘                 └─────────┬──────────────┘
                                                     │
                                           vendored DeFormer + weights
```

**Engine API**

- `GET /api/health` → `{status, version, backend, device, gpu, vram_gb, runtime, cuda, ffmpeg, stems, models[], setup{cuda_ready, cuda_cache_dir, engine_binary, ...}}`
- `GET /api/models/downloads` → checkpoint download states; `POST /api/models/{id}/download` (streams from Hugging
  Face, verifies SHA-256, atomic rename); `POST /api/models/{id}/download/cancel`
- `GET /api/jobs` → recent jobs; `POST /api/jobs` (multipart `file`, `model`, `overlap`, `batch_size`, `stems`)
- `GET /api/jobs/{id}` → `{status, progress, stage, error, duration, sample_rate, stems[], peaks{}}`
- `POST /api/jobs/{id}/cancel`, `DELETE /api/jobs/{id}`
- `GET /api/jobs/{id}/stems/{stem}.wav`

**Security:** engine binds `127.0.0.1` only, accepts an origin allowlist from `DEFORMER_ALLOWED_ORIGINS`, validates job and
stem identifiers, never uses a shell for ffmpeg, and stores files under `engine/.data/jobs/<uuid>/`.

## 6. Non-goals for this pass

- No cloud accounts, payments, or hosted GPU inference.
- No YouTube/URL importing or downloading.
- No stem-level recording, MIDI transcription, chord detection, or AI mastering (future work; see README roadmap).
- Speed control is honest "tape" speed (playbackRate); independent pitch compensation without artifacts is left for a
  later Web Audio time-stretch module.
