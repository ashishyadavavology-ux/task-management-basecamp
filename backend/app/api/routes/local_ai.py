from __future__ import annotations

import asyncio
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from app.core.config import settings
from app.services.hardware_service import get_hardware_and_engine_report
from app.services.musetalk_worker import MuseTalkWorkerError, run_musetalk_local_inference
from app.services.serializers import to_media_url

router = APIRouter(prefix="/local-ai", tags=["local-ai"])

# In-memory registry for localhost-only direct worker jobs
_LOCAL_JOBS: dict[str, dict[str, Any]] = {}


def _require_localhost(request: Request) -> None:
    host = request.client.host if request.client else "127.0.0.1"
    if host not in {"127.0.0.1", "::1", "localhost", "testclient"}:
        raise HTTPException(
            status_code=403,
            detail="Local AI worker endpoints are restricted to localhost requests only.",
        )


class LocalMuseTalkJobRequest(BaseModel):
    image_path: str = Field(min_length=1)
    audio_path: str = Field(min_length=1)
    fps: int = Field(default=25, ge=15, le=60)


@router.get("/hardware")
def get_hardware_compatibility(request: Request):
    _require_localhost(request)
    return get_hardware_and_engine_report()


@router.post("/musetalk/generate", status_code=202)
async def start_localhost_musetalk_job(payload: LocalMuseTalkJobRequest, request: Request):
    _require_localhost(request)
    img_p = Path(payload.image_path)
    aud_p = Path(payload.audio_path)
    if not img_p.exists():
        raise HTTPException(status_code=400, detail=f"Image file not found: {img_p}")
    if not aud_p.exists():
        raise HTTPException(status_code=400, detail=f"Audio file not found: {aud_p}")

    job_id = uuid.uuid4().hex[:12]
    out_mp4 = settings.talking_studio_dir / "local_jobs" / f"musetalk_{job_id}.mp4"
    _LOCAL_JOBS[job_id] = {
        "job_id": job_id,
        "status": "queued",
        "progress": 0,
        "logs": ["Queued localhost MuseTalk 1.5 job"],
        "output_path": None,
        "output_url": None,
        "error_message": None,
        "cancel_requested": False,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }

    async def _worker() -> None:
        job = _LOCAL_JOBS[job_id]
        job["status"] = "running"

        def _prog(pct: int, msg: str) -> None:
            job["progress"] = pct
            job["logs"].append(msg)

        try:
            saved = await run_musetalk_local_inference(
                image_path=img_p,
                audio_path=aud_p,
                output_mp4_path=out_mp4,
                fps=payload.fps,
                cancel_check=lambda: bool(job["cancel_requested"]),
                progress_cb=_prog,
            )
            job["status"] = "completed"
            job["progress"] = 100
            job["output_path"] = str(saved)
            job["output_url"] = to_media_url(str(saved))
        except MuseTalkWorkerError as exc:
            job["status"] = "cancelled" if job["cancel_requested"] else "failed"
            job["error_message"] = str(exc)
            job["logs"].append(f"ERROR: {exc}")

    asyncio.create_task(_worker())
    return _LOCAL_JOBS[job_id]


@router.get("/jobs/{job_id}")
def get_local_job_status(job_id: str, request: Request):
    _require_localhost(request)
    job = _LOCAL_JOBS.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Local AI job not found.")
    return job


@router.post("/jobs/{job_id}/cancel")
def cancel_local_job(job_id: str, request: Request):
    _require_localhost(request)
    job = _LOCAL_JOBS.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Local AI job not found.")
    job["cancel_requested"] = True
    if job["status"] in ("queued", "running"):
        job["status"] = "cancelled"
        job["logs"].append("Cancellation requested by user.")
    return job
