from __future__ import annotations

import json
import re
from dataclasses import dataclass
from typing import Any

import httpx

from app.core.config import settings
from app.providers.base import ProviderCapability
from app.services.duration_service import (
    distribute_target_duration,
    estimate_narration_duration_sec,
)

GENRE_VISUAL_PRESETS: dict[str, dict[str, Any]] = {
    "Mythology": {
        "lighting": "Golden Temple Rim Light & Divine Volumetric Rays",
        "effects": ["light_rays", "particles"],
        "audio": "devotional_epic_tanpura",
        "style_cue": "epic mythological cinema, rich traditional textures, dramatic chiaroscuro, ultra-detailed",
    },
    "Devotional": {
        "lighting": "Warm Diya Glow & Ethereal Dawn Mist",
        "effects": ["light_rays", "particles"],
        "audio": "sacred_flute_pad",
        "style_cue": "serene devotional painting, luminous aura, sacred atmosphere, warm golden tones",
    },
    "Horror": {
        "lighting": "Cold Moonlight & Flickering Shadow Contrast",
        "effects": ["fog", "rain"],
        "audio": "dark_suspense_drone",
        "style_cue": "atmospheric dark horror cinema, eerie mist, deep shadows, high contrast",
    },
    "Historical": {
        "lighting": "Natural Torchlight & Period Daylight",
        "effects": ["fog", "particles"],
        "audio": "historical_orchestral_strings",
        "style_cue": "authentic historical epic film still, period architecture, rich natural grain",
    },
    "Educational": {
        "lighting": "Clean Studio Key Light & Crisp Depth",
        "effects": ["particles"],
        "audio": "ambient_focus_pulse",
        "style_cue": "clear illustrative documentary visual, crisp focal subject, balanced composition",
    },
    "Kids": {
        "lighting": "Bright Storybook Sunlight & Soft Glow",
        "effects": ["clouds", "particles"],
        "audio": "playful_storybook_marimba",
        "style_cue": "warm storybook 3D illustration, expressive friendly characters, vibrant palette",
    },
    "Motivational": {
        "lighting": "Dramatic Sunrise Backlight",
        "effects": ["clouds", "light_rays"],
        "audio": "uplifting_piano_swell",
        "style_cue": "inspiring cinematic photography, golden sunrise horizon, wide atmospheric depth",
    },
    "Fantasy": {
        "lighting": "Bioluminescent Twilight & Arcane Rim Light",
        "effects": ["fog", "particles", "fire"],
        "audio": "mystical_fantasy_choir",
        "style_cue": "high fantasy concept art, enchanted landscape, volumetric magic glow",
    },
    "Custom": {
        "lighting": "Balanced Cinematic Three-Point Lighting",
        "effects": ["particles"],
        "audio": "ambient_cinematic",
        "style_cue": "cinematic film still, detailed environment, natural depth of field",
    },
}

CAMERA_CYCLE = ["zoom_in", "pan_right", "parallax_drift", "zoom_out", "pan_left"]
TRANSITION_CYCLE = ["crossfade", "fade_black", "slide_left", "crossfade", "zoom_blur"]


@dataclass
class StoryOutlineScene:
    scene_number: int
    title: str
    narration_text: str
    estimated_duration_sec: float
    character_ids: list[str]
    background_description: str
    image_prompt: str
    animation_prompt: str
    camera_movement: str
    lighting_vfx: dict[str, Any]
    background_audio: str
    transition: str
    aspect_ratio: str


@dataclass
class StoryOutlineResult:
    provider_used: str
    is_llm_generated: bool
    title: str
    summary: str
    narrative_arc: str
    original_story_preserved: bool
    scenes: list[StoryOutlineScene]


def _split_unicode_sentences(text: str) -> list[str]:
    """Split English, Hindi (Devanagari danda '।'), and general Unicode paragraphs/sentences."""
    paragraphs = [p.strip() for p in re.split(r"\n+", text.strip()) if p.strip()]
    units: list[str] = []
    for para in paragraphs:
        parts = re.split(r"(?<=[.!?।॥])\s+", para)
        for part in parts:
            cleaned = part.strip()
            if cleaned:
                units.append(cleaned)
    return units


