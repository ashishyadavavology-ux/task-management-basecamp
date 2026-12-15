from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles

from app.api.routes import characters, local_ai, media, projects, providers, scenes, talking_studio
from app.core.config import PROJECT_ROOT, settings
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
app.include_router(local_ai.router, prefix="/api")
app.include_router(media.router, prefix="/api")

FRONTEND_DIST = PROJECT_ROOT / "frontend" / "dist"
if (FRONTEND_DIST / "assets").exists():
    app.mount("/assets", StaticFiles(directory=str(FRONTEND_DIST / "assets")), name="frontend-assets")


@app.get("/", include_in_schema=False)
def serve_root_app():
    index_file = FRONTEND_DIST / "index.html"
    if index_file.exists():
        return FileResponse(index_file)
    return HTMLResponse(
        "<h2>KathaStudio AI API is running</h2>"
        "<p>Open the frontend studio at <a href='http://localhost:5173'>http://localhost:5173</a> "
        "or API docs at <a href='/docs'>/docs</a>.</p>"
    )


@app.get("/{full_path:path}", include_in_schema=False)
def spa_fallback(full_path: str):
    if full_path.startswith("api/"):
        raise HTTPException(status_code=404, detail="API route not found")
    candidate = (FRONTEND_DIST / full_path).resolve()
    if FRONTEND_DIST.exists() and str(candidate).startswith(str(FRONTEND_DIST.resolve())) and candidate.is_file():
        return FileResponse(candidate)
    index_file = FRONTEND_DIST / "index.html"
    if index_file.exists():
        return FileResponse(index_file)
    raise HTTPException(status_code=404, detail="Not Found")
