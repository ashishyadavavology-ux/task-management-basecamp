from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from typing import Callable, Coroutine, Any

from sqlalchemy.orm import Session

from app.core.logging_config import logger
from app.db.session import SessionLocal
from app.models.entities import BackgroundTask


def _now_tag() -> str:
    return datetime.now(timezone.utc).strftime("%H:%M:%S")


def append_task_log(db: Session, task: BackgroundTask, progress: int, message: str) -> None:
    logs = list(task.logs or [])
    logs.append(f"[{_now_tag()}] {message}")
    task.logs = logs[-100:]
    task.progress = max(0, min(100, progress))
    db.commit()


def is_task_cancelled(task_id: str) -> bool:
    with SessionLocal() as db:
        t = db.get(BackgroundTask, task_id)
        return bool(t and (t.cancel_requested or t.status == "cancelled"))


def launch_background_task(
    task_id: str,
    worker: Callable[[str], Coroutine[Any, Any, None]],
) -> None:
    async def _wrapped() -> None:
        try:
            await worker(task_id)
        except Exception as exc:
            logger.exception(f"Background task {task_id} crashed: {exc}")
            with SessionLocal() as db:
                task = db.get(BackgroundTask, task_id)
                if task and task.status not in ("completed", "cancelled"):
                    task.status = "failed"
                    task.error_message = str(exc)
                    task.completed_at = datetime.now(timezone.utc)
                    logs = list(task.logs or [])
                    logs.append(f"[{_now_tag()}] ERROR: {exc}")
                    task.logs = logs[-100:]
                    db.commit()

    asyncio.create_task(_wrapped())
