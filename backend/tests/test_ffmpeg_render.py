from pathlib import Path
from PIL import Image

from app.providers.music_provider import synthesize_ambient_bgm
from app.services.ffmpeg_service import find_ffmpeg_binary, probe_media_duration, render_project_to_mp4
from app.services.subtitle_service import write_subtitle_files


def test_ffmpeg_render_pipeline_produces_valid_mp4(tmp_path: Path):
    ffmpeg = find_ffmpeg_binary()
    assert ffmpeg is not None, "FFmpeg must be installed to run video render test"

    img1 = tmp_path / "scene1.png"
    img2 = tmp_path / "scene2.png"
    Image.new("RGB", (640, 360), (45, 30, 90)).save(img1)
    Image.new("RGB", (640, 360), (20, 95, 70)).save(img2)

    bgm = synthesize_ambient_bgm("ambient_cinematic", 4.0, tmp_path / "bgm.wav")
    scenes = [
        {
            "title": "Opening Dawn",
            "narration_text": "Dawn breaks over the quiet mountain ridge.",
            "effective_duration_sec": 2.0,
            "camera_movement": "zoom_in",
            "transition": "fade_black",
            "lighting_vfx": {"effects": ["light_rays"]},
            "animation_mode": "cinematic_3d",
            "image_path": str(img1),
        },
        {
            "title": "Temple Courtyard",
            "narration_text": "Lanterns glow softly in the evening mist.",
            "effective_duration_sec": 2.0,
            "camera_movement": "pan_right",
            "transition": "crossfade",
            "lighting_vfx": {"effects": ["fog"]},
            "animation_mode": "cinematic_3d",
            "image_path": str(img2),
        },
    ]

    srt_path = tmp_path / "subs.srt"
    write_subtitle_files(scenes, srt_path)
    out_mp4 = tmp_path / "final_export.mp4"

    render_project_to_mp4(
        project={"id": "test", "title": "Render Test"},
        scenes=scenes,
        output_mp4_path=out_mp4,
        srt_path=srt_path,
        width=640,
        height=360,
        fps=24,
        burn_subtitles=True,
        bgm_path=bgm,
        bgm_volume=0.2,
        narration_volume=1.0,
    )

    assert out_mp4.exists()
    assert out_mp4.stat().st_size > 5000
    dur = probe_media_duration(out_mp4)
    assert dur is not None and 3.5 <= dur <= 4.6
