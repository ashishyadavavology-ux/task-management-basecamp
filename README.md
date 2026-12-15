# KathaStudio AI – Story to Cinematic Video Studio

KathaStudio AI is a modular, production-ready story-to-video creative studio where creators can write stories in **Hindi, English, or any Unicode language**, upload custom character reference sheets and scene artwork, animate scenes in **Three.js 2.5D Cinematic Mode** or **AI Image-to-Video**, generate voice narration and synchronized subtitles, mix background music, and export final **H.264 MP4** videos via **FFmpeg**.

---

## Architecture Overview

- **Frontend (`frontend/`)**: React 19 + Vite + TypeScript + Tailwind CSS v4 + **Three.js** WebGL cinematic stage.
- **Backend (`backend/`)**: Python 3.12 + **FastAPI** + SQLAlchemy 2.0 + Pillow + OpenCV + NumPy + FFmpeg.
- **Database**: SQLite (`backend/data/kathastudio.db`) by default, using portable SQLAlchemy ORM models so migrating to PostgreSQL only requires setting `DATABASE_URL=postgresql+psycopg://...`.
- **AI Provider Abstraction (`backend/app/providers/`)**:
  - **Story Generation**: Local Unicode narrative parser (offline), Ollama (`OLLAMA_BASE_URL`), optional OpenAI/Gemini via env vars. Never modifies the user's original story silently.
  - **Image Generation**: ComfyUI (`COMFYUI_BASE_URL` with character reference sheet upload) and Automatic1111 SD WebUI (`SD_WEBUI_URL`), plus manual image upload. Reports offline/unconfigured states honestly without faking images.
  - **Image-to-Video**: ComfyUI SVD (`SVD_img2vid_Conditioning`) and configurable external I2V REST endpoint (`I2V_API_URL`), clearly separated from Three.js camera animation.
  - **Speech (TTS)**: Local **Piper TTS** (`.onnx` voices), **Windows Speech Synthesizer (SAPI)** offline voice engine, **eSpeak-NG**, custom voice recording upload, and optional ElevenLabs API.
  - **Background Music**: Local procedural ambient underscore synthesizer (`numpy` + WAV) plus custom MP3/WAV music upload, mixed with FFmpeg sidechain ducking so music never overpowers dialogue.
  - **Subtitles & Export**: Synchronized `.srt` and `.vtt` generation + FFmpeg H.264 MP4 rendering (`1080x1920` Instagram Reels / YouTube Shorts, `1920x1080` YouTube Landscape, or custom resolution at 24/30 FPS) with optional burned-in subtitles.

---

## Prerequisites

1. **Node.js** `>= 20` and `npm`
2. **Python** `3.11+` (tested with Python 3.12)
3. **FFmpeg** and **FFprobe** installed on `PATH` (or configured via `FFMPEG_BIN` in `backend/.env`)

Optional local AI engines:
- **Ollama** (`http://127.0.0.1:11434`) for LLM-driven story-to-scene breakdowns
- **ComfyUI** (`http://127.0.0.1:8188`) or **SD WebUI** (`http://127.0.0.1:7860`) for local diffusion image/video generation
- **Piper TTS** (`piper` CLI + `.onnx` models in `backend/data/piper_models/`) for neural offline speech

---

## Installation & Running Locally

### 1. Configure Environment
Copy the example environment file:
```powershell
Copy-Item backend\.env.example backend\.env
```

### 2. Start the FastAPI Backend
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\pip.exe install -r requirements.txt
.\.venv\Scripts\uvicorn.exe app.main:app --host 127.0.0.1 --port 8000 --reload
```
Health check: `http://127.0.0.1:8000/api/health`  
API docs (Swagger): `http://127.0.0.1:8000/docs`

### 3. Start the React + Vite Frontend
In a second terminal:
```powershell
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173` in your browser. Vite automatically proxies `/api/*` requests to `http://127.0.0.1:8000`.

---

## Running Automated Tests & Production Build

### Backend Tests (`pytest`)
Covers duration math, Unicode Hindi/English estimation, SRT/VTT subtitle timing, project persistence, multi-image character uploads, story preservation, and end-to-end FFmpeg MP4 rendering:
```powershell
cd backend
.\.venv\Scripts\pytest.exe -v
```

### Frontend Type-Check & Build
```powershell
cd frontend
npm run build
```

---

## Migrating SQLite to PostgreSQL

1. Install `psycopg[binary]` in `backend/.venv`.
2. Update `DATABASE_URL` in `backend/.env`:
   ```env
   DATABASE_URL=postgresql+psycopg://postgres:password@localhost:5432/kathastudio
   ```
3. Restart FastAPI; SQLAlchemy automatically initializes tables on startup (`init_db()`).
