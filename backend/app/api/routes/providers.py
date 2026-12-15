from __future__ import annotations

import uuid
from dataclasses import asdict
from fastapi import APIRouter, HTTPException

from app.core.config import settings
from app.providers.i2v_provider import check_i2v_providers
from app.providers.image_provider import check_image_providers
from app.providers.lipsync_provider import check_lipsync_providers
from app.providers.music_provider import check_music_providers, list_music_presets
from app.providers.story_provider import check_story_providers
from app.providers.tts_provider import (
    TtsError,
    check_tts_providers,
    list_available_voices,
    synthesize_speech,
)
from app.schemas.studio import TtsPreviewRequest
from app.services.ffmpeg_service import find_ffmpeg_binary, probe_media_duration
from app.services.media_service import get_audio_duration_sec
from app.services.serializers import to_media_url

router = APIRouter(prefix="/providers", tags=["providers"])


@router.get("/status")
async def get_provider_status():
    story = await check_story_providers()
    image = await check_image_providers()
    i2v = await check_i2v_providers()
    tts = await check_tts_providers()
    music = await check_music_providers()
    lipsync = await check_lipsync_providers()
    ffmpeg_bin = find_ffmpeg_binary()

    return {
        "ffmpeg": {
            "available": bool(ffmpeg_bin),
            "path": ffmpeg_bin,
        },
        "providers": [asdict(p) for p in (*story, *image, *i2v, *tts, *music, *lipsync)],
        "voices": list_available_voices(),
        "music_presets": list_music_presets(),
    }


@router.post("/tts/preview")
async def preview_tts_voice(payload: TtsPreviewRequest):
    preview_dir = settings.audio_dir / "_previews"
    preview_dir.mkdir(parents=True, exist_ok=True)
    # Keep preview cache tidy (retain latest 15 files)
    existing = sorted(preview_dir.glob("*.*"), key=lambda p: p.stat().st_mtime, reverse=True)
    for old in existing[15:]:
        try:
            old.unlink()
        except Exception:
            pass

    out_path = preview_dir / f"preview_{uuid.uuid4().hex[:10]}.mp3"
    try:
        saved_path, used_provider, dur = await synthesize_speech(
            text=payload.text,
            language=payload.language,
            output_path=out_path,
            provider=payload.provider,
            gender=payload.gender,
            voice=payload.voice,
            speed=payload.speed,
            pitch_hz=payload.pitch_hz,
            volume=payload.volume,
        )
    except TtsError as exc:
        code = 422 if exc.unconfigured else 502
        raise HTTPException(status_code=code, detail=str(exc)) from exc

    measured = dur or get_audio_duration_sec(saved_path) or probe_media_duration(saved_path)
    return {
        "audio_url": to_media_url(str(saved_path)),
        "provider_used": used_provider,
        "duration_sec": measured,
    }
