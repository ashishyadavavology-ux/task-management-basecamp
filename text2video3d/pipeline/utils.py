"""Paths, logging, and GPU memory helpers."""

from __future__ import annotations

import gc
import logging
import os
import re
import sys
from datetime import datetime
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]
RUN_DIR_RE = re.compile(r"^\d{8}_\d{6}_\d+(?:_\d+)?$")


def project_root() -> Path:
    """Return the repository root (the directory that contains config.yaml)."""
    return PROJECT_ROOT


def setup_logging(level: int = logging.INFO) -> logging.Logger:
    """Configure a single stderr logger for the package."""
    logger = logging.getLogger("text2video3d")
    if logger.handlers:
        return logger
    handler = logging.StreamHandler(sys.stderr)
    handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(name)s: %(message)s"))
    logger.addHandler(handler)
    logger.setLevel(level)
    logger.propagate = False
    return logger


def resolve_path(path: str | Path) -> Path:
    """Resolve a config path relative to the repository root."""
    candidate = Path(path)
    if candidate.is_absolute():
        return candidate
    return project_root() / candidate


def make_run_dir(root: Path, seed: int) -> Path:
    """Create outputs/<YYYYmmdd_HHMMSS>_<seed>, adding a suffix if that name exists."""
    root.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    path = root / f"{stamp}_{seed}"
    suffix = 2
    while path.exists():
        path = root / f"{stamp}_{seed}_{suffix}"
        suffix += 1
    path.mkdir(parents=False)
    return path


def env_flag(name: str) -> bool:
    """True when an environment variable is 1, true, or yes."""
    return os.environ.get(name, "").strip().lower() in {"1", "true", "yes", "on"}


def hex_to_rgb01(value: str) -> tuple[float, float, float]:
    """Convert #RRGGBB to floats in 0..1."""
    text = value.strip().lstrip("#")
    if len(text) != 6 or any(ch not in "0123456789abcdefABCDEF" for ch in text):
        raise ValueError(f"Expected a #RRGGBB color, got {value!r}")
    red = int(text[0:2], 16) / 255.0
    green = int(text[2:4], 16) / 255.0
    blue = int(text[4:6], 16) / 255.0
    return red, green, blue


def release_cuda() -> None:
    """Drop unreferenced tensors and return cached CUDA blocks to the driver."""
    gc.collect()
    try:
        import torch
    except ImportError:
        return
    if torch.cuda.is_available():
        torch.cuda.empty_cache()
        torch.cuda.ipc_collect()


def is_oom(exc: BaseException) -> bool:
    """Detect a CUDA out-of-memory failure without importing torch at module import."""
    name = type(exc).__name__.lower()
    if "outofmemory" in name:
        return True
    return "out of memory" in str(exc).lower()


class PipelineError(RuntimeError):
    """User-facing pipeline failure."""


class BlenderMissingError(PipelineError):
    """Raised when the Blender executable cannot be found."""