def _group_units_into_scenes(units: list[str], desired_count: int) -> list[str]:
    if not units:
        return []
    if len(units) <= desired_count:
        return units
    buckets: list[list[str]] = [[] for _ in range(desired_count)]
    for idx, unit in enumerate(units):
        bucket_idx = min(desired_count - 1, int((idx / len(units)) * desired_count))
        buckets[bucket_idx].append(unit)
    return [" ".join(b) for b in buckets if b]


def _match_characters_in_text(text: str, characters: list[dict[str, Any]]) -> list[dict[str, Any]]:
    lower = text.casefold()
    matched = [c for c in characters if c.get("name") and c["name"].casefold() in lower]
    return matched if matched else characters[:1]


def _build_scene_prompts(
    narration: str,
    genre: str,
    narrative_style: str,
    aspect_ratio: str,
    matched_chars: list[dict[str, Any]],
    scene_idx: int,
) -> tuple[str, str, str, str]:
    preset = GENRE_VISUAL_PRESETS.get(genre, GENRE_VISUAL_PRESETS["Custom"])
    char_descs = []
    for ch in matched_chars:
        bits = [ch["name"]]
        if ch.get("appearance_notes"):
            bits.append(ch["appearance_notes"])
        elif ch.get("description"):
            bits.append(ch["description"])
        char_descs.append(" - ".join(bits))

    char_block = (
        f"Characters in frame (maintain strict facial, clothing & proportion consistency): {'; '.join(char_descs)}. "
        if char_descs
        else ""
    )
    snippet = narration[:180].replace("\n", " ").strip()
    background_desc = (
        f"{genre} {narrative_style.lower()} environment depicting: {snippet}. "
        f"Lighting: {preset['lighting']}."
    )
    image_prompt = (
        f"{char_block}"
        f"Scene action: {snippet}. "
        f"Style: {preset['style_cue']}, {narrative_style.lower()} storytelling, "
        f"composition formatted for {aspect_ratio} aspect ratio, crisp focus, high detail."
    )
    cam = CAMERA_CYCLE[scene_idx % len(CAMERA_CYCLE)]
    cam_label = cam.replace("_", " ")
    animation_prompt = (
        f"Subtle natural motion matching '{snippet[:90]}', gentle {cam_label} camera movement, "
        f"atmospheric {', '.join(preset['effects']) or 'ambient light'} motion, preserve character appearance."
    )
    title_words = re.findall(r"\S+", narration)[:6]
    title_preview = " ".join(title_words).rstrip(".,!?;:।॥")
    scene_title = f"Scene {scene_idx + 1}: {title_preview}" if title_preview else f"Scene {scene_idx + 1}"
    return scene_title, background_desc, image_prompt, animation_prompt


def generate_local_structured_outline(
    *,
    title: str,
    story_text: str,
    genre: str,
    language: str,
    narrative_style: str,
    target_duration_sec: int,
    aspect_ratio: str,
    characters: list[dict[str, Any]],
    desired_scene_count: int | None = None,
) -> StoryOutlineResult:
    """
    Deterministic Unicode-safe narrative splitter & prompt builder.
    Never modifies the user's supplied story text; extracts beats directly from their text.
    """
    units = _split_unicode_sentences(story_text)
    if not units:
        units = [f"{title} — Opening scene.", f"{title} — Core conflict.", f"{title} — Resolution."]

    auto_count = max(3, min(14, round(target_duration_sec / 10)))
    target_scenes = desired_scene_count or min(max(len(units), 3), auto_count)
    grouped = _group_units_into_scenes(units, target_scenes)
    raw_weights = [estimate_narration_duration_sec(g) for g in grouped]
    durations = distribute_target_duration(raw_weights, target_duration_sec)
    preset = GENRE_VISUAL_PRESETS.get(genre, GENRE_VISUAL_PRESETS["Custom"])

    scenes: list[StoryOutlineScene] = []
    for idx, (narration, dur) in enumerate(zip(grouped, durations)):
        matched = _match_characters_in_text(narration, characters)
        scene_title, bg_desc, img_prompt, anim_prompt = _build_scene_prompts(
            narration, genre, narrative_style, aspect_ratio, matched, idx
        )
        scenes.append(
            StoryOutlineScene(
                scene_number=idx + 1,
                title=scene_title,
                narration_text=narration,
                estimated_duration_sec=dur,
                character_ids=[c["id"] for c in matched],
                background_description=bg_desc,
                image_prompt=img_prompt,
                animation_prompt=anim_prompt,
                camera_movement=CAMERA_CYCLE[idx % len(CAMERA_CYCLE)],
                lighting_vfx={
                    "lighting": preset["lighting"],
                    "effects": list(preset["effects"]),
                    "intensity": 0.55,
                },
                background_audio=preset["audio"],
                transition=TRANSITION_CYCLE[idx % len(TRANSITION_CYCLE)],
                aspect_ratio=aspect_ratio,
            )
        )

    return StoryOutlineResult(
        provider_used="local_narrative_parser",
        is_llm_generated=False,
        title=title,
        summary=f"Structured {len(scenes)}-scene {narrative_style.lower()} outline in {language} ({target_duration_sec}s target) derived directly from user story.",
        narrative_arc=f"Opening -> Rising Action -> Climax -> Resolution ({genre} / {narrative_style})",
        original_story_preserved=True,
        scenes=scenes,
    )


