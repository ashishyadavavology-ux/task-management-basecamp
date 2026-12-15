from __future__ import annotations

import os
import shutil
import subprocess
import uuid
from pathlib import Path
from typing import Any, Callable

from PIL import Image, ImageDraw, ImageFont

from app.core.config import settings
from app.core.logging_config import logger


class FFmpegRenderError(RuntimeError):
    pass


def find_ffmpeg_binary() -> str | None:
    if settings.ffmpeg_bin and Path(settings.ffmpeg_bin).exists():
        return settings.ffmpeg_bin
    on_path = shutil.which("ffmpeg")
    if on_path:
        return on_path
    # Check common Windows WinGet / Chocolatey install locations
    local_app = os.environ.get("LOCALAPPDATA", "")
    if local_app:
        winget_dir = Path(local_app) / "Microsoft" / "WinGet" / "Packages"
        if winget_dir.exists():
            for exe in winget_dir.rglob("ffmpeg.exe"):
                return str(exe)
    for candidate in (
        Path("C:/ffmpeg/bin/ffmpeg.exe"),
        Path("C:/Program Files/ffmpeg/bin/ffmpeg.exe"),
    ):
        if candidate.exists():
            return str(candidate)
    return None


def find_ffprobe_binary() -> str | None:
    if settings.ffprobe_bin and Path(settings.ffprobe_bin).exists():
        return settings.ffprobe_bin
    on_path = shutil.which("ffprobe")
    if on_path:
        return on_path
    ffmpeg_bin = find_ffmpeg_binary()
    if ffmpeg_bin:
        probe = Path(ffmpeg_bin).with_name("ffprobe.exe" if os.name == "nt" else "ffprobe")
        if probe.exists():
            return str(probe)
    return None


def probe_media_duration(path: Path) -> float | None:
    ffprobe = find_ffprobe_binary()
    if not ffprobe or not path.exists():
        return None
    try:
        res = subprocess.run(
            [
                ffprobe,
                "-v",
                "error",
                "-show_entries",
                "format=duration",
                "-of",
                "default=noprint_wrappers=1:nokey=1",
                str(path),
            ],
            capture_output=True,
            text=True,
            timeout=10,
        )
        val = float(res.stdout.strip())
        return round(val, 2) if val > 0 else None
    except Exception:
        return None


def _create_fallback_scene_slate(
    title: str,
    narration: str,
    width: int,
    height: int,
    dest_path: Path,
) -> Path:
    """
    Create a clean dark studio slate PNG ONLY when a scene has no uploaded or generated image yet,
    so FFmpeg video rendering can still preview timing/audio/subtitles cleanly.
    """
    img = Image.new("RGB", (width, height), (18, 20, 28))
    draw = ImageDraw.Draw(img)
    # Subtle gradient band
    for y in range(0, height, 4):
        shade = int(16 + (y / max(1, height)) * 18)
        draw.rectangle([(0, y), (width, y + 4)], fill=(shade, shade + 2, shade + 10))
    font = ImageFont.load_default()
    draw.text((int(width * 0.08), int(height * 0.42)), title[:60], fill=(210, 214, 230), font=font)
    draw.text(
        (int(width * 0.08), int(height * 0.48)),
        (narration[:90] + "...") if len(narration) > 90 else narration,
        fill=(140, 148, 170),
        font=font,
    )
    dest_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(dest_path, format="PNG")
    return dest_path


