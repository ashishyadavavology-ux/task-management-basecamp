from __future__ import annotations

import ctypes
import os
import platform
import shutil
import subprocess
from pathlib import Path
from typing import Any

from app.core.config import BACKEND_ROOT, settings

ENGINES_DIR = BACKEND_ROOT / "engines"
MUSETALK_BASE_DIR = ENGINES_DIR / "musetalk"
MUSETALK_VENV310_DIR = MUSETALK_BASE_DIR / ".venv310"
MUSETALK_REPO_DIR = MUSETALK_BASE_DIR / "MuseTalk"


def _get_windows_memory_gb() -> tuple[float, float]:
    class MEMORYSTATUSEX(ctypes.Structure):
        _fields_ = [
            ("dwLength", ctypes.c_ulong),
            ("dwMemoryLoad", ctypes.c_ulong),
            ("ullTotalPhys", ctypes.c_ulonglong),
            ("ullAvailPhys", ctypes.c_ulonglong),
            ("ullTotalPageFile", ctypes.c_ulonglong),
            ("ullAvailPageFile", ctypes.c_ulonglong),
            ("ullTotalVirtual", ctypes.c_ulonglong),
            ("ullAvailVirtual", ctypes.c_ulonglong),
            ("sullAvailExtendedVirtual", ctypes.c_ulonglong),
        ]

    try:
        stat = MEMORYSTATUSEX()
        stat.dwLength = ctypes.sizeof(MEMORYSTATUSEX)
        ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(stat))  # type: ignore[attr-defined]
        total_gb = round(stat.ullTotalPhys / (1024**3), 2)
        avail_gb = round(stat.ullAvailPhys / (1024**3), 2)
        return total_gb, avail_gb
    except Exception:
        return 0.0, 0.0


def _detect_nvidia_gpu() -> dict[str, Any]:
    smi = shutil.which("nvidia-smi")
    if not smi:
        return {
            "has_nvidia_gpu": False,
            "gpu_name": None,
            "vram_total_mb": 0,
            "vram_free_mb": 0,
            "driver_version": None,
            "cuda_available": False,
            "fp16_supported": False,
        }
    try:
        res = subprocess.run(
            [
                smi,
                "--query-gpu=name,memory.total,memory.free,driver_version",
                "--format=csv,noheader,nounits",
            ],
            capture_output=True,
            text=True,
            timeout=5,
        )
        if res.returncode == 0 and res.stdout.strip():
            first_line = res.stdout.strip().splitlines()[0]
            parts = [p.strip() for p in first_line.split(",")]
            name = parts[0] if len(parts) > 0 else "NVIDIA GPU"
            total_mb = int(float(parts[1])) if len(parts) > 1 else 0
            free_mb = int(float(parts[2])) if len(parts) > 2 else 0
            driver = parts[3] if len(parts) > 3 else None
            return {
                "has_nvidia_gpu": True,
                "gpu_name": name,
                "vram_total_mb": total_mb,
                "vram_free_mb": free_mb,
                "driver_version": driver,
                "cuda_available": True,
                "fp16_supported": total_mb >= 4000,
            }
    except Exception:
        pass
    return {
        "has_nvidia_gpu": False,
        "gpu_name": None,
        "vram_total_mb": 0,
        "vram_free_mb": 0,
        "driver_version": None,
        "cuda_available": False,
        "fp16_supported": False,
    }


def _find_python_310() -> str | None:
    venv_py = MUSETALK_VENV310_DIR / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    if venv_py.exists():
        return str(venv_py)
    for candidate in (
        Path(os.environ.get("LOCALAPPDATA", "")) / "Programs/Python/Python310/python.exe",
        Path("C:/Python310/python.exe"),
    ):
        if candidate.exists():
            return str(candidate)
    py_launcher = shutil.which("py")
    if py_launcher:
        try:
            res = subprocess.run([py_launcher, "-3.10", "-c", "import sys; print(sys.executable)"], capture_output=True, text=True, timeout=4)
            if res.returncode == 0 and res.stdout.strip():
                return res.stdout.strip()
        except Exception:
            pass
    return None


