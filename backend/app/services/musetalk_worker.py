from __future__ import annotations

import asyncio
import os
import shutil
import sys
import uuid
from pathlib import Path
from typing import Callable

from app.core.config import settings
from app.services.hardware_service import (
    MUSETALK_BASE_DIR,
    MUSETALK_REPO_DIR,
    MUSETALK_VENV310_DIR,
    _detect_nvidia_gpu,
    get_musetalk_install_status,
)


class MuseTalkWorkerError(RuntimeError):
    def __init__(self, message: str, unconfigured: bool = False):
        super().__init__(message)
        self.unconfigured = unconfigured


async def run_musetalk_local_inference(
    *,
    image_path: Path,
    audio_path: Path,
    output_mp4_path: Path,
    fps: int = 25,
    cancel_check: Callable[[], bool] | None = None,
    progress_cb: Callable[[int, str], None] | None = None,
) -> Path:
    """
    Direct local Python worker invoking MuseTalk 1.5 inside its dedicated Python 3.10
    virtual environment. Requires no MUSETALK_API_URL or paid API keys.
    """
    if not image_path.exists():
        raise MuseTalkWorkerError("Input portrait image not found on disk.")
    if not audio_path.exists():
        raise MuseTalkWorkerError("Input speech audio not found on disk.")

    status = get_musetalk_install_status()
    repo_dir = Path(status["repo_path"])
    venv_py = MUSETALK_VENV310_DIR / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    infer_script = repo_dir / "scripts" / "inference.py"

    if not venv_py.exists() or not infer_script.exists() or not status["weights_ready"]:
        missing_parts = []
        if not venv_py.exists():
            missing_parts.append("Python 3.10 virtual environment")
        if not infer_script.exists():
            missing_parts.append("MuseTalk 1.5 repository")
        if not status["weights_ready"]:
            missing_parts.append("MuseTalk 1.5 model weights (unet.pth, sd-vae-ft-mse, whisper)")
        raise MuseTalkWorkerError(
            f"Local MuseTalk 1.5 engine is not installed yet ({', '.join(missing_parts)}). "
            "Check the Hardware Compatibility panel and click 'Install / Download MuseTalk 1.5' or configure MUSETALK_REPO_DIR.",
            unconfigured=True,
        )

    gpu = _detect_nvidia_gpu()
    use_fp16 = bool(gpu["cuda_available"] and gpu["fp16_supported"])
    if not gpu["cuda_available"] and progress_cb:
        progress_cb(
            15,
            "WARNING: No NVIDIA CUDA GPU detected. Running MuseTalk 1.5 on CPU (FP32) — this will be very slow.",
        )
    elif progress_cb:
        progress_cb(15, f"Using CUDA GPU: {gpu['gpu_name']} ({'FP16' if use_fp16 else 'FP32'})")

    work_dir = settings.temp_dir / f"mt_job_{uuid.uuid4().hex[:8]}"
    work_dir.mkdir(parents=True, exist_ok=True)
    cfg_path = work_dir / "inference.yaml"
    cfg_path.write_text(
        f"task_0:\n  video_path: \"{image_path.resolve().as_posix()}\"\n  audio_path: \"{audio_path.resolve().as_posix()}\"\n",
        encoding="utf-8",
    )

    cmd = [
        str(venv_py),
        str(infer_script),
        "--inference_config",
        str(cfg_path),
        "--result_dir",
        str(work_dir / "results"),
        "--version",
        "v15",
        "--fps",
        str(fps),
    ]
    if use_fp16:
        cmd.append("--use_float16")

    if progress_cb:
        progress_cb(25, "Launching MuseTalk 1.5 Python 3.10 local inference worker...")

    try:
        proc = await asyncio.create_subprocess_exec(
            *cmd,
            cwd=str(repo_dir),
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        tick = 0
        while proc.returncode is None:
            if cancel_check and cancel_check():
                proc.terminate()
                raise MuseTalkWorkerError("MuseTalk 1.5 generation cancelled by user.")
            try:
                await asyncio.wait_for(proc.wait(), timeout=2.0)
            except asyncio.TimeoutError:
                tick += 1
                if progress_cb:
                    progress_cb(min(78, 28 + tick * 2), "Synthesizing lip-synchronized frames (MuseTalk 1.5)...")

        _, stderr = await proc.communicate()
        if proc.returncode != 0:
            err_tail = stderr.decode("utf-8", errors="ignore")[-700:]
            raise MuseTalkWorkerError(f"MuseTalk 1.5 inference failed: {err_tail}")

        mp4s = sorted((work_dir / "results").rglob("*.mp4"), key=lambda p: p.stat().st_mtime, reverse=True)
        if not mp4s or mp4s[0].stat().st_size < 1000:
            raise MuseTalkWorkerError("MuseTalk 1.5 finished without producing a valid MP4 video.")

        output_mp4_path.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(mp4s[0], output_mp4_path)
        if progress_cb:
            progress_cb(85, f"MuseTalk 1.5 raw clip generated: {output_mp4_path.name}")
        return output_mp4_path
    finally:
        shutil.rmtree(work_dir, ignore_errors=True)
