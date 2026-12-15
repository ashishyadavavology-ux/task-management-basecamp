import io
from fastapi.testclient import TestClient
from PIL import Image

from app.main import app


def _make_png_bytes(color=(120, 40, 200), size=(64, 64)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, format="PNG")
    return buf.getvalue()


def test_project_lifecycle_story_preservation_and_characters():
    with TestClient(app) as client:
        story = "Arjuna stood before the misty valley. आकाश में बिजली चमकी।"
        create_resp = client.post(
            "/api/projects",
            json={
                "title": "Katha Test Story",
                "story_text": story,
                "genre": "Mythology",
                "language": "Hindi + English",
                "narrative_style": "Cinematic",
                "target_duration_sec": 30,
                "format_preset": "instagram_reels",
            },
        )
        assert create_resp.status_code == 201
        proj = create_resp.json()
        pid = proj["id"]
        assert proj["resolution_width"] == 1080
        assert proj["resolution_height"] == 1920

        # Create character and upload two reference images
        ch_resp = client.post(
            "/api/characters",
            json={
                "project_id": pid,
                "is_global": True,
                "name": "Arjuna",
                "role": "Protagonist",
                "description": "Warrior prince",
                "appearance_notes": "Golden armor, dark curly hair, bow",
            },
        )
        assert ch_resp.status_code == 201
        cid = ch_resp.json()["id"]

        img_resp = client.post(
            f"/api/characters/{cid}/images",
            files=[
                ("files", ("front.png", _make_png_bytes((200, 120, 40)), "image/png")),
                ("files", ("side.png", _make_png_bytes((40, 180, 120)), "image/png")),
            ],
            data={"label": "Portrait"},
        )
        assert img_resp.status_code == 200
        assert len(img_resp.json()["images"]) == 2
        assert img_resp.json()["images"][0]["is_primary"] is True

        # Generate story outline -> must NOT modify original story_text
        outline_resp = client.post(f"/api/projects/{pid}/story/outline", json={})
        assert outline_resp.status_code == 200
        outlined = outline_resp.json()
        assert outlined["story_text"] == story
        assert outlined["proposed_outline"] is not None
        assert len(outlined["proposed_outline"]["scenes"]) >= 2

        # Apply outline -> creates editable scenes
        apply_resp = client.post(
            f"/api/projects/{pid}/story/apply-outline",
            json={"replace_existing_scenes": True},
        )
        assert apply_resp.status_code == 200
        applied = apply_resp.json()
        assert len(applied["scenes"]) >= 2

        # Duplicate & delete cleanup
        dup_resp = client.post(f"/api/projects/{pid}/duplicate")
        assert dup_resp.status_code == 201
        dup_id = dup_resp.json()["id"]

        assert client.delete(f"/api/projects/{dup_id}").status_code == 200
        assert client.delete(f"/api/projects/{pid}").status_code == 200
        assert client.delete(f"/api/characters/{cid}").status_code == 200
