from __future__ import annotations

from dataclasses import asdict
from fastapi import APIRouter

from app.providers.i2v_provider import check_i2v_providers
from app.providers.image_provider import check_image_providers
from app.providers.music_provider import check_music_providers, list_music_presets
from app.providers.story_provider import check_story_providers
from app.providers.tts_provider import check_tts_providers, list_available_voices
from app.services.ffmpeg_service import find_ffmpeg_binary

router = APIRouter(prefix="/providers", tags=["providers"])


@router.get("/status")
async def get_provider_status():
    story = await check_story_providers()
    image = await check_image_providers()
    i2v = await check_i2v_providers()
    tts = await check_tts_providers()
    music = await check_music_providers()
    ffmpeg_bin = find_ffmpeg_binary()

    return {
        "ffmpeg": {
            "available": bool(ffmpeg_bin),
            "path": ffmpeg_bin,
        },
        "providers": [asdict(p) for p in (*story, *image, *i2v, *tts, *music)],
        "voices": list_available_voices(),
        "music_presets": list_music_presets(),
    }
