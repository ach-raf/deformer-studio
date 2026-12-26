# Third-party notices

DeFormer Studio builds on work by others. This file summarizes the main components; it is not a substitute for the full licence texts shipped with each package.

## Models and research code

- **DeFormer** - *DeFormer: Latent-Based Music Source Separation Beyond Four Stems*, Or Tal and Yossi Adi (Meta Platforms, Inc. and affiliates), ICLR 2027, arXiv:2612.27220.
  - Code: https://github.com/facebookresearch/DeFormer
  - Weights: https://huggingface.co/facebook/DeFormer
  - Licence: **CC-BY-NC 4.0** (Attribution-NonCommercial 4.0 International).
  - The DeFormer Python package is no longer vendored in this repository. Checkpoints are downloaded by the user from Hugging Face and are not included in this repository. The application's UI names the model, links to the official sources, and does not imply endorsement by Meta.
- **DeFormer for Rust** - independent Rust + CUDA adaptation of the DeFormer inference code by mryolkis (https://github.com/mryolkis/deformer), pinned release `v0.1.1-rc.5`.
  - Licence: **CC-BY-NC 4.0**. Its `LICENSE` and `NOTICE` are bundled next to the binary in `engine/bin/` (not committed; fetched and SHA-256 verified by `scripts/fetch-engine.mjs`).
  - Changes: new Rust implementation using cudarc, cuFFT, cuDNN, cuBLASLt and custom CUDA kernels for attention, selective decoding, audio resampling and file I/O, a command-line interface, a desktop interface and mix export. No endorsement by Meta is implied.
  - The Rust binary downloads missing NVIDIA runtime libraries on first use; see below. No pretrained weights are included in its release archive.

## Runtime and tooling

| Component | Use | Licence |
|---|---|---|
| DeFormer for Rust (`deformer.exe` / `deformer`, bundled in the Windows installer) | Model inference | CC-BY-NC 4.0 |
| NVIDIA CUDA 12.1.1 runtime / NVRTC / cuBLAS / cuFFT and cuDNN 9.1 redistributables (downloaded by the Rust engine on first separation, not bundled) | GPU inference libraries | NVIDIA software licence / redistribution terms (see the `LICENSE`/`NOTICE` shipped by `mryolkis/deformer` and NVIDIA's redistributable EULA) |
| FastAPI, Starlette, Pydantic, Uvicorn, python-multipart | Local engine HTTP wrapper | MIT / BSD-3-Clause |
| SoundFile / libsndfile | Reading written WAV metadata | BSD-3-Clause / LGPL-2.1 (libsndfile) |
| NumPy | Wrapper dependency | BSD-3-Clause |
| FFmpeg | Decoding optional formats (OPUS/AIFF/WMA/video) and user workflows | LGPL/GPL depending on build; invoked as a separate executable |
| imageio-ffmpeg | Bundled FFmpeg binary used when FFmpeg is not on PATH | BSD-2-Clause (wrapper); bundled FFmpeg follows its build licence |
| uv (`uv.exe` bundled in the Windows installer) | Creates the small private Python wrapper environment on first run and installs dependencies | MIT / Apache-2.0 |
| Python 3.12 (downloaded as a uv-managed runtime) | Private wrapper interpreter | PSF License |
| Hugging Face Hub | Checkpoint download | Model licence CC-BY-NC 4.0 |
| React, React DOM | UI | MIT |
| Vite, TypeScript, Vitest, Playwright | Build and verification tooling | MIT / Apache-2.0 |
| Tauri, tauri-plugin-dialog, tauri-plugin-log | Desktop shell | MIT / Apache-2.0 |
| Rust crates (serde, base64, etc.) | Desktop shell | MIT / Apache-2.0 |
| fflate | ZIP stem packs | MIT |
| lucide-react | UI icons | ISC |
| Fontsource fonts: Barlow Condensed, Barlow, IBM Plex Mono | Self-hosted UI typography | SIL Open Font License 1.1 |

## Audio content

The built-in demo session "Twelvefold Drive" is original music synthesized procedurally in `src/lib/demoSession.ts`; it contains no samples or recordings from third parties.

Only process audio you own or have permission to process. You are responsible for complying with copyright law and the terms of any service you use.
