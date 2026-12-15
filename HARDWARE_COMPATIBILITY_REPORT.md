# KathaStudio AI — Hardware Compatibility & Model Licensing Report

Generated from live inspection of this workstation before installing large local AI model dependencies.

---

## 1. Detected Machine Hardware

| Component | Measured Value | MuseTalk 1.5 Requirement | Status |
| :--- | :--- | :--- | :--- |
| **CPU** | `Intel(R) Core(TM) i3-6006U CPU @ 2.00GHz` (2 Cores / 4 Threads) | Multi-core x86_64 | **Below Recommended** (slow for video diffusion) |
| **System RAM** | **7.87 GB** total | 16 GB+ recommended (8–12 GB needed for CPU FP32 UNet + VAE + Whisper) | **Marginal / High OOM Risk on CPU** |
| **Dedicated NVIDIA GPU** | **None detected** (`nvidia-smi` not found) | NVIDIA CUDA GPU (e.g., RTX 3060 / 4060 / V100) | **Missing** |
| **VRAM** | **0 GB CUDA VRAM** (`Intel HD Graphics 520`, 1 GB shared) | Minimum 4 GB VRAM (FP16), 8 GB+ recommended | **Incompatible with CUDA FP16** |
| **CUDA Toolkit (`nvcc`)** | **Not installed** | CUDA 11.8 or 12.1+ | **Missing** |
| **FP16 Acceleration** | **Unsupported on CPU / Intel HD 520** | CUDA FP16 | **Unavailable** |
| **Disk Space (`F:\`)** | **682.95 GB free** (`C:\` has 29.89 GB free) | ~12–15 GB (Python 3.10 venv + PyTorch + MuseTalk 1.5 weights) | **Sufficient on `F:\`** |
| **Python Installations** | Python **3.12.10** installed; Python **3.10.11** available via `winget` | Dedicated **Python 3.10** venv for MuseTalk 1.5 | **Needs `Python.Python.3.10` install** |
| **FFmpeg & Git** | FFmpeg `9.0.2`, Git `2.41.0` | FFmpeg + Git | **Ready** |

---

## 2. Compatibility Verdict

- **Can this machine run Piper TTS (Hindi/English), Edge TTS, FFmpeg MP4 Export, Story/Scene Generation, and Three.js 2.5D Preview?**
  **Yes — smoothly.** Piper TTS (ONNX CPU inference), FFmpeg H.264 rendering, and Three.js WebGL preview all run cleanly on this machine.
- **Can this machine run MuseTalk 1.5 Local Lip-Sync Fast?**
  **No — NOT recommended on this hardware for production speed:**
  1. MuseTalk 1.5 is designed for **NVIDIA CUDA GPUs with FP16** (>= 4 GB VRAM minimum; ~7.5 GiB typical).
  2. With **no NVIDIA GPU**, MuseTalk must fall back to **CPU FP32**, where loading the ~3.4 GB UNet + SD VAE + Whisper + face detection models consumes most or all of the **7.87 GB system RAM**, risking out-of-memory failures and taking **tens of minutes per few seconds of video** (we will never claim CPU generation is fast).
  3. Recommended target for MuseTalk 1.5 GPU inference: **NVIDIA RTX 3060 (12 GB) / RTX 4060 (8 GB)+** with **16 GB+ system RAM** and CUDA 11.8/12.1.

---

## 3. Model & Dependency Licensing Audit

| Engine / Component | Code License | Weights / Dataset License | Commercial Use Status |
| :--- | :--- | :--- | :--- |
| **MuseTalk 1.5** (`TMElyralab/MuseTalk`) | MIT License | MuseTalk v1.5 UNet weights permit commercial use; verify upstream components (`sd-vae-ft-mse` MIT, `whisper` MIT, `dwpose` Apache-2.0, `s3fd` check required) | **Permitted (verify S3FD/upstream)** |
| **Wav2Lip** (`Rudrabha/Wav2Lip`) | Custom / Research | Official pretrained weights (`wav2lip.pth`, `wav2lip_gan.pth`) are trained on **Oxford LRS2** (BBC TV data) — **strictly non-commercial** | **RESTRICTED — Disabled by default** |
| **Piper TTS** (`rhasspy/piper`) | MIT License | Voices follow open licenses (e.g., Hindi `hi_IN-pratham-medium` / `hi_IN-rohan-medium` MIT/CC0/open) | **Permitted (Free Local)** |
| **Edge TTS** (`edge-tts`) | LGPL-3.0 | Microsoft online speech endpoint (free to call, requires internet, no SLA) | **Optional free internet fallback** |
| **FFmpeg** (`Gyan.FFmpeg.Essentials`) | GPLv3 (Essentials build) | N/A | **Verify GPL compliance for closed distribution** |