async def _call_ollama_outline(
    *,
    title: str,
    story_text: str,
    genre: str,
    language: str,
    narrative_style: str,
    target_duration_sec: int,
    aspect_ratio: str,
    characters: list[dict[str, Any]],
    desired_scene_count: int,
) -> StoryOutlineResult:
    char_summary = json.dumps(
        [{"id": c["id"], "name": c["name"], "role": c["role"], "appearance": c.get("appearance_notes", "")} for c in characters],
        ensure_ascii=False,
    )
    prompt = f"""You are a senior film director and storyboard writer.
Convert the user's story below into a structured JSON storyboard with EXACTLY {desired_scene_count} scenes.
RULES:
1. Keep narration in {language} and stay faithful to the user's story without inventing contradictory plot changes.
2. Total estimated duration across scenes should sum to roughly {target_duration_sec} seconds.
3. Return ONLY valid JSON with shape:
{{
  "summary": "...",
  "narrative_arc": "...",
  "scenes": [
    {{
      "title": "...",
      "narration_text": "...",
      "estimated_duration_sec": 8.0,
      "character_ids": ["..."],
      "background_description": "...",
      "image_prompt": "...",
      "animation_prompt": "...",
      "camera_movement": "zoom_in|zoom_out|pan_left|pan_right|parallax_drift|static",
      "lighting": "...",
      "effects": ["fog","particles"],
      "background_audio": "...",
      "transition": "crossfade|fade_black|slide_left|zoom_blur|cut"
    }}
  ]
}}
Title: {title}
Genre: {genre}
Narrative Style: {narrative_style}
Aspect Ratio: {aspect_ratio}
Characters: {char_summary}
Story:
{story_text}
"""
    async with httpx.AsyncClient(timeout=settings.provider_timeout_sec) as client:
        resp = await client.post(
            f"{settings.ollama_base_url.rstrip('/')}/api/generate",
            json={
                "model": settings.ollama_model,
                "prompt": prompt,
                "format": "json",
                "stream": False,
            },
        )
        resp.raise_for_status()
        payload = resp.json()
        parsed = json.loads(payload["response"])
        raw_scenes = parsed.get("scenes", [])
        if not raw_scenes:
            raise ValueError("Ollama returned empty scenes list.")

        weights = [float(s.get("estimated_duration_sec") or 6.0) for s in raw_scenes]
        durations = distribute_target_duration(weights, target_duration_sec)
        preset = GENRE_VISUAL_PRESETS.get(genre, GENRE_VISUAL_PRESETS["Custom"])
        valid_char_ids = {c["id"] for c in characters}

        scenes: list[StoryOutlineScene] = []
        for idx, (s, dur) in enumerate(zip(raw_scenes, durations)):
            cids = [cid for cid in s.get("character_ids", []) if cid in valid_char_ids]
            scenes.append(
                StoryOutlineScene(
                    scene_number=idx + 1,
                    title=str(s.get("title") or f"Scene {idx + 1}"),
                    narration_text=str(s.get("narration_text") or ""),
                    estimated_duration_sec=dur,
                    character_ids=cids,
                    background_description=str(s.get("background_description") or ""),
                    image_prompt=str(s.get("image_prompt") or ""),
                    animation_prompt=str(s.get("animation_prompt") or ""),
                    camera_movement=str(s.get("camera_movement") or CAMERA_CYCLE[idx % len(CAMERA_CYCLE)]),
                    lighting_vfx={
                        "lighting": str(s.get("lighting") or preset["lighting"]),
                        "effects": list(s.get("effects") or preset["effects"]),
                        "intensity": 0.55,
                    },
                    background_audio=str(s.get("background_audio") or preset["audio"]),
                    transition=str(s.get("transition") or "crossfade"),
                    aspect_ratio=aspect_ratio,
                )
            )

        return StoryOutlineResult(
            provider_used=f"ollama:{settings.ollama_model}",
            is_llm_generated=True,
            title=title,
            summary=str(parsed.get("summary") or f"Generated via Ollama ({settings.ollama_model})"),
            narrative_arc=str(parsed.get("narrative_arc") or "Structured cinematic arc"),
            original_story_preserved=True,
            scenes=scenes,
        )


