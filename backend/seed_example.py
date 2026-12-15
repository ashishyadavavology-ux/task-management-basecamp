"""
Seed a complete Hindi + English sample story project into KathaStudio AI
via the running FastAPI API so the user can immediately explore, preview in Three.js,
edit timeline/subtitles, and export MP4.
"""

from __future__ import annotations

import io
import math
import sys
import urllib.request
import json
from pathlib import Path

import httpx
from PIL import Image, ImageDraw

API_BASE = "http://127.0.0.1:8000/api"


def _make_character_portrait(
    bg_top: tuple[int, int, int],
    bg_bottom: tuple[int, int, int],
    robe_color: tuple[int, int, int],
    accent_color: tuple[int, int, int],
    halo_color: tuple[int, int, int],
) -> bytes:
    w, h = 512, 640
    img = Image.new("RGB", (w, h), bg_top)
    draw = ImageDraw.Draw(img)
    for y in range(h):
        t = y / h
        r = int(bg_top[0] * (1 - t) + bg_bottom[0] * t)
        g = int(bg_top[1] * (1 - t) + bg_bottom[1] * t)
        b = int(bg_top[2] * (1 - t) + bg_bottom[2] * t)
        draw.line([(0, y), (w, y)], fill=(r, g, b))

    # Radiant halo
    draw.ellipse([126, 70, 386, 330], outline=halo_color, width=5)
    draw.ellipse([146, 90, 366, 310], fill=(halo_color[0] // 3, halo_color[1] // 3, halo_color[2] // 3))

    # Shoulders / Robe silhouette
    draw.polygon([(90, 640), (165, 340), (347, 340), (422, 640)], fill=robe_color)
    draw.polygon([(195, 340), (256, 470), (317, 340)], fill=accent_color)

    # Head
    draw.ellipse([196, 150, 316, 285], fill=(225, 178, 145))
    # Hair / Crown
    draw.pieslice([190, 128, 322, 240], 180, 360, fill=(32, 24, 38))
    # Tilak / Accent
    draw.ellipse([251, 192, 261, 206], fill=accent_color)

    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _make_scene_artwork(
    scene_idx: int,
    sky_top: tuple[int, int, int],
    sky_mid: tuple[int, int, int],
    mountain_far: tuple[int, int, int],
    mountain_near: tuple[int, int, int],
    glow_color: tuple[int, int, int],
) -> bytes:
    w, h = 720, 1280
    img = Image.new("RGB", (w, h), sky_top)
    draw = ImageDraw.Draw(img)

    # Sky gradient
    for y in range(h):
        t = y / h
        r = int(sky_top[0] * (1 - t) + sky_mid[0] * t)
        g = int(sky_top[1] * (1 - t) + sky_mid[1] * t)
        b = int(sky_top[2] * (1 - t) + sky_mid[2] * t)
        draw.line([(0, y), (w, y)], fill=(r, g, b))

    # Celestial orb / dawn sun / moon
    cx = int(w * (0.3 + 0.14 * scene_idx))
    cy = int(h * 0.28)
    for rad in range(180, 20, -16):
        alpha_t = 1.0 - (rad / 180.0)
        col = (
            min(255, int(sky_mid[0] + (glow_color[0] - sky_mid[0]) * alpha_t)),
            min(255, int(sky_mid[1] + (glow_color[1] - sky_mid[1]) * alpha_t)),
            min(255, int(sky_mid[2] + (glow_color[2] - sky_mid[2]) * alpha_t)),
        )
        draw.ellipse([cx - rad, cy - rad, cx + rad, cy + rad], fill=col)

    # Stars / embers
    for i in range(45):
        sx = (i * 97 + scene_idx * 53) % w
        sy = (i * 61 + scene_idx * 31) % int(h * 0.55)
        draw.ellipse([sx, sy, sx + 3, sy + 3], fill=glow_color)

    # Far mountain ridge
    far_pts = [(0, h)]
    for x in range(0, w + 40, 40):
        peak = int(h * 0.54 - math.sin(x * 0.008 + scene_idx) * 90 - math.cos(x * 0.017) * 45)
        far_pts.append((x, peak))
    far_pts.append((w, h))
    draw.polygon(far_pts, fill=mountain_far)

    # Foreground cliff + traveler / temple silhouette (great for GrabCut 2.5D parallax!)
    near_pts = [(0, h)]
    for x in range(0, w + 40, 40):
        ridge = int(h * 0.70 + math.sin(x * 0.011 + scene_idx * 1.3) * 55)
        near_pts.append((x, ridge))
    near_pts.append((w, h))
    draw.polygon(near_pts, fill=mountain_near)

    # Temple / figure focal silhouette in center-foreground
    fx, fy = w // 2, int(h * 0.67)
    draw.rectangle([fx - 45, fy - 120, fx + 45, fy + 80], fill=(22, 18, 30))
    draw.polygon([(fx - 60, fy - 120), (fx, fy - 210), (fx + 60, fy - 120)], fill=(30, 24, 42))
    # Glowing doorway / lantern
    draw.ellipse([fx - 18, fy - 65, fx + 18, fy - 15], fill=glow_color)

    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def main() -> None:
    with httpx.Client(base_url=API_BASE, timeout=45.0) as client:
        # Check health
        h = client.get("/health")
        h.raise_for_status()

        # Check if sample already exists
        existing = client.get("/projects").json()
        for p in existing:
            if "Kailash" in p["title"]:
                print(f"Sample project already exists: {p['id']} ({p['title']})")
                return

        story_text = (
            "कैलाश पर्वत की शांत वादियों में भोर से पहले एक युवा साधु आरन्य ने सुनहरा दीपक जलाया। "
            "As cold silver mist drifted across the Himalayan ridge, the ancient temple bell echoed through the valley. "
            "Devi Devika appeared beside the stone arch with a luminous scroll of wisdom. "
            "Together they watched the golden sunrise awaken the peaks, carrying peace to every heart."
        )

        proj = client.post(
            "/projects",
            json={
                "title": "कैलाश का पावन प्रकाश · Sacred Dawn of Kailash",
                "story_text": story_text,
                "genre": "Mythology",
                "language": "Hindi + English",
                "narrative_style": "Cinematic",
                "target_duration_sec": 24,
                "format_preset": "instagram_reels",
                "fps": 30,
                "folder_tag": "Sample Stories",
            },
        )
        proj.raise_for_status()
        pid = proj.json()["id"]
        print(f"Created sample project: {pid}")

        # Create 2 characters with reference portraits
        c1 = client.post(
            "/characters",
            json={
                "project_id": pid,
                "is_global": True,
                "name": "Aranya",
                "role": "Protagonist Sage",
                "description": "Young seeker carrying a sacred golden lantern through the Himalayan dawn.",
                "appearance_notes": "Saffron silk robe, rudraksha beads, calm eyes, golden tilak",
            },
        ).json()
        client.post(
            f"/characters/{c1['id']}/images",
            files=[
                (
                    "files",
                    (
                        "aranya_portrait.png",
                        _make_character_portrait(
                            (25, 18, 45), (70, 35, 30), (205, 105, 28), (245, 195, 75), (255, 210, 110)
                        ),
                        "image/png",
                    ),
                )
            ],
            data={"label": "Front Portrait"},
        ).raise_for_status()

        c2 = client.post(
            "/characters",
            json={
                "project_id": pid,
                "is_global": True,
                "name": "Devika",
                "role": "Guardian of the Ridge",
                "description": "Serene celestial guide who reveals the ancient scroll.",
                "appearance_notes": "Midnight indigo & silver shawl, luminous aura, serene expression",
            },
        ).json()
        client.post(
            f"/characters/{c2['id']}/images",
            files=[
                (
                    "files",
                    (
                        "devika_portrait.png",
                        _make_character_portrait(
                            (15, 24, 52), (30, 60, 95), (52, 72, 145), (185, 220, 255), (150, 210, 255)
                        ),
                        "image/png",
                    ),
                )
            ],
            data={"label": "Front Portrait"},
        ).raise_for_status()

        # Generate structured story outline & apply to scenes
        client.post(f"/projects/{pid}/story/outline", json={"scene_count": 4}).raise_for_status()
        applied = client.post(
            f"/projects/{pid}/story/apply-outline",
            json={"replace_existing_scenes": True},
        )
        applied.raise_for_status()
        scenes = applied.json()["scenes"]
        print(f"Generated {len(scenes)} scenes")

        palettes = [
            ((16, 18, 38), (58, 42, 84), (35, 30, 56), (18, 16, 28), (255, 190, 90)),
            ((12, 22, 42), (38, 68, 104), (24, 42, 68), (12, 20, 34), (165, 215, 255)),
            ((28, 18, 48), (92, 54, 112), (46, 28, 64), (20, 14, 30), (240, 175, 255)),
            ((35, 22, 32), (168, 92, 48), (68, 38, 42), (28, 16, 24), (255, 225, 130)),
        ]

        for idx, sc in enumerate(scenes):
            p = palettes[idx % len(palettes)]
            art_bytes = _make_scene_artwork(idx, *p)
            up = client.post(
                f"/projects/{pid}/scenes/{sc['id']}/image/upload",
                files={"file": (f"scene_{idx+1}.png", art_bytes, "image/png")},
            )
            up.raise_for_status()

            # Synthesize narration voiceover for each scene
            tts = client.post(f"/projects/{pid}/scenes/{sc['id']}/audio/tts", json={})
            if tts.status_code != 200:
                print(f"TTS warning on scene {idx+1}: {tts.text}")

        # Attach harmonic devotional BGM underscore
        client.post(
            f"/projects/{pid}/bgm/preset",
            data={"preset_id": "devotional_epic_tanpura"},
        ).raise_for_status()

        print("Sample story project seeded successfully!")


if __name__ == "__main__":
    main()
