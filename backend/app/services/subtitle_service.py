from __future__ import annotations

import re
from pathlib import Path
from typing import Iterable


def format_srt_timestamp(seconds: float) -> str:
    ms_total = max(0, int(round(seconds * 1000)))
    hours = ms_total // 3_600_000
    minutes = (ms_total % 3_600_000) // 60_000
    secs = (ms_total % 60_000) // 1000
    ms = ms_total % 1000
    return f"{hours:02d}:{minutes:02d}:{secs:02d},{ms:03d}"


def format_vtt_timestamp(seconds: float) -> str:
    return format_srt_timestamp(seconds).replace(",", ".")


def _chunk_caption_text(text: str, max_chars: int = 58) -> list[str]:
    cleaned = re.sub(r"\s+", " ", text.strip())
    if not cleaned:
        return []
    words = cleaned.split(" ")
    chunks: list[str] = []
    current: list[str] = []
    cur_len = 0
    for w in words:
        if current and cur_len + 1 + len(w) > max_chars:
            chunks.append(" ".join(current))
            current = [w]
            cur_len = len(w)
        else:
            current.append(w)
            cur_len += (1 if current[:-1] else 0) + len(w)
    if current:
        chunks.append(" ".join(current))
    return chunks


def build_subtitle_cues(scenes: Iterable[dict]) -> list[dict]:
    cues: list[dict] = []
    cursor = 0.0
    idx = 1
    for sc in scenes:
        dur = float(sc.get("effective_duration_sec") or sc.get("estimated_duration_sec") or 5.0)
        text = str(sc.get("narration_text") or "").strip()
        if text:
            chunks = _chunk_caption_text(text)
            if chunks:
                slice_dur = dur / len(chunks)
                for c_idx, chunk in enumerate(chunks):
                    start = cursor + c_idx * slice_dur
                    end = cursor + (c_idx + 1) * slice_dur
                    cues.append(
                        {
                            "index": idx,
                            "start": round(start, 3),
                            "end": round(max(start + 0.4, end - 0.05), 3),
                            "text": chunk,
                        }
                    )
                    idx += 1
        cursor += dur
    return cues


def generate_srt(scenes: Iterable[dict]) -> str:
    cues = build_subtitle_cues(scenes)
    lines: list[str] = []
    for cue in cues:
        lines.append(str(cue["index"]))
        lines.append(f"{format_srt_timestamp(cue['start'])} --> {format_srt_timestamp(cue['end'])}")
        lines.append(cue["text"])
        lines.append("")
    return "\n".join(lines)


def generate_vtt(scenes: Iterable[dict]) -> str:
    cues = build_subtitle_cues(scenes)
    lines: list[str] = ["WEBVTT", ""]
    for cue in cues:
        lines.append(f"{format_vtt_timestamp(cue['start'])} --> {format_vtt_timestamp(cue['end'])}")
        lines.append(cue["text"])
        lines.append("")
    return "\n".join(lines)


def write_subtitle_files(scenes: Iterable[dict], srt_path: Path, vtt_path: Path | None = None) -> tuple[Path, Path | None]:
    scene_list = list(scenes)
    srt_path.parent.mkdir(parents=True, exist_ok=True)
    srt_path.write_text(generate_srt(scene_list), encoding="utf-8")
    if vtt_path is not None:
        vtt_path.write_text(generate_vtt(scene_list), encoding="utf-8")
    return srt_path, vtt_path
