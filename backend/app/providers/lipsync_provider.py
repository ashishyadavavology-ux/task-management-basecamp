from __future__ import annotations

import asyncio
import json
import sys
import uuid
from pathlib import Path
from typing import Callable

import httpx

from app.core.config import settings
from app.providers.base import ProviderCapability
from app.services.hardware_service import get_musetalk_install_status
from app.services.musetalk_worker import MuseTalkWorkerError, run_musetalk_local_inference


class LipSyncError(RuntimeError):
    def __init__(self, message: str, unconfigured: bool = False):
        super().__init__(message)
        self.unconfigured = unconfigured


async def generate_lipsync_video(
    *,
    provider: str | None,
    portrait_image_path: Path,
    speech_audio_path: Path,
    output_video_path: Path,
    expression_style: str = "natural",
    head_motion: bool = True,
    fps: int = 30,
    cancel_check: Callable[[], bool] | None = None,
    progress_cb: Callable[[int, str], None] | None = None,
) -> Path:
    """
    Modular AI Lip-Sync provider adapter.
    Supports MuseTalk (HTTP/GPU CLI), Wav2Lip (HTTP/GPU CLI), ComfyUI lip-sync workflows,
    or a custom GPU inference REST endpoint. Never fakes lip-sync output.
    """
    if not portrait_image_path.exists():
        raise LipSyncError("Character portrait image does not exist on disk.")
    if not speech_audio_path.exists():
        raise LipSyncError("Speech audio file does not exist on disk. Generate or upload voice audio first.")

    chosen = (provider or settings.lipsync_provider or "musetalk").lower()
    if chosen == "none":
        raise LipSyncError(
            "Lip-sync provider is disabled. Configure MuseTalk, Wav2Lip, ComfyUI lip-sync, or a custom GPU inference URL.",
            unconfigured=True,
        )

    if chosen == "musetalk":
        if settings.musetalk_api_url:
            return await _call_http_lipsync(
                url=settings.musetalk_api_url,
                api_key=settings.lipsync_api_key,
                provider_label="MuseTalk API",
                portrait_image_path=portrait_image_path,
                speech_audio_path=speech_audio_path,
                output_video_path=output_video_path,
                expression_style=expression_style,
                head_motion=head_motion,
                fps=fps,
                progress_cb=progress_cb,
            )
        try:
            return await run_musetalk_local_inference(
                image_path=portrait_image_path,
                audio_path=speech_audio_path,
                output_mp4_path=output_video_path,
                fps=fps,
                cancel_check=cancel_check,
                progress_cb=progress_cb,
            )
        except MuseTalkWorkerError as exc:
            raise LipSyncError(str(exc), unconfigured=exc.unconfigured) from exc

    if chosen == "wav2lip":
        if not settings.allow_noncommercial_wav2lip:
            raise LipSyncError(
                "Wav2Lip is disabled due to its Oxford LRS2 non-commercial weights license restriction. Use MuseTalk 1.5 (MIT) instead, or set ALLOW_NONCOMMERCIAL_WAV2LIP=true for personal research use only.",
                unconfigured=True,
            )
        if settings.wav2lip_api_url:
            return await _call_http_lipsync(
                url=settings.wav2lip_api_url,
                api_key=settings.lipsync_api_key,
                provider_label="Wav2Lip API",
                portrait_image_path=portrait_image_path,
                speech_audio_path=speech_audio_path,
                output_video_path=output_video_path,
                expression_style=expression_style,
                head_motion=head_motion,
                fps=fps,
                progress_cb=progress_cb,
            )
        if settings.wav2lip_repo_dir and settings.wav2lip_checkpoint:
            return await _run_local_wav2lip_cli(
                repo_dir=Path(settings.wav2lip_repo_dir),
                checkpoint_path=Path(settings.wav2lip_checkpoint),
                portrait_image_path=portrait_image_path,
                speech_audio_path=speech_audio_path,
                output_video_path=output_video_path,
                cancel_check=cancel_check,
                progress_cb=progress_cb,
            )
        raise LipSyncError(
            "Wav2Lip is not configured/running. Set WAV2LIP_API_URL or (WAV2LIP_REPO_DIR + WAV2LIP_CHECKPOINT) in backend/.env.",
            unconfigured=True,
        )

    if chosen == "comfyui_lipsync":
        return await _run_comfyui_lipsync(
            portrait_image_path=portrait_image_path,
            speech_audio_path=speech_audio_path,
            output_video_path=output_video_path,
            expression_style=expression_style,
            head_motion=head_motion,
            fps=fps,
            cancel_check=cancel_check,
            progress_cb=progress_cb,
        )

    if chosen == "custom_http":
        if not settings.lipsync_api_url:
            raise LipSyncError(
                "Custom lip-sync endpoint is not configured. Set LIPSYNC_API_URL (and optional LIPSYNC_API_KEY) in backend/.env.",
                unconfigured=True,
            )
        return await _call_http_lipsync(
            url=settings.lipsync_api_url,
            api_key=settings.lipsync_api_key,
            provider_label="Custom Lip-Sync API",
            portrait_image_path=portrait_image_path,
            speech_audio_path=speech_audio_path,
            output_video_path=output_video_path,
            expression_style=expression_style,
            head_motion=head_motion,
            fps=fps,
            progress_cb=progress_cb,
        )

    raise LipSyncError(f"Unsupported lip-sync provider '{chosen}'.", unconfigured=True)


