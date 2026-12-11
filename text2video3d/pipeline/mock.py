"""CPU stand-ins so the UI and tests run on a machine without an NVIDIA GPU."""

from __future__ import annotations

import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

from .utils import setup_logging

LOGGER = setup_logging()


class MockStage:
    """Same load/run/unload shape as the GPU stages, with nothing to put on a device."""

    def load(self) -> None:
        LOGGER.info("Mock stage ready")

    def unload(self) -> None:
        LOGGER.info("Mock stage released")


def mock_reference_image(prompt: str, seed: int, size: int = 768) -> Image.Image:
    """Draw a centered blob and a short caption. This is the stand-in reference render."""
    rng = np.random.default_rng(seed if seed >= 0 else 0)
    image = Image.new("RGB", (size, size), (236, 236, 236))
    draw = ImageDraw.Draw(image)
    hue = int(rng.integers(0, 255))
    fill = (40 + hue % 180, 90, 210)
    margin = size // 5
    draw.rounded_rectangle((margin, margin, size - margin, size - margin), radius=size // 8, fill=fill)
    cx, cy = size // 2, size // 2
    radius = size // 7
    draw.ellipse((cx - radius, cy - radius - 20, cx + radius, cy + radius - 20), fill=(255, 220, 120))
    caption = " ".join(prompt.split())[:80] or "mock object"
    draw.text((margin, size - margin + 8), caption, fill=(30, 30, 30))
    return image


def mock_cutout(image: Image.Image) -> Image.Image:
    """RGBA image with a soft circular subject and transparent corners."""
    rgba = image.convert("RGBA")
    arr = np.array(rgba)
    height, width = arr.shape[:2]
    ys, xs = np.ogrid[:height, :width]
    cx, cy = width / 2, height / 2
    radius = min(width, height) * 0.32
    mask = ((xs - cx) ** 2 + (ys - cy) ** 2) <= radius**2
    arr[..., 3] = np.where(mask, 255, 0).astype(np.uint8)
    return Image.fromarray(arr, mode="RGBA")


def composite_on_gray(rgba: Image.Image, gray: float) -> Image.Image:
    """TripoSR expects an RGB image whose background is flat gray."""
    arr = np.asarray(rgba).astype(np.float32) / 255.0
    if arr.shape[-1] != 4:
        raise ValueError("composite_on_gray requires an RGBA image")
    color = arr[:, :, :3]
    alpha = arr[:, :, 3:4]
    level = float(np.clip(gray, 0.0, 1.0))
    out = color * alpha + (1.0 - alpha) * level
    return Image.fromarray(np.rint(out * 255.0).astype(np.uint8), mode="RGB")


def mock_mesh(path: Path, seed: int) -> None:
    """Write a vertex-colored icosphere GLB."""
    import trimesh

    rng = np.random.default_rng(seed if seed >= 0 else 1)
    mesh = trimesh.creation.icosphere(subdivisions=3, radius=0.8)
    z = mesh.vertices[:, 2]
    span = float(np.ptp(z)) or 1.0
    tint = (z - float(z.min())) / span
    red = int(rng.integers(40, 200))
    colors = np.zeros((len(mesh.vertices), 4), dtype=np.uint8)
    colors[:, 0] = np.clip(red + tint * 40, 0, 255).astype(np.uint8)
    colors[:, 1] = np.clip(80 + (1.0 - tint) * 140, 0, 255).astype(np.uint8)
    colors[:, 2] = np.clip(160 + tint * 80, 0, 255).astype(np.uint8)
    colors[:, 3] = 255
    mesh.visual.vertex_colors = colors
    path.parent.mkdir(parents=True, exist_ok=True)
    mesh.export(path)


def mock_video(path: Path, seed: int, fps: int, duration_sec: float, width: int, height: int) -> None:
    """Write a short H264 MP4 whose subject moves, so the player shows motion."""
    import imageio.v2 as imageio

    width = max(64, min(width, 480) // 2 * 2)
    height = max(64, min(height, 270) // 2 * 2)
    frame_count = max(8, min(int(round(duration_sec * fps)), 48))
    out_fps = max(1, int(round(frame_count / max(duration_sec, 0.1))))
    rng = np.random.default_rng(seed if seed >= 0 else 1)
    color = rng.integers(40, 220, size=3).astype(np.uint8)
    path.parent.mkdir(parents=True, exist_ok=True)
    writer = imageio.get_writer(
        path,
        fps=out_fps,
        codec="libx264",
        quality=7,
        macro_block_size=1,
        ffmpeg_log_level="error",
    )
    try:
        for index in range(frame_count):
            frame = np.full((height, width, 3), 210, dtype=np.uint8)
            angle = (index / frame_count) * math.tau
            cx = int(width * (0.5 + 0.22 * math.cos(angle)))
            cy = int(height * (0.5 + 0.12 * math.sin(angle)))
            radius = int(min(width, height) * 0.16)
            yy, xx = np.ogrid[:height, :width]
            mask = (xx - cx) ** 2 + (yy - cy) ** 2 <= radius**2
            frame[mask] = color
            writer.append_data(frame)
    finally:
        writer.close()
    LOGGER.info("Wrote mock video %s (%s frames)", path.name, frame_count)
