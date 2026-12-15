from __future__ import annotations

import asyncio
import shutil
import uuid
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.config import settings
from app.core.logging_config import logger
from app.db.session import SessionLocal, get_db
from app.models.entities import Character, Project, Scene, TalkingClip
from app.providers.lipsync_provider import LipSyncError, generate_lipsync_video
from app.providers.tts_provider import TtsError, synthesize_speech
from app.schemas.studio import (
    TalkingClipCreate,
    TalkingClipOut,
    TalkingClipUpdate,
    TalkingGenerateVideoRequest,
    TtsGenRequest,
)
from app.services.duration_service import resolve_format_dimensions
from app.services.ffmpeg_service import (
    concat_audio_files,
    master_talking_clips_to_mp4,
    probe_media_duration,
)
from app.services.media_service import (
    get_audio_duration_sec,
    safe_delete_file,
    validate_and_save_audio,
    validate_and_save_image,
)
from app.services.serializers import serialize_scene, serialize_talking_clip

router = APIRouter(prefix="/talking-studio", tags=["talking-studio"])

ASPECT_DEFAULTS = {
    "9:16": (1080, 1920),
    "16:9": (1920, 1080),
    "1:1": (1080, 1080),
}


def _now_tag() -> str:
    return datetime.now(timezone.utc).strftime("%H:%M:%S")


def _get_clip_or_404(db: Session, clip_id: str) -> TalkingClip:
    clip = db.get(TalkingClip, clip_id)
    if not clip:
        raise HTTPException(status_code=404, detail="Talking character clip not found.")
    return clip


def _resolve_character_portrait(db: Session, character_id: str, image_id: str | None = None) -> tuple[Character, str]:
    char = db.scalars(
        select(Character)
        .where(Character.id == character_id)
        .options(selectinload(Character.images))
    ).first()
    if not char:
        raise HTTPException(status_code=404, detail="Character not found.")
    if not char.images:
        raise HTTPException(
            status_code=400,
            detail=f"Character '{char.name}' has no uploaded reference images yet.",
        )
    chosen = None
    if image_id:
        chosen = next((im for im in char.images if im.id == image_id), None)
    if not chosen:
        chosen = next((im for im in char.images if im.is_primary), char.images[0])
    return char, chosen.file_path


def _refresh_combined_audio(clip: TalkingClip) -> None:
    audio_paths = [
        Path(seg["audio_path"])
        for seg in (clip.dialogue_segments or [])
        if seg.get("audio_path") and Path(seg["audio_path"]).exists()
    ]
    if not audio_paths:
        clip.combined_audio_path = None
        clip.audio_duration_sec = None
        return

    dest_dir = settings.talking_studio_dir / clip.id
    merged_path = dest_dir / f"combined_dialogue_{uuid.uuid4().hex[:8]}.mp3"
    concat_audio_files(audio_paths, merged_path)
    if clip.combined_audio_path and clip.combined_audio_path != str(merged_path):
        safe_delete_file(clip.combined_audio_path)
    clip.combined_audio_path = str(merged_path)
    clip.audio_duration_sec = probe_media_duration(merged_path) or get_audio_duration_sec(merged_path)


