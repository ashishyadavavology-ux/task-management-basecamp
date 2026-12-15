from __future__ import annotations

import io
import os
import re
import uuid
import wave
from pathlib import Path
from typing import Tuple

import cv2
import numpy as np
from fastapi import HTTPException, UploadFile
from PIL import Image, UnidentifiedImageError

from app.core.config import settings

ALLOWED_IMAGE_TYPES = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/webp": ".webp",
}

ALLOWED_AUDIO_TYPES = {
    "audio/wav": ".wav",
    "audio/x-wav": ".wav",
    "audio/mpeg": ".mp3",
    "audio/mp3": ".mp3",
    "audio/ogg": ".ogg",
    "audio/mp4": ".m4a",
    "audio/aac": ".aac",
    "audio/webm": ".webm",
}


def sanitize_filename(filename: str) -> str:
    base = Path(filename).name
    cleaned = re.sub(r"[^A-Za-z0-9._-]", "_", base)
    return cleaned[:100] or "upload"


async def validate_and_save_image(
    upload: UploadFile,
    dest_dir: Path,
    max_mb: int | None = None,
) -> Tuple[Path, str, int, int, int]:
    limit_bytes = (max_mb or settings.upload_max_mb) * 1024 * 1024
    raw = await upload.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Uploaded image file is empty.")
    if len(raw) > limit_bytes:
        raise HTTPException(
            status_code=413,
            detail=f"Image exceeds max upload size of {max_mb or settings.upload_max_mb} MB.",
        )

    content_type = (upload.content_type or "").lower()
    ext = ALLOWED_IMAGE_TYPES.get(content_type)
    try:
        with Image.open(io.BytesIO(raw)) as img:
            img.verify()
        with Image.open(io.BytesIO(raw)) as img:
            fmt = (img.format or "PNG").upper()
            width, height = img.size
            if width < 16 or height < 16:
                raise HTTPException(status_code=400, detail="Image dimensions are too small (min 16x16).")
            if not ext:
                ext_map = {"PNG": ".png", "JPEG": ".jpg", "WEBP": ".webp"}
                ext = ext_map.get(fmt)
                if not ext:
                    raise HTTPException(status_code=400, detail=f"Unsupported image format: {fmt}")
                content_type = f"image/{fmt.lower()}"
    except HTTPException:
        raise
    except (UnidentifiedImageError, Exception) as exc:
        raise HTTPException(status_code=400, detail=f"Invalid image file: {exc}") from exc

    dest_dir.mkdir(parents=True, exist_ok=True)
    safe_name = f"{uuid.uuid4().hex[:12]}_{sanitize_filename(upload.filename or 'image')}{ext}"
    # Avoid double extension
    if safe_name.lower().endswith(ext + ext):
        safe_name = safe_name[:-len(ext)]
    dest_path = dest_dir / safe_name
    dest_path.write_bytes(raw)
    return dest_path, content_type, width, height, len(raw)


async def validate_and_save_audio(
    upload: UploadFile,
    dest_dir: Path,
    max_mb: int = 50,
) -> Tuple[Path, str, int]:
    limit_bytes = max_mb * 1024 * 1024
    raw = await upload.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Uploaded audio file is empty.")
    if len(raw) > limit_bytes:
        raise HTTPException(status_code=413, detail=f"Audio exceeds max upload size of {max_mb} MB.")

    content_type = (upload.content_type or "").lower()
    orig_ext = Path(upload.filename or "").suffix.lower()
    ext = ALLOWED_AUDIO_TYPES.get(content_type)
    if not ext and orig_ext in {".wav", ".mp3", ".ogg", ".m4a", ".aac", ".webm"}:
        ext = orig_ext
    if not ext:
        raise HTTPException(
            status_code=400,
            detail="Unsupported audio format. Please upload WAV, MP3, OGG, M4A, AAC, or WebM.",
        )

    dest_dir.mkdir(parents=True, exist_ok=True)
    stem = sanitize_filename(Path(upload.filename or "audio").stem)
    dest_path = dest_dir / f"{uuid.uuid4().hex[:12]}_{stem}{ext}"
    dest_path.write_bytes(raw)
    return dest_path, content_type or "audio/mpeg", len(raw)


