from app.services.duration_service import (
    compute_effective_scene_duration,
    compute_total_project_duration,
    distribute_target_duration,
    estimate_narration_duration_sec,
    resolve_format_dimensions,
)
from app.services.subtitle_service import format_srt_timestamp, generate_srt, generate_vtt


def test_resolve_format_presets():
    assert resolve_format_dimensions("instagram_reels") == ("9:16", 1080, 1920)
    assert resolve_format_dimensions("youtube_shorts") == ("9:16", 1080, 1920)
    assert resolve_format_dimensions("youtube_landscape") == ("16:9", 1920, 1080)
    assert resolve_format_dimensions("custom", None, 1081, 1351) == ("1082:1352" if False else "541:676", 1082, 1352)


def test_unicode_narration_duration_and_distribution():
    hindi = "भगवान शिव कैलाश पर्वत पर ध्यान में लीन थे। आकाश में सुनहरे बादल छाए हुए थे।"
    english = "In the quiet glow of dawn, the ancient sage lifted his lantern."
    d_hi = estimate_narration_duration_sec(hindi)
    d_en = estimate_narration_duration_sec(english)
    assert d_hi > 4.0
    assert d_en > 4.0

    scaled = distribute_target_duration([d_hi, d_en, 6.0], target_total_sec=30)
    assert len(scaled) == 3
    assert abs(sum(scaled) - 30.0) <= 0.3


def test_effective_and_total_duration():
    assert compute_effective_scene_duration(10.0, 1.5, 8.0) == 6.5
    total = compute_total_project_duration(
        [
            {"estimated_duration_sec": 10.0, "trim_start_sec": 1.0, "trim_end_sec": 7.0},
            {"estimated_duration_sec": 5.5, "trim_start_sec": 0.0, "trim_end_sec": None},
        ]
    )
    assert total == 11.5


def test_srt_and_vtt_generation():
    assert format_srt_timestamp(65.25) == "00:01:05,250"
    scenes = [
        {"effective_duration_sec": 4.0, "narration_text": "एक समय की बात है।"},
        {"effective_duration_sec": 4.0, "narration_text": "The storm cleared over the golden peaks."},
    ]
    srt = generate_srt(scenes)
    vtt = generate_vtt(scenes)
    assert "00:00:00,000 -->" in srt
    assert "एक समय की बात है।" in srt
    assert vtt.startswith("WEBVTT")
    assert "The storm cleared over the golden peaks." in vtt
