from __future__ import annotations

import uuid
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.config import settings
from app.db.session import SessionLocal, get_db
from app.models.entities import (
    BackgroundTask,
    Character,
    Project,
    ProjectCharacterLink,
    Scene,
)
from app.providers.i2v_provider import I2VGenerationError, generate_ai_video_clip
from app.providers.image_provider import ImageGenerationError, generate_scene_image
from app.providers.story_provider import _build_scene_prompts
from app.providers.tts_provider import TtsError, synthesize_speech
from app.schemas.studio import (
    BackgroundTaskOut,
    I2VGenRequest,
    ImageGenRequest,
    SceneCreate,
    SceneOut,
    SceneRegenerateRequest,
    SceneReorderRequest,
    SceneUpdate,
    TtsGenRequest,
)
from app.services.duration_service import estimate_narration_duration_sec
from app.services.ffmpeg_service import probe_media_duration
from app.services.media_service import (
    build_character_reference_collage,
    create_parallax_foreground_layer,
    get_audio_duration_sec,
    safe_delete_file,
    validate_and_save_audio,
    validate_and_save_image,
)
from app.services.serializers import serialize_scene, serialize_task
from app.services.task_runner import append_task_log, is_task_cancelled, launch_background_task

router = APIRouter(prefix="/projects/{project_id}/scenes", tags=["scenes"])


def _get_scene_or_404(db: Session, project_id: str, scene_id: str) -> Scene:
    sc = db.get(Scene, scene_id)
    if not sc or sc.project_id != project_id:
        raise HTTPException(status_code=404, detail="Scene not found.")
    return sc


@router.post("", response_model=SceneOut, status_code=201)
def add_scene(project_id: str, payload: SceneCreate, db: Session = Depends(get_db)):
    proj = db.get(Project, project_id)
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found.")

    max_order = len(db.scalars(select(Scene).where(Scene.project_id == project_id)).all())
    scene = Scene(
        project_id=project_id,
        order_index=max_order,
        title=payload.title.strip(),
        narration_text=payload.narration_text,
        estimated_duration_sec=payload.estimated_duration_sec,
        character_ids=payload.character_ids,
        background_description=payload.background_description,
        image_prompt=payload.image_prompt,
        animation_prompt=payload.animation_prompt,
        camera_movement=payload.camera_movement,
        lighting_vfx=payload.lighting_vfx.model_dump(),
        background_audio=payload.background_audio,
        transition=payload.transition,
        aspect_ratio=payload.aspect_ratio or proj.aspect_ratio,
        animation_mode=payload.animation_mode,
    )
    db.add(scene)
    proj.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(scene)
    return serialize_scene(scene)


@router.patch("/{scene_id}", response_model=SceneOut)
def update_scene(project_id: str, scene_id: str, payload: SceneUpdate, db: Session = Depends(get_db)):
    sc = _get_scene_or_404(db, project_id, scene_id)
    data = payload.model_dump(exclude_unset=True)
    if "lighting_vfx" in data and data["lighting_vfx"] is not None:
        sc.lighting_vfx = data.pop("lighting_vfx")
    for k, v in data.items():
        setattr(sc, k, v)
    sc.updated_at = datetime.now(timezone.utc)
    proj = db.get(Project, project_id)
    if proj:
        proj.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(sc)
    return serialize_scene(sc)


@router.delete("/{scene_id}")
def delete_scene(project_id: str, scene_id: str, db: Session = Depends(get_db)):
    sc = _get_scene_or_404(db, project_id, scene_id)
    for p in (sc.image_path, sc.foreground_layer_path, sc.video_clip_path, sc.narration_audio_path, sc.sfx_audio_path):
        safe_delete_file(p)
    db.delete(sc)
    db.flush()

    remaining = db.scalars(
        select(Scene).where(Scene.project_id == project_id).order_by(Scene.order_index)
    ).all()
    for idx, item in enumerate(remaining):
        item.order_index = idx
    db.commit()
    return {"deleted": True, "scene_id": scene_id}