def _normalize_segments(
    raw_segments: list[dict],
    existing_segments: list[dict],
    db: Session,
) -> list[dict]:
    existing_by_id = {str(s.get("id")): s for s in existing_segments if s.get("id")}
    normalized: list[dict] = []
    for seg in raw_segments:
        sid = str(seg.get("id") or uuid.uuid4().hex[:10])
        prev = existing_by_id.get(sid, {})
        cid = seg.get("character_id")
        char_name = seg.get("character_name") or prev.get("character_name") or ""
        img_path = seg.get("image_path") or prev.get("image_path")

        if cid and (cid != prev.get("character_id") or not img_path):
            char = db.scalars(
                select(Character).where(Character.id == cid).options(selectinload(Character.images))
            ).first()
            if char:
                char_name = char.name
                if char.images:
                    prim = next((im for im in char.images if im.is_primary), char.images[0])
                    img_path = prim.file_path

        normalized.append(
            {
                "id": sid,
                "character_id": cid,
                "character_name": char_name,
                "image_path": img_path,
                "text": str(seg.get("text") or ""),
                "language": str(seg.get("language") or "Hindi"),
                "gender": str(seg.get("gender") or "female"),
                "provider": str(seg.get("provider") or "auto"),
                "voice": str(seg.get("voice") or "edge:hi-IN-SwaraNeural"),
                "speed": float(seg.get("speed") or 1.0),
                "pitch_hz": int(seg.get("pitch_hz") or 0),
                "volume": float(seg.get("volume") or 1.0),
                "audio_path": seg.get("audio_path") or prev.get("audio_path"),
                "audio_source": seg.get("audio_source") or prev.get("audio_source") or "none",
                "duration_sec": seg.get("duration_sec") if seg.get("duration_sec") is not None else prev.get("duration_sec"),
            }
        )
    return normalized


@router.get("", response_model=list[TalkingClipOut])
def list_talking_clips(project_id: str | None = None, db: Session = Depends(get_db)):
    stmt = select(TalkingClip).order_by(TalkingClip.updated_at.desc())
    if project_id:
        stmt = stmt.where(TalkingClip.project_id == project_id)
    clips = db.scalars(stmt).all()
    return [serialize_talking_clip(c) for c in clips]


@router.post("", response_model=TalkingClipOut, status_code=201)
def create_talking_clip(payload: TalkingClipCreate, db: Session = Depends(get_db)):
    w, h = ASPECT_DEFAULTS.get(payload.aspect_ratio, (1080, 1920))
    res_w = payload.resolution_width or w
    res_h = payload.resolution_height or h
    fps = 24 if payload.fps == 24 else 30

    source_image_path: str | None = None
    source_origin = "none"
    char_id = payload.character_id
    title = payload.title.strip()
    segments = [s.model_dump() for s in payload.dialogue_segments]

    if payload.scene_id:
        sc = db.get(Scene, payload.scene_id)
        if sc:
            if not title or title == "Talking Character Clip":
                title = f"Talking: {sc.title}"
            if not char_id and sc.character_ids:
                char_id = sc.character_ids[0]
            if not segments and sc.narration_text.strip():
                proj = db.get(Project, sc.project_id)
                is_hi = bool(proj and "hindi" in proj.language.lower()) or any(
                    "\u0900" <= ch <= "\u097f" for ch in sc.narration_text
                )
                segments = [
                    {
                        "id": uuid.uuid4().hex[:10],
                        "character_id": char_id,
                        "text": sc.narration_text,
                        "language": "Hindi" if is_hi else "English",
                        "gender": "female",
                        "provider": "auto",
                        "voice": "edge:hi-IN-SwaraNeural" if is_hi else "edge:en-IN-NeerjaNeural",
                    }
                ]

    if char_id:
        char, img_path = _resolve_character_portrait(db, char_id)
        source_image_path = img_path
        source_origin = "character_library"
        for seg in segments:
            if not seg.get("character_id"):
                seg["character_id"] = char.id
                seg["character_name"] = char.name
                seg["image_path"] = img_path

    if not segments:
        segments = [
            {
                "id": uuid.uuid4().hex[:10],
                "character_id": char_id,
                "text": "",
                "language": "Hindi",
                "gender": "female",
                "provider": "auto",
                "voice": "edge:hi-IN-SwaraNeural",
                "speed": 1.0,
                "pitch_hz": 0,
                "volume": 1.0,
            }
        ]

    clip = TalkingClip(
        project_id=payload.project_id,
        scene_id=payload.scene_id,
        character_id=char_id,
        title=title,
        source_image_path=source_image_path,
        source_image_origin=source_origin,
        dialogue_segments=_normalize_segments(segments, [], db),
        lipsync_provider=payload.lipsync_provider,
        expression_style=payload.expression_style,
        head_motion=payload.head_motion,
        aspect_ratio=payload.aspect_ratio,
        resolution_width=res_w,
        resolution_height=res_h,
        fps=fps,
    )
    db.add(clip)
    db.commit()
    db.refresh(clip)
    return serialize_talking_clip(clip)


