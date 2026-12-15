import json
import time
from fastapi.testclient import TestClient

from app.main import app
from app.providers.story_provider import _validate_and_fit_llm_payload


def test_1min_3min_5min_multi_scene_generation_and_exact_durations():
    with TestClient(app) as client:
        for target_sec, min_scenes, max_scenes in [(60, 6, 10), (180, 10, 15), (300, 14, 24)]:
            proj = client.post(
                "/api/projects",
                json={
                    "title": f"श्रीराम की वनवास यात्रा ({target_sec}s)",
                    "story_text": "अयोध्या के राजकुमार श्रीराम ने पिता के वचन का पालन करते हुए चौदह वर्ष का वनवास स्वीकार किया। माता सीता और भाई लक्ष्मण भी उनके साथ चल पड़े।",
                    "genre": "Mythology",
                    "language": "Hindi",
                    "narrative_style": "Cinematic",
                    "target_duration_sec": target_sec,
                    "format_preset": "instagram_reels",
                },
            )
            assert proj.status_code == 201
            pid = proj.json()["id"]

            # Add character with visual consistency traits
            ch = client.post(
                "/api/characters",
                json={
                    "project_id": pid,
                    "name": "श्रीराम",
                    "role": "Protagonist",
                    "description": "Prince of Ayodhya",
                    "appearance_notes": "Saffron dhoti, bow and quiver, calm radiant face, tied dark hair",
                },
            ).json()

            # Generate outline (even from concise 2-sentence Hindi story)
            out_resp = client.post(f"/api/projects/{pid}/story/outline", json={})
            assert out_resp.status_code == 200
            outline = out_resp.json()["proposed_outline"]
            assert outline is not None
            scenes_out = outline["scenes"]
            assert min_scenes <= len(scenes_out) <= max_scenes

            # Verify unique titles, Hindi narration, prompts, camera movement, and exact total duration
            titles = [s["title"] for s in scenes_out]
            assert len(set(titles)) == len(titles)
            for s in scenes_out:
                assert s["narration_text"].strip()
                assert s["background_description"].strip()
                assert s["image_prompt"].strip()
                assert s["animation_prompt"].strip()
                assert s["camera_movement"]
            assert abs(sum(s["estimated_duration_sec"] for s in scenes_out) - target_sec) <= 0.2

            # Apply outline and verify persistence across reload (GET)
            app_resp = client.post(
                f"/api/projects/{pid}/story/apply-outline",
                json={"replace_existing_scenes": True},
            )
            assert app_resp.status_code == 200
            reloaded = client.get(f"/api/projects/{pid}").json()
            assert len(reloaded["scenes"]) == len(scenes_out)
            assert abs(reloaded["total_scene_duration_sec"] - target_sec) <= 0.2

            # Clean up
            client.delete(f"/api/projects/{pid}")
            client.delete(f"/api/characters/{ch['id']}")


def test_scene_duration_over_300_no_422_and_sync_durations():
    with TestClient(app) as client:
        proj = client.post(
            "/api/projects",
            json={
                "title": "Duration Sync Test",
                "story_text": "One day a traveler walked across the desert.",
                "target_duration_sec": 180,
            },
        ).json()
        pid = proj["id"]

        sc = client.post(
            f"/api/projects/{pid}/scenes",
            json={"title": "Scene 1", "narration_text": "Test", "estimated_duration_sec": 415},
        )
        assert sc.status_code == 201
        sid = sc.json()["id"]

        # Updating a scene to 415 must not raise 422 <= 300 anymore
        patch = client.patch(
            f"/api/projects/{pid}/scenes/{sid}",
            json={"estimated_duration_sec": 415},
        )
        assert patch.status_code == 200
        assert patch.json()["estimated_duration_sec"] == 415.0

        # Syncing durations brings project total cleanly back to target_duration_sec (180s)
        client.post(
            f"/api/projects/{pid}/scenes",
            json={"title": "Scene 2", "narration_text": "Part 2", "estimated_duration_sec": 35},
        )
        synced = client.post(f"/api/projects/{pid}/scenes/sync-durations")
        assert synced.status_code == 200
        assert abs(synced.json()["total_scene_duration_sec"] - 180.0) <= 0.2

        client.delete(f"/api/projects/{pid}")


def test_llm_overbudget_415s_restructured_to_180s():
    fake_llm_json = json.dumps(
        {
            "summary": "Ramayana exile arc",
            "narrative_arc": "Ayodhya to Forest",
            "scenes": [
                {
                    "title": f"Scene {i + 1}: Chapter {i + 1}",
                    "narration_text": f"Narration beat {i + 1}",
                    "estimated_duration_sec": 41.5,  # 10 * 41.5 = 415s (> 180s budget)
                    "character_ids": ["char-1"],
                    "background_description": "Ayodhya palace",
                    "image_prompt": "Royal palace courtyard",
                    "animation_prompt": "Slow pan",
                }
                for i in range(10)
            ],
        }
    )
    res = _validate_and_fit_llm_payload(
        raw_json_text=fake_llm_json,
        provider_label="ollama:test",
        title="Ramayana",
        genre="Mythology",
        narrative_style="Cinematic",
        target_duration_sec=180,
        aspect_ratio="9:16",
        characters=[{"id": "char-1", "name": "Rama", "role": "Hero", "appearance_notes": "Golden crown"}],
        desired_scene_count=10,
    )
    assert len(res.scenes) == 10
    assert abs(sum(s.estimated_duration_sec for s in res.scenes) - 180.0) <= 0.2
    assert "Golden crown" in res.scenes[0].image_prompt


def test_batch_image_generation_honest_unconfigured_status():
    with TestClient(app) as client:
        proj = client.post(
            "/api/projects",
            json={"title": "Batch Image Test", "story_text": "One. Two. Three.", "target_duration_sec": 30},
        ).json()
        pid = proj["id"]
        client.post(f"/api/projects/{pid}/story/outline", json={})
        client.post(f"/api/projects/{pid}/story/apply-outline", json={"replace_existing_scenes": True})

        batch = client.post(
            f"/api/projects/{pid}/scenes/generate-images",
            json={"provider": "none"},
        )
        assert batch.status_code == 202
        assert len(batch.json()) >= 3
        time.sleep(0.35)

        detail = client.get(f"/api/projects/{pid}").json()
        for sc in detail["scenes"]:
            assert sc["image_url"] is None
            assert sc["image_status"] == "unconfigured"

        client.delete(f"/api/projects/{pid}")