def _build_zoompan_filter(
    camera_movement: str,
    width: int,
    height: int,
    fps: int,
    duration_sec: float,
    effects: list[str],
) -> str:
    frames = max(fps, int(round(duration_sec * fps)))
    # Scale image slightly oversized first for smooth subpixel panning/zooming
    base_scale = f"scale={width * 2}:{height * 2}:force_original_aspect_ratio=increase,crop={width * 2}:{height * 2}"
    if camera_movement == "zoom_out":
        zp = f"zoompan=z='max(1.0,1.18-0.18*(on/{frames}))':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={frames}:s={width}x{height}:fps={fps}"
    elif camera_movement == "pan_left":
        zp = f"zoompan=z='1.12':x='(iw-iw/zoom)*(1-(on/{frames}))':y='ih/2-(ih/zoom/2)':d={frames}:s={width}x{height}:fps={fps}"
    elif camera_movement == "pan_right":
        zp = f"zoompan=z='1.12':x='(iw-iw/zoom)*(on/{frames})':y='ih/2-(ih/zoom/2)':d={frames}:s={width}x{height}:fps={fps}"
    elif camera_movement == "parallax_drift":
        zp = f"zoompan=z='1.08+0.05*sin(on/{max(1, frames)}*PI)':x='(iw-iw/zoom)*(0.5+0.35*sin(on/{max(1, frames)}*PI))':y='ih/2-(ih/zoom/2)':d={frames}:s={width}x{height}:fps={fps}"
    elif camera_movement == "static":
        zp = f"zoompan=z='1.0':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={frames}:s={width}x{height}:fps={fps}"
    else:  # zoom_in
        zp = f"zoompan=z='min(1.18,1.0+0.18*(on/{frames}))':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={frames}:s={width}x{height}:fps={fps}"

    vf_parts = [base_scale, zp]
    # Subtle atmospheric grading based on scene effects
    if "fog" in effects or "clouds" in effects:
        vf_parts.append("eq=contrast=0.95:brightness=0.02")
    elif "fire" in effects:
        vf_parts.append("colorbalance=rs=0.06:gs=0.01:bs=-0.04")
    elif "rain" in effects:
        vf_parts.append("colorbalance=rs=-0.03:gs=0.0:bs=0.05")
    vf_parts.append("format=yuv420p")
    return ",".join(vf_parts)


def _escape_ffmpeg_subtitles_path(srt_path: Path) -> str:
    # Escape backslashes and colons for FFmpeg libass subtitles filter on Windows
    raw = srt_path.resolve().as_posix()
    return raw.replace(":", "\\:").replace("'", "\\'")