@router.get("/{clip_id}", response_model=TalkingClipOut)
def get_talking_clip(clip_id: str, db: Session = Depends(get_db)):
    return serialize_talking_clip(_get_clip_or_404(db, clip_id))


@router.patch("/{clip_id}", response_model=TalkingClipOut)
def update_talking_clip(clip_id: str, payload: TalkingClipUpdate, db: Session = Depends(get_db)):
    clip = _get_clip_or_404(db, clip_id)
    data = payload.model_dump(exclude_unset=True)

    if "aspect_ratio" in data and data["aspect_ratio"] in ASPECT_DEFAULTS:
        ar = data["aspect_ratio"]
        clip.aspect_ratio = ar
        if "resolution_width" not in data and "resolution_height" not in data:
            clip.resolution_width, clip.resolution_height = ASPECT_DEFAULTS[ar]
        data.pop("aspect_ratio")

    if "fps" in data and data["fps"] is not None:
        clip.fps = 24 if data.pop("fps") == 24 else 30

    if "dialogue_segments" in data and data["dialogue_segments"] is not None:
        raw_segs = data.pop("dialogue_segments")
        clip.dialogue_segments = _normalize_segments(raw_segs, list(clip.dialogue_segments or []), db)

    for k, v in data.items():
        setattr(clip, k, v)

    clip.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(clip)
    return serialize_talking_clip(clip)


@router.delete("/{clip_id}")
def delete_talking_clip(clip_id: str, db: Session = Depends(get_db)):
    clip = _get_clip_or_404(db, clip_id)
    clip_dir = settings.talking_studio_dir / clip.id
    if clip_dir.exists():
        shutil.rmtree(clip_dir, ignore_errors=True)
    db.delete(clip)
    db.commit()
    return {"deleted": True, "clip_id": clip_id}


@router.post("/{clip_id}/image/upload", response_model=TalkingClipOut)
async def upload_talking_portrait(
    clip_id: str,
    file: UploadFile = File(...),
    segment_id: str | None = Query(None),
    db: Session = Depends(get_db),
):
    clip = _get_clip_or_404(db, clip_id)
    dest_dir = settings.talking_studio_dir / clip.id / "portraits"
    saved_path, _, _, _, _ = await validate_and_save_image(file, dest_dir)

    if segment_id:
        updated_segs = []
        for seg in list(clip.dialogue_segments or []):
            if seg.get("id") == segment_id:
                seg = {**seg, "image_path": str(saved_path)}
            updated_segs.append(seg)
        clip.dialogue_segments = updated_segs
    else:
        clip.source_image_path = str(saved_path)
        clip.source_image_origin = "uploaded"

    clip.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(clip)
    return serialize_talking_clip(clip)


@router.post("/{clip_id}/image/from-character/{character_id}", response_model=TalkingClipOut)
def use_character_library_portrait(
    clip_id: str,
    character_id: str,
    image_id: str | None = Query(None),
    segment_id: str | None = Query(None),
    db: Session = Depends(get_db),
):
    clip = _get_clip_or_404(db, clip_id)
    char, img_path = _resolve_character_portrait(db, character_id, image_id)

    if segment_id:
        updated_segs = []
        for seg in list(clip.dialogue_segments or []):
            if seg.get("id") == segment_id:
                seg = {
                    **seg,
                    "character_id": char.id,
                    "character_name": char.name,
                    "image_path": img_path,
                }
            updated_segs.append(seg)
        clip.dialogue_segments = updated_segs
    else:
        clip.character_id = char.id
        clip.source_image_path = img_path
        clip.source_image_origin = "character_library"

    clip.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(clip)
    return serialize_talking_clip(clip)


