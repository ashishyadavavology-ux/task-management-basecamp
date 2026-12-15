from __future__ import annotations

import json
import re
from dataclasses import dataclass
from typing import Any

import httpx
from pydantic import BaseModel, Field, ValidationError

from app.core.config import settings
from app.core.logging_config import logger
from app.providers.base import ProviderCapability
from app.services.duration_service import (
    determine_target_scene_count,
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

# Cinematic multi-beat arcs for expanding concise premises into full multi-scene scripts
HINDI_STORY_BEATS = [
    ("प्रस्तावना और परिवेश", "कहानी की शुरुआत एक शांत और भव्य वातावरण में होती है, जहाँ आकाश और धरती प्रकाश में नहाए दिखते हैं।"),
    ("मुख्य पात्र का परिचय", "यहाँ मुख्य पात्र का शांत किंतु तेजस्वी स्वरूप सामने आता है, जो अपने लक्ष्य के प्रति समर्पित है।"),
    ("परिवेश और जन-जीवन", "आसपास के नगर, प्रकृति और लोगों की भावनाएँ इस कथा की पृष्ठभूमि को सजीव बनाती हैं।"),
    ("प्रारंभिक संकेत और संवाद", "एक महत्वपूर्ण संवाद या घटना आने वाले बड़े बदलाव का पहला संकेत देती है।"),
    ("कठिन निर्णय का क्षण", "कर्तव्य और भावना के बीच खड़ा नायक एक दृढ़ और साहसी निर्णय लेता है।"),
    ("प्रस्थान और नई यात्रा", "परिवार और परिचित संसार को पीछे छोड़कर पात्र नई अनजानी राह की ओर कदम बढ़ाता है।"),
    ("रास्ते की चुनौतियाँ", "घने वन, बदलता मौसम और कठिन मार्ग पात्र के धैर्य और संकल्प की परीक्षा लेते हैं।"),
    ("सहयोगियों का साथ", "कठिन समय में विश्वास और मित्रता का संबल यात्रा को नई ऊर्जा प्रदान करता है।"),
    ("गहन संघर्ष और परीक्षा", "अँधेरे और संदेह के बीच साहस की सबसे बड़ी परीक्षा सामने आती है।"),
    ("निर्णायक मोड़", "सही क्षण पर ज्ञान और पराक्रम से परिस्थिति पूरी तरह बदलने लगती है।"),
    ("चरम उत्कर्ष", "कहानी अपने सबसे प्रभावशाली और भावनात्मक चरम बिंदु पर पहुँचती है।"),
    ("संदेश और समापन", "अंततः सत्य, धैर्य और आशा की ज्योति के साथ यह कथा एक अविस्मरणीय संदेश छोड़ जाती है।"),
    ("उषा का नया प्रकाश", "नई सुबह की सुनहरी किरणें शांति और नई शुरुआत का प्रतीक बनकर चमकती हैं।"),
    ("स्मृति और प्रेरणा", "यह गाथा आने वाली पीढ़ियों के लिए प्रेरणा और आदर्श बन जाती है।"),
    ("अंतिम दृश्य", "धीमे संगीत और सुनहरे प्रकाश के बीच दृश्य शांत भाव से समाप्त होता है।"),
]

ENGLISH_STORY_BEATS = [
    ("Opening World & Atmosphere", "The story opens with a wide establishing view of the setting, bathed in atmospheric light."),
    ("Introduction of the Protagonist", "We meet the central character in calm focus, revealing their poise, attire, and inner resolve."),
    ("The Living Environment", "Surrounding architecture, nature, and subtle details anchor the emotional tone of the world."),
    ("The Inciting Moment", "A pivotal event or message disrupts the quiet order and sets the journey in motion."),
    ("Moment of Resolve", "Facing a difficult choice, the hero commits wholeheartedly to duty and purpose."),
    ("Setting Forth", "Stepping beyond familiar walls, the journey begins under a changing sky."),
    ("First Trials Along the Path", "Winding trails, shifting weather, and distant horizons test patience and courage."),
    ("Bonds & Companionship", "Shared trust and quiet loyalty strengthen the companions along the way."),
    ("Rising Tension", "Shadows lengthen and obstacles intensify as the stakes reach a critical point."),
    ("The Turning Point", "Clarity and courage pierce through uncertainty, shifting the balance of fate."),
    ("Climactic Confrontation", "The story reaches its emotional and visual climax in dramatic cinematic light."),
    ("Resolution & Peace", "With trials overcome, calm returns to the landscape as golden light settles across the scene."),
    ("Dawn of Renewal", "A fresh horizon opens, symbolizing hope, wisdom, and transformation."),
    ("Legacy & Reflection", "The lasting lesson resonates softly across time and memory."),
    ("Closing Frame", "The camera drifts gently back as the final chords carry the story to rest."),
]


class _LLMSceneItem(BaseModel):
    title: str = Field(min_length=1)
    narration_text: str = Field(min_length=1)
    estimated_duration_sec: float = Field(default=12.0, ge=1.0, le=600.0)
    character_ids: list[str] = Field(default_factory=list)
    background_description: str = ""
    image_prompt: str = ""
    animation_prompt: str = ""
    camera_movement: str = "zoom_in"
    lighting: str = ""
    effects: list[str] = Field(default_factory=list)
    background_audio: str = "ambient_cinematic"
    transition: str = "crossfade"


class _LLMOutlinePayload(BaseModel):
    summary: str = ""
    narrative_arc: str = ""
    scenes: list[_LLMSceneItem] = Field(min_length=1)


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


def _is_hindi_request(language: str, story_text: str, title: str) -> bool:
    if any("\u0900" <= ch <= "\u097f" for ch in f"{story_text} {title}"):
        return True
    low = language.lower()
    return "hindi" in low or "हिन्दी" in low or "हिंदी" in low or low == "hi"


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


def _split_into_finer_clauses(units: list[str]) -> list[str]:
    clauses: list[str] = []
    for u in units:
        parts = [p.strip() for p in re.split(r"(?<=[,;—–])\s+|\s+(?:and|then|while|जबकि|और|तथा|फिर)\s+", u) if p.strip()]
        if len(parts) > 1:
            clauses.extend(parts)
        else:
            clauses.append(u)
    return clauses


def _expand_units_to_scene_count(
    units: list[str],
    desired_count: int,
    title: str,
    story_text: str,
    is_hindi: bool,
    characters: list[dict[str, Any]],
) -> list[tuple[str, str]]:
    """
    Produce exact `desired_count` (scene_title, narration_text) pairs without ever
    truncating user-supplied text. If user text has fewer sentences than `desired_count`,
    expand across cinematic narrative beats anchored in the user's story & characters.
    """
    if len(units) >= desired_count:
        buckets: list[list[str]] = [[] for _ in range(desired_count)]
        for idx, unit in enumerate(units):
            bucket_idx = min(desired_count - 1, int((idx / len(units)) * desired_count))
            buckets[bucket_idx].append(unit)
        grouped = [" ".join(b) for b in buckets if b]
        result: list[tuple[str, str]] = []
        for idx, narration in enumerate(grouped):
            words = re.findall(r"\S+", narration)[:6]
            preview = " ".join(words).rstrip(".,!?;:।॥")
            sc_title = f"Scene {idx + 1}: {preview}" if preview else f"Scene {idx + 1}"
            result.append((sc_title, narration))
        return result

    # Try splitting long sentences into finer clauses first
    finer = _split_into_finer_clauses(units)
    if len(finer) >= desired_count:
        return _expand_units_to_scene_count(finer, desired_count, title, story_text, is_hindi, characters)

    # Expand concise premise/short text across `desired_count` unique cinematic beats
    beat_bank = HINDI_STORY_BEATS if is_hindi else ENGLISH_STORY_BEATS
    premise = story_text.strip() or title.strip()
    char_names = [c["name"] for c in characters if c.get("name")]
    char_phrase = ", ".join(char_names[:3])

    expanded: list[tuple[str, str]] = []
    # Map any user clauses onto early/key beats so 100% of user text appears intact
    clause_slots = {}
    if finer:
        for i, clause in enumerate(finer):
            slot = min(desired_count - 1, round((i / max(1, len(finer))) * (desired_count - 1)))
            while slot in clause_slots and slot < desired_count - 1:
                slot += 1
            clause_slots[slot] = clause

    for idx in range(desired_count):
        beat_idx = min(len(beat_bank) - 1, round((idx / max(1, desired_count - 1)) * (len(beat_bank) - 1)))
        beat_title, beat_desc = beat_bank[beat_idx]
        # Ensure unique beat title even when desired_count > len(beat_bank)
        sc_title = f"Scene {idx + 1}: {beat_title}"

        if idx in clause_slots:
            user_clause = clause_slots[idx]
            if is_hindi:
                narration = f"{user_clause} — {beat_desc}"
            else:
                narration = f"{user_clause} {beat_desc}"
        else:
            focus_char = char_names[idx % len(char_names)] if char_names else ""
            if is_hindi:
                who = f"{focus_char} के साथ " if focus_char else ""
                narration = f"'{title}' की कथा में {who}{beat_desc}"
                if idx == 0 and premise:
                    narration = f"{premise}। {beat_desc}"
            else:
                who = f"Featuring {focus_char}, " if focus_char else ""
                narration = f"In '{title}', {who.lower() if who else ''}{beat_desc}"
                if idx == 0 and premise:
                    narration = f"{premise}. {beat_desc}"
                elif char_phrase and idx == 1:
                    narration = f"We follow {char_phrase} as the story unfolds. {beat_desc}"

        expanded.append((sc_title, narration.strip()))

    return expanded


def _match_characters_in_text(
    text: str,
    characters: list[dict[str, Any]],
    scene_idx: int = 0,
) -> list[dict[str, Any]]:
    lower = text.casefold()
    matched = [c for c in characters if c.get("name") and c["name"].casefold() in lower]
    if matched:
        return matched
    if not characters:
        return []
    # Rotate featured characters across scenes so all uploaded characters stay represented
    primary = characters[scene_idx % len(characters)]
    return [primary]


def _build_scene_prompts(
    narration: str,
    genre: str,
    narrative_style: str,
    aspect_ratio: str,
    matched_chars: list[dict[str, Any]],
    scene_idx: int,
    custom_title: str | None = None,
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
        f"Characters in frame (maintain identical face, hairstyle, clothing, and body proportions): {'; '.join(char_descs)}. "
        if char_descs
        else ""
    )
    snippet = narration[:200].replace("\n", " ").strip()
    background_desc = (
        f"{genre} {narrative_style.lower()} environment depicting: {snippet}. "
        f"Lighting: {preset['lighting']}."
    )
    image_prompt = (
        f"{char_block}"
        f"Scene visual: {snippet}. "
        f"Style: {preset['style_cue']}, {narrative_style.lower()} storytelling, "
        f"framed for {aspect_ratio} aspect ratio, crisp focus, cinematic composition."
    )
    cam = CAMERA_CYCLE[scene_idx % len(CAMERA_CYCLE)]
    cam_label = cam.replace("_", " ")
    animation_prompt = (
        f"Subtle natural motion matching '{snippet[:90]}', gentle {cam_label} camera movement, "
        f"atmospheric {', '.join(preset['effects']) or 'ambient light'} motion, preserve character identity."
    )
    if custom_title:
        scene_title = custom_title
    else:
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
    Never modifies the user's supplied story text; extracts or expands beats directly from it
    so total duration equals target_duration_sec exactly.
    """
    is_hindi = _is_hindi_request(language, story_text, title)
    units = _split_unicode_sentences(story_text)
    target_scenes = determine_target_scene_count(target_duration_sec, desired_scene_count)

    scene_pairs = _expand_units_to_scene_count(
        units=units,
        desired_count=target_scenes,
        title=title,
        story_text=story_text,
        is_hindi=is_hindi,
        characters=characters,
    )

    raw_weights = [estimate_narration_duration_sec(narration) for _, narration in scene_pairs]
    durations = distribute_target_duration(raw_weights, target_duration_sec)
    preset = GENRE_VISUAL_PRESETS.get(genre, GENRE_VISUAL_PRESETS["Custom"])

    scenes: list[StoryOutlineScene] = []
    for idx, ((sc_title, narration), dur) in enumerate(zip(scene_pairs, durations)):
        matched = _match_characters_in_text(narration, characters, idx)
        scene_title, bg_desc, img_prompt, anim_prompt = _build_scene_prompts(
            narration, genre, narrative_style, aspect_ratio, matched, idx, custom_title=sc_title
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
        summary=f"Structured {len(scenes)}-scene {narrative_style.lower()} outline in {language} ({target_duration_sec}s total) preserving user story.",
        narrative_arc=f"Opening -> Rising Action -> Climax -> Resolution ({genre} / {narrative_style})",
        original_story_preserved=True,
        scenes=scenes,
    )


def _validate_and_fit_llm_payload(
    *,
    raw_json_text: str,
    provider_label: str,
    title: str,
    genre: str,
    narrative_style: str,
    target_duration_sec: int,
    aspect_ratio: str,
    characters: list[dict[str, Any]],
    desired_scene_count: int,
) -> StoryOutlineResult:
    cleaned = raw_json_text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", cleaned, flags=re.DOTALL).strip()

    parsed = _LLMOutlinePayload.model_validate(json.loads(cleaned))
    if len(parsed.scenes) < max(3, desired_scene_count // 2):
        raise ValueError(
            f"LLM returned only {len(parsed.scenes)} scenes; expected ~{desired_scene_count} scenes."
        )

    # Enforce project duration budget as single source of truth
    raw_weights = [max(4.0, float(s.estimated_duration_sec)) for s in parsed.scenes]
    durations = distribute_target_duration(raw_weights, target_duration_sec)
    preset = GENRE_VISUAL_PRESETS.get(genre, GENRE_VISUAL_PRESETS["Custom"])
    valid_char_ids = {c["id"] for c in characters}
    char_by_id = {c["id"]: c for c in characters}

    scenes: list[StoryOutlineScene] = []
    seen_titles: set[str] = set()
    for idx, (s, dur) in enumerate(zip(parsed.scenes, durations)):
        cids = [cid for cid in s.character_ids if cid in valid_char_ids]
        matched_chars = [char_by_id[cid] for cid in cids] if cids else _match_characters_in_text(s.narration_text, characters, idx)
        final_cids = [c["id"] for c in matched_chars]

        # Ensure character consistency notes are always injected into image_prompt
        _, default_bg, default_img_p, default_anim_p = _build_scene_prompts(
            s.narration_text, genre, narrative_style, aspect_ratio, matched_chars, idx, custom_title=s.title
        )
        char_consistency_suffix = ""
        if matched_chars:
            traits = "; ".join(
                f"{c['name']} ({c.get('appearance_notes') or c.get('description') or c.get('role')})"
                for c in matched_chars
            )
            if traits and traits not in s.image_prompt:
                char_consistency_suffix = f" Maintain exact character consistency: {traits}."

        sc_title = s.title.strip()
        if sc_title in seen_titles:
            sc_title = f"Scene {idx + 1}: {sc_title}"
        seen_titles.add(sc_title)

        cam = s.camera_movement if s.camera_movement in CAMERA_CYCLE or s.camera_movement == "static" else CAMERA_CYCLE[idx % len(CAMERA_CYCLE)]
        scenes.append(
            StoryOutlineScene(
                scene_number=idx + 1,
                title=sc_title,
                narration_text=s.narration_text.strip(),
                estimated_duration_sec=dur,
                character_ids=final_cids,
                background_description=s.background_description.strip() or default_bg,
                image_prompt=((s.image_prompt.strip() or default_img_p) + char_consistency_suffix).strip(),
                animation_prompt=s.animation_prompt.strip() or default_anim_p,
                camera_movement=cam,
                lighting_vfx={
                    "lighting": s.lighting.strip() or preset["lighting"],
                    "effects": list(s.effects or preset["effects"]),
                    "intensity": 0.55,
                },
                background_audio=s.background_audio.strip() or preset["audio"],
                transition=s.transition.strip() or TRANSITION_CYCLE[idx % len(TRANSITION_CYCLE)],
                aspect_ratio=aspect_ratio,
            )
        )

    return StoryOutlineResult(
        provider_used=provider_label,
        is_llm_generated=True,
        title=title,
        summary=parsed.summary or f"Generated {len(scenes)} scenes via {provider_label} ({target_duration_sec}s budget)",
        narrative_arc=parsed.narrative_arc or "Structured cinematic arc",
        original_story_preserved=True,
        scenes=scenes,
    )


def _build_llm_prompt(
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
    repair_note: str = "",
) -> str:
    char_summary = json.dumps(
        [{"id": c["id"], "name": c["name"], "role": c["role"], "appearance": c.get("appearance_notes", "")} for c in characters],
        ensure_ascii=False,
    )
    repair_block = f"\nPREVIOUS ATTEMPT ISSUE (MUST FIX): {repair_note}\n" if repair_note else ""
    return f"""You are a senior film director and storyboard writer.
Convert the user's story below into a structured JSON storyboard with {desired_scene_count} distinct scenes.
{repair_block}
STRICT RULES:
1. Keep narration in {language} and stay 100% faithful to the user's story without truncating or contradicting it.
2. Every scene MUST have a unique title, vivid background_description, image_prompt, animation_prompt, and realistic estimated_duration_sec (between 6 and 25 seconds).
3. The SUM of estimated_duration_sec across all scenes MUST equal {target_duration_sec} seconds (not 415s, not over budget!).
4. Return ONLY valid JSON matching:
{{
  "summary": "...",
  "narrative_arc": "...",
  "scenes": [
    {{
      "title": "...",
      "narration_text": "...",
      "estimated_duration_sec": 15,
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
Target Total Duration: {target_duration_sec} seconds
Characters: {char_summary}
Story:
{story_text or title}
"""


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
    repair_note = ""
    last_error: Exception | None = None
    async with httpx.AsyncClient(timeout=settings.provider_timeout_sec) as client:
        for attempt in range(2):
            prompt = _build_llm_prompt(
                title=title,
                story_text=story_text,
                genre=genre,
                language=language,
                narrative_style=narrative_style,
                target_duration_sec=target_duration_sec,
                aspect_ratio=aspect_ratio,
                characters=characters,
                desired_scene_count=desired_scene_count,
                repair_note=repair_note,
            )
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
            raw_text = resp.json().get("response", "")
            try:
                return _validate_and_fit_llm_payload(
                    raw_json_text=raw_text,
                    provider_label=f"ollama:{settings.ollama_model}",
                    title=title,
                    genre=genre,
                    narrative_style=narrative_style,
                    target_duration_sec=target_duration_sec,
                    aspect_ratio=aspect_ratio,
                    characters=characters,
                    desired_scene_count=desired_scene_count,
                )
            except (json.JSONDecodeError, ValidationError, ValueError) as exc:
                last_error = exc
                repair_note = (
                    f"Output failed validation ({exc}). Generate exactly {desired_scene_count} scenes "
                    f"whose durations sum to {target_duration_sec} seconds."
                )
                logger.warning(f"Ollama outline attempt {attempt + 1} repair triggered: {exc}")

    assert last_error is not None
    raise last_error


async def _call_openai_outline(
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
    if not settings.openai_api_key:
        raise ValueError("OPENAI_API_KEY is not configured.")
    repair_note = ""
    last_error: Exception | None = None
    async with httpx.AsyncClient(timeout=settings.provider_timeout_sec) as client:
        for attempt in range(2):
            prompt = _build_llm_prompt(
                title=title,
                story_text=story_text,
                genre=genre,
                language=language,
                narrative_style=narrative_style,
                target_duration_sec=target_duration_sec,
                aspect_ratio=aspect_ratio,
                characters=characters,
                desired_scene_count=desired_scene_count,
                repair_note=repair_note,
            )
            resp = await client.post(
                "https://api.openai.com/v1/chat/completions",
                headers={"Authorization": f"Bearer {settings.openai_api_key}"},
                json={
                    "model": settings.openai_model,
                    "response_format": {"type": "json_object"},
                    "messages": [{"role": "user", "content": prompt}],
                },
            )
            resp.raise_for_status()
            raw_text = resp.json()["choices"][0]["message"]["content"]
            try:
                return _validate_and_fit_llm_payload(
                    raw_json_text=raw_text,
                    provider_label=f"openai:{settings.openai_model}",
                    title=title,
                    genre=genre,
                    narrative_style=narrative_style,
                    target_duration_sec=target_duration_sec,
                    aspect_ratio=aspect_ratio,
                    characters=characters,
                    desired_scene_count=desired_scene_count,
                )
            except (json.JSONDecodeError, ValidationError, ValueError) as exc:
                last_error = exc
                repair_note = f"Previous response invalid ({exc}). Fit {desired_scene_count} scenes to {target_duration_sec}s."
                logger.warning(f"OpenAI outline attempt {attempt + 1} repair triggered: {exc}")

    assert last_error is not None
    raise last_error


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
    count = determine_target_scene_count(target_duration_sec, desired_scene_count)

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

    if chosen == "openai":
        return await _call_openai_outline(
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
        except Exception as exc:
            logger.info(f"Auto story provider falling back to local parser: {exc}")

        if settings.openai_api_key:
            try:
                return await _call_openai_outline(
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
            except Exception as exc:
                logger.warning(f"OpenAI outline failed, falling back to local parser: {exc}")

    return generate_local_structured_outline(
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
            detail="Offline Unicode story-to-scene splitter & beat builder (Hindi/English/Unicode)",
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