def render_project_to_mp4(
    *,
    project: dict[str, Any],
    scenes: list[dict[str, Any]],
    output_mp4_path: Path,
    srt_path: Path | None,
    width: int,
    height: int,
    fps: int,
    burn_subtitles: bool,
    bgm_path: Path | None,
    bgm_volume: float,
    narration_volume: float,
    log_cb: Callable[[int, str], None] | None = None,
    cancel_check: Callable[[], bool] | None = None,
) -> Path:
    ffmpeg = find_ffmpeg_binary()
    if not ffmpeg:
        raise FFmpegRenderError(
            "FFmpeg executable was not found on PATH. Install FFmpeg or set FFMPEG_BIN in .env."
        )
    if not scenes:
        raise FFmpegRenderError("Project has no scenes to render.")

    work_dir = settings.temp_dir / f"render_{uuid.uuid4().hex[:10]}"
    work_dir.mkdir(parents=True, exist_ok=True)
    clip_paths: list[Path] = []

    try:
        total_scenes = len(scenes)
        if log_cb:
            log_cb(5, f"Using FFmpeg binary: {ffmpeg}")
            log_cb(8, f"Rendering {total_scenes} scenes at {width}x{height} @ {fps}fps")

        # 1. Render each scene into normalized video+audio segment
        for idx, sc in enumerate(scenes):
            if cancel_check and cancel_check():
                raise FFmpegRenderError("Render cancelled by user.")

            dur = max(1.0, float(sc.get("effective_duration_sec") or sc.get("estimated_duration_sec") or 6.0))
            narr_dur = sc.get("narration_duration_sec")
            if narr_dur is not None and float(narr_dur) > dur:
                dur = round(float(narr_dur) + 0.3, 2)
            seg_path = work_dir / f"scene_{idx:03d}.mp4"
            effects = list((sc.get("lighting_vfx") or {}).get("effects") or [])
            camera = str(sc.get("camera_movement") or "zoom_in")
            transition = str(sc.get("transition") or "crossfade")

            narration_audio = Path(sc["narration_audio_path"]) if sc.get("narration_audio_path") else None
            sfx_audio = Path(sc["sfx_audio_path"]) if sc.get("sfx_audio_path") else None
            has_narration = narration_audio is not None and narration_audio.exists()
            has_sfx = sfx_audio is not None and sfx_audio.exists()

            video_clip = Path(sc["video_clip_path"]) if sc.get("video_clip_path") else None
            image_file = Path(sc["image_path"]) if sc.get("image_path") else None
            use_i2v_clip = (
                sc.get("animation_mode") == "ai_i2v"
                and video_clip is not None
                and video_clip.exists()
            )

            cmd: list[str] = [ffmpeg, "-y"]

            if use_i2v_clip:
                cmd.extend(["-stream_loop", "-1", "-i", str(video_clip)])
                vf = (
                    f"scale={width}:{height}:force_original_aspect_ratio=increase,"
                    f"crop={width}:{height},fps={fps},format=yuv420p"
                )
            else:
                if image_file is None or not image_file.exists():
                    image_file = _create_fallback_scene_slate(
                        str(sc.get("title") or f"Scene {idx + 1}"),
                        str(sc.get("narration_text") or ""),
                        width,
                        height,
                        work_dir / f"slate_{idx:03d}.png",
                    )
                cmd.extend(["-loop", "1", "-t", f"{dur:.2f}", "-i", str(image_file)])
                vf = _build_zoompan_filter(camera, width, height, fps, dur, effects)

            if transition == "fade_black":
                fade_out_t = max(0.0, dur - 0.35)
                vf = f"{vf},fade=t=in:st=0:d=0.35,fade=t=out:st={fade_out_t:.2f}:d=0.35"

            # Audio inputs for this scene
            audio_inputs: list[tuple[int, float]] = []
            next_idx = 1
            if has_narration:
                cmd.extend(["-i", str(narration_audio)])
                audio_inputs.append((next_idx, narration_volume))
                next_idx += 1
            if has_sfx:
                cmd.extend(["-i", str(sfx_audio)])
                audio_inputs.append((next_idx, float(sc.get("sfx_volume") or 0.45)))
                next_idx += 1

            # Always add silent baseline so every segment has identical stereo AAC track
            cmd.extend(["-f", "lavfi", "-t", f"{dur:.2f}", "-i", "anullsrc=channel_layout=stereo:sample_rate=44100"])
            silence_idx = next_idx

            if audio_inputs:
                filter_chains = []
                mix_labels = [f"[{silence_idx}:a]"]
                for a_idx, vol in audio_inputs:
                    lbl = f"a{a_idx}"
                    filter_chains.append(
                        f"[{a_idx}:a]aresample=44100,aformat=channel_layouts=stereo,volume={vol:.2f}[{lbl}]"
                    )
                    mix_labels.append(f"[{lbl}]")
                mix_inputs = "".join(mix_labels)
                filter_chains.append(
                    f"{mix_inputs}amix=inputs={len(mix_labels)}:duration=first:normalize=0[aout]"
                )
                cmd.extend(["-filter_complex", ";".join(filter_chains), "-map", "0:v", "-map", "[aout]"])
                cmd.extend(["-vf", vf])
            else:
                cmd.extend(["-map", "0:v", "-map", f"{silence_idx}:a", "-vf", vf])

            cmd.extend(
                [
                    "-t",
                    f"{dur:.2f}",
                    "-c:v",
                    "libx264",
                    "-preset",
                    "veryfast",
                    "-crf",
                    "20",
                    "-pix_fmt",
                    "yuv420p",
                    "-c:a",
                    "aac",
                    "-b:a",
                    "192k",
                    "-shortest",
                    str(seg_path),
                ]
            )

            proc = subprocess.run(cmd, capture_output=True, text=True, timeout=180)
            if proc.returncode != 0 or not seg_path.exists():
                raise FFmpegRenderError(
                    f"FFmpeg failed on scene {idx + 1} ('{sc.get('title')}'): {proc.stderr[-600:]}"
                )
            clip_paths.append(seg_path)
            if log_cb:
                pct = 12 + int(((idx + 1) / total_scenes) * 58)
                log_cb(pct, f"Rendered scene {idx + 1}/{total_scenes}: {sc.get('title')}")

        if cancel_check and cancel_check():
            raise FFmpegRenderError("Render cancelled by user.")

        # 2. Concatenate scene clips
        concat_list = work_dir / "concat.txt"
        concat_list.write_text(
            "\n".join(f"file '{p.resolve().as_posix()}'" for p in clip_paths),
            encoding="utf-8",
        )
        merged_path = work_dir / "merged_video.mp4"
        concat_proc = subprocess.run(
            [
                ffmpeg,
                "-y",
                "-f",
                "concat",
                "-safe",
                "0",
                "-i",
                str(concat_list),
                "-c",
                "copy",
                str(merged_path),
            ],
            capture_output=True,
            text=True,
            timeout=180,
        )
        if concat_proc.returncode != 0 or not merged_path.exists():
            raise FFmpegRenderError(f"FFmpeg concat failed: {concat_proc.stderr[-600:]}")

        if log_cb:
            log_cb(78, "Mixing background music, dialogue ducking, and subtitles...")

        # 3. Mix BGM (with ducking under dialogue) and optionally burn in subtitles
        output_mp4_path.parent.mkdir(parents=True, exist_ok=True)
        has_bgm = bgm_path is not None and bgm_path.exists() and bgm_volume > 0.0
        has_burned_subs = burn_subtitles and srt_path is not None and srt_path.exists() and srt_path.stat().st_size > 10

        if not has_bgm and not has_burned_subs:
            shutil.copyfile(merged_path, output_mp4_path)
        else:
            final_cmd = [ffmpeg, "-y", "-i", str(merged_path)]
            if has_bgm:
                final_cmd.extend(["-stream_loop", "-1", "-i", str(bgm_path)])

            vf_arg: list[str] = []
            if has_burned_subs and srt_path is not None:
                esc_srt = _escape_ffmpeg_subtitles_path(srt_path)
                vf_arg = [
                    "-vf",
                    f"subtitles='{esc_srt}':force_style='FontSize=20,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,BorderStyle=1,Outline=2,Shadow=1,MarginV=36'",
                ]

            if has_bgm:
                # Duck BGM subtly when dialogue audio plays using sidechaincompress
                ducked_vol = max(0.02, min(0.85, bgm_volume * 0.75))
                fc = (
                    f"[1:a]aresample=44100,aformat=channel_layouts=stereo,volume={ducked_vol:.2f}[bgm];"
                    f"[bgm][0:a]sidechaincompress=threshold=0.03:ratio=4:attack=40:release=350[ducked];"
                    f"[0:a][ducked]amix=inputs=2:duration=first:normalize=0[aout]"
                )
                final_cmd.extend(["-filter_complex", fc, "-map", "0:v", "-map", "[aout]"])
            else:
                final_cmd.extend(["-map", "0:v", "-map", "0:a"])

            final_cmd.extend(vf_arg)
            final_cmd.extend(
                [
                    "-c:v",
                    "libx264",
                    "-preset",
                    "medium",
                    "-crf",
                    "19",
                    "-pix_fmt",
                    "yuv420p",
                    "-c:a",
                    "aac",
                    "-b:a",
                    "192k",
                    "-movflags",
                    "+faststart",
                    "-shortest",
                    str(output_mp4_path),
                ]
            )
            fin_proc = subprocess.run(final_cmd, capture_output=True, text=True, timeout=300)
            if fin_proc.returncode != 0 or not output_mp4_path.exists():
                raise FFmpegRenderError(f"FFmpeg final mastering failed: {fin_proc.stderr[-700:]}")

        if log_cb:
            log_cb(100, f"MP4 export complete: {output_mp4_path.name}")
        return output_mp4_path
    finally:
        # Safe temporary file cleanup
        try:
            shutil.rmtree(work_dir, ignore_errors=True)
        except Exception as exc:
            logger.warning(f"Temp cleanup warning for {work_dir}: {exc}")


