from __future__ import annotations

import shutil
import uuid
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import PlainTextResponse
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.config import settings
from app.core.logging_config import logger
from app.db.session import SessionLocal, get_db
from app.models.entities import (
    BackgroundTask,
    Character,
    Project,
    ProjectCharacterLink,
    Scene,
)
from app.providers.music_provider import MUSIC_PRESETS, synthesize_ambient_bgm
from app.providers.story_provider import generate_story_outline
from app.schemas.studio import (
    ApplyOutlineRequest,
    BackgroundTaskOut,
    ExportRequest,
    ProjectCreate,
    ProjectDetailOut,
    ProjectSummaryOut,
    ProjectUpdate,
    StoryOutlineRequest,
)
from app.services.duration_service import (
    compute_total_project_duration,
    distribute_target_duration,
    resolve_format_dimensions,
)
from app.services.ffmpeg_service import render_project_to_mp4
from app.services.media_service import safe_delete_file, validate_and_save_audio
from app.services.serializers import (
    serialize_project_detail,
    serialize_project_summary,
    serialize_scene,
    serialize_task,
)
from app.services.subtitle_service import generate_srt, generate_vtt, write_subtitle_files
from app.services.task_runner import append_task_log, is_task_cancelled, launch_background_task

router = APIRouter(prefix="/projects", tags=["projects"])


def _load_project_or_404(db: Session, project_id: str) -> Project:
    stmt = (
        select(Project)
        .where(Project.id == project_id)
        .options(
            selectinload(Project.scenes),
            selectinload(Project.character_links).selectinload(ProjectCharacterLink.character).selectinload(Character.images),
        )
        .execution_options(populate_existing=True)
    )
    proj = db.scalars(stmt).first()
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found.")
    return proj


@router.get("", response_model=list[ProjectSummaryOut])
def list_projects(folder_tag: str | None = None, db: Session = Depends(get_db)):
    stmt = (
        select(Project)
        .options(
            selectinload(Project.scenes),
            selectinload(Project.character_links).selectinload(ProjectCharacterLink.character).selectinload(Character.images),
        )
        .order_by(Project.updated_at.desc())
    )
    if folder_tag:
        stmt = stmt.where(Project.folder_tag == folder_tag)
    projects = db.scalars(stmt).all()
    return [serialize_project_summary(p) for p in projects]


@router.post("", response_model=ProjectDetailOut, status_code=201)
def create_project(payload: ProjectCreate, db: Session = Depends(get_db)):
    ar, w, h = resolve_format_dimensions(
        payload.format_preset,
        payload.aspect_ratio,
        payload.resolution_width,
        payload.resolution_height,
    )
    fps = payload.fps if payload.fps in (24, 30) else 30
    project = Project(
        title=payload.title.strip(),
        story_text=payload.story_text,
        genre=payload.genre,
        custom_genre=payload.custom_genre,
        language=payload.language,
        narrative_style=payload.narrative_style,
        target_duration_sec=payload.target_duration_sec,
        format_preset=payload.format_preset,
        aspect_ratio=ar,
        resolution_width=w,
        resolution_height=h,
        fps=fps,
        folder_tag=payload.folder_tag,
    )
    db.add(project)
    db.commit()
    return serialize_project_detail(_load_project_or_404(db, project.id))


@router.get("/{project_id}", response_model=ProjectDetailOut)
def get_project(project_id: str, db: Session = Depends(get_db)):
    return serialize_project_detail(_load_project_or_404(db, project_id))


@router.patch("/{project_id}", response_model=ProjectDetailOut)
def update_project(project_id: str, payload: ProjectUpdate, db: Session = Depends(get_db)):
    proj = _load_project_or_404(db, project_id)
    data = payload.model_dump(exclude_unset=True)

    if any(k in data for k in ("format_preset", "aspect_ratio", "resolution_width", "resolution_height")):
        preset = data.get("format_preset", proj.format_preset)
        ar, w, h = resolve_format_dimensions(
            preset,
            data.get("aspect_ratio"),
            data.get("resolution_width"),
            data.get("resolution_height"),
        )
        proj.format_preset = preset
        proj.aspect_ratio = ar
        proj.resolution_width = w
        proj.resolution_height = h
        for k in ("format_preset", "aspect_ratio", "resolution_width", "resolution_height"):
            data.pop(k, None)

    if "fps" in data:
        proj.fps = 24 if data.pop("fps") == 24 else 30

    for k, v in data.items():
        setattr(proj, k, v)

    proj.updated_at = datetime.now(timezone.utc)
    db.commit()
    return serialize_project_detail(_load_project_or_404(db, project_id))


