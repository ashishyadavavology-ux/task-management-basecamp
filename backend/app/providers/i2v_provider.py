from __future__ import annotations

import asyncio
import json
import uuid
from pathlib import Path
from typing import Callable

import httpx

from app.core.config import settings
from app.providers.base import ProviderCapability


class I2VGenerationError(RuntimeError):
    def __init__(self, message: str, unconfigured: bool = False):
        super().__init__(message)
        self.unconfigured = unconfigured


async def generate_ai_video_clip(
    *,
    provider: str | None,
    scene_image_path: Path,
    animation_prompt: str,
    output_path: Path,
    motion_bucket_id: int = 127,
    frames: int = 24,
    cancel_check: Callable[[], bool] | None = None,
    progress_cb: Callable[[int, str], None] | None = None,
) -> Path:
    if not scene_image_path.exists():
        raise I2VGenerationError("Scene image does not exist on disk. Upload or generate a scene image first.")

    chosen = (provider or settings.i2v_provider or "comfyui_svd").lower()
    if chosen == "none":
        raise I2VGenerationError(
            "AI Image-to-Video provider is disabled. Use Cinematic 3D Animation mode or configure ComfyUI SVD / custom I2V API.",
            unconfigured=True,
        )

    if chosen == "comfyui_svd":
        return await _generate_comfyui_svd(
            scene_image_path=scene_image_path,
            animation_prompt=animation_prompt,
            output_path=output_path,
            motion_bucket_id=motion_bucket_id,
            frames=frames,
            cancel_check=cancel_check,
            progress_cb=progress_cb,
        )

    if chosen == "custom_http":
        if not settings.i2v_api_url:
            raise I2VGenerationError(
                "Custom I2V endpoint is not configured. Set I2V_API_URL in .env.",
                unconfigured=True,
            )
        return await _generate_custom_http_i2v(
            scene_image_path=scene_image_path,
            animation_prompt=animation_prompt,
            output_path=output_path,
            progress_cb=progress_cb,
        )

    raise I2VGenerationError(f"Unsupported I2V provider '{chosen}'.", unconfigured=True)


async def _generate_comfyui_svd(
    *,
    scene_image_path: Path,
    animation_prompt: str,
    output_path: Path,
    motion_bucket_id: int,
    frames: int,
    cancel_check: Callable[[], bool] | None,
    progress_cb: Callable[[int, str], None] | None,
) -> Path:
    base = settings.comfyui_base_url.rstrip("/")
    async with httpx.AsyncClient(timeout=settings.provider_timeout_sec) as client:
        try:
            ping = await client.get(f"{base}/system_stats", timeout=2.0)
            ping.raise_for_status()
            obj_info = await client.get(f"{base}/object_info/SVD_img2vid_Conditioning", timeout=3.0)
            if obj_info.status_code != 200 or not obj_info.json():
                raise I2VGenerationError(
                    "ComfyUI is running, but SVD_img2vid_Conditioning node/model is not installed. Use Cinematic 3D mode or install SVD in ComfyUI.",
                    unconfigured=True,
                )
        except I2VGenerationError:
            raise
        except Exception as exc:
            raise I2VGenerationError(
                f"ComfyUI Video (SVD) is not reachable at {base}. Cinematic 3D mode remains available without an AI video server. ({exc})",
                unconfigured=True,
            ) from exc

        if progress_cb:
            progress_cb(15, "Uploading scene keyframe to ComfyUI SVD")
        with open(scene_image_path, "rb") as f:
            up = await client.post(
                f"{base}/upload/image",
                files={"image": (scene_image_path.name, f, "image/png")},
                data={"overwrite": "true"},
            )
            up.raise_for_status()
            image_name = up.json().get("name")

        workflow = {
            "1": {"inputs": {"ckpt_name": "svd_xt.safetensors"}, "class_type": "ImageOnlyCheckpointLoader"},
            "2": {"inputs": {"image": image_name, "upload": "image"}, "class_type": "LoadImage"},
            "3": {
                "inputs": {
                    "width": 1024,
                    "height": 576,
                    "video_frames": frames,
                    "motion_bucket_id": motion_bucket_id,
                    "fps": 8,
                    "augmentation_level": 0.0,
                    "clip_vision": ["1", 1],
                    "init_image": ["2", 0],
                    "vae": ["1", 2],
                },
                "class_type": "SVD_img2vid_Conditioning",
            },
            "4": {
                "inputs": {
                    "seed": 42,
                    "steps": 20,
                    "cfg": 2.5,
                    "sampler_name": "euler",
                    "scheduler": "karras",
                    "denoise": 1.0,
                    "model": ["1", 0],
                    "positive": ["3", 0],
                    "negative": ["3", 1],
                    "latent_image": ["3", 2],
                },
                "class_type": "KSampler",
            },
            "5": {"inputs": {"samples": ["4", 0], "vae": ["1", 2]}, "class_type": "VAEDecode"},
            "6": {
                "inputs": {"filename_prefix": "KathaStudio_I2V", "fps": 8, "images": ["5", 0]},
                "class_type": "SaveAnimatedWEBP",
            },
        }

        resp = await client.post(
            f"{base}/prompt",
            json={"prompt": workflow, "client_id": uuid.uuid4().hex},
        )
        if resp.status_code >= 400:
            raise I2VGenerationError(f"ComfyUI SVD rejected job: {resp.text}")
        prompt_id = resp.json().get("prompt_id")
        if not prompt_id:
            raise I2VGenerationError("ComfyUI SVD did not return a prompt_id.")

        for tick in range(120):
            if cancel_check and cancel_check():
                await client.post(f"{base}/interrupt")
                raise I2VGenerationError("AI Image-to-Video task cancelled by user.")
            await asyncio.sleep(2.0)
            hist = await client.get(f"{base}/history/{prompt_id}")
            if hist.status_code == 200:
                entry = hist.json().get(prompt_id)
                if entry:
                    status = entry.get("status", {})
                    if status.get("status_str") == "error":
                        raise I2VGenerationError(f"ComfyUI SVD failed: {json.dumps(status)}")
                    outputs = entry.get("outputs", {})
                    for node_out in outputs.values():
                        videos = node_out.get("gifs") or node_out.get("videos") or node_out.get("images") or []
                        if videos:
                            meta = videos[0]
                            dl = await client.get(
                                f"{base}/view",
                                params={
                                    "filename": meta["filename"],
                                    "subfolder": meta.get("subfolder", ""),
                                    "type": meta.get("type", "output"),
                                },
                            )
                            dl.raise_for_status()
                            output_path.parent.mkdir(parents=True, exist_ok=True)
                            output_path.write_bytes(dl.content)
                            if progress_cb:
                                progress_cb(100, "AI video clip downloaded and saved.")
                            return output_path
            if progress_cb:
                progress_cb(min(90, 20 + tick), f"Generating AI video frames ({animation_prompt[:40]}...)")

        raise I2VGenerationError("ComfyUI SVD timed out without returning a video clip.")


