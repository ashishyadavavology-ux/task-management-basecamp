from __future__ import annotations

import base64
import io
import json
import random
import uuid
from pathlib import Path
from typing import Callable

import httpx
from PIL import Image

from app.core.config import settings
from app.providers.base import ProviderCapability, with_retries


class ImageGenerationError(RuntimeError):
    def __init__(self, message: str, unconfigured: bool = False):
        super().__init__(message)
        self.unconfigured = unconfigured


def _build_comfyui_workflow(
    *,
    prompt: str,
    negative_prompt: str,
    width: int,
    height: int,
    seed: int,
    steps: int,
    cfg_scale: float,
    checkpoint: str,
    reference_image_name: str | None = None,
) -> dict:
    """
    Standard ComfyUI txt2img workflow with optional img2img/reference conditioning when
    a character reference sheet is uploaded.
    """
    latent_w = max(256, (width // 8) * 8)
    latent_h = max(256, (height // 8) * 8)

    workflow: dict = {
        "3": {
            "inputs": {
                "seed": seed,
                "steps": steps,
                "cfg": cfg_scale,
                "sampler_name": "euler",
                "scheduler": "normal",
                "denoise": 0.72 if reference_image_name else 1.0,
                "model": ["4", 0],
                "positive": ["6", 0],
                "negative": ["7", 0],
                "latent_image": ["11", 0] if reference_image_name else ["5", 0],
            },
            "class_type": "KSampler",
        },
        "4": {
            "inputs": {"ckpt_name": checkpoint},
            "class_type": "CheckpointLoaderSimple",
        },
        "5": {
            "inputs": {"width": latent_w, "height": latent_h, "batch_size": 1},
            "class_type": "EmptyLatentImage",
        },
        "6": {
            "inputs": {"text": prompt, "clip": ["4", 1]},
            "class_type": "CLIPTextEncode",
        },
        "7": {
            "inputs": {"text": negative_prompt, "clip": ["4", 1]},
            "class_type": "CLIPTextEncode",
        },
        "8": {
            "inputs": {"samples": ["3", 0], "vae": ["4", 2]},
            "class_type": "VAEDecode",
        },
        "9": {
            "inputs": {"filename_prefix": "KathaStudio", "images": ["8", 0]},
            "class_type": "SaveImage",
        },
    }

    if reference_image_name:
        workflow["10"] = {
            "inputs": {"image": reference_image_name, "upload": "image"},
            "class_type": "LoadImage",
        }
        workflow["11"] = {
            "inputs": {"pixels": ["10", 0], "vae": ["4", 2]},
            "class_type": "VAEEncode",
        }

    return workflow


async def generate_scene_image(
    *,
    provider: str | None,
    prompt: str,
    negative_prompt: str,
    width: int,
    height: int,
    output_path: Path,
    character_reference_path: Path | None = None,
    seed: int | None = None,
    steps: int = 20,
    cfg_scale: float = 7.0,
    progress_cb: Callable[[int, str], None] | None = None,
) -> Path:
    chosen = (provider or settings.image_provider or "comfyui").lower()
    actual_seed = seed if seed is not None else random.randint(1, 2_147_483_647)

    if chosen == "none":
        raise ImageGenerationError(
            "No image generation provider is enabled. Configure ComfyUI or SD WebUI in .env, or upload a scene image manually.",
            unconfigured=True,
        )

    if chosen == "comfyui":
        return await _generate_via_comfyui(
            prompt=prompt,
            negative_prompt=negative_prompt,
            width=width,
            height=height,
            output_path=output_path,
            character_reference_path=character_reference_path,
            seed=actual_seed,
            steps=steps,
            cfg_scale=cfg_scale,
            progress_cb=progress_cb,
        )

    if chosen == "sd_webui":
        return await _generate_via_sd_webui(
            prompt=prompt,
            negative_prompt=negative_prompt,
            width=width,
            height=height,
            output_path=output_path,
            character_reference_path=character_reference_path,
            seed=actual_seed,
            steps=steps,
            cfg_scale=cfg_scale,
            progress_cb=progress_cb,
        )

    if chosen == "openai":
        return await _generate_via_openai(
            prompt=prompt,
            width=width,
            height=height,
            output_path=output_path,
            progress_cb=progress_cb,
        )

    raise ImageGenerationError(
        f"Image provider '{chosen}' is not configured or supported. Upload a manual scene image or configure ComfyUI / SD WebUI / OPENAI_API_KEY.",
        unconfigured=True,
    )


async def _generate_via_comfyui(
    *,
    prompt: str,
    negative_prompt: str,
    width: int,
    height: int,
    output_path: Path,
    character_reference_path: Path | None,
    seed: int,
    steps: int,
    cfg_scale: float,
    progress_cb: Callable[[int, str], None] | None,
) -> Path:
    base = settings.comfyui_base_url.rstrip("/")

    async def _run() -> Path:
        async with httpx.AsyncClient(timeout=settings.provider_timeout_sec) as client:
            try:
                stats = await client.get(f"{base}/system_stats")
                stats.raise_for_status()
            except Exception as exc:
                raise ImageGenerationError(
                    f"ComfyUI is not reachable at {base}. Start ComfyUI locally or upload a scene image manually. ({exc})",
                    unconfigured=True,
                ) from exc

            if progress_cb:
                progress_cb(15, f"Connected to ComfyUI at {base}")

            ref_name: str | None = None
            if character_reference_path and character_reference_path.exists():
                if progress_cb:
                    progress_cb(25, "Uploading character reference sheet to ComfyUI")
                with open(character_reference_path, "rb") as f:
                    up = await client.post(
                        f"{base}/upload/image",
                        files={"image": (character_reference_path.name, f, "image/png")},
                        data={"overwrite": "true"},
                    )
                    up.raise_for_status()
                    ref_name = up.json().get("name")

            workflow = _build_comfyui_workflow(
                prompt=prompt,
                negative_prompt=negative_prompt,
                width=width,
                height=height,
                seed=seed,
                steps=steps,
                cfg_scale=cfg_scale,
                checkpoint=settings.comfyui_checkpoint,
                reference_image_name=ref_name,
            )

            client_id = uuid.uuid4().hex
            if progress_cb:
                progress_cb(40, "Queueing ComfyUI image generation workflow")
            queued = await client.post(
                f"{base}/prompt",
                json={"prompt": workflow, "client_id": client_id},
            )
            if queued.status_code >= 400:
                raise ImageGenerationError(f"ComfyUI rejected workflow: {queued.text}")
            prompt_id = queued.json().get("prompt_id")
            if not prompt_id:
                raise ImageGenerationError("ComfyUI did not return a prompt_id.")

            # Poll history until output image is available
            import asyncio
            image_meta = None
            for tick in range(90):
                await asyncio.sleep(1.5)
                hist = await client.get(f"{base}/history/{prompt_id}")
                if hist.status_code == 200:
                    data = hist.json()
                    entry = data.get(prompt_id)
                    if entry:
                        status = entry.get("status", {})
                        if status.get("status_str") == "error":
                            raise ImageGenerationError(f"ComfyUI execution failed: {json.dumps(status)}")
                        outputs = entry.get("outputs", {})
                        for node_out in outputs.values():
                            imgs = node_out.get("images") or []
                            if imgs:
                                image_meta = imgs[0]
                                break
                        if image_meta:
                            break
                if progress_cb:
                    progress_cb(min(85, 45 + tick), "Waiting for ComfyUI diffusion sampler...")

            if not image_meta:
                raise ImageGenerationError("ComfyUI timed out without returning a generated image.")

            view_resp = await client.get(
                f"{base}/view",
                params={
                    "filename": image_meta["filename"],
                    "subfolder": image_meta.get("subfolder", ""),
                    "type": image_meta.get("type", "output"),
                },
            )
            view_resp.raise_for_status()
            img_bytes = view_resp.content
            with Image.open(io.BytesIO(img_bytes)) as im:
                im.verify()
            output_path.parent.mkdir(parents=True, exist_ok=True)
            output_path.write_bytes(img_bytes)
            if progress_cb:
                progress_cb(100, "ComfyUI image saved and verified.")
            return output_path

    return await with_retries(_run, max_retries=0)


async def _generate_via_sd_webui(
    *,
    prompt: str,
    negative_prompt: str,
    width: int,
    height: int,
    output_path: Path,
    character_reference_path: Path | None,
    seed: int,
    steps: int,
    cfg_scale: float,
    progress_cb: Callable[[int, str], None] | None,
) -> Path:
    base = settings.sd_webui_url.rstrip("/")

    async with httpx.AsyncClient(timeout=max(60.0, settings.provider_timeout_sec)) as client:
        try:
            ping = await client.get(f"{base}/sdapi/v1/sd-models", timeout=3.0)
            ping.raise_for_status()
        except Exception as exc:
            raise ImageGenerationError(
                f"Stable Diffusion WebUI is not reachable at {base}. ({exc})",
                unconfigured=True,
            ) from exc

        payload: dict = {
            "prompt": prompt,
            "negative_prompt": negative_prompt,
            "width": max(256, (width // 8) * 8),
            "height": max(256, (height // 8) * 8),
            "steps": steps,
            "cfg_scale": cfg_scale,
            "seed": seed,
        }
        endpoint = f"{base}/sdapi/v1/txt2img"
        if character_reference_path and character_reference_path.exists():
            encoded = base64.b64encode(character_reference_path.read_bytes()).decode("ascii")
            payload["init_images"] = [encoded]
            payload["denoising_strength"] = 0.68
            endpoint = f"{base}/sdapi/v1/img2img"

        if progress_cb:
            progress_cb(35, f"Sending request to SD WebUI ({endpoint})")
        resp = await client.post(endpoint, json=payload)
        resp.raise_for_status()
        images = resp.json().get("images") or []
        if not images:
            raise ImageGenerationError("SD WebUI returned no image data.")
        img_bytes = base64.b64decode(images[0])
        with Image.open(io.BytesIO(img_bytes)) as im:
            im.verify()
        output_path.parent.mkdir(parents=True, exist_ok=True)
        output_path.write_bytes(img_bytes)
        if progress_cb:
            progress_cb(100, "SD WebUI image saved and verified.")
        return output_path


async def _generate_via_openai(
    *,
    prompt: str,
    width: int,
    height: int,
    output_path: Path,
    progress_cb: Callable[[int, str], None] | None,
) -> Path:
    if not settings.openai_api_key:
        raise ImageGenerationError(
            "OPENAI_API_KEY is not configured in backend/.env. Start ComfyUI locally, set OPENAI_API_KEY, or upload a scene image manually.",
            unconfigured=True,
        )
    size = "1024x1792" if height > width else "1792x1024" if width > height else "1024x1024"
    async with httpx.AsyncClient(timeout=max(60.0, settings.provider_timeout_sec)) as client:
        if progress_cb:
            progress_cb(30, f"Generating image via OpenAI ({size})")
        resp = await client.post(
            "https://api.openai.com/v1/images/generations",
            headers={"Authorization": f"Bearer {settings.openai_api_key}"},
            json={
                "model": "dall-e-3",
                "prompt": prompt[:3800],
                "n": 1,
                "size": size,
                "response_format": "b64_json",
            },
        )
        resp.raise_for_status()
        data = resp.json().get("data") or []
        if not data or not data[0].get("b64_json"):
            raise ImageGenerationError("OpenAI Images API did not return image bytes.")
        img_bytes = base64.b64decode(data[0]["b64_json"])
        with Image.open(io.BytesIO(img_bytes)) as im:
            im.verify()
        output_path.parent.mkdir(parents=True, exist_ok=True)
        output_path.write_bytes(img_bytes)
        if progress_cb:
            progress_cb(100, "OpenAI image saved and verified.")
        return output_path


async def check_image_providers() -> list[ProviderCapability]:
    comfy_ok = False
    comfy_detail = f"Not running at {settings.comfyui_base_url}"
    try:
        async with httpx.AsyncClient(timeout=1.5) as client:
            r = await client.get(f"{settings.comfyui_base_url.rstrip('/')}/system_stats")
            if r.status_code == 200:
                comfy_ok = True
                comfy_detail = f"Connected at {settings.comfyui_base_url}"
    except Exception:
        pass

    sd_ok = False
    sd_detail = f"Not running at {settings.sd_webui_url}"
    try:
        async with httpx.AsyncClient(timeout=1.5) as client:
            r = await client.get(f"{settings.sd_webui_url.rstrip('/')}/sdapi/v1/sd-models")
            if r.status_code == 200:
                sd_ok = True
                sd_detail = f"Connected at {settings.sd_webui_url}"
    except Exception:
        pass

    return [
        ProviderCapability(
            id="comfyui",
            name="ComfyUI (Local Diffusion + Reference)",
            category="image",
            kind="local",
            configured=bool(settings.comfyui_base_url),
            available=comfy_ok,
            detail=comfy_detail,
            requires_env=["COMFYUI_BASE_URL", "COMFYUI_CHECKPOINT"],
        ),
        ProviderCapability(
            id="sd_webui",
            name="Automatic1111 SD WebUI",
            category="image",
            kind="local",
            configured=bool(settings.sd_webui_url),
            available=sd_ok,
            detail=sd_detail,
            requires_env=["SD_WEBUI_URL"],
        ),
        ProviderCapability(
            id="openai",
            name="OpenAI Image Generation",
            category="image",
            kind="external_api",
            configured=bool(settings.openai_api_key),
            available=bool(settings.openai_api_key),
            detail="Configured via OPENAI_API_KEY" if settings.openai_api_key else "Set OPENAI_API_KEY in backend/.env to enable",
            requires_env=["OPENAI_API_KEY"],
        ),
    ]