def get_audio_duration_sec(audio_path: Path) -> float | None:
    """Measure WAV duration natively; returns None for compressed formats if ffprobe isn't used."""
    if not audio_path.exists():
        return None
    if audio_path.suffix.lower() == ".wav":
        try:
            with wave.open(str(audio_path), "rb") as wf:
                frames = wf.getnframes()
                rate = wf.getframerate()
                if rate > 0:
                    return round(frames / float(rate), 2)
        except Exception:
            return None
    return None


def create_parallax_foreground_layer(image_path: Path, output_path: Path) -> Path | None:
    """
    Use OpenCV saliency/GrabCut-style center-weighted alpha mask to extract a subtle foreground
    layer for 2.5D Three.js parallax depth preview without modifying the original image.
    """
    try:
        img = cv2.imread(str(image_path), cv2.IMREAD_COLOR)
        if img is None:
            return None
        h, w = img.shape[:2]
        # Downscale for fast mask computation
        max_dim = 768
        scale = min(1.0, max_dim / max(h, w))
        if scale < 1.0:
            img = cv2.resize(img, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA)
            h, w = img.shape[:2]

        mask = np.zeros((h, w), np.uint8)
        bgd_model = np.zeros((1, 65), np.float64)
        fgd_model = np.zeros((1, 65), np.float64)
        rect = (int(w * 0.14), int(h * 0.08), int(w * 0.72), int(h * 0.84))
        cv2.grabCut(img, mask, rect, bgd_model, fgd_model, 3, cv2.GC_INIT_WITH_RECT)
        fg_mask = np.where((mask == 2) | (mask == 0), 0, 255).astype("uint8")
        fg_mask = cv2.GaussianBlur(fg_mask, (15, 15), 0)

        b, g, r = cv2.split(img)
        rgba = cv2.merge((r, g, b, fg_mask))
        output_path.parent.mkdir(parents=True, exist_ok=True)
        Image.fromarray(rgba, mode="RGBA").save(output_path, format="PNG")
        return output_path
    except Exception:
        return None


def build_character_reference_collage(image_paths: list[Path], output_path: Path) -> Path | None:
    """Combine up to 4 character reference images into a reference sheet for AI providers."""
    valid = [p for p in image_paths if p.exists()]
    if not valid:
        return None
    try:
        thumbs: list[Image.Image] = []
        for p in valid[:4]:
            with Image.open(p) as im:
                im_rgb = im.convert("RGB")
                im_rgb.thumbnail((512, 512))
                canvas = Image.new("RGB", (512, 512), (18, 20, 26))
                ox = (512 - im_rgb.width) // 2
                oy = (512 - im_rgb.height) // 2
                canvas.paste(im_rgb, (ox, oy))
                thumbs.append(canvas)

        if len(thumbs) == 1:
            sheet = thumbs[0]
        elif len(thumbs) == 2:
            sheet = Image.new("RGB", (1024, 512), (18, 20, 26))
            sheet.paste(thumbs[0], (0, 0))
            sheet.paste(thumbs[1], (512, 0))
        else:
            sheet = Image.new("RGB", (1024, 1024), (18, 20, 26))
            coords = [(0, 0), (512, 0), (0, 512), (512, 512)]
            for t, (x, y) in zip(thumbs, coords):
                sheet.paste(t, (x, y))

        output_path.parent.mkdir(parents=True, exist_ok=True)
        sheet.save(output_path, format="PNG")
        return output_path
    except Exception:
        return None


def safe_delete_file(file_path: str | Path | None) -> None:
    if not file_path:
        return
    try:
        p = Path(file_path)
        if p.exists() and p.is_file():
            os.remove(p)
    except Exception:
        pass