def get_musetalk_install_status() -> dict[str, Any]:
    repo_dir = Path(settings.musetalk_repo_dir) if settings.musetalk_repo_dir else MUSETALK_REPO_DIR
    venv_py = MUSETALK_VENV310_DIR / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    unet_v15 = repo_dir / "models" / "musetalkV15" / "unet.pth"
    vae_dir = repo_dir / "models" / "sd-vae-ft-mse"
    whisper_dir = repo_dir / "models" / "whisper"

    torch_cuda = False
    torch_version = None
    if venv_py.exists():
        try:
            chk = subprocess.run(
                [str(venv_py), "-c", "import torch; print(torch.__version__ + '|' + str(torch.cuda.is_available()))"],
                capture_output=True,
                text=True,
                timeout=8,
            )
            if chk.returncode == 0 and "|" in chk.stdout:
                torch_version, cuda_flag = chk.stdout.strip().split("|", 1)
                torch_cuda = cuda_flag.strip().lower() == "true"
        except Exception:
            pass

    weights_ready = unet_v15.exists() and vae_dir.exists() and whisper_dir.exists()
    return {
        "python310_executable": _find_python_310(),
        "venv310_ready": venv_py.exists(),
        "venv310_path": str(MUSETALK_VENV310_DIR),
        "repo_ready": (repo_dir / "scripts" / "inference.py").exists(),
        "repo_path": str(repo_dir),
        "weights_ready": weights_ready,
        "unet_v15_ready": unet_v15.exists(),
        "vae_ready": vae_dir.exists(),
        "whisper_ready": whisper_dir.exists(),
        "torch_version": torch_version,
        "torch_cuda_available": torch_cuda,
    }


def get_hardware_and_engine_report() -> dict[str, Any]:
    total_ram_gb, avail_ram_gb = _get_windows_memory_gb()
    disk = shutil.disk_usage(str(BACKEND_ROOT))
    disk_free_gb = round(disk.free / (1024**3), 2)
    gpu_info = _detect_nvidia_gpu()
    musetalk_status = get_musetalk_install_status()

    warnings: list[str] = []
    if not gpu_info["has_nvidia_gpu"]:
        warnings.append(
            "No NVIDIA CUDA GPU detected. CPU lip-sync inference runs in FP32 and is extremely slow (often 20+ minutes for a short clip) — CPU generation is NOT fast."
        )
    elif gpu_info["vram_total_mb"] < 4000:
        warnings.append(
            f"Detected GPU ({gpu_info['gpu_name']}) has {gpu_info['vram_total_mb']} MB VRAM, below the 4096 MB minimum for MuseTalk 1.5 FP16."
        )
    if total_ram_gb and total_ram_gb < 12.0:
        warnings.append(
            f"System RAM is {total_ram_gb} GB (available: {avail_ram_gb} GB). MuseTalk 1.5 CPU/low-VRAM inference recommends 16 GB+ RAM to avoid out-of-memory errors."
        )

    return {
        "cpu": {
            "processor": platform.processor() or "x86_64",
            "cores": os.cpu_count() or 1,
        },
        "memory": {
            "total_gb": total_ram_gb,
            "available_gb": avail_ram_gb,
        },
        "disk": {
            "path": str(BACKEND_ROOT),
            "free_gb": disk_free_gb,
        },
        "gpu": gpu_info,
        "python": {
            "backend_version": platform.python_version(),
            "python310_found": bool(musetalk_status["python310_executable"]),
        },
        "musetalk": musetalk_status,
        "warnings": warnings,
        "licenses": [
            {
                "id": "musetalk_1_5",
                "name": "MuseTalk 1.5 (TMElyralab)",
                "code_license": "MIT",
                "weights_license": "Permissive (verify upstream S3FD/DWPose/VAE dependencies)",
                "commercial_allowed": True,
                "enabled": True,
            },
            {
                "id": "piper_tts",
                "name": "Piper TTS",
                "code_license": "MIT",
                "weights_license": "Open / MIT / CC0 per voice",
                "commercial_allowed": True,
                "enabled": True,
            },
            {
                "id": "wav2lip",
                "name": "Wav2Lip (LRS2 Pretrained Weights)",
                "code_license": "Research / Custom",
                "weights_license": "Oxford LRS2 Non-Commercial Only",
                "commercial_allowed": False,
                "enabled": False,
            },
        ],
    }