async def _call_http_lipsync(
    *,
    url: str,
    api_key: str,
    provider_label: str,
    portrait_image_path: Path,
    speech_audio_path: Path,
    output_video_path: Path,
    expression_style: str,
    head_motion: bool,
    fps: int,
    progress_cb: Callable[[int, str], None] | None,
) -> Path:
    headers = {"Authorization": f"Bearer {api_key}"} if api_key else {}
    if progress_cb:
        progress_cb(25, f"Sending portrait + speech audio to {provider_label} ({url})")
    try:
        async with httpx.AsyncClient(timeout=max(120.0, settings.provider_timeout_sec)) as client:
            with open(portrait_image_path, "rb") as img_f, open(speech_audio_path, "rb") as aud_f:
                resp = await client.post(
                    url,
                    headers=headers,
                    files={
                        "image": (portrait_image_path.name, img_f, "image/png"),
                        "audio": (speech_audio_path.name, aud_f, "audio/mpeg"),
                    },
                    data={
                        "expression_style": expression_style,
                        "head_motion": str(head_motion).lower(),
                        "fps": str(fps),
                    },
                )
            resp.raise_for_status()
            if not resp.content or len(resp.content) < 1000:
                raise LipSyncError(f"{provider_label} returned an empty or invalid video response.")
            output_video_path.parent.mkdir(parents=True, exist_ok=True)
            output_video_path.write_bytes(resp.content)
            if progress_cb:
                progress_cb(75, f"{provider_label} returned raw lip-synced video clip.")
            return output_video_path
    except LipSyncError:
        raise
    except Exception as exc:
        raise LipSyncError(f"{provider_label} request failed: {exc}", unconfigured=False) from exc


