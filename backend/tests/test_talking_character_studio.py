import io
import subprocess
import time
from pathlib import Path

from fastapi.testclient import TestClient
from PIL import Image

from app.main import app
from app.providers.music_provider import synthesize_ambient_bgm
from app.services.ffmpeg_service import find_ffmpeg_binary, master_talking_clips_to_mp4, probe_media_duration


def _portrait_png(color=(180, 90, 40), size=(400, 500)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, format="PNG")
    return buf.getvalue()


def test_talking_studio_portrait_multi_segment_hindi_tts_and_honest_lipsync_status():
    with TestClient(app) as client:
        # Provider status includes lipsync providers
        st = client.get("/api/providers/status")
        assert st.status_code == 200
        providers = st.json()["providers"]
        assert any(p["category"] == "lipsync" and p["id"] == "musetalk" for p in providers)
        assert any(p["category"] == "lipsync" and p["id"] == "wav2lip" for p in providers)

        # Create talking clip with 2 dialogue segments (Hindi + English)
        created = client.post(
            "/api/talking-studio",
            json={
                "title": "भगवान श्रीराम संवाद",
                "aspect_ratio": "9:16",
                "fps": 30,
                "lipsync_provider": "musetalk",
            },
        )
        assert created.status_code == 201
        clip = created.json()
        cid = clip["id"]
        seg1_id = clip["dialogue_segments"][0]["id"]

        # Upload portrait image (preserves original)
        up = client.post(
            f"/api/talking-studio/{cid}/image/upload",
            files={"file": ("rama_portrait.png", _portrait_png(), "image/png")},
        )
        assert up.status_code == 200
        assert up.json()["source_image_origin"] == "uploaded"
        assert up.json()["source_image_url"] is not None

        # Update with 2 multi-segment Hindi & English dialogues
        seg2_id = "seg_en_2"
        patched = client.patch(
            f"/api/talking-studio/{cid}",
            json={
                "dialogue_segments": [
                    {
                        "id": seg1_id,
                        "text": "हे पार्थ! सत्य और धर्म के मार्ग पर सदैव अडिग रहो।",
                        "language": "Hindi",
                        "gender": "male",
                        "voice": "edge:hi-IN-MadhurNeural",
                    },
                    {
                        "id": seg2_id,
                        "text": "Courage lights the darkest path.",
                        "language": "English",
                        "gender": "female",
                        "voice": "edge:en-IN-NeerjaNeural",
                    },
                ]
            },
        )
        assert patched.status_code == 200
        assert len(patched.json()["dialogue_segments"]) == 2

        # Generate speech for all segments & verify merged audio
        aud = client.post(f"/api/talking-studio/{cid}/audio/generate")
        assert aud.status_code == 200, aud.text
        aud_json = aud.json()
        assert aud_json["combined_audio_url"].endswith(".mp3")
        assert aud_json["audio_duration_sec"] and aud_json["audio_duration_sec"] > 3.0
        for s in aud_json["dialogue_segments"]:
            assert s["audio_url"] is not None
            assert s["duration_sec"] and s["duration_sec"] > 1.0

        # Verify audio file is retrievable by browser
        dl = client.get(aud_json["combined_audio_url"])
        assert dl.status_code == 200
        assert len(dl.content) > 4000

        # Trigger lip-sync generation without MuseTalk server -> must report unconfigured honestly
        gen = client.post(
            f"/api/talking-studio/{cid}/generate-video",
            json={"lipsync_provider": "musetalk"},
        )
        assert gen.status_code == 202
        time.sleep(0.4)
        after = client.get(f"/api/talking-studio/{cid}").json()
        assert after["status"] == "unconfigured"
        assert after["output_video_url"] is None
        assert "MUSETALK" in (after["error_message"] or "")

        client.delete(f"/api/talking-studio/{cid}")


def test_master_talking_clips_916_169_11_and_bgm_ducking(tmp_path: Path):
    ffmpeg = find_ffmpeg_binary()
    assert ffmpeg is not None

    # Create two sample lip-synced MP4 clips via FFmpeg (simulating provider output MP4s)
    seg1 = tmp_path / "raw1.mp4"
    seg2 = tmp_path / "raw2.mp4"
    for idx, p in enumerate((seg1, seg2)):
        subprocess.run(
            [
                ffmpeg,
                "-y",
                "-f",
                "lavfi",
                "-i",
                f"color=c={'navy' if idx == 0 else 'purple'}:s=512x512:d=1.5",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=440:duration=1.5",
                "-c:v",
                "libx264",
                "-pix_fmt",
                "yuv420p",
                "-c:a",
                "aac",
                "-shortest",
                str(p),
            ],
            check=True,
            capture_output=True,
        )

    bgm = synthesize_ambient_bgm("devotional_epic_tanpura", 4.0, tmp_path / "bgm.wav")

    for w, h, name in [(360, 640, "vertical_9_16.mp4"), (640, 360, "landscape_16_9.mp4"), (480, 480, "square_1_1.mp4")]:
        out = tmp_path / name
        master_talking_clips_to_mp4(
            segment_videos=[seg1, seg2],
            output_mp4_path=out,
            width=w,
            height=h,
            fps=24,
            bgm_path=bgm,
            bgm_volume=0.2,
        )
        assert out.exists() and out.stat().st_size > 5000
        dur = probe_media_duration(out)
        assert dur is not None and 2.5 <= dur <= 3.6
