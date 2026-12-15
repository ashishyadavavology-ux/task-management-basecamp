from __future__ import annotations

from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import characters, media, projects, providers, scenes, talking_studio
from app.core.config import settings
from app.core.logging_config import logger
from app.db.session import init_db


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings.ensure_directories()
    init_db()
    logger.info("KathaStudio AI backend initialized.")
    yield


app = FastAPI(
    title="KathaStudio AI – Story to Cinematic Video Studio API",
    version="1.0.0",
    lifespan=lifespan,
)

origins = [o.strip() for o in settings.cors_origins.split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health_check():
    return {"status": "ok", "app": settings.app_name}


app.include_router(projects.router, prefix="/api")
app.include_router(characters.router, prefix="/api")
app.include_router(scenes.router, prefix="/api")
app.include_router(providers.router, prefix="/api")
app.include_router(talking_studio.router, prefix="/api")
app.include_router(media.router, prefix="/api")
