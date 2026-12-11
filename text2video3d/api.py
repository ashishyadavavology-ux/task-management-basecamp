"""Optional FastAPI server. One worker, because the machine has one GPU."""

from __future__ import annotations

import queue
import threading
import uuid
from pathlib import Path
from typing import Any, Optional

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel

from pipeline.config import GenerateRequest, load_settings
from pipeline.orchestrator import Orchestrator
from pipeline.utils import RUN_DIR_RE, PipelineError, setup_logging

LOGGER = setup_logging()
ALLOWED_FILES = {"image.png", "image_nobg.png", "mesh.glb", "video.mp4", "meta.json"}


class JobStatus(BaseModel):
    job_id: str
    state: str
    progress: float
    message: str
    run_dir: Optional[str] = None
    error: Optional[str] = None


class JobRecord:
    def __init__(self, request: GenerateRequest) -> None:
        self.request = request
        self.state = "queued"
        self.progress = 0.0
        self.message = "Queued"
        self.run_dir: Optional[str] = None
        self.error: Optional[str] = None


def create_app() -> FastAPI:
    settings = load_settings()
    orchestrator = Orchestrator(settings)
    jobs: dict[str, JobRecord] = {}
    pending: queue.Queue[tuple[str, str]] = queue.Queue()

    def worker() -> None:
        while True:
            job_id, kind = pending.get()
            record = jobs[job_id]
            record.state = "running"

            def report(fraction: float, message: str) -> None:
                record.progress = fraction
                record.message = message

            try:
                if kind == "video":
                    if not record.run_dir:
                        raise PipelineError("No mesh run to render.")
                    result = orchestrator.render_video_only(Path(record.run_dir), record.request, report)
                else:
                    result = orchestrator.generate(record.request, report)
                record.run_dir = str(result.run_dir)
                record.state = "done"
                record.progress = 1.0
                record.message = "Done"
            except Exception as exc:
                LOGGER.exception("Job %s failed", job_id)
                record.state = "error"
                record.error = str(exc)
                record.message = str(exc)
            finally:
                pending.task_done()

    thread = threading.Thread(target=worker, name="text2video3d-worker", daemon=True)
    thread.start()
    app = FastAPI(title="text2video3d", version="1.0.0")

    @app.post("/generate", response_model=JobStatus)
    def generate(request: GenerateRequest) -> JobStatus:
        job_id = uuid.uuid4().hex[:12]
        jobs[job_id] = JobRecord(request)
        pending.put((job_id, "full"))
        return _status(job_id, jobs[job_id])

    class VideoOnly(BaseModel):
        run_dir: str
        request: GenerateRequest

    @app.post("/render-video", response_model=JobStatus)
    def render_video(body: VideoOnly) -> JobStatus:
        folder = Path(body.run_dir)
        if not (folder / "mesh.glb").is_file():
            raise HTTPException(status_code=404, detail="mesh.glb was not found in that run.")
        job_id = uuid.uuid4().hex[:12]
        record = JobRecord(body.request)
        record.run_dir = str(folder)
        jobs[job_id] = record
        pending.put((job_id, "video"))
        return _status(job_id, record)

    @app.get("/status/{job_id}", response_model=JobStatus)
    def status(job_id: str) -> JobStatus:
        record = jobs.get(job_id)
        if record is None:
            raise HTTPException(status_code=404, detail="Unknown job.")
        return _status(job_id, record)

    @app.get("/download/{job_id}/{filename}")
    def download(job_id: str, filename: str) -> FileResponse:
        if filename not in ALLOWED_FILES:
            raise HTTPException(status_code=400, detail="That file is not downloadable.")
        record = jobs.get(job_id)
        if record is None or not record.run_dir:
            raise HTTPException(status_code=404, detail="Job has no output yet.")
        folder = Path(record.run_dir)
        if not RUN_DIR_RE.match(folder.name):
            raise HTTPException(status_code=400, detail="Unexpected run folder name.")
        path = (folder / filename).resolve()
        if path.parent != folder.resolve() or not path.is_file():
            raise HTTPException(status_code=404, detail="File not ready.")
        return FileResponse(path, filename=filename)

    return app


def _status(job_id: str, record: JobRecord) -> JobStatus:
    return JobStatus(
        job_id=job_id,
        state=record.state,
        progress=record.progress,
        message=record.message,
        run_dir=record.run_dir,
        error=record.error,
    )


app = create_app()


def main() -> None:
    import uvicorn

    uvicorn.run("api:app", host="127.0.0.1", port=8000, reload=False)


if __name__ == "__main__":
    main()