@router.post("/reorder", response_model=list[SceneOut])
def reorder_scenes(project_id: str, payload: SceneReorderRequest, db: Session = Depends(get_db)):
    scenes = db.scalars(
        select(Scene).where(Scene.project_id == project_id).order_by(Scene.order_index)
    ).all()
    by_id = {s.id: s for s in scenes}
    for idx, sid in enumerate(payload.scene_ids):
        if sid in by_id:
            by_id[sid].order_index = idx
    # Any unlisted scenes remain at the end in existing relative order
    next_idx = len(payload.scene_ids)
    seen = set(payload.scene_ids)
    for s in scenes:
        if s.id not in seen:
            s.order_index = next_idx
            next_idx += 1
    db.commit()
    reordered = db.scalars(
        select(Scene).where(Scene.project_id == project_id).order_by(Scene.order_index)
    ).all()
    return [serialize_scene(s) for s in reordered]


@router.post("/{scene_id}/regenerate", response_model=SceneOut)
def regenerate_scene_prompts(
    project_id: str,
    scene_id: str,
    payload: SceneRegenerateRequest,
    db: Session = Depends(get_db),
):
    proj = db.get(Project, project_id)
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found.")
    sc = _get_scene_or_404(db, project_id, scene_id)

    char_ids = list(sc.character_ids or [])
    chars = []
    if char_ids:
        char_rows = db.scalars(select(Character).where(Character.id.in_(char_ids))).all()
        chars = [
            {
                "id": c.id,
                "name": c.name,
                "role": c.role,
                "description": c.description,
                "appearance_notes": c.appearance_notes,
            }
            for c in char_rows
        ]

    _, bg_desc, img_prompt, anim_prompt = _build_scene_prompts(
        sc.narration_text or sc.title,
        proj.custom_genre if proj.genre == "Custom" and proj.custom_genre else proj.genre,
        proj.narrative_style,
        sc.aspect_ratio or proj.aspect_ratio,
        chars,
        sc.order_index,
    )
    if payload.focus_instruction.strip():
        img_prompt = f"{img_prompt} Focus: {payload.focus_instruction.strip()}."
        anim_prompt = f"{anim_prompt} Focus: {payload.focus_instruction.strip()}."

    sc.background_description = bg_desc
    sc.image_prompt = img_prompt
    sc.animation_prompt = anim_prompt
    sc.estimated_duration_sec = estimate_narration_duration_sec(sc.narration_text, proj.tts_speed)
    sc.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(sc)
    return serialize_scene(sc)


