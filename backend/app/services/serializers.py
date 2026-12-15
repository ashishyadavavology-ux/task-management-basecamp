from __future__ import annotations

from pathlib import Path
from app.core.config import settings
from app.models.entities import BackgroundTask, Character, CharacterImage, Project, Scene
from app.schemas.studio import (
    BackgroundTaskOut,
    CharacterImageOut,
    CharacterOut,
    ProjectDetailOut,
    ProjectSummaryOut,
    SceneOut,
)
from app.services.duration_service import (
    compute_effective_scene_duration,
    compute_total_project_duration,
)


def to_media_url(file_path: str | None) -> str | None:
    if not file_path:
        return None
    p = Path(file_path)
    try:
        rel = p.resolve().relative_to(settings.storage_dir.resolve())
        return f"/api/media/{rel.as_posix()}"
    except Exception:
        # If stored already as relative path under storage_dir
        clean = file_path.replace("\\", "/").lstrip("/")
        if clean.startswith("storage/"):
            clean = clean[len("storage/"):]
        return f"/api/media/{clean}"


def serialize_character_image(img: CharacterImage) -> CharacterImageOut:
    return CharacterImageOut(
        id=img.id,
        character_id=img.character_id,
        file_url=to_media_url(img.file_path) or "",
        original_filename=img.original_filename,
        mime_type=img.mime_type,
        width=img.width,
        height=img.height,
        size_bytes=img.size_bytes,
        is_primary=img.is_primary,
        label=img.label,
        created_at=img.created_at,
    )


def serialize_character(char: Character) -> CharacterOut:
    return CharacterOut(
        id=char.id,
        owner_project_id=char.owner_project_id,
        is_global=char.is_global,
        name=char.name,
        role=char.role,
        description=char.description,
        appearance_notes=char.appearance_notes,
        images=[serialize_character_image(img) for img in char.images],
        created_at=char.created_at,
        updated_at=char.updated_at,
    )


def serialize_scene(scene: Scene) -> SceneOut:
    effective = compute_effective_scene_duration(
        scene.estimated_duration_sec,
        scene.trim_start_sec,
        scene.trim_end_sec,
    )
    return SceneOut(
        id=scene.id,
        project_id=scene.project_id,
        order_index=scene.order_index,
        title=scene.title,
        narration_text=scene.narration_text,
        estimated_duration_sec=scene.estimated_duration_sec,
        trim_start_sec=scene.trim_start_sec,
        trim_end_sec=scene.trim_end_sec,
        effective_duration_sec=effective,
        character_ids=list(scene.character_ids or []),
        background_description=scene.background_description,
        image_prompt=scene.image_prompt,
        animation_prompt=scene.animation_prompt,
        camera_movement=scene.camera_movement,
        lighting_vfx=dict(scene.lighting_vfx or {}),
        background_audio=scene.background_audio,
        transition=scene.transition,
        aspect_ratio=scene.aspect_ratio,
        animation_mode=scene.animation_mode,
        image_source=scene.image_source,
        image_url=to_media_url(scene.image_path),
        foreground_layer_url=to_media_url(scene.foreground_layer_path),
        video_clip_url=to_media_url(scene.video_clip_path),
        narration_audio_url=to_media_url(scene.narration_audio_path),
        narration_audio_source=scene.narration_audio_source,
        narration_duration_sec=scene.narration_duration_sec,
        sfx_audio_url=to_media_url(scene.sfx_audio_path),
        sfx_volume=scene.sfx_volume,
        image_status=scene.image_status,
        image_error=scene.image_error,
        video_status=scene.video_status,
        video_error=scene.video_error,
        created_at=scene.created_at,
        updated_at=scene.updated_at,
    )


def _resolve_thumbnail_url(project: Project) -> str | None:
    if project.thumbnail_path:
        return to_media_url(project.thumbnail_path)
    for sc in project.scenes:
        if sc.image_path:
            return to_media_url(sc.image_path)
    for link in project.character_links:
        if link.character and link.character.images:
            return to_media_url(link.character.images[0].file_path)
    return None


def serialize_project_summary(project: Project) -> ProjectSummaryOut:
    return ProjectSummaryOut(
        id=project.id,
        title=project.title,
        genre=project.genre,
        custom_genre=project.custom_genre,
        language=project.language,
        narrative_style=project.narrative_style,
        target_duration_sec=project.target_duration_sec,
        total_scene_duration_sec=compute_total_project_duration(project.scenes),
        scene_count=len(project.scenes),
        format_preset=project.format_preset,
        aspect_ratio=project.aspect_ratio,
        resolution_width=project.resolution_width,
        resolution_height=project.resolution_height,
        fps=project.fps,
        render_status=project.render_status,
        thumbnail_url=_resolve_thumbnail_url(project),
        folder_tag=project.folder_tag,
        created_at=project.created_at,
        updated_at=project.updated_at,
    )


def serialize_project_detail(project: Project) -> ProjectDetailOut:
    summary = serialize_project_summary(project)
    chars = [serialize_character(link.character) for link in project.character_links if link.character]
    return ProjectDetailOut(
        **summary.model_dump(),
        story_text=project.story_text,
        proposed_outline=project.proposed_outline,
        latest_export_url=to_media_url(project.latest_export_path),
        latest_srt_url=to_media_url(project.latest_srt_path),
        bgm_track_url=to_media_url(project.bgm_track_path),
        bgm_label=project.bgm_label,
        bgm_volume=project.bgm_volume,
        narration_volume=project.narration_volume,
        subtitles_enabled=project.subtitles_enabled,
        burn_subtitles=project.burn_subtitles,
        tts_provider=project.tts_provider,
        tts_voice=project.tts_voice,
        tts_speed=project.tts_speed,
        scenes=[serialize_scene(sc) for sc in project.scenes],
        characters=chars,
    )


def serialize_task(task: BackgroundTask) -> BackgroundTaskOut:
    return BackgroundTaskOut(
        id=task.id,
        project_id=task.project_id,
        scene_id=task.scene_id,
        task_type=task.task_type,
        provider=task.provider,
        status=task.status,
        progress=task.progress,
        logs=list(task.logs or []),
        error_message=task.error_message,
        output_url=to_media_url(task.output_path),
        metadata_json=dict(task.metadata_json or {}),
        cancel_requested=task.cancel_requested,
        created_at=task.created_at,
        updated_at=task.updated_at,
        completed_at=task.completed_at,
    )
