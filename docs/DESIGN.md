# DeFormer Studio — product brief, research, and design

Design notes for the v0.1 release · 2026-12-20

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

The app never pretends demo playback is DeFormer output. A demo badge is always visible on demo sessions.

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

**Table stakes we ship:** drag-drop import, progress with real status, 12 waveform lanes, per-stem mute/solo/volume/pan,
loop region, speed + transpose, metronome, session presets, mixdown and stems export, model picker, library, setup docs.

**Differentiators:**
1. **Twelve lanes, not "other".** Every DeFormer stem gets its own color, icon, description, lane, and export.
2. **A studio you can try in one click.** The built-in 12-stem demo session works with no model, no account, no GPU.
3. **Honest local-first architecture.** Real DeFormer runs in a small FastAPI engine on `127.0.0.1`; the same web UI
   runs in a browser or inside Tauri, and Tauri can launch the engine for you.
4. **Looks like a studio instrument, not a SaaS dashboard.** Warm bone paper and ink hairlines with an ultramarine
   signal colour; the transport, mixer and signal map are a dark hardware console slab; expanded display type,
   hard-edged controls, real waveform data.

## 4. Experience design

- **Kind:** music production tool. "Paper & console": light, warm bone-paper chrome around near-black hardware
  console slabs (transport, mixer, signal map, processing readout).
- **Palette:** paper `#ece6d8`, raised sheet `#f5f1e6`, ink `#14130e`, muted `#67624f`, hairline rules at 18% ink;
  signal blue `#1f35e0` for primary actions and links, live chartreuse `#d9f43f` for engaged/playing states; console
  slab `#15140f` with cream text `#efe9d9`; semantic green/amber/red for status; 12-hue stem spectrum kept for stems.
  Hard 1.5px ink borders, 2px radii, offset block shadows instead of glows and gradients.
- **Type:** Archivo Variable at expanded widths for display headings, IBM Plex Sans variable for UI, IBM Plex Mono
  for labels and timecode — all self-hosted via Fontsource.
- **Navigation:** single top masthead with the wordmark, numbered tabs (Studio, Library, Models, Field guide), engine
  status readout and Import audio; collapses to a fixed bottom tab bar at 1040px and below.
- **Pre-session Studio:** editorial hero, big drop zone, "Open demo session", engine bay with model/quality controls.
- **Studio:** session header → transport & practice strip → DAW grid (channel controls left, 12 waveform lanes right).
  Waveforms are canvas-rendered from actual decoded audio peaks; playhead is a separate overlay canvas.
- **Export dialog:** mixdown or stem pack (zip), WAV 16/24-bit or 32-bit float, full track or loop region.
- **Engine offline path:** explains what is needed and offers copyable setup commands; demo stays available.
- **Motion:** entrance rise on load, hover lift with offset block shadows on primary controls, animated live meters
  and waveform lanes, segmented LED-style progress and master meter. Respect `prefers-reduced-motion`.

## 5. Architecture

```
┌──────────────────────── React + Vite (src/) ─────────────────────────┐
│ views: Landing / Studio / Library / Models / Guide                    │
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

- `GET /api/health` → `{status, version, device, gpu, torch, cuda, ffmpeg, stems, models[], setup}`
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