async def _run_local_musetalk_cli(
    *,
    repo_dir: Path,
    portrait_image_path: Path,
    speech_audio_path: Path,
    output_video_path: Path,
    fps: int,
    cancel_check: Callable[[], bool] | None,
    progress_cb: Callable[[int, str], None] | None,
) -> Path:
    script = repo_dir / "scripts" / "inference.py"
    if not script.exists():
        raise LipSyncError(f"MuseTalk inference script not found at {script}", unconfigured=True)

    output_video_path.parent.mkdir(parents=True, exist_ok=True)
    cfg_file = settings.temp_dir / f"musetalk_{uuid.uuid4().hex[:8]}.yaml"
    cfg_file.write_text(
        f"task_0:\n  video_path: \"{portrait_image_path.as_posix()}\"\n  audio_path: \"{speech_audio_path.as_posix()}\"\n",
        encoding="utf-8",
    )
    if progress_cb:
        progress_cb(30, f"Running local MuseTalk GPU inference in {repo_dir}")

    try:
        proc = await asyncio.create_subprocess_exec(
            sys.executable,
            str(script),
            "--inference_config",
            str(cfg_file),
            "--result_dir",
            str(output_video_path.parent),
            "--fps",
            str(fps),
            cwd=str(repo_dir),
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        while proc.returncode is None:
            if cancel_check and cancel_check():
                proc.terminate()
                raise LipSyncError("MuseTalk generation cancelled by user.")
            await asyncio.sleep(1.0)
            if proc.returncode is None:
                try:
                    await asyncio.wait_for(proc.wait(), timeout=0.5)
                except asyncio.TimeoutError:
                    pass
        _, stderr = await proc.communicate()
        if proc.returncode != 0:
            raise LipSyncError(f"MuseTalk CLI failed: {stderr.decode('utf-8', errors='ignore')[-500:]}")
        candidates = sorted(output_video_path.parent.glob("*.mp4"), key=lambda p: p.stat().st_mtime, reverse=True)
        if not candidates:
            raise LipSyncError("MuseTalk CLI finished without creating an MP4 output.")
        if candidates[0] != output_video_path:
            candidates[0].replace(output_video_path)
        return output_video_path
    finally:
        try:
            if cfg_file.exists():
                cfg_file.unlink()
        except Exception:
            pass


async def _run_local_wav2lip_cli(
    *,
    repo_dir: Path,
    checkpoint_path: Path,
    portrait_image_path: Path,
    speech_audio_path: Path,
    output_video_path: Path,
    cancel_check: Callable[[], bool] | None,
    progress_cb: Callable[[int, str], None] | None,
) -> Path:
    script = repo_dir / "inference.py"
    if not script.exists() or not checkpoint_path.exists():
        raise LipSyncError(
            f"Wav2Lip files not found (script: {script}, checkpoint: {checkpoint_path})",
            unconfigured=True,
        )
    output_video_path.parent.mkdir(parents=True, exist_ok=True)
    if progress_cb:
        progress_cb(30, f"Running local Wav2Lip GPU inference in {repo_dir}")

    proc = await asyncio.create_subprocess_exec(
        sys.executable,
        str(script),
        "--checkpoint_path",
        str(checkpoint_path),
        "--face",
        str(portrait_image_path),
        "--audio",
        str(speech_audio_path),
        "--outfile",
        str(output_video_path),
        cwd=str(repo_dir),
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    while proc.returncode is None:
        if cancel_check and cancel_check():
            proc.terminate()
            raise LipSyncError("Wav2Lip generation cancelled by user.")
        try:
            await asyncio.wait_for(proc.wait(), timeout=1.0)
        except asyncio.TimeoutError:
            pass
    _, stderr = await proc.communicate()
    if proc.returncode != 0 or not output_video_path.exists():
        raise LipSyncError(f"Wav2Lip CLI failed: {stderr.decode('utf-8', errors='ignore')[-500:]}")
    return output_video_path


async def _run_comfyui_lipsync(
    *,
    portrait_image_path: Path,
    speech_audio_path: Path,
    output_video_path: Path,
    expression_style: str,
    head_motion: bool,
    fps: int,
    cancel_check: Callable[[], bool] | None,
    progress_cb: Callable[[int, str], None] | None,
) -> Path:
    base = settings.comfyui_base_url.rstrip("/")
    async with httpx.AsyncClient(timeout=settings.provider_timeout_sec) as client:
        try:
            stats = await client.get(f"{base}/system_stats", timeout=2.0)
            stats.raise_for_status()
            obj = await client.get(f"{base}/object_info", timeout=3.0)
            nodes = obj.json() if obj.status_code == 200 else {}
            if not any(k in nodes for k in ("MuseTalkRun", "SadTalker", "Wav2Lip")):
                raise LipSyncError(
                    "ComfyUI is running, but no Lip-Sync node (MuseTalkRun, SadTalker, or Wav2Lip) is installed in ComfyUI.",
                    unconfigured=True,
                )
        except LipSyncError:
            raise
        except Exception as exc:
            raise LipSyncError(
                f"ComfyUI Lip-Sync is not reachable at {base}. Start ComfyUI with MuseTalk/SadTalker/Wav2Lip nodes or configure MUSETALK_API_URL / WAV2LIP_API_URL. ({exc})",
                unconfigured=True,
            ) from exc

        if progress_cb:
            progress_cb(20, "Uploading portrait & speech audio to ComfyUI")

        with open(portrait_image_path, "rb") as img_f:
            img_up = await client.post(
                f"{base}/upload/image",
                files={"image": (portrait_image_path.name, img_f, "image/png")},
                data={"overwrite": "true"},
            )
            img_up.raise_for_status()
            img_name = img_up.json().get("name")

        with open(speech_audio_path, "rb") as aud_f:
            aud_up = await client.post(
                f"{base}/upload/image",
                files={"image": (speech_audio_path.name, aud_f, "audio/mpeg")},
                data={"overwrite": "true", "type": "input"},
            )
            aud_up.raise_for_status()
            aud_name = aud_up.json().get("name")

        workflow = {
            "1": {"inputs": {"image": img_name, "upload": "image"}, "class_type": "LoadImage"},
            "2": {"inputs": {"audio": aud_name}, "class_type": "VHS_LoadAudio"},
            "3": {
                "inputs": {
                    "image": ["1", 0],
                    "audio": ["2", 0],
                    "fps": fps,
                    "still_mode": not head_motion,
                    "expression_scale": 1.2 if expression_style == "expressive" else 1.0,
                },
                "class_type": "MuseTalkRun",
            },
            "4": {
                "inputs": {"images": ["3", 0], "audio": ["2", 0], "frame_rate": fps, "format": "video/h264-mp4"},
                "class_type": "VHS_VideoCombine",
            },
        }
        resp = await client.post(f"{base}/prompt", json={"prompt": workflow, "client_id": uuid.uuid4().hex})
        if resp.status_code >= 400:
            raise LipSyncError(f"ComfyUI lip-sync workflow rejected: {resp.text}")
        prompt_id = resp.json().get("prompt_id")
        if not prompt_id:
            raise LipSyncError("ComfyUI did not return a prompt_id.")

        for tick in range(120):
            if cancel_check and cancel_check():
                await client.post(f"{base}/interrupt")
                raise LipSyncError("ComfyUI lip-sync task cancelled.")
            await asyncio.sleep(2.0)
            hist = await client.get(f"{base}/history/{prompt_id}")
            if hist.status_code == 200:
                entry = hist.json().get(prompt_id)
                if entry:
                    status = entry.get("status", {})
                    if status.get("status_str") == "error":
                        raise LipSyncError(f"ComfyUI lip-sync failed: {json.dumps(status)}")
                    for node_out in entry.get("outputs", {}).values():
                        vids = node_out.get("gifs") or node_out.get("videos") or []
                        if vids:
                            meta = vids[0]
                            dl = await client.get(
                                f"{base}/view",
                                params={
                                    "filename": meta["filename"],
                                    "subfolder": meta.get("subfolder", ""),
                                    "type": meta.get("type", "output"),
                                },
                            )
                            dl.raise_for_status()
                            output_video_path.parent.mkdir(parents=True, exist_ok=True)
                            output_video_path.write_bytes(dl.content)
                            return output_video_path
            if progress_cb:
                progress_cb(min(75, 25 + tick), "Waiting for ComfyUI lip-sync synthesis...")

        raise LipSyncError("ComfyUI lip-sync timed out without returning a video.")


async def check_lipsync_providers() -> list[ProviderCapability]:
    comfy_ls_ok = False
    comfy_ls_detail = f"Not connected at {settings.comfyui_base_url}"
    try:
        async with httpx.AsyncClient(timeout=1.5) as client:
            r = await client.get(f"{settings.comfyui_base_url.rstrip('/')}/object_info")
            if r.status_code == 200:
                nodes = r.json()
                has_node = any(k in nodes for k in ("MuseTalkRun", "SadTalker", "Wav2Lip"))
                comfy_ls_ok = has_node
                comfy_ls_detail = (
                    "ComfyUI lip-sync node ready"
                    if has_node
                    else "ComfyUI running, install MuseTalk/SadTalker/Wav2Lip node"
                )
    except Exception:
        pass

    mt_status = get_musetalk_install_status()
    musetalk_ok = bool(
        settings.musetalk_api_url
        or (mt_status["venv310_ready"] and mt_status["repo_ready"] and mt_status["weights_ready"])
    )
    wav2lip_ok = bool(
        settings.allow_noncommercial_wav2lip
        and (
            settings.wav2lip_api_url
            or (
                settings.wav2lip_repo_dir
                and Path(settings.wav2lip_repo_dir).exists()
                and settings.wav2lip_checkpoint
                and Path(settings.wav2lip_checkpoint).exists()
            )
        )
    )

    return [
        ProviderCapability(
            id="musetalk",
            name="MuseTalk 1.5 Local Worker (MIT License)",
            category="lipsync",
            kind="local",
            configured=musetalk_ok,
            available=musetalk_ok,
            detail=(
                "MuseTalk 1.5 local Python 3.10 worker & weights ready"
                if musetalk_ok
                else "Needs Python 3.10 venv & MuseTalk 1.5 model weights (see Hardware & Engine Status)"
            ),
            requires_env=[],
        ),
        ProviderCapability(
            id="wav2lip",
            name="Wav2Lip (Non-Commercial LRS2 Restricted)",
            category="lipsync",
            kind="local",
            configured=wav2lip_ok,
            available=wav2lip_ok,
            detail=(
                "Enabled for non-commercial research only"
                if settings.allow_noncommercial_wav2lip
                else "Disabled by default: LRS2 weights are non-commercial only"
            ),
            requires_env=["ALLOW_NONCOMMERCIAL_WAV2LIP"],
        ),
        ProviderCapability(
            id="comfyui_lipsync",
            name="ComfyUI Lip-Sync (MuseTalk / SadTalker)",
            category="lipsync",
            kind="local",
            configured=bool(settings.comfyui_base_url),
            available=comfy_ls_ok,
            detail=comfy_ls_detail,
            requires_env=["COMFYUI_BASE_URL"],
        ),
        ProviderCapability(
            id="custom_http",
            name="Custom GPU Lip-Sync Endpoint",
            category="lipsync",
            kind="external_api",
            configured=bool(settings.lipsync_api_url),
            available=bool(settings.lipsync_api_url),
            detail="Configured via LIPSYNC_API_URL" if settings.lipsync_api_url else "Set LIPSYNC_API_URL & LIPSYNC_API_KEY in backend/.env",
            requires_env=["LIPSYNC_API_URL", "LIPSYNC_API_KEY"],
        ),
    ]