async def _generate_custom_http_i2v(
    *,
    scene_image_path: Path,
    animation_prompt: str,
    output_path: Path,
    progress_cb: Callable[[int, str], None] | None,
) -> Path:
    headers = {}
    if settings.i2v_api_key:
        headers["Authorization"] = f"Bearer {settings.i2v_api_key}"
    async with httpx.AsyncClient(timeout=max(90.0, settings.provider_timeout_sec)) as client:
        if progress_cb:
            progress_cb(25, f"Submitting image to {settings.i2v_api_url}")
        with open(scene_image_path, "rb") as f:
            resp = await client.post(
                settings.i2v_api_url,
                headers=headers,
                files={"image": (scene_image_path.name, f, "image/png")},
                data={"prompt": animation_prompt},
            )
        resp.raise_for_status()
        if not resp.content:
            raise I2VGenerationError("Custom I2V API returned empty video payload.")
        output_path.parent.mkdir(parents=True, exist_ok=True)
        output_path.write_bytes(resp.content)
        if progress_cb:
            progress_cb(100, "Custom I2V clip saved.")
        return output_path


async def check_i2v_providers() -> list[ProviderCapability]:
    svd_ok = False
    svd_detail = f"ComfyUI SVD not reachable at {settings.comfyui_base_url}"
    try:
        async with httpx.AsyncClient(timeout=1.5) as client:
            r = await client.get(f"{settings.comfyui_base_url.rstrip('/')}/object_info/SVD_img2vid_Conditioning")
            if r.status_code == 200 and r.json():
                svd_ok = True
                svd_detail = "ComfyUI SVD node available"
    except Exception:
        pass

    return [
        ProviderCapability(
            id="comfyui_svd",
            name="ComfyUI SVD / AnimateDiff",
            category="i2v",
            kind="local",
            configured=bool(settings.comfyui_base_url),
            available=svd_ok,
            detail=svd_detail,
            requires_env=["COMFYUI_BASE_URL"],
        ),
        ProviderCapability(
            id="custom_http",
            name="External Image-to-Video API",
            category="i2v",
            kind="external_api",
            configured=bool(settings.i2v_api_url),
            available=bool(settings.i2v_api_url),
            detail="Configured via I2V_API_URL" if settings.i2v_api_url else "Set I2V_API_URL and I2V_API_KEY in .env",
            requires_env=["I2V_API_URL", "I2V_API_KEY"],
        ),
    ]
