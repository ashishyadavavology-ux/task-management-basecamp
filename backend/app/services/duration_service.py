from __future__ import annotations

import math
import re

FORMAT_PRESETS: dict[str, tuple[str, int, int]] = {
    "instagram_reels": ("9:16", 1080, 1920),
    "youtube_shorts": ("9:16", 1080, 1920),
    "youtube_landscape": ("16:9", 1920, 1080),
}


def resolve_format_dimensions(
    format_preset: str,
    aspect_ratio: str | None = None,
    width: int | None = None,
    height: int | None = None,
) -> tuple[str, int, int]:
    if format_preset in FORMAT_PRESETS:
        preset_ar, preset_w, preset_h = FORMAT_PRESETS[format_preset]
        return (
            aspect_ratio or preset_ar,
            width or preset_w,
            height or preset_h,
        )

    resolved_w = _make_even(width or 1080)
    resolved_h = _make_even(height or 1920)
    resolved_ar = aspect_ratio or _simplify_ratio(resolved_w, resolved_h)
    return resolved_ar, resolved_w, resolved_h


def _make_even(val: int) -> int:
    return val if val % 2 == 0 else val + 1


def _simplify_ratio(w: int, h: int) -> str:
    g = math.gcd(w, h)
    return f"{w // g}:{h // g}"


def count_spoken_units(text: str) -> int:
    """Count words for space-delimited scripts (English, Hindi/Devanagari) with fallback for CJK."""
    cleaned = text.strip()
    if not cleaned:
        return 0
    tokens = re.findall(r"\S+", cleaned)
    if len(tokens) <= 1 and len(cleaned) > 12:
        return max(1, len(cleaned) // 3)
    return len(tokens)


def estimate_narration_duration_sec(
    narration_text: str,
    speech_speed: float = 1.0,
    min_sec: float = 3.0,
    max_sec: float = 120.0,
) -> float:
    words = count_spoken_units(narration_text)
    if words == 0:
        return min_sec
    # Average cinematic narration pace ~2.1 words/sec (~126 wpm)
    base_sec = (words / 2.1) / max(0.5, speech_speed)
    # Add breathing room for pauses
    padded = base_sec + 1.2
    return round(max(min_sec, min(max_sec, padded)), 1)


def distribute_target_duration(
    raw_weights: list[float],
    target_total_sec: int,
    min_scene_sec: float = 3.0,
) -> list[float]:
    """Scale scene durations proportionally so total matches target_total_sec cleanly."""
    n = len(raw_weights)
    if n == 0:
        return []
    safe_weights = [max(1.0, float(w)) for w in raw_weights]
    weight_sum = sum(safe_weights)
    if target_total_sec <= n * min_scene_sec:
        even = round(max(1.0, target_total_sec / n), 1)
        return [even for _ in range(n)]

    scaled = [max(min_scene_sec, round((w / weight_sum) * target_total_sec, 1)) for w in safe_weights]
    diff = round(target_total_sec - sum(scaled), 1)
    if abs(diff) >= 0.1:
        # Adjust longest scene to absorb rounding delta
        idx = max(range(n), key=lambda i: scaled[i])
        scaled[idx] = round(max(min_scene_sec, scaled[idx] + diff), 1)
    return scaled


def compute_effective_scene_duration(
    estimated_duration_sec: float,
    trim_start_sec: float = 0.0,
    trim_end_sec: float | None = None,
) -> float:
    end = trim_end_sec if trim_end_sec is not None else estimated_duration_sec
    effective = max(1.0, end - max(0.0, trim_start_sec))
    return round(effective, 2)


def compute_total_project_duration(scenes: list[dict | object]) -> float:
    total = 0.0
    for s in scenes:
        if isinstance(s, dict):
            est = float(s.get("estimated_duration_sec", 0.0))
            ts = float(s.get("trim_start_sec", 0.0))
            te = s.get("trim_end_sec")
        else:
            est = float(getattr(s, "estimated_duration_sec", 0.0))
            ts = float(getattr(s, "trim_start_sec", 0.0))
            te = getattr(s, "trim_end_sec", None)
        total += compute_effective_scene_duration(est, ts, te)
    return round(total, 2)
