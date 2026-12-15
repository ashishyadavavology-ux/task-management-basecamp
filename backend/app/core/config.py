from __future__ import annotations

import os
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_ROOT = Path(__file__).resolve().parents[2]
PROJECT_ROOT = BACKEND_ROOT.parent
DEFAULT_DATA_DIR = BACKEND_ROOT / "data"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(str(PROJECT_ROOT / ".env"), str(BACKEND_ROOT / ".env")),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "KathaStudio AI"
    app_env: str = "development"
    debug: bool = True

    # Database: SQLite by default, PostgreSQL-compatible SQLAlchemy URL supported
    database_url: str = f"sqlite:///{(DEFAULT_DATA_DIR / 'kathastudio.db').as_posix()}"

    # Storage paths
    data_dir: Path = DEFAULT_DATA_DIR
    upload_max_mb: int = 25

    # CORS
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:8080,http://127.0.0.1:8080"

    # Story / LLM Providers
    story_provider: str = "auto"  # auto | local_rules | ollama | openai | gemini
    ollama_base_url: str = "http://127.0.0.1:11434"
    ollama_model: str = "llama3.1:8b"
    openai_api_key: str = ""
    openai_model: str = "gpt-4o-mini"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.0-flash"

    # Image Generation Providers
    image_provider: str = "comfyui"  # comfyui | sd_webui | openai | none
    comfyui_base_url: str = "http://127.0.0.1:8188"
    comfyui_checkpoint: str = "v1-5-pruned-emaonly.safetensors"
    sd_webui_url: str = "http://127.0.0.1:7860"

    # Image-to-Video Providers
    i2v_provider: str = "comfyui_svd"  # comfyui_svd | custom_http | none
    i2v_api_url: str = ""
    i2v_api_key: str = ""

    # Text-to-Speech Providers
    tts_provider: str = "auto"  # auto | edge_tts | piper | windows_sapi | espeak | elevenlabs
    piper_bin: str = "piper"
    piper_model_dir: str = str((DEFAULT_DATA_DIR / "piper_models").as_posix())
    piper_hindi_model_path: str = ""
    elevenlabs_api_key: str = ""

    # Background Music Provider
    music_provider: str = "local_synth"  # local_synth | library

    # AI Lip-Sync / Talking Character Providers
    lipsync_provider: str = "musetalk"  # musetalk | comfyui_lipsync | custom_http | none
    allow_noncommercial_wav2lip: bool = False
    musetalk_api_url: str = ""
    musetalk_repo_dir: str = ""
    wav2lip_api_url: str = ""
    wav2lip_repo_dir: str = ""
    wav2lip_checkpoint: str = ""
    lipsync_api_url: str = ""
    lipsync_api_key: str = ""

    # Provider resilience
    provider_timeout_sec: float = 45.0
    provider_max_retries: int = 2

    # FFmpeg binary (auto-detected if not set)
    ffmpeg_bin: str = ""
    ffprobe_bin: str = ""

    @property
    def storage_dir(self) -> Path:
        return self.data_dir / "storage"

    @property
    def characters_dir(self) -> Path:
        return self.storage_dir / "characters"

    @property
    def scenes_dir(self) -> Path:
        return self.storage_dir / "scenes"

    @property
    def audio_dir(self) -> Path:
        return self.storage_dir / "audio"

    @property
    def exports_dir(self) -> Path:
        return self.storage_dir / "exports"

    @property
    def talking_studio_dir(self) -> Path:
        return self.storage_dir / "talking_studio"

    @property
    def temp_dir(self) -> Path:
        return self.data_dir / "tmp"

    def ensure_directories(self) -> None:
        for d in (
            self.data_dir,
            self.storage_dir,
            self.characters_dir,
            self.scenes_dir,
            self.audio_dir,
            self.exports_dir,
            self.talking_studio_dir,
            self.temp_dir,
        ):
            d.mkdir(parents=True, exist_ok=True)


settings = Settings()
settings.ensure_directories()