def concat_audio_files(audio_paths: list[Path], output_path: Path) -> Path:
    """Merge multiple dialogue audio files (MP3/WAV) into one normalized MP3 cleanly via FFmpeg."""
    valid = [p for p in audio_paths if p.exists()]
    if not valid:
        raise FFmpegRenderError("No valid audio files provided for merging.")
    ffmpeg = find_ffmpeg_binary()
    if not ffmpeg:
        raise FFmpegRenderError("FFmpeg is required to merge dialogue audio tracks.")

    output_path.parent.mkdir(parents=True, exist_ok=True)
    if len(valid) == 1 and valid[0].suffix.lower() == ".mp3":
        shutil.copyfile(valid[0], output_path)
        return output_path

    cmd = [ffmpeg, "-y"]
    for p in valid:
        cmd.extend(["-i", str(p)])
    inputs_lbl = "".join(f"[{i}:a]aresample=44100,aformat=channel_layouts=stereo[a{i}];" for i in range(len(valid)))
    concat_lbl = "".join(f"[a{i}]" for i in range(len(valid)))
    fc = f"{inputs_lbl}{concat_lbl}concat=n={len(valid)}:v=0:a=1[aout]"
    cmd.extend(["-filter_complex", fc, "-map", "[aout]", "-c:a", "libmp3lame", "-b:a", "192k", str(output_path)])

    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
    if proc.returncode != 0 or not output_path.exists():
        raise FFmpegRenderError(f"FFmpeg audio merge failed: {proc.stderr[-500:]}")
    return output_path


