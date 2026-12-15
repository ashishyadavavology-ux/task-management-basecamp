import io
import time
from fastapi.testclient import TestClient
from PIL import Image

from app.main import app


def _png_bytes(color=(30, 80, 140), size=(320, 180)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, format="PNG")
    return buf.getvalue()


def test_provider_status_and_honest_offline_image_failure():
    with TestClient(app) as client:
        st = client.get("/api/providers/status")
        assert st.status_code == 200
        body = st.json()
        assert body["ffmpeg"]["available"] is True
        assert any(p["id"] == "local_rules" and p["available"] for p in body["providers"])

        proj = client.post(
            "/api/projects",
            json={
                "title": "API Export & Error Test",
                "story_text": "A lantern burned in the rain.",
                "format_preset": "youtube_landscape",
                "target_duration_sec": 10,
            },
        ).json()
        pid = proj["id"]

        sc = client.post(
            f"/api/projects/{pid}/scenes",
            json={
                "title": "Rainy Bridge",
                "narration_text": "A lantern burned softly in the rain.",
                "estimated_duration_sec": 3.0,
            },
        ).json()
        sid = sc["id"]

        # Trigger image generation with unconfigured provider -> must fail honestly, never fake image
        gen_task = client.post(
            f"/api/projects/{pid}/scenes/{sid}/image/generate",
            json={"provider": "none"},
        )
        assert gen_task.status_code == 202
        time.sleep(0.3)

        refreshed = client.get(f"/api/projects/{pid}").json()
        scene_after = refreshed["scenes"][0]
        assert scene_after["image_status"] == "unconfigured"
        assert scene_after["image_url"] is None
        assert scene_after["image_error"]

        # Now upload a real scene image manually and export MP4
        up = client.post(
            f"/api/projects/{pid}/scenes/{sid}/image/upload",
            files={"file": ("bridge.png", _png_bytes(), "image/png")},
        )
        assert up.status_code == 200
        assert up.json()["image_source"] == "uploaded"

        bgm = client.post(
            f"/api/projects/{pid}/bgm/preset",
            data={"preset_id": "ambient_cinematic"},
        )
        assert bgm.status_code == 200

        exp = client.post(
            f"/api/projects/{pid}/export",
            json={
                "format_preset": "custom",
                "resolution_width": 640,
                "resolution_height": 360,
                "fps": 24,
                "burn_subtitles": True,
            },
        )
        assert exp.status_code == 202
        task_id = exp.json()["id"]

        # Wait for background FFmpeg render task to complete
        final_task = None
        for _ in range(40):
            tlist = client.get(f"/api/projects/{pid}/tasks").json()
            final_task = next(t for t in tlist if t["id"] == task_id)
            if final_task["status"] in ("completed", "failed"):
                break
            time.sleep(0.5)

        assert final_task is not None
        assert final_task["status"] == "completed", final_task.get("error_message")
        assert final_task["output_url"] is not None

        # Verify MP4 is downloadable via /api/media/...
        dl = client.get(final_task["output_url"])
        assert dl.status_code == 200
        assert len(dl.content) > 5000

        client.delete(f"/api/projects/{pid}")