@router.post("/{clip_id}/segments/{segment_id}/audio/tts", response_model=TalkingClipOut)
async def generate_segment_speech(
    clip_id: str,
    segment_id: str,
    payload: TtsGenRequest,
    db: Session = Depends(get_db),
):
    clip = _get_clip_or_404(db, clip_id)
    segs = list(clip.dialogue_segments or [])
    target = next((s for s in segs if s.get("id") == segment_id), None)
    if not target:
        raise HTTPException(status_code=404, detail="Dialogue segment not found.")
    text = str(target.get("text") or "").strip()
    if not text:
        raise HTTPException(status_code=400, detail="Dialogue text is empty for this segment.")

    dest_dir = settings.talking_studio_dir / clip.id / "audio"
    out_path = dest_dir / f"seg_{segment_id}_{uuid.uuid4().hex[:6]}.mp3"

    try:
        saved_path, used_provider, dur = await synthesize_speech(
            text=text,
            language=payload.language or target.get("language") or "Hindi",
            output_path=out_path,
            provider=payload.provider or target.get("provider") or "auto",
            gender=payload.gender or target.get("gender") or "female",
            voice=payload.voice or target.get("voice"),
            speed=payload.speed or target.get("speed") or 1.0,
            pitch_hz=payload.pitch_hz if payload.pitch_hz is not None else int(target.get("pitch_hz") or 0),
            volume=payload.volume if payload.volume is not None else float(target.get("volume") or 1.0),
        )
        if not saved_path.exists() or saved_path.stat().st_size < 100:
            raise TtsError("TTS produced an empty audio file.")
    except TtsError as exc:
        code = 422 if exc.unconfigured else 502
        raise HTTPException(status_code=code, detail=str(exc)) from exc

    old_audio = target.get("audio_path")
    if old_audio and old_audio != str(saved_path):
        safe_delete_file(old_audio)

    measured = dur or get_audio_duration_sec(saved_path) or probe_media_duration(saved_path)
    clip.dialogue_segments = [
        {
            **s,
            "audio_path": str(saved_path),
            "audio_source": f"tts:{used_provider}",
            "duration_sec": measured,
            "language": payload.language or s.get("language") or "Hindi",
            "gender": payload.gender or s.get("gender") or "female",
            "provider": payload.provider or s.get("provider") or "auto",
            "voice": payload.voice or s.get("voice"),
            "speed": payload.speed or s.get("speed") or 1.0,
            "pitch_hz": payload.pitch_hz if payload.pitch_hz is not None else int(s.get("pitch_hz") or 0),
            "volume": payload.volume if payload.volume is not None else float(s.get("volume") or 1.0),
        }
        if s.get("id") == segment_id
        else s
        for s in segs
    ]
    _refresh_combined_audio(clip)
    clip.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(clip)
    return serialize_talking_clip(clip)


