# Third-party notices

DeFormer Studio builds on work by others. This file summarizes the main components; it is not a substitute for the full licence texts shipped with each package.

## Models and research code

- **DeFormer** — *DeFormer: Latent-Based Music Source Separation Beyond Four Stems*, Or Tal and Yossi Adi (Meta Platforms, Inc. and affiliates), ICLR 2027, arXiv:2612.27220.
  - Code: https://github.com/facebookresearch/DeFormer
  - Weights: https://huggingface.co/facebook/DeFormer
  - Licence: **CC-BY-NC 4.0** (Attribution-NonCommercial 4.0 International).
  - A source copy of the Python package is vendored at `engine/vendor/DeFormer/` with its original `LICENSE`, `pyproject.toml`, `README.md` and `CITATION.cff`. Checkpoints are downloaded by the user from Hugging Face and are not included in this repository. The application's UI names the model, links to the official sources, and does not imply endorsement by Meta.
  - `engine/fast_attention.py` is adapted from DeFormer pull request #5, “Add fast attention for inference” by 0xDELUXA (https://github.com/facebookresearch/DeFormer/pull/5), and remains under CC-BY-NC 4.0.

## Runtime and tooling

| Component | Use | Licence |
|---|---|---|
| PyTorch / torchaudio | Model inference | BSD-3-Clause |
| triton-windows (optional) | Compiled norm+RoPE attention (`torch.compile` backend on Windows) | MIT |
| Hugging Face `transformers`-free model hosting / Hub | Checkpoint download | Model licence CC-BY-NC 4.0 |
| FastAPI, Starlette, Pydantic, Uvicorn, python-multipart | Local engine HTTP API | MIT / BSD-3-Clause |
| SoundFile / libsndfile | WAV I/O | BSD-3-Clause / LGPL-2.1 (libsndfile) |
| NumPy | Audio arrays | BSD-3-Clause |
| FFmpeg | Decoding MP3/M4A/video and optional user workflows | LGPL/GPL depending on build; invoked as a separate executable |
| imageio-ffmpeg | Bundled FFmpeg binary used when FFmpeg is not on PATH | BSD-2-Clause (wrapper); bundled FFmpeg follows its build licence |
| uv (`uv.exe` bundled in the Windows installer) | Creates the private Python environment on first run and installs dependencies | MIT / Apache-2.0 |
| Python 3.12 (downloaded as a uv-managed runtime) | Private engine interpreter | PSF License |
| React, React DOM | UI | MIT |
| Vite, TypeScript, Vitest, Playwright | Build and verification tooling | MIT / Apache-2.0 |
| Tauri, tauri-plugin-dialog, tauri-plugin-log | Desktop shell | MIT / Apache-2.0 |
| Rust crates (serde, base64, etc.) | Desktop shell | MIT / Apache-2.0 |
| fflate | ZIP stem packs | MIT |
| lucide-react | UI icons | ISC |
| Fontsource fonts: Archivo Variable, IBM Plex Sans Variable, IBM Plex Mono | Self-hosted UI typography | SIL Open Font License 1.1 |

## Audio content

The built-in demo session “Twelvefold Drive” is original music synthesized procedurally in `src/lib/demoSession.ts`; it contains no samples or recordings from third parties.

Only process audio you own or have permission to process. You are responsible for complying with copyright law and the terms of any service you use.
