"""Background removal, square padding, and the gray composite TripoSR expects."""

from __future__ import annotations

from typing import Any, Optional

import numpy as np
from PIL import Image

from .config import Settings
from .mock import composite_on_gray
from .utils import PipelineError, release_cuda, setup_logging

LOGGER = setup_logging()


def resize_foreground(image: Image.Image, ratio: float) -> Image.Image:
    """Center the opaque region and pad so it occupies `ratio` of a square canvas.

    This matches TripoSR's tsr.utils.resize_foreground (foreground_ratio default 0.85).
    """
    arr = np.array(image)
    if arr.ndim != 3 or arr.shape[-1] != 4:
        raise PipelineError("Background removal must produce an RGBA image.")
    alpha = np.where(arr[..., 3] > 0)
    if alpha[0].size == 0:
        raise PipelineError("Background removal removed the entire image. Use a clearer prompt or photo.")
    y1, y2 = int(alpha[0].min()), int(alpha[0].max())
    x1, x2 = int(alpha[1].min()), int(alpha[1].max())
    fg = arr[y1 : y2 + 1, x1 : x2 + 1]
    side = max(fg.shape[0], fg.shape[1])
    pad_y = (side - fg.shape[0]) // 2
    pad_x = (side - fg.shape[1]) // 2
    squared = np.pad(
        fg,
        ((pad_y, side - fg.shape[0] - pad_y), (pad_x, side - fg.shape[1] - pad_x), (0, 0)),
        mode="constant",
        constant_values=0,
    )
    if not 0.2 <= ratio <= 0.95:
        raise PipelineError("foreground_ratio must stay between 0.2 and 0.95.")
    canvas = int(round(squared.shape[0] / ratio))
    extra_y = (canvas - side) // 2
    extra_x = (canvas - side) // 2
    padded = np.pad(
        squared,
        (
            (extra_y, canvas - side - extra_y),
            (extra_x, canvas - side - extra_x),
            (0, 0),
        ),
        mode="constant",
        constant_values=0,
    )
    return Image.fromarray(padded, mode="RGBA")


class BackgroundRemover:
    """rembg session wrapper. The session stays on CPU so it does not share the GPU with SDXL."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.session: Any = None

    def load(self) -> None:
        if self.session is not None:
            return
        from rembg import new_session

        self.session = new_session(self.settings.rembg.model_name)
        LOGGER.info("rembg session %s ready", self.settings.rembg.model_name)

    def run(self, image: Image.Image) -> tuple[Image.Image, Image.Image]:
        """Return (RGBA cutout, RGB gray composite)."""
        if self.session is None:
            raise PipelineError("Background removal is not loaded.")
        from rembg import remove

        cutout = remove(image.convert("RGB"), session=self.session)
        if not isinstance(cutout, Image.Image):
            cutout = Image.fromarray(np.asarray(cutout))
        cutout = resize_foreground(cutout.convert("RGBA"), self.settings.rembg.foreground_ratio)
        composite = composite_on_gray(cutout, self.settings.rembg.composite_gray)
        return cutout, composite

    def unload(self) -> None:
        session: Optional[Any] = self.session
        self.session = None
        if session is not None:
            del session
            LOGGER.info("Released rembg session")
        release_cuda()