def master_talking_clips_to_mp4(
    *,
    segment_videos: list[Path],
    output_mp4_path: Path,
    width: int,
    height: int,
    fps: int,
    bgm_path: Path | None = None,
    bgm_volume: float = 0.18,
    log_cb: Callable[[int, str], None] | None = None,
) -> Path:
    """
    Normalize, concatenate (for multi-segment dialogue), mix optional ducked BGM,
    and export talking character video clips into a final H.264 MP4.
    """
    ffmpeg = find_ffmpeg_binary()
    if not ffmpeg:
        raise FFmpegRenderError("FFmpeg executable was not found on PATH.")
    valid = [p for p in segment_videos if p.exists()]
    if not valid:
        raise FFmpegRenderError("No generated talking video clips found to export.")

    work_dir = settings.temp_dir / f"talking_master_{uuid.uuid4().hex[:8]}"
    work_dir.mkdir(parents=True, exist_ok=True)
    try:
        normalized: list[Path] = []
        for idx, vid in enumerate(valid):
            norm_path = work_dir / f"seg_{idx:03d}.mp4"
            vf = (
                f"scale={width}:{height}:force_original_aspect_ratio=increase,"
                f"crop={width}:{height},fps={fps},format=yuv420p"
            )
            cmd = [
                ffmpeg,
                "-y",
                "-i",
                str(vid),
                "-vf",
                vf,
                "-c:v",
                "libx264",
                "-preset",
                "medium",
                "-crf",
                "19",
                "-pix_fmt",
                "yuv420p",
                "-c:a",
                "aac",
                "-b:a",
                "192k",
                "-ar",
                "44100",
                "-ac",
                "2",
                str(norm_path),
            ]
            proc = subprocess.run(cmd, capture_output=True, text=True, timeout=180)
            if proc.returncode != 0 or not norm_path.exists():
                raise FFmpegRenderError(f"FFmpeg segment normalization failed: {proc.stderr[-500:]}")
            normalized.append(norm_path)

        merged_path = work_dir / "merged_talking.mp4"
        if len(normalized) == 1:
            shutil.copyfile(normalized[0], merged_path)
        else:
            list_txt = work_dir / "concat.txt"
            list_txt.write_text(
                "\n".join(f"file '{p.resolve().as_posix()}'" for p in normalized),
                encoding="utf-8",
            )
            cproc = subprocess.run(
                [ffmpeg, "-y", "-f", "concat", "-safe", "0", "-i", str(list_txt), "-c", "copy", str(merged_path)],
                capture_output=True,
                text=True,
                timeout=180,
            )
            if cproc.returncode != 0 or not merged_path.exists():
                raise FFmpegRenderError(f"FFmpeg segment concat failed: {cproc.stderr[-500:]}")

        output_mp4_path.parent.mkdir(parents=True, exist_ok=True)
        has_bgm = bgm_path is not None and bgm_path.exists() and bgm_volume > 0.0
        if not has_bgm:
            shutil.copyfile(merged_path, output_mp4_path)
        else:
            ducked_vol = max(0.02, min(0.85, bgm_volume * 0.75))
            fc = (
                f"[1:a]aresample=44100,aformat=channel_layouts=stereo,volume={ducked_vol:.2f}[bgm];"
                f"[bgm][0:a]sidechaincompress=threshold=0.03:ratio=4:attack=40:release=350[ducked];"
                f"[0:a][ducked]amix=inputs=2:duration=first:normalize=0[aout]"
            )
            fin_proc = subprocess.run(
                [
                    ffmpeg,
                    "-y",
                    "-i",
                    str(merged_path),
                    "-stream_loop",
                    "-1",
                    "-i",
                    str(bgm_path),
                    "-filter_complex",
                    fc,
                    "-map",
                    "0:v",
                    "-map",
                    "[aout]",
                    "-c:v",
                    "copy",
                    "-c:a",
                    "aac",
                    "-b:a",
                    "192k",
                    "-movflags",
                    "+faststart",
                    "-shortest",
                    str(output_mp4_path),
                ],
                capture_output=True,
                text=True,
                timeout=180,
            )
            if fin_proc.returncode != 0 or not output_mp4_path.exists():
                raise FFmpegRenderError(f"FFmpeg BGM mix failed: {fin_proc.stderr[-500:]}")

        if log_cb:
            log_cb(100, f"Talking character MP4 ready: {output_mp4_path.name}")
        return output_mp4_path
    finally:
        try:
            shutil.rmtree(work_dir, ignore_errors=True)
        except Exception:
            pass
