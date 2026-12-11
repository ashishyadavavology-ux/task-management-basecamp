"""Run Blender headless and stream its log back to the UI."""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import threading
from pathlib import Path
from typing import Callable, Optional

from .config import GenerateRequest, Settings, resolution_pixels
from .utils import BlenderMissingError, PipelineError, hex_to_rgb01, project_root, resolve_path, setup_logging

LOGGER = setup_logging()
FRAME_RE = re.compile(r"Fra:(\d+)")
LogFn = Callable[[str], None]
ProgressFn = Callable[[float, str], None]


def blender_install_hint() -> str:
    return (
        "Blender 4.2 was not found. On Colab run: bash scripts/setup_colab.sh. "
        "Or set blender_executable in config.yaml / BLENDER_BIN to the blender binary."
    )


def resolve_blender(configured: str) -> Path:
    """Find Blender from BLENDER_BIN, config, PATH, or third_party/blender."""
    env = os.environ.get("BLENDER_BIN", "").strip()
    candidates: list[Path] = []
    if env:
        candidates.append(Path(env))
    if configured:
        candidates.append(resolve_path(configured))
        candidates.append(Path(configured))
    which = shutil.which(configured or "blender")
    if which:
        candidates.append(Path(which))
    which_plain = shutil.which("blender")
    if which_plain:
        candidates.append(Path(which_plain))
    bundled = project_root() / "third_party" / "blender"
    if bundled.is_dir():
        candidates.extend(bundled.glob("blender-*/blender"))
        candidates.extend(bundled.glob("blender-*/blender.exe"))
    for candidate in candidates:
        if candidate.is_file():
            return candidate
    raise BlenderMissingError(blender_install_hint())


def write_job_json(
    job_path: Path,
    mesh_path: Path,
    output_path: Path,
    settings: Settings,
    request: GenerateRequest,
) -> None:
    """Serialize the render job. Blender reads this file and does not evaluate the prompt."""
    width, height = resolution_pixels(request.resolution)
    red, green, blue = hex_to_rgb01(request.background_color)
    if request.background_mode == "white":
        red, green, blue = 1.0, 1.0, 1.0
    payload = {
        "mesh_path": str(mesh_path.resolve()),
        "output_path": str(output_path.resolve()),
        "animation": request.animation,
        "duration_sec": request.duration_sec,
        "fps": request.fps,
        "width": width,
        "height": height,
        "samples": request.samples,
        "preset": request.preset,
        "background_mode": request.background_mode,
        "background": [red, green, blue, 1.0],
        "shadow": request.shadow,
        "auto_orient": False,
        "rotate_x_deg": settings.triposr.rotate_x_deg,
        "camera_fov_deg": settings.render.camera_fov_deg,
    }
    job_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")


def render_with_blender(
    job_path: Path,
    settings: Settings,
    on_log: Optional[LogFn] = None,
    on_progress: Optional[ProgressFn] = None,
    frame_count: int = 1,
) -> None:
    """Launch ``blender -b -P blender_scene.py -- job.json`` and fail on a non-zero exit."""
    blender = resolve_blender(settings.blender_executable)
    script = Path(__file__).with_name("blender_scene.py")
    if not script.is_file():
        raise PipelineError(f"Missing Blender script: {script}")
    command = [str(blender), "-b", "-P", str(script), "--", str(job_path)]
    LOGGER.info("Starting Blender: %s", " ".join(command))
    process = subprocess.Popen(
        command,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1,
    )
    lines: list[str] = []

    def _pump() -> None:
        assert process.stdout is not None
        for line in process.stdout:
            text = line.rstrip()
            lines.append(text)
            LOGGER.info("blender: %s", text)
            if on_log:
                on_log(text)
            match = FRAME_RE.search(text)
            if match and on_progress and frame_count > 0:
                done = int(match.group(1))
                fraction = 0.55 + 0.40 * min(1.0, done / frame_count)
                on_progress(fraction, f"Rendering frame {done}/{frame_count}")

    reader = threading.Thread(target=_pump, daemon=True)
    reader.start()
    try:
        code = process.wait(timeout=settings.render.timeout_sec)
    except subprocess.TimeoutExpired as exc:
        process.kill()
        reader.join(timeout=5)
        raise PipelineError(
            f"Blender exceeded the {settings.render.timeout_sec}s timeout. "
            "Use the Fast preset, 720p, or a shorter duration."
        ) from exc
    reader.join(timeout=5)
    if code != 0:
        tail = "\n".join(lines[-40:])
        raise PipelineError(f"Blender exited with code {code}.\n{tail}")