@router.post("/{scene_id}/image/upload", response_model=SceneOut)
async def upload_scene_image(
    project_id: str,
    scene_id: str,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    sc = _get_scene_or_404(db, project_id, scene_id)
    dest_dir = settings.scenes_dir / project_id / scene_id
    saved_path, _, _, _, _ = await validate_and_save_image(file, dest_dir)
    if sc.image_path and sc.image_path != str(saved_path):
        safe_delete_file(sc.image_path)
    if sc.foreground_layer_path:
        safe_delete_file(sc.foreground_layer_path)

    fg_out = dest_dir / f"fg_{uuid.uuid4().hex[:8]}.png"
    fg_layer = create_parallax_foreground_layer(saved_path, fg_out)

    sc.image_path = str(saved_path)
    sc.foreground_layer_path = str(fg_layer) if fg_layer else None
    sc.image_source = "uploaded"
    sc.image_status = "ready"
    sc.image_error = None
    sc.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(sc)
    return serialize_scene(sc)


def _queue_scene_image_task(
    db: Session,
    proj: Project,
    sc: Scene,
    payload: ImageGenRequest,
) -> BackgroundTask:
    dup = db.scalars(
        select(BackgroundTask).where(
            BackgroundTask.scene_id == sc.id,
            BackgroundTask.task_type == "image_gen",
            BackgroundTask.status.in_(["queued", "running"]),
        )
    ).first()
    if dup:
        raise HTTPException(status_code=409, detail="Image generation already running for this scene.")

    # Gather character reference images & appearance consistency prompt
    char_ids = list(sc.character_ids or [])
    ref_images: list[Path] = []
    consistency_notes: list[str] = []
    if char_ids:
        char_rows = db.scalars(
            select(Character)
            .where(Character.id.in_(char_ids))
            .options(selectinload(Character.images))
        ).all()
        for c in char_rows:
            trait = c.appearance_notes or c.description or c.role
            if trait:
                consistency_notes.append(f"{c.name} (same face, hairstyle, clothing, proportions: {trait})")
            ordered_imgs = sorted(c.images, key=lambda im: (not im.is_primary, im.created_at))
            for im in ordered_imgs[:2]:
                p = Path(im.file_path)
                if p.exists():
                    ref_images.append(p)

    ar = sc.aspect_ratio or proj.aspect_ratio
    default_w, default_h = (576, 1024) if ar == "9:16" else (1024, 576) if ar == "16:9" else (768, 768)
    width = payload.width or default_w
    height = payload.height or default_h

    prompt_text = sc.image_prompt or sc.background_description or sc.title
    if consistency_notes:
        prompt_text = f"{prompt_text} | Character consistency: {'; '.join(consistency_notes)}"

    provider_name = payload.provider or settings.image_provider
    task = BackgroundTask(
        project_id=proj.id,
        scene_id=sc.id,
        task_type="image_gen",
        provider=provider_name,
        status="queued",
        progress=0,
        logs=[f"Queued image generation ({provider_name}) at {width}x{height}"],
    )
    sc.image_status = "queued"
    sc.image_error = None
    db.add(task)
    db.commit()
    db.refresh(task)

    scene_id = sc.id
    project_id = proj.id

    async def _run_img(tid: str) -> None:
        dest_dir = settings.scenes_dir / project_id / scene_id
        out_path = dest_dir / f"gen_{uuid.uuid4().hex[:10]}.png"
        ref_sheet: Path | None = None
        if ref_images:
            ref_sheet = build_character_reference_collage(
                ref_images, settings.temp_dir / f"ref_{tid[:8]}.png"
            )

        with SessionLocal() as wdb:
            wt = wdb.get(BackgroundTask, tid)
            ws = wdb.get(Scene, scene_id)
            if wt and ws:
                wt.status = "running"
                ws.image_status = "generating"
                append_task_log(wdb, wt, 10, f"Starting {provider_name} with {len(ref_images)} character reference(s)")

        def _prog(pct: int, msg: str) -> None:
            with SessionLocal() as pdb:
                pt = pdb.get(BackgroundTask, tid)
                if pt:
                    append_task_log(pdb, pt, pct, msg)

        try:
            saved = await generate_scene_image(
                provider=provider_name,
                prompt=prompt_text,
                negative_prompt="blurry, deformed hands, extra limbs, inconsistent face, changed outfit, watermark, low quality",
                width=width,
                height=height,
                output_path=out_path,
                character_reference_path=ref_sheet,
                seed=payload.seed,
                steps=payload.steps,
                cfg_scale=payload.cfg_scale,
                progress_cb=_prog,
            )
            if not saved.exists() or saved.stat().st_size == 0:
                raise ImageGenerationError("Image provider finished without saving a valid image file.")

            fg_layer = create_parallax_foreground_layer(saved, dest_dir / f"fg_{uuid.uuid4().hex[:8]}.png")
            with SessionLocal() as fdb:
                ft = fdb.get(BackgroundTask, tid)
                fs = fdb.get(Scene, scene_id)
                if ft and fs:
                    if fs.image_path and fs.image_path != str(saved):
                        safe_delete_file(fs.image_path)
                    if fs.foreground_layer_path:
                        safe_delete_file(fs.foreground_layer_path)
                    fs.image_path = str(saved)
                    fs.foreground_layer_path = str(fg_layer) if fg_layer else None
                    fs.image_source = "generated"
                    fs.image_status = "ready"
                    fs.image_error = None
                    ft.status = "completed"
                    ft.progress = 100
                    ft.output_path = str(saved)
                    ft.completed_at = datetime.now(timezone.utc)
                    fdb.commit()
        except ImageGenerationError as exc:
            with SessionLocal() as edb:
                et = edb.get(BackgroundTask, tid)
                es = edb.get(Scene, scene_id)
                if et and es:
                    es.image_status = "unconfigured" if exc.unconfigured else "failed"
                    es.image_error = str(exc)
                    et.status = "failed"
                    et.error_message = str(exc)
                    et.completed_at = datetime.now(timezone.utc)
                    append_task_log(edb, et, et.progress, f"FAILED: {exc}")
                    edb.commit()
        except Exception as exc:
            with SessionLocal() as edb:
                et = edb.get(BackgroundTask, tid)
                es = edb.get(Scene, scene_id)
                if et and es:
                    es.image_status = "failed"
                    es.image_error = str(exc)
                    et.status = "failed"
                    et.error_message = str(exc)
                    et.completed_at = datetime.now(timezone.utc)
                    append_task_log(edb, et, et.progress, f"FAILED: {exc}")
                    edb.commit()
        finally:
            safe_delete_file(ref_sheet)

    launch_background_task(task.id, _run_img)
    return task


@router.post("/generate-images", response_model=list[BackgroundTaskOut], status_code=202)
async def batch_generate_scene_images(
    project_id: str,
    payload: ImageGenRequest,
    overwrite: bool = False,
    db: Session = Depends(get_db),
):
    proj = db.get(Project, project_id)
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found.")
    scenes = db.scalars(
        select(Scene).where(Scene.project_id == project_id).order_by(Scene.order_index)
    ).all()
    if not scenes:
        raise HTTPException(status_code=400, detail="Project has no scenes.")

    queued_tasks: list[BackgroundTask] = []
    for sc in scenes:
        if sc.image_path and Path(sc.image_path).exists() and not overwrite:
            continue
        try:
            t = _queue_scene_image_task(db, proj, sc, payload)
            queued_tasks.append(t)
        except HTTPException:
            # Skip scenes that already have an active job
            continue
    return [serialize_task(t) for t in queued_tasks]


@router.post("/{scene_id}/image/generate", response_model=BackgroundTaskOut, status_code=202)
async def start_scene_image_generation(
    project_id: str,
    scene_id: str,
    payload: ImageGenRequest,
    db: Session = Depends(get_db),
):
    proj = db.get(Project, project_id)
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found.")
    sc = _get_scene_or_404(db, project_id, scene_id)
    task = _queue_scene_image_task(db, proj, sc, payload)
    return serialize_task(task)


@router.post("/{scene_id}/video/generate", response_model=BackgroundTaskOut, status_code=202)
async def start_scene_i2v_generation(
    project_id: str,
    scene_id: str,
    payload: I2VGenRequest,
    db: Session = Depends(get_db),
):
    sc = _get_scene_or_404(db, project_id, scene_id)
    if not sc.image_path or not Path(sc.image_path).exists():
        raise HTTPException(
            status_code=400,
            detail="Upload or generate a scene image before running AI Image-to-Video.",
        )

    dup = db.scalars(
        select(BackgroundTask).where(
            BackgroundTask.scene_id == scene_id,
            BackgroundTask.task_type == "i2v_gen",
            BackgroundTask.status.in_(["queued", "running"]),
        )
    ).first()
    if dup:
        raise HTTPException(status_code=409, detail="AI video generation already running for this scene.")

    provider_name = payload.provider or settings.i2v_provider
    task = BackgroundTask(
        project_id=project_id,
        scene_id=scene_id,
        task_type="i2v_gen",
        provider=provider_name,
        status="queued",
        progress=0,
        logs=[f"Queued AI Image-to-Video ({provider_name})"],
    )
    sc.video_status = "queued"
    sc.video_error = None
    sc.animation_mode = "ai_i2v"
    db.add(task)
    db.commit()
    db.refresh(task)

    async def _run_i2v(tid: str) -> None:
        dest_dir = settings.scenes_dir / project_id / scene_id
        out_path = dest_dir / f"i2v_{uuid.uuid4().hex[:10]}.webp"
        with SessionLocal() as wdb:
            wt = wdb.get(BackgroundTask, tid)
            ws = wdb.get(Scene, scene_id)
            if wt and ws:
                wt.status = "running"
                ws.video_status = "generating"
                append_task_log(wdb, wt, 5, f"Submitting scene frame to {provider_name}")

        def _prog(pct: int, msg: str) -> None:
            with SessionLocal() as pdb:
                pt = pdb.get(BackgroundTask, tid)
                if pt:
                    append_task_log(pdb, pt, pct, msg)

        try:
            saved = await generate_ai_video_clip(
                provider=provider_name,
                scene_image_path=Path(sc.image_path),
                animation_prompt=sc.animation_prompt or sc.title,
                output_path=out_path,
                motion_bucket_id=payload.motion_bucket_id,
                frames=payload.frames,
                cancel_check=lambda: is_task_cancelled(tid),
                progress_cb=_prog,
            )
            with SessionLocal() as fdb:
                ft = fdb.get(BackgroundTask, tid)
                fs = fdb.get(Scene, scene_id)
                if ft and fs:
                    if fs.video_clip_path and fs.video_clip_path != str(saved):
                        safe_delete_file(fs.video_clip_path)
                    fs.video_clip_path = str(saved)
                    fs.video_status = "ready"
                    fs.video_error = None
                    ft.status = "completed"
                    ft.progress = 100
                    ft.output_path = str(saved)
                    ft.completed_at = datetime.now(timezone.utc)
                    fdb.commit()
        except I2VGenerationError as exc:
            with SessionLocal() as edb:
                et = edb.get(BackgroundTask, tid)
                es = edb.get(Scene, scene_id)
                if et and es:
                    if et.cancel_requested:
                        es.video_status = "cancelled"
                        et.status = "cancelled"
                    else:
                        es.video_status = "unconfigured" if exc.unconfigured else "failed"
                        et.status = "failed"
                    es.video_error = str(exc)
                    et.error_message = str(exc)
                    et.completed_at = datetime.now(timezone.utc)
                    append_task_log(edb, et, et.progress, f"STOPPED: {exc}")
                    edb.commit()

    launch_background_task(task.id, _run_i2v)
    return serialize_task(task)


def _apply_narration_audio(
    sc: Scene,
    saved_path: Path,
    source_label: str,
    measured: float | None,
) -> None:
    if sc.narration_audio_path and sc.narration_audio_path != str(saved_path):
        safe_delete_file(sc.narration_audio_path)
    sc.narration_audio_path = str(saved_path)
    sc.narration_audio_source = source_label
    sc.narration_duration_sec = measured
    if measured:
        min_needed = round(measured + 0.5, 1)
        if min_needed > sc.estimated_duration_sec:
            sc.estimated_duration_sec = min_needed
        if sc.trim_end_sec is not None and (sc.trim_end_sec - sc.trim_start_sec) < measured:
            sc.trim_end_sec = round(sc.trim_start_sec + min_needed, 1)
    sc.updated_at = datetime.now(timezone.utc)


@router.post("/generate-narration", response_model=list[SceneOut])
async def generate_all_scenes_tts(
    project_id: str,
    payload: TtsGenRequest,
    overwrite: bool = False,
    db: Session = Depends(get_db),
):
    proj = db.get(Project, project_id)
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found.")
    scenes = db.scalars(
        select(Scene).where(Scene.project_id == project_id).order_by(Scene.order_index)
    ).all()
    if not scenes:
        raise HTTPException(status_code=400, detail="Project has no scenes.")

    for sc in scenes:
        if not sc.narration_text.strip():
            continue
        if sc.narration_audio_path and Path(sc.narration_audio_path).exists() and not overwrite:
            continue
        dest_dir = settings.audio_dir / project_id / sc.id
        out_path = dest_dir / f"tts_{uuid.uuid4().hex[:10]}.mp3"
        try:
            saved_path, used_provider, dur = await synthesize_speech(
                text=sc.narration_text,
                language=payload.language or proj.language,
                output_path=out_path,
                provider=payload.provider or proj.tts_provider,
                gender=payload.gender,
                voice=payload.voice or proj.tts_voice,
                speed=payload.speed or proj.tts_speed,
                pitch_hz=payload.pitch_hz,
                volume=payload.volume,
            )
            if not saved_path.exists() or saved_path.stat().st_size < 100:
                raise TtsError("TTS produced an empty audio file.")
            measured = dur or get_audio_duration_sec(saved_path) or probe_media_duration(saved_path)
            _apply_narration_audio(sc, saved_path, f"tts:{used_provider}", measured)
        except TtsError as exc:
            # Preserve any already-generated scenes and report failure clearly
            db.commit()
            status_code = 422 if exc.unconfigured else 502
            raise HTTPException(
                status_code=status_code,
                detail=f"Scene {sc.order_index + 1} ('{sc.title}'): {exc}",
            ) from exc

    proj.updated_at = datetime.now(timezone.utc)
    db.commit()
    return [serialize_scene(s) for s in scenes]


@router.post("/{scene_id}/audio/tts", response_model=SceneOut)
async def generate_scene_tts(
    project_id: str,
    scene_id: str,
    payload: TtsGenRequest,
    db: Session = Depends(get_db),
):
    proj = db.get(Project, project_id)
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found.")
    sc = _get_scene_or_404(db, project_id, scene_id)
    if not sc.narration_text.strip():
        raise HTTPException(status_code=400, detail="Scene narration text is empty.")

    dest_dir = settings.audio_dir / project_id / scene_id
    out_path = dest_dir / f"tts_{uuid.uuid4().hex[:10]}.mp3"

    try:
        saved_path, used_provider, dur = await synthesize_speech(
            text=sc.narration_text,
            language=payload.language or proj.language,
            output_path=out_path,
            provider=payload.provider or proj.tts_provider,
            gender=payload.gender,
            voice=payload.voice or proj.tts_voice,
            speed=payload.speed or proj.tts_speed,
            pitch_hz=payload.pitch_hz,
            volume=payload.volume,
        )
        if not saved_path.exists() or saved_path.stat().st_size < 100:
            raise TtsError("TTS did not produce a valid audio file.")
    except TtsError as exc:
        # Existing scene narration audio is preserved untouched
        status_code = 422 if exc.unconfigured else 502
        raise HTTPException(status_code=status_code, detail=str(exc)) from exc

    measured = dur or get_audio_duration_sec(saved_path) or probe_media_duration(saved_path)
    _apply_narration_audio(sc, saved_path, f"tts:{used_provider}", measured)
    proj.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(sc)
    return serialize_scene(sc)


@router.post("/{scene_id}/audio/upload", response_model=SceneOut)
async def upload_scene_narration(
    project_id: str,
    scene_id: str,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    sc = _get_scene_or_404(db, project_id, scene_id)
    dest_dir = settings.audio_dir / project_id / scene_id
    saved_path, _, _ = await validate_and_save_audio(file, dest_dir)
    measured = get_audio_duration_sec(saved_path) or probe_media_duration(saved_path)
    _apply_narration_audio(sc, saved_path, "uploaded", measured)
    db.commit()
    db.refresh(sc)
    return serialize_scene(sc)


@router.post("/{scene_id}/sfx/upload", response_model=SceneOut)
async def upload_scene_sfx(
    project_id: str,
    scene_id: str,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    sc = _get_scene_or_404(db, project_id, scene_id)
    dest_dir = settings.audio_dir / project_id / scene_id
    saved_path, _, _ = await validate_and_save_audio(file, dest_dir)
    if sc.sfx_audio_path and sc.sfx_audio_path != str(saved_path):
        safe_delete_file(sc.sfx_audio_path)
    sc.sfx_audio_path = str(saved_path)
    sc.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(sc)
    return serialize_scene(sc)
