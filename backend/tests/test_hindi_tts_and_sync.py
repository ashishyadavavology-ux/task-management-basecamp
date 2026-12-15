import io
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.main import app
from app.providers.tts_provider import TtsError, split_narration_chunks, synthesize_speech

HINDI_TEST_TEXT = (
    "प्राचीन समय में अयोध्या नगरी में राजा दशरथ का राज्य था। "
    "उनके पुत्र भगवान श्रीराम अपने अच्छे स्वभाव, साहस और दया के लिए पूरे राज्य में प्रसिद्ध थे।"
)


def _png_bytes() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (360, 640), (35, 25, 65)).save(buf, format="PNG")
    return buf.getvalue()


def test_hindi_chunking_preserves_text_without_duplication():
    long_text = " ".join([HINDI_TEST_TEXT] * 4)
    chunks = split_narration_chunks(long_text, max_chars=220)
    assert len(chunks) >= 4
    rejoined = " ".join(chunks)
    assert rejoined == " ".join(long_text.split())


@pytest.mark.asyncio
async def test_windows_sapi_and_piper_never_fake_hindi(tmp_path: Path):
    with pytest.raises(TtsError):
        await synthesize_speech(
            text=HINDI_TEST_TEXT,
            language="Hindi",
            output_path=tmp_path / "sapi_hi.wav",
            provider="windows_sapi",
        )

    with pytest.raises(TtsError):
        await synthesize_speech(
            text=HINDI_TEST_TEXT,
            language="Hindi",
            output_path=tmp_path / "piper_hi.wav",
            provider="piper",
        )


def test_hindi_edge_tts_end_to_end_playback_and_mp4_export():
    with TestClient(app) as client:
        # 1. Preview endpoint with Male Hindi voice (hi-IN-MadhurNeural)
        prev = client.post(
            "/api/providers/tts/preview",
            json={
                "text": HINDI_TEST_TEXT,
                "provider": "edge_tts",
                "language": "Hindi",
                "gender": "male",
                "voice": "edge:hi-IN-MadhurNeural",
                "speed": 1.0,
                "pitch_hz": 0,
                "volume": 1.0,
            },
        )
        assert prev.status_code == 200, prev.text
        prev_body = prev.json()
        assert prev_body["provider_used"] == "edge_tts:hi-IN-MadhurNeural"
        assert prev_body["duration_sec"] and prev_body["duration_sec"] > 3.0
        assert prev_body["audio_url"].endswith(".mp3")

        # 2. Create project & scene with exact Hindi test text
        proj = client.post(
            "/api/projects",
            json={
                "title": "अयोध्या की कथा",
                "story_text": HINDI_TEST_TEXT,
                "genre": "Mythology",
                "language": "Hindi",
                "narrative_style": "Cinematic",
                "target_duration_sec": 30,
                "format_preset": "instagram_reels",
            },
        ).json()
        pid = proj["id"]

        sc = client.post(
            f"/api/projects/{pid}/scenes",
            json={
                "title": "अयोध्या राज्य",
                "narration_text": HINDI_TEST_TEXT,
                "estimated_duration_sec": 5.0,
            },
        ).json()
        sid = sc["id"]

        client.post(
            f"/api/projects/{pid}/scenes/{sid}/image/upload",
            files={"file": ("ayodhya.png", _png_bytes(), "image/png")},
        ).raise_for_status()

        # 3. Generate Hindi narration with Female voice (hi-IN-SwaraNeural)
        tts_resp = client.post(
            f"/api/projects/{pid}/scenes/{sid}/audio/tts",
            json={
                "provider": "edge_tts",
                "language": "Hindi",
                "gender": "female",
                "voice": "edge:hi-IN-SwaraNeural",
                "speed": 1.0,
                "pitch_hz": 0,
                "volume": 1.0,
            },
        )
        assert tts_resp.status_code == 200, tts_resp.text
        voiced = tts_resp.json()
        assert voiced["narration_audio_url"].endswith(".mp3")
        assert voiced["narration_audio_source"] == "tts:edge_tts:hi-IN-SwaraNeural"
        assert voiced["narration_duration_sec"] and voiced["narration_duration_sec"] > 5.0
        # Scene duration must extend so Hindi narration is never cut off!
        assert voiced["estimated_duration_sec"] >= voiced["narration_duration_sec"]

        # 4. Verify audio MP3 can be fetched by the browser
        audio_dl = client.get(voiced["narration_audio_url"])
        assert audio_dl.status_code == 200
        assert len(audio_dl.content) > 5000

        # 5. Verify failing regeneration preserves existing audio
        bad_tts = client.post(
            f"/api/projects/{pid}/scenes/{sid}/audio/tts",
            json={"provider": "windows_sapi", "language": "Hindi"},
        )
        assert bad_tts.status_code == 422
        still_voiced = client.get(f"/api/projects/{pid}").json()["scenes"][0]
        assert still_voiced["narration_audio_url"] == voiced["narration_audio_url"]

        # 6. Attach BGM and export final MP4 including Hindi narration
        client.post(
            f"/api/projects/{pid}/bgm/preset",
            data={"preset_id": "devotional_epic_tanpura"},
        ).raise_for_status()
        exp = client.post(
            f"/api/projects/{pid}/export",
            json={
                "format_preset": "custom",
                "resolution_width": 360,
                "resolution_height": 640,
                "fps": 24,
                "burn_subtitles": True,
            },
        )
        assert exp.status_code == 202
        task_id = exp.json()["id"]

        final_task = None
        for _ in range(45):
            tlist = client.get(f"/api/projects/{pid}/tasks").json()
            final_task = next(t for t in tlist if t["id"] == task_id)
            if final_task["status"] in ("completed", "failed"):
                break
            time.sleep(0.5)

        assert final_task is not None
        assert final_task["status"] == "completed", final_task.get("error_message")
        mp4_dl = client.get(final_task["output_url"])
        assert mp4_dl.status_code == 200
        assert len(mp4_dl.content) > 10000

        client.delete(f"/api/projects/{pid}")
