"""Typed settings and a single generation request."""

from __future__ import annotations

from pathlib import Path
from typing import Literal, Optional

import yaml
from pydantic import BaseModel, Field, field_validator

from .utils import env_flag, project_root

AnimationLabel = Literal[
    "Turntable 360°",
    "Camera Zoom-In",
    "Camera Orbit with Tilt",
    "Slow Float + Rotate",
]
StyleLabel = Literal[
    "Cartoon",
    "Realistic",
    "Low-poly",
    "Clay",
    "Sci-fi",
    "Fantasy",
    "Toy/Plastic",
]
ResolutionLabel = Literal["720p", "1080p"]
RenderPreset = Literal["fast", "quality"]
BackgroundMode = Literal["solid", "soft_gradient", "white"]


class SdxlSettings(BaseModel):
    model_id: str = "stabilityai/stable-diffusion-xl-base-1.0"
    vae_fp16_id: str = "madebyollin/sdxl-vae-fp16-fix"
    steps: int = 25
    guidance_scale: float = 7.0
    width: int = 1024
    height: int = 1024


class RembgSettings(BaseModel):
    model_name: str = "u2net"
    foreground_ratio: float = 0.85
    composite_gray: float = 0.5


class TripoSettings(BaseModel):
    model_id: str = "stabilityai/TripoSR"
    config_name: str = "config.yaml"
    weight_name: str = "model.ckpt"
    chunk_size: int = 8192
    mc_resolution: int = 256
    threshold: float = 25.0
    auto_orient: bool = True
    rotate_x_deg: float = -90.0


class RenderSettings(BaseModel):
    resolution: ResolutionLabel = "720p"
    duration_sec: float = 4
    fps: int = 24
    samples: int = 32
    preset: RenderPreset = "quality"
    background_mode: BackgroundMode = "soft_gradient"
    background_color: str = "#d0d0d0"
    shadow: bool = True
    animation: AnimationLabel = "Turntable 360°"
    timeout_sec: int = 1800
    camera_fov_deg: float = 40.0


class BlenderSettings(BaseModel):
    version: str = "4.2.0"
    linux_archive: str = "https://download.blender.org/release/Blender4.2/blender-4.2.0-linux-x64.tar.xz"


class Settings(BaseModel):
    mock_mode: bool = False
    keep_models_loaded: bool = False
    output_dir: str = "outputs"
    device: str = "cuda"
    triposr_root: str = "third_party/TripoSR"
    blender_executable: str = "blender"
    repo_url: str = "https://github.com/YOUR_USER/text2video3d.git"
    sdxl: SdxlSettings = Field(default_factory=SdxlSettings)
    rembg: RembgSettings = Field(default_factory=RembgSettings)
    triposr: TripoSettings = Field(default_factory=TripoSettings)
    render: RenderSettings = Field(default_factory=RenderSettings)
    blender: BlenderSettings = Field(default_factory=BlenderSettings)


class GenerateRequest(BaseModel):
    """One UI or API submission. Image upload is a filesystem path, not raw bytes."""

    prompt: str = ""
    enhance_prompt: bool = True
    style: StyleLabel = "Realistic"
    seed: int = -1
    animation: AnimationLabel = "Turntable 360°"
    resolution: ResolutionLabel = "720p"
    duration_sec: float = Field(default=4, ge=1, le=30)
    fps: Literal[8, 12, 24, 30] = 24
    background_mode: BackgroundMode = "soft_gradient"
    background_color: str = "#d0d0d0"
    shadow: bool = True
    mc_resolution: Literal[128, 256, 320] = 256
    samples: Literal[16, 32, 64] = 32
    preset: RenderPreset = "quality"
    upload_image: Optional[str] = None

    @field_validator("prompt")
    @classmethod
    def strip_prompt(cls, value: str) -> str:
        return value.strip()

    @field_validator("seed")
    @classmethod
    def seed_range(cls, value: int) -> int:
        if value < -1:
            raise ValueError("seed must be -1 (random) or a non-negative integer")
        return value


def load_settings(config_path: Path | None = None) -> Settings:
    """Load config.yaml and let MOCK_MODE=1 force the CPU mock pipeline."""
    path = config_path or (project_root() / "config.yaml")
    raw = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    if env_flag("MOCK_MODE"):
        raw["mock_mode"] = True
    return Settings.model_validate(raw)


def resolution_pixels(label: ResolutionLabel) -> tuple[int, int]:
    if label == "1080p":
        return 1920, 1080
    return 1280, 720
