from fastapi.testclient import TestClient

from app.main import app


def test_local_hardware_report_and_license_audit():
    with TestClient(app) as client:
        resp = client.get("/api/local-ai/hardware")
        assert resp.status_code == 200
        data = resp.json()
        assert data["memory"]["total_gb"] > 0
        assert data["disk"]["free_gb"] > 0
        assert "gpu" in data and "fp16_supported" in data["gpu"]
        assert "musetalk" in data and "weights_ready" in data["musetalk"]

        licenses = {lic["id"]: lic for lic in data["licenses"]}
        assert licenses["musetalk_1_5"]["commercial_allowed"] is True
        assert licenses["musetalk_1_5"]["enabled"] is True
        assert licenses["piper_tts"]["commercial_allowed"] is True
        assert licenses["wav2lip"]["commercial_allowed"] is False
        assert licenses["wav2lip"]["enabled"] is False


def test_wav2lip_blocked_by_license_guard_and_musetalk_local_honest():
    with TestClient(app) as client:
        created = client.post(
            "/api/talking-studio",
            json={"title": "License Check", "aspect_ratio": "9:16", "lipsync_provider": "wav2lip"},
        ).json()
        cid = created["id"]

        # Create dummy image & audio via API
        import io
        from PIL import Image

        buf = io.BytesIO()
        Image.new("RGB", (64, 64), (100, 50, 20)).save(buf, format="PNG")
        client.post(
            f"/api/talking-studio/{cid}/image/upload",
            files={"file": ("p.png", buf.getvalue(), "image/png")},
        ).raise_for_status()

        seg_id = created["dialogue_segments"][0]["id"]
        client.patch(
            f"/api/talking-studio/{cid}",
            json={
                "dialogue_segments": [
                    {
                        "id": seg_id,
                        "text": "Testing license guard.",
                        "language": "English",
                        "gender": "female",
                        "voice": "edge:en-IN-NeerjaNeural",
                    }
                ]
            },
        ).raise_for_status()
        client.post(f"/api/talking-studio/{cid}/audio/generate").raise_for_status()

        # Attempting Wav2Lip without ALLOW_NONCOMMERCIAL_WAV2LIP must fail honestly
        gen = client.post(
            f"/api/talking-studio/{cid}/generate-video",
            json={"lipsync_provider": "wav2lip"},
        )
        assert gen.status_code == 202
        import time

        time.sleep(0.35)
        after = client.get(f"/api/talking-studio/{cid}").json()
        assert after["status"] == "unconfigured"
        assert "LRS2" in (after["error_message"] or "")

        client.delete(f"/api/talking-studio/{cid}")