async def generate_story_outline(
    *,
    provider: str | None,
    title: str,
    story_text: str,
    genre: str,
    language: str,
    narrative_style: str,
    target_duration_sec: int,
    aspect_ratio: str,
    characters: list[dict[str, Any]],
    desired_scene_count: int | None = None,
) -> StoryOutlineResult:
    chosen = (provider or settings.story_provider or "auto").lower()
    count = desired_scene_count or max(3, min(12, round(target_duration_sec / 10)))

    if chosen == "ollama":
        return await _call_ollama_outline(
            title=title,
            story_text=story_text,
            genre=genre,
            language=language,
            narrative_style=narrative_style,
            target_duration_sec=target_duration_sec,
            aspect_ratio=aspect_ratio,
            characters=characters,
            desired_scene_count=count,
        )

    if chosen == "auto":
        # Try Ollama if reachable quickly; otherwise fall back cleanly to local parser
        try:
            async with httpx.AsyncClient(timeout=1.5) as client:
                ping = await client.get(f"{settings.ollama_base_url.rstrip('/')}/api/tags")
                if ping.status_code == 200:
                    return await _call_ollama_outline(
                        title=title,
                        story_text=story_text,
                        genre=genre,
                        language=language,
                        narrative_style=narrative_style,
                        target_duration_sec=target_duration_sec,
                        aspect_ratio=aspect_ratio,
                        characters=characters,
                        desired_scene_count=count,
                    )
        except Exception:
            pass

    return generate_local_structured_outline(
        title=title,
        story_text=story_text,
        genre=genre,
        language=language,
        narrative_style=narrative_style,
        target_duration_sec=target_duration_sec,
        aspect_ratio=aspect_ratio,
        characters=characters,
        desired_scene_count=desired_scene_count,
    )


async def check_story_providers() -> list[ProviderCapability]:
    ollama_ok = False
    ollama_detail = f"Not reachable at {settings.ollama_base_url}"
    try:
        async with httpx.AsyncClient(timeout=1.5) as client:
            r = await client.get(f"{settings.ollama_base_url.rstrip('/')}/api/tags")
            if r.status_code == 200:
                ollama_ok = True
                ollama_detail = f"Connected to Ollama ({settings.ollama_model})"
    except Exception:
        pass

    return [
        ProviderCapability(
            id="local_rules",
            name="Local Narrative Parser",
            category="story",
            kind="local",
            configured=True,
            available=True,
            detail="Offline Unicode story-to-scene splitter & prompt builder (Hindi/English/Unicode)",
        ),
        ProviderCapability(
            id="ollama",
            name=f"Ollama ({settings.ollama_model})",
            category="story",
            kind="local",
            configured=bool(settings.ollama_base_url),
            available=ollama_ok,
            detail=ollama_detail,
            requires_env=["OLLAMA_BASE_URL", "OLLAMA_MODEL"],
        ),
        ProviderCapability(
            id="openai",
            name="OpenAI Story Adapter",
            category="story",
            kind="external_api",
            configured=bool(settings.openai_api_key),
            available=bool(settings.openai_api_key),
            detail="Configured via OPENAI_API_KEY" if settings.openai_api_key else "Set OPENAI_API_KEY in .env to enable",
            requires_env=["OPENAI_API_KEY"],
        ),
    ]