@router.post("/{project_id}/duplicate", response_model=ProjectDetailOut, status_code=201)
def duplicate_project(project_id: str, db: Session = Depends(get_db)):
    src = _load_project_or_404(db, project_id)
    copy_proj = Project(
        title=f"{src.title} (Copy)",
        story_text=src.story_text,
        proposed_outline=src.proposed_outline,
        genre=src.genre,
        custom_genre=src.custom_genre,
        language=src.language,
        narrative_style=src.narrative_style,
        target_duration_sec=src.target_duration_sec,
        format_preset=src.format_preset,
        aspect_ratio=src.aspect_ratio,
        resolution_width=src.resolution_width,
        resolution_height=src.resolution_height,
        fps=src.fps,
        bgm_volume=src.bgm_volume,
        narration_volume=src.narration_volume,
        subtitles_enabled=src.subtitles_enabled,
        burn_subtitles=src.burn_subtitles,
        tts_provider=src.tts_provider,
        tts_voice=src.tts_voice,
        tts_speed=src.tts_speed,
        folder_tag=src.folder_tag,
    )
    db.add(copy_proj)
    db.flush()

    for link in src.character_links:
        db.add(ProjectCharacterLink(project_id=copy_proj.id, character_id=link.character_id))

    for sc in src.scenes:
        new_sc = Scene(
            project_id=copy_proj.id,
            order_index=sc.order_index,
            title=sc.title,
            narration_text=sc.narration_text,
            estimated_duration_sec=sc.estimated_duration_sec,
            trim_start_sec=sc.trim_start_sec,
            trim_end_sec=sc.trim_end_sec,
            character_ids=list(sc.character_ids or []),
            background_description=sc.background_description,
            image_prompt=sc.image_prompt,
            animation_prompt=sc.animation_prompt,
            camera_movement=sc.camera_movement,
            lighting_vfx=dict(sc.lighting_vfx or {}),
            background_audio=sc.background_audio,
            transition=sc.transition,
            aspect_ratio=sc.aspect_ratio,
            animation_mode=sc.animation_mode,
        )
        db.add(new_sc)

    db.commit()
    return serialize_project_detail(_load_project_or_404(db, copy_proj.id))


@router.delete("/{project_id}")
def delete_project(project_id: str, db: Session = Depends(get_db)):
    proj = _load_project_or_404(db, project_id)
    for sc in proj.scenes:
        for p in (sc.image_path, sc.foreground_layer_path, sc.video_clip_path, sc.narration_audio_path, sc.sfx_audio_path):
            safe_delete_file(p)
    safe_delete_file(proj.latest_export_path)
    safe_delete_file(proj.latest_srt_path)
    db.delete(proj)
    db.commit()
    return {"deleted": True, "project_id": project_id}


