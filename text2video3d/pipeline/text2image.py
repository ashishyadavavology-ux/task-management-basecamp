"""Stable Diffusion XL wrapper. Imports torch only when load() is called."""

from __future__ import annotations

from typing import Any, Optional

from PIL import Image

from .config import Settings
from .utils import PipelineError, release_cuda, setup_logging

LOGGER = setup_logging()


class TextToImage:
    """Generate one RGB reference image. Call unload() before loading another large model."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.pipe: Any = None

    def load(self) -> None:
        if self.pipe is not None:
            return
        import torch
        from diffusers import AutoencoderKL, StableDiffusionXLPipeline

        cfg = self.settings.sdxl
        dtype = torch.float16
        vae = None
        try:
            vae = AutoencoderKL.from_pretrained(cfg.vae_fp16_id, torch_dtype=dtype)
            LOGGER.info("Loaded fp16-fix VAE %s", cfg.vae_fp16_id)
        except Exception as exc:
            LOGGER.warning("fp16-fix VAE unavailable (%s). SDXL will fall back to a float32 VAE.", exc)
        self.pipe = StableDiffusionXLPipeline.from_pretrained(
            cfg.model_id,
            torch_dtype=dtype,
            variant="fp16",
            use_safetensors=True,
            vae=vae,
        )
        if vae is None:
            self.pipe.vae.to(dtype=torch.float32)
            LOGGER.info("Using float32 VAE to avoid fp16 overflow on T4")
        self.pipe.enable_model_cpu_offload()
        LOGGER.info("SDXL ready with CPU offload")

    def run(self, prompt: str, negative_prompt: str, seed: int) -> Image.Image:
        if self.pipe is None:
            raise PipelineError("Text-to-image model is not loaded.")
        import torch

        cfg = self.settings.sdxl
        generator = torch.Generator(device="cpu").manual_seed(seed)
        result = self.pipe(
            prompt=prompt,
            negative_prompt=negative_prompt,
            num_inference_steps=cfg.steps,
            guidance_scale=cfg.guidance_scale,
            width=cfg.width,
            height=cfg.height,
            generator=generator,
        )
        image = result.images[0]
        if not isinstance(image, Image.Image):
            raise PipelineError("SDXL did not return an image.")
        return image.convert("RGB")

    def unload(self) -> None:
        pipe: Optional[Any] = self.pipe
        self.pipe = None
        if pipe is not None:
            del pipe
            LOGGER.info("Unloaded SDXL")
        release_cuda()