@router.post("/{clip_id}/segments/{segment_id}/audio/upload", response_model=TalkingClipOut)
async def upload_segment_audio(
    clip_id: str,
    segment_id: str,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    clip = _get_clip_or_404(db, clip_id)
    segs = list(clip.dialogue_segments or [])
    target = next((s for s in segs if s.get("id") == segment_id), None)
    if not target:
        raise HTTPException(status_code=404, detail="Dialogue segment not found.")

    dest_dir = settings.talking_studio_dir / clip.id / "audio"
    saved_path, _, _ = await validate_and_save_audio(file, dest_dir)
    if target.get("audio_path") and target.get("audio_path") != str(saved_path):
        safe_delete_file(target["audio_path"])

    measured = get_audio_duration_sec(saved_path) or probe_media_duration(saved_path)
    clip.dialogue_segments = [
        {
            **s,
            "audio_path": str(saved_path),
            "audio_source": "uploaded",
            "duration_sec": measured,
        }
        if s.get("id") == segment_id
        else s
        for s in segs
    ]
    _refresh_combined_audio(clip)
    clip.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(clip)
    return serialize_talking_clip(clip)


@router.post("/{clip_id}/audio/generate", response_model=TalkingClipOut)
async def generate_all_segments_speech(clip_id: str, db: Session = Depends(get_db)):
    clip = _get_clip_or_404(db, clip_id)
    segs = list(clip.dialogue_segments or [])
    if not any(str(s.get("text") or "").strip() for s in segs):
        raise HTTPException(status_code=400, detail="Enter dialogue text in at least one segment.")

    dest_dir = settings.talking_studio_dir / clip.id / "audio"
    updated: list[dict] = []
    for seg in segs:
        text = str(seg.get("text") or "").strip()
        if not text:
            updated.append(seg)
            continue
        out_path = dest_dir / f"seg_{seg['id']}_{uuid.uuid4().hex[:6]}.mp3"
        try:
            saved_path, used_provider, dur = await synthesize_speech(
                text=text,
                language=seg.get("language") or "Hindi",
                output_path=out_path,
                provider=seg.get("provider") or "auto",
                gender=seg.get("gender") or "female",
                voice=seg.get("voice"),
                speed=float(seg.get("speed") or 1.0),
                pitch_hz=int(seg.get("pitch_hz") or 0),
                volume=float(seg.get("volume") or 1.0),
            )
            if not saved_path.exists() or saved_path.stat().st_size < 100:
                raise TtsError("TTS produced an empty audio file.")
            if seg.get("audio_path") and seg.get("audio_path") != str(saved_path):
                safe_delete_file(seg["audio_path"])
            measured = dur or get_audio_duration_sec(saved_path) or probe_media_duration(saved_path)
            updated.append(
                {
                    **seg,
                    "audio_path": str(saved_path),
                    "audio_source": f"tts:{used_provider}",
                    "duration_sec": measured,
                }
            )
        except TtsError as exc:
            code = 422 if exc.unconfigured else 502
            raise HTTPException(status_code=code, detail=f"Segment '{text[:30]}...': {exc}") from exc

    clip.dialogue_segments = updated
    _refresh_combined_audio(clip)
    clip.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(clip)
    return serialize_talking_clip(clip)


@router.post("/{clip_id}/generate-video", response_model=TalkingClipOut, status_code=202)
async def start_talking_video_generation(
    clip_id: str,
    payload: TalkingGenerateVideoRequest,
    db: Session = Depends(get_db),
):
    clip = _get_clip_or_404(db, clip_id)
    if clip.status in ("queued", "generating"):
        raise HTTPException(status_code=409, detail="Talking video generation is already running.")

    segs = list(clip.dialogue_segments or [])
    playable_segs = [s for s in segs if s.get("audio_path") and Path(s["audio_path"]).exists()]
    if not playable_segs:
        raise HTTPException(
            status_code=400,
            detail="Generate or upload speech audio for at least one dialogue segment first.",
        )

    for s in playable_segs:
        img = s.get("image_path") or clip.source_image_path
        if not img or not Path(img).exists():
            raise HTTPException(
                status_code=400,
                detail="Upload a character portrait image or select one from Character Library before generating video.",
            )

    if payload.lipsync_provider:
        clip.lipsync_provider = payload.lipsync_provider
    if payload.expression_style:
        clip.expression_style = payload.expression_style
    if payload.head_motion is not None:
        clip.head_motion = payload.head_motion
    if payload.aspect_ratio and payload.aspect_ratio in ASPECT_DEFAULTS:
        clip.aspect_ratio = payload.aspect_ratio
        if not payload.resolution_width and not payload.resolution_height:
            clip.resolution_width, clip.resolution_height = ASPECT_DEFAULTS[payload.aspect_ratio]
    if payload.resolution_width:
        clip.resolution_width = payload.resolution_width
    if payload.resolution_height:
        clip.resolution_height = payload.resolution_height
    if payload.fps in (24, 30):
        clip.fps = payload.fps
    if payload.include_scene_bgm is not None:
        clip.include_scene_bgm = payload.include_scene_bgm
    if payload.bgm_volume is not None:
        clip.bgm_volume = payload.bgm_volume

    clip.status = "queued"
    clip.progress = 5
    clip.error_message = None
    clip.cancel_requested = False
    clip.logs = [f"[{_now_tag()}] Queued AI lip-sync ({clip.lipsync_provider}) for {len(playable_segs)} segment(s)"]
    db.commit()
    db.refresh(clip)

    async def _run_talking_job(cid: str) -> None:
        raw_clips: list[Path] = []
        try:
            with SessionLocal() as wdb:
                c = wdb.get(TalkingClip, cid)
                if not c:
                    return
                c.status = "generating"
                c.progress = 10
                c.logs = list(c.logs or []) + [f"[{_now_tag()}] Starting {c.lipsync_provider} lip-sync synthesis"]
                wdb.commit()

                provider = c.lipsync_provider
                expr = c.expression_style
                head_m = c.head_motion
                fps = c.fps
                width = c.resolution_width
                height = c.resolution_height
                bgm_vol = c.bgm_volume
                bgm_path = None
                if c.include_scene_bgm and c.project_id:
                    proj = wdb.get(Project, c.project_id)
                    if proj and proj.bgm_track_path and Path(proj.bgm_track_path).exists():
                        bgm_path = Path(proj.bgm_track_path)

                segs_snapshot = [
                    s
                    for s in list(c.dialogue_segments or [])
                    if s.get("audio_path") and Path(s["audio_path"]).exists()
                ]
                fallback_img = c.source_image_path

            def _log(pct: int, msg: str) -> None:
                with SessionLocal() as ldb:
                    lc = ldb.get(TalkingClip, cid)
                    if lc and not lc.cancel_requested:
                        logs = list(lc.logs or [])
                        logs.append(f"[{_now_tag()}] {msg}")
                        lc.logs = logs[-80:]
                        lc.progress = pct
                        ldb.commit()

            def _is_cancelled() -> bool:
                with SessionLocal() as cdb:
                    cc = cdb.get(TalkingClip, cid)
                    return bool(cc and cc.cancel_requested)

            for idx, seg in enumerate(segs_snapshot):
                if _is_cancelled():
                    raise LipSyncError("Talking video generation cancelled by user.")
                portrait = Path(seg.get("image_path") or fallback_img)
                speech = Path(seg["audio_path"])
                seg_vid = settings.talking_studio_dir / cid / f"raw_seg_{idx}_{uuid.uuid4().hex[:6]}.mp4"
                out_vid = await generate_lipsync_video(
                    provider=provider,
                    portrait_image_path=portrait,
                    speech_audio_path=speech,
                    output_video_path=seg_vid,
                    expression_style=expr,
                    head_motion=head_m,
                    fps=fps,
                    cancel_check=_is_cancelled,
                    progress_cb=lambda p, m: _log(min(75, int(10 + ((idx + p / 100) / len(segs_snapshot)) * 65)), m),
                )
                raw_clips.append(out_vid)

            final_mp4 = settings.talking_studio_dir / cid / f"talking_{uuid.uuid4().hex[:8]}.mp4"
            _log(82, f"Mastering talking clip(s) to {width}x{height} @ {fps}fps MP4 via FFmpeg")
            await asyncio.to_thread(
                master_talking_clips_to_mp4,
                segment_videos=raw_clips,
                output_mp4_path=final_mp4,
                width=width,
                height=height,
                fps=fps,
                bgm_path=bgm_path,
                bgm_volume=bgm_vol,
                log_cb=lambda p, m: _log(min(98, 82 + int(p * 0.16)), m),
            )

            with SessionLocal() as fdb:
                fc = fdb.get(TalkingClip, cid)
                if fc:
                    if fc.output_video_path and fc.output_video_path != str(final_mp4):
                        safe_delete_file(fc.output_video_path)
                    fc.output_video_path = str(final_mp4)
                    fc.status = "completed"
                    fc.progress = 100
                    fc.error_message = None
                    fc.logs = list(fc.logs or []) + [f"[{_now_tag()}] Completed MP4: {final_mp4.name}"]
                    fdb.commit()
        except LipSyncError as exc:
            with SessionLocal() as edb:
                ec = edb.get(TalkingClip, cid)
                if ec:
                    if ec.cancel_requested:
                        ec.status = "cancelled"
                    else:
                        ec.status = "unconfigured" if exc.unconfigured else "failed"
                    ec.error_message = str(exc)
                    ec.logs = list(ec.logs or []) + [f"[{_now_tag()}] STOPPED: {exc}"]
                    edb.commit()
        except Exception as exc:
            logger.exception(f"Talking video job crashed: {exc}")
            with SessionLocal() as edb:
                ec = edb.get(TalkingClip, cid)
                if ec:
                    ec.status = "failed"
                    ec.error_message = str(exc)
                    ec.logs = list(ec.logs or []) + [f"[{_now_tag()}] ERROR: {exc}"]
                    edb.commit()
        finally:
            for r in raw_clips:
                safe_delete_file(r)

    asyncio.create_task(_run_talking_job(clip.id))
    return serialize_talking_clip(clip)


@router.post("/{clip_id}/cancel", response_model=TalkingClipOut)
def cancel_talking_video(clip_id: str, db: Session = Depends(get_db)):
    clip = _get_clip_or_404(db, clip_id)
    if clip.status in ("queued", "generating"):
        clip.cancel_requested = True
        clip.status = "cancelled"
        clip.logs = list(clip.logs or []) + [f"[{_now_tag()}] Cancellation requested by user."]
        db.commit()
        db.refresh(clip)
    return serialize_talking_clip(clip)


@router.post("/{clip_id}/attach-to-scene/{scene_id}")
def attach_talking_video_to_scene(clip_id: str, scene_id: str, db: Session = Depends(get_db)):
    clip = _get_clip_or_404(db, clip_id)
    sc = db.get(Scene, scene_id)
    if not sc:
        raise HTTPException(status_code=404, detail="Target scene not found.")
    if not clip.output_video_path or not Path(clip.output_video_path).exists():
        raise HTTPException(
            status_code=400,
            detail="Generate the talking character MP4 video before attaching it to a scene.",
        )

    clip_dest = settings.scenes_dir / sc.project_id / sc.id / f"talking_{uuid.uuid4().hex[:8]}.mp4"
    clip_dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(clip.output_video_path, clip_dest)
    if sc.video_clip_path:
        safe_delete_file(sc.video_clip_path)
    sc.video_clip_path = str(clip_dest)
    sc.animation_mode = "ai_i2v"
    sc.video_status = "ready"
    sc.video_error = None

    if clip.source_image_path and Path(clip.source_image_path).exists() and not sc.image_path:
        img_dest = settings.scenes_dir / sc.project_id / sc.id / f"portrait_{uuid.uuid4().hex[:6]}.png"
        shutil.copyfile(clip.source_image_path, img_dest)
        sc.image_path = str(img_dest)
        sc.image_source = "uploaded"
        sc.image_status = "ready"

    if clip.combined_audio_path and Path(clip.combined_audio_path).exists():
        aud_dest = settings.audio_dir / sc.project_id / sc.id / f"talking_audio_{uuid.uuid4().hex[:6]}.mp3"
        aud_dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(clip.combined_audio_path, aud_dest)
        if sc.narration_audio_path:
            safe_delete_file(sc.narration_audio_path)
        sc.narration_audio_path = str(aud_dest)
        sc.narration_audio_source = "talking_studio"

    vid_dur = probe_media_duration(clip_dest) or clip.audio_duration_sec
    if vid_dur:
        sc.narration_duration_sec = vid_dur
        sc.estimated_duration_sec = round(vid_dur + 0.3, 1)
        sc.trim_start_sec = 0.0
        sc.trim_end_sec = None

    combined_text = " ".join(
        str(s.get("text") or "").strip() for s in (clip.dialogue_segments or []) if s.get("text")
    ).strip()
    if combined_text:
        sc.narration_text = combined_text

    clip.scene_id = sc.id
    clip.project_id = sc.project_id
    sc.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(sc)
    return serialize_scene(sc)