@router.post("/{project_id}/story/outline", response_model=ProjectDetailOut)
async def generate_outline_proposal(
    project_id: str,
    payload: StoryOutlineRequest,
    db: Session = Depends(get_db),
):
    proj = _load_project_or_404(db, project_id)
    if not proj.story_text.strip() and not proj.title.strip():
        raise HTTPException(
            status_code=400,
            detail="Please enter a story title or story text before generating a structured outline.",
        )

    chars_data = [
        {
            "id": link.character.id,
            "name": link.character.name,
            "role": link.character.role,
            "description": link.character.description,
            "appearance_notes": link.character.appearance_notes,
        }
        for link in proj.character_links
        if link.character
    ]

    try:
        outline = await generate_story_outline(
            provider=payload.provider,
            title=proj.title,
            story_text=proj.story_text,
            genre=proj.custom_genre if proj.genre == "Custom" and proj.custom_genre else proj.genre,
            language=proj.language,
            narrative_style=proj.narrative_style,
            target_duration_sec=proj.target_duration_sec,
            aspect_ratio=proj.aspect_ratio,
            characters=chars_data,
            desired_scene_count=payload.scene_count,
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Story outline generation failed: {exc}") from exc

    # Store as proposed_outline WITHOUT altering proj.story_text!
    proj.proposed_outline = {
        "provider_used": outline.provider_used,
        "is_llm_generated": outline.is_llm_generated,
        "title": outline.title,
        "summary": outline.summary,
        "narrative_arc": outline.narrative_arc,
        "original_story_preserved": outline.original_story_preserved,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "scenes": [
            {
                "scene_number": s.scene_number,
                "title": s.title,
                "narration_text": s.narration_text,
                "estimated_duration_sec": s.estimated_duration_sec,
                "character_ids": s.character_ids,
                "background_description": s.background_description,
                "image_prompt": s.image_prompt,
                "animation_prompt": s.animation_prompt,
                "camera_movement": s.camera_movement,
                "lighting_vfx": s.lighting_vfx,
                "background_audio": s.background_audio,
                "transition": s.transition,
                "aspect_ratio": s.aspect_ratio,
            }
            for s in outline.scenes
        ],
    }
    proj.updated_at = datetime.now(timezone.utc)
    db.commit()
    return serialize_project_detail(_load_project_or_404(db, project_id))


@router.post("/{project_id}/story/apply-outline", response_model=ProjectDetailOut)
def apply_proposed_outline(
    project_id: str,
    payload: ApplyOutlineRequest,
    db: Session = Depends(get_db),
):
    proj = _load_project_or_404(db, project_id)
    if not proj.proposed_outline or not proj.proposed_outline.get("scenes"):
        raise HTTPException(status_code=400, detail="No proposed outline to apply.")

    proposed_scenes = proj.proposed_outline["scenes"]
    if payload.selected_scene_indices is not None:
        idx_set = set(payload.selected_scene_indices)
        proposed_scenes = [s for i, s in enumerate(proposed_scenes) if i in idx_set]

    if payload.replace_existing_scenes:
        for existing in list(proj.scenes):
            db.delete(existing)
        db.flush()
        start_order = 0
        raw_weights = [float(s.get("estimated_duration_sec") or 6.0) for s in proposed_scenes]
        fitted_durations = distribute_target_duration(raw_weights, proj.target_duration_sec)
    else:
        start_order = len(proj.scenes)
        fitted_durations = [float(s.get("estimated_duration_sec") or 6.0) for s in proposed_scenes]

    for offset, (s, dur) in enumerate(zip(proposed_scenes, fitted_durations)):
        scene = Scene(
            project_id=proj.id,
            order_index=start_order + offset,
            title=str(s.get("title") or f"Scene {start_order + offset + 1}"),
            narration_text=str(s.get("narration_text") or ""),
            estimated_duration_sec=dur,
            character_ids=list(s.get("character_ids") or []),
            background_description=str(s.get("background_description") or ""),
            image_prompt=str(s.get("image_prompt") or ""),
            animation_prompt=str(s.get("animation_prompt") or ""),
            camera_movement=str(s.get("camera_movement") or "zoom_in"),
            lighting_vfx=dict(s.get("lighting_vfx") or {}),
            background_audio=str(s.get("background_audio") or "ambient_cinematic"),
            transition=str(s.get("transition") or "crossfade"),
            aspect_ratio=str(s.get("aspect_ratio") or proj.aspect_ratio),
        )
        db.add(scene)

    proj.updated_at = datetime.now(timezone.utc)
    db.commit()
    return serialize_project_detail(_load_project_or_404(db, project_id))


@router.post("/{project_id}/scenes/sync-durations", response_model=ProjectDetailOut)
def sync_scene_durations_to_target(project_id: str, db: Session = Depends(get_db)):
    proj = _load_project_or_404(db, project_id)
    if not proj.scenes:
        raise HTTPException(status_code=400, detail="Project has no scenes to synchronize.")
    raw_weights = [max(1.0, float(sc.estimated_duration_sec)) for sc in proj.scenes]
    fitted = distribute_target_duration(raw_weights, proj.target_duration_sec)
    for sc, dur in zip(proj.scenes, fitted):
        sc.estimated_duration_sec = dur
        sc.trim_start_sec = 0.0
        sc.trim_end_sec = None
        sc.updated_at = datetime.now(timezone.utc)
    proj.updated_at = datetime.now(timezone.utc)
    db.commit()
    return serialize_project_detail(_load_project_or_404(db, project_id))


@router.post("/{project_id}/bgm/upload", response_model=ProjectDetailOut)
async def upload_project_bgm(
    project_id: str,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    proj = _load_project_or_404(db, project_id)
    dest_dir = settings.audio_dir / project_id
    saved_path, _, _ = await validate_and_save_audio(file, dest_dir)
    if proj.bgm_track_path and proj.bgm_track_path != str(saved_path):
        safe_delete_file(proj.bgm_track_path)
    proj.bgm_track_path = str(saved_path)
    proj.bgm_label = file.filename or "Uploaded Music"
    db.commit()
    return serialize_project_detail(_load_project_or_404(db, project_id))


@router.post("/{project_id}/bgm/preset", response_model=ProjectDetailOut)
def generate_preset_bgm(
    project_id: str,
    preset_id: str = Form("ambient_cinematic"),
    db: Session = Depends(get_db),
):
    proj = _load_project_or_404(db, project_id)
    if preset_id not in MUSIC_PRESETS:
        raise HTTPException(status_code=400, detail=f"Unknown music preset '{preset_id}'.")
    dur = max(15.0, compute_total_project_duration(proj.scenes) or float(proj.target_duration_sec))
    out_path = settings.audio_dir / project_id / f"bgm_{preset_id}_{uuid.uuid4().hex[:6]}.wav"
    synthesize_ambient_bgm(preset_id, dur, out_path)
    if proj.bgm_track_path:
        safe_delete_file(proj.bgm_track_path)
    proj.bgm_track_path = str(out_path)
    proj.bgm_label = MUSIC_PRESETS[preset_id]["label"]
    db.commit()
    return serialize_project_detail(_load_project_or_404(db, project_id))


@router.get("/{project_id}/subtitles.srt")
def download_project_srt(project_id: str, db: Session = Depends(get_db)):
    proj = _load_project_or_404(db, project_id)
    scenes_data = [serialize_scene(sc).model_dump() for sc in proj.scenes]
    content = generate_srt(scenes_data)
    return PlainTextResponse(
        content=content,
        media_type="application/x-subrip; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{proj.id}_subtitles.srt"'},
    )


@router.get("/{project_id}/subtitles.vtt")
def download_project_vtt(project_id: str, db: Session = Depends(get_db)):
    proj = _load_project_or_404(db, project_id)
    scenes_data = [serialize_scene(sc).model_dump() for sc in proj.scenes]
    content = generate_vtt(scenes_data)
    return PlainTextResponse(
        content=content,
        media_type="text/vtt; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{proj.id}_subtitles.vtt"'},
    )


@router.get("/{project_id}/tasks", response_model=list[BackgroundTaskOut])
def list_project_tasks(project_id: str, db: Session = Depends(get_db)):
    _load_project_or_404(db, project_id)
    stmt = (
        select(BackgroundTask)
        .where(BackgroundTask.project_id == project_id)
        .order_by(BackgroundTask.created_at.desc())
        .limit(40)
    )
    tasks = db.scalars(stmt).all()
    return [serialize_task(t) for t in tasks]


@router.post("/{project_id}/tasks/{task_id}/cancel", response_model=BackgroundTaskOut)
def cancel_task(project_id: str, task_id: str, db: Session = Depends(get_db)):
    task = db.get(BackgroundTask, task_id)
    if not task or task.project_id != project_id:
        raise HTTPException(status_code=404, detail="Task not found.")
    if task.status in ("completed", "failed", "cancelled"):
        return serialize_task(task)
    task.cancel_requested = True
    task.status = "cancelled"
    task.completed_at = datetime.now(timezone.utc)
    logs = list(task.logs or [])
    logs.append("Cancellation requested by user.")
    task.logs = logs
    if task.task_type == "render_export":
        proj = db.get(Project, project_id)
        if proj and proj.render_status in ("queued", "rendering"):
            proj.render_status = "cancelled"
    db.commit()
    return serialize_task(task)


@router.post("/{project_id}/export", response_model=BackgroundTaskOut, status_code=202)
async def start_video_export(
    project_id: str,
    payload: ExportRequest,
    db: Session = Depends(get_db),
):
    proj = _load_project_or_404(db, project_id)
    if not proj.scenes:
        raise HTTPException(status_code=400, detail="Add at least one scene before exporting video.")

    # Prevent duplicate concurrent render jobs on the same project
    active_stmt = select(BackgroundTask).where(
        BackgroundTask.project_id == project_id,
        BackgroundTask.task_type == "render_export",
        BackgroundTask.status.in_(["queued", "running"]),
    )
    existing_active = db.scalars(active_stmt).first()
    if existing_active:
        raise HTTPException(
            status_code=409,
            detail=f"A render job ({existing_active.id}) is already running for this project.",
        )

    preset = payload.format_preset or proj.format_preset
    ar, w, h = resolve_format_dimensions(
        preset,
        None,
        payload.resolution_width or proj.resolution_width,
        payload.resolution_height or proj.resolution_height,
    )
    fps = payload.fps if payload.fps in (24, 30) else proj.fps
    subtitles_enabled = payload.subtitles_enabled if payload.subtitles_enabled is not None else proj.subtitles_enabled
    burn_subtitles = payload.burn_subtitles if payload.burn_subtitles is not None else proj.burn_subtitles
    bgm_volume = payload.bgm_volume if payload.bgm_volume is not None else proj.bgm_volume
    narration_volume = payload.narration_volume if payload.narration_volume is not None else proj.narration_volume

    proj.format_preset = preset
    proj.aspect_ratio = ar
    proj.resolution_width = w
    proj.resolution_height = h
    proj.fps = fps
    proj.subtitles_enabled = subtitles_enabled
    proj.burn_subtitles = burn_subtitles
    proj.bgm_volume = bgm_volume
    proj.narration_volume = narration_volume
    proj.render_status = "queued"

    task = BackgroundTask(
        project_id=proj.id,
        task_type="render_export",
        provider="ffmpeg",
        status="queued",
        progress=0,
        logs=[f"Queued MP4 render ({w}x{h} @ {fps}fps)"],
        metadata_json={"width": w, "height": h, "fps": fps, "burn_subtitles": burn_subtitles},
    )
    db.add(task)
    db.commit()
    db.refresh(task)

    async def _run_export(tid: str) -> None:
        import asyncio

        with SessionLocal() as wdb:
            t = wdb.get(BackgroundTask, tid)
            p = _load_project_or_404(wdb, project_id)
            if not t:
                return
            t.status = "running"
            p.render_status = "rendering"
            append_task_log(wdb, t, 3, "Preparing subtitle files and render manifest")

            export_dir = settings.exports_dir / p.id
            export_dir.mkdir(parents=True, exist_ok=True)
            stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
            out_mp4 = export_dir / f"kathastudio_{p.id[:8]}_{stamp}.mp4"
            srt_path = export_dir / f"kathastudio_{p.id[:8]}_{stamp}.srt"
            vtt_path = export_dir / f"kathastudio_{p.id[:8]}_{stamp}.vtt"

            scene_dicts = []
            for sc in p.scenes:
                sd = serialize_scene(sc).model_dump()
                sd["image_path"] = sc.image_path
                sd["video_clip_path"] = sc.video_clip_path
                sd["narration_audio_path"] = sc.narration_audio_path
                sd["sfx_audio_path"] = sc.sfx_audio_path
                scene_dicts.append(sd)

            if subtitles_enabled:
                write_subtitle_files(scene_dicts, srt_path, vtt_path)
            else:
                srt_path = None

            proj_dict = {"id": p.id, "title": p.title}
            bgm_path = Path(p.bgm_track_path) if p.bgm_track_path else None

        def _log_bridge(pct: int, msg: str) -> None:
            with SessionLocal() as ldb:
                lt = ldb.get(BackgroundTask, tid)
                if lt and lt.status != "cancelled":
                    append_task_log(ldb, lt, pct, msg)

        try:
            await asyncio.to_thread(
                render_project_to_mp4,
                project=proj_dict,
                scenes=scene_dicts,
                output_mp4_path=out_mp4,
                srt_path=srt_path,
                width=w,
                height=h,
                fps=fps,
                burn_subtitles=bool(subtitles_enabled and burn_subtitles),
                bgm_path=bgm_path,
                bgm_volume=bgm_volume,
                narration_volume=narration_volume,
                log_cb=_log_bridge,
                cancel_check=lambda: is_task_cancelled(tid),
            )
            with SessionLocal() as fdb:
                ft = fdb.get(BackgroundTask, tid)
                fp = fdb.get(Project, project_id)
                if ft and fp:
                    if ft.cancel_requested or ft.status == "cancelled":
                        fp.render_status = "cancelled"
                        safe_delete_file(out_mp4)
                    else:
                        ft.status = "completed"
                        ft.progress = 100
                        ft.output_path = str(out_mp4)
                        ft.completed_at = datetime.now(timezone.utc)
                        fp.render_status = "completed"
                        fp.latest_export_path = str(out_mp4)
                        if srt_path and srt_path.exists():
                            fp.latest_srt_path = str(srt_path)
                    fdb.commit()
        except Exception as exc:
            logger.error(f"Export failed for project {project_id}: {exc}")
            with SessionLocal() as edb:
                et = edb.get(BackgroundTask, tid)
                ep = edb.get(Project, project_id)
                if et and ep:
                    if et.cancel_requested:
                        et.status = "cancelled"
                        ep.render_status = "cancelled"
                    else:
                        et.status = "failed"
                        et.error_message = str(exc)
                        ep.render_status = "failed"
                    et.completed_at = datetime.now(timezone.utc)
                    append_task_log(edb, et, et.progress, f"FAILED: {exc}")
                    edb.commit()

    launch_background_task(task.id, _run_export)
    return serialize_task(task)
