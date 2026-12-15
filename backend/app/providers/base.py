from __future__ import annotations

import asyncio
from dataclasses import dataclass, field
from typing import Any, Callable, Coroutine, TypeVar

T = TypeVar("T")


@dataclass
class ProviderCapability:
    id: str
    name: str
    category: str  # story | image | i2v | tts | music
    kind: str  # local | external_api
    configured: bool
    available: bool
    detail: str
    requires_env: list[str] = field(default_factory=list)


async def with_retries(
    fn: Callable[[], Coroutine[Any, Any, T]],
    max_retries: int = 2,
    base_delay_sec: float = 1.0,
) -> T:
    last_exc: Exception | None = None
    for attempt in range(max_retries + 1):
        try:
            return await fn()
        except Exception as exc:
            last_exc = exc
            if attempt < max_retries:
                await asyncio.sleep(base_delay_sec * (attempt + 1))
    assert last_exc is not None
    raise last_exc
