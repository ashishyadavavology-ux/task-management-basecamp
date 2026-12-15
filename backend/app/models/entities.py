from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, JSON, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.session import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def new_id() -> str:
    return str(uuid.uuid4())


class Project(Base):
    __tablename__ = "projects"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    story_text: Mapped[str] = mapped_column(Text, default="", nullable=False)
    proposed_outline: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)

    genre: Mapped[str] = mapped_column(String(64), default="Mythology", nullable=False)
    custom_genre: Mapped[str | None] = mapped_column(String(100), nullable=True)
    language: Mapped[str] = mapped_column(String(64), default="English", nullable=False)
    narrative_style: Mapped[str] = mapped_column(String(64), default="Cinematic", nullable=False)

    target_duration_sec: Mapped[int] = mapped_column(Integer, default=60, nullable=False)
    format_preset: Mapped[str] = mapped_column(String(32), default="instagram_reels", nullable=False)
    aspect_ratio: Mapped[str] = mapped_column(String(16), default="9:16", nullable=False)
    resolution_width: Mapped[int] = mapped_column(Integer, default=1080, nullable=False)
    resolution_height: Mapped[int] = mapped_column(Integer, default=1920, nullable=False)
    fps: Mapped[int] = mapped_column(Integer, default=30, nullable=False)

    render_status: Mapped[str] = mapped_column(String(32), default="idle", nullable=False)
    thumbnail_path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    latest_export_path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    latest_srt_path: Mapped[str | None] = mapped_column(String(512), nullable=True)

    bgm_track_path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    bgm_label: Mapped[str | None] = mapped_column(String(255), nullable=True)
    bgm_volume: Mapped[float] = mapped_column(Float, default=0.18, nullable=False)
    narration_volume: Mapped[float] = mapped_column(Float, default=1.0, nullable=False)
    subtitles_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    burn_subtitles: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    tts_provider: Mapped[str] = mapped_column(String(64), default="auto", nullable=False)
    tts_voice: Mapped[str] = mapped_column(String(128), default="default", nullable=False)
    tts_speed: Mapped[float] = mapped_column(Float, default=1.0, nullable=False)

    folder_tag: Mapped[str | None] = mapped_column(String(100), nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )

    scenes: Mapped[list[Scene]] = relationship(
        "Scene",
        back_populates="project",
        cascade="all, delete-orphan",
        order_by="Scene.order_index",
    )
    character_links: Mapped[list[ProjectCharacterLink]] = relationship(
        "ProjectCharacterLink",
        back_populates="project",
        cascade="all, delete-orphan",
    )
    tasks: Mapped[list[BackgroundTask]] = relationship(
        "BackgroundTask",
        back_populates="project",
        cascade="all, delete-orphan",
        order_by="BackgroundTask.created_at.desc()",
    )


class Character(Base):
    __tablename__ = "characters"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    owner_project_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("projects.id", ondelete="SET NULL"), nullable=True
    )
    is_global: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    role: Mapped[str] = mapped_column(String(128), default="Protagonist", nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    appearance_notes: Mapped[str] = mapped_column(Text, default="", nullable=False)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )

    images: Mapped[list[CharacterImage]] = relationship(
        "CharacterImage",
        back_populates="character",
        cascade="all, delete-orphan",
        order_by="CharacterImage.created_at",
    )
    project_links: Mapped[list[ProjectCharacterLink]] = relationship(
        "ProjectCharacterLink",
        back_populates="character",
        cascade="all, delete-orphan",
    )


class CharacterImage(Base):
    __tablename__ = "character_images"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    character_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("characters.id", ondelete="CASCADE"), nullable=False
    )
    file_path: Mapped[str] = mapped_column(String(512), nullable=False)
    original_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    mime_type: Mapped[str] = mapped_column(String(64), nullable=False)
    width: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    height: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    is_primary: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    label: Mapped[str] = mapped_column(String(128), default="Reference", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    character: Mapped[Character] = relationship("Character", back_populates="images")


class ProjectCharacterLink(Base):
    __tablename__ = "project_characters"
    __table_args__ = (UniqueConstraint("project_id", "character_id", name="uq_project_character"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    project_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False
    )
    character_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("characters.id", ondelete="CASCADE"), nullable=False
    )

    project: Mapped[Project] = relationship("Project", back_populates="character_links")
    character: Mapped[Character] = relationship("Character", back_populates="project_links")


class Scene(Base):
    __tablename__ = "scenes"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    project_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False
    )
    order_index: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    narration_text: Mapped[str] = mapped_column(Text, default="", nullable=False)
    estimated_duration_sec: Mapped[float] = mapped_column(Float, default=8.0, nullable=False)
    trim_start_sec: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    trim_end_sec: Mapped[float | None] = mapped_column(Float, nullable=True)

    character_ids: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    background_description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    image_prompt: Mapped[str] = mapped_column(Text, default="", nullable=False)
    animation_prompt: Mapped[str] = mapped_column(Text, default="", nullable=False)
    camera_movement: Mapped[str] = mapped_column(String(64), default="zoom_in", nullable=False)
    lighting_vfx: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    background_audio: Mapped[str] = mapped_column(String(255), default="ambient_cinematic", nullable=False)
    transition: Mapped[str] = mapped_column(String(64), default="crossfade", nullable=False)
    aspect_ratio: Mapped[str] = mapped_column(String(16), default="9:16", nullable=False)

    animation_mode: Mapped[str] = mapped_column(String(32), default="cinematic_3d", nullable=False)
    image_source: Mapped[str] = mapped_column(String(32), default="none", nullable=False)
    image_path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    foreground_layer_path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    video_clip_path: Mapped[str | None] = mapped_column(String(512), nullable=True)

    narration_audio_path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    narration_audio_source: Mapped[str] = mapped_column(String(32), default="none", nullable=False)
    narration_duration_sec: Mapped[float | None] = mapped_column(Float, nullable=True)
    sfx_audio_path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    sfx_volume: Mapped[float] = mapped_column(Float, default=0.45, nullable=False)

    image_status: Mapped[str] = mapped_column(String(32), default="none", nullable=False)
    image_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    video_status: Mapped[str] = mapped_column(String(32), default="none", nullable=False)
    video_error: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )

    project: Mapped[Project] = relationship("Project", back_populates="scenes")


class BackgroundTask(Base):
    __tablename__ = "background_tasks"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    project_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False
    )
    scene_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    task_type: Mapped[str] = mapped_column(String(64), nullable=False)
    provider: Mapped[str] = mapped_column(String(64), default="local", nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="queued", nullable=False)
    progress: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    logs: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    output_path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    metadata_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    cancel_requested: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    project: Mapped[Project] = relationship("Project", back_populates="tasks")


class TalkingClip(Base):
    __tablename__ = "talking_clips"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    project_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("projects.id", ondelete="SET NULL"), nullable=True
    )
    scene_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("scenes.id", ondelete="SET NULL"), nullable=True
    )
    character_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("characters.id", ondelete="SET NULL"), nullable=True
    )

    title: Mapped[str] = mapped_column(String(255), default="Talking Character Clip", nullable=False)
    source_image_path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    source_image_origin: Mapped[str] = mapped_column(String(32), default="none", nullable=False)
    dialogue_segments: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list, nullable=False)

    combined_audio_path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    audio_duration_sec: Mapped[float | None] = mapped_column(Float, nullable=True)

    lipsync_provider: Mapped[str] = mapped_column(String(64), default="musetalk", nullable=False)
    expression_style: Mapped[str] = mapped_column(String(32), default="natural", nullable=False)
    head_motion: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    aspect_ratio: Mapped[str] = mapped_column(String(16), default="9:16", nullable=False)
    resolution_width: Mapped[int] = mapped_column(Integer, default=1080, nullable=False)
    resolution_height: Mapped[int] = mapped_column(Integer, default=1920, nullable=False)
    fps: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    bgm_volume: Mapped[float] = mapped_column(Float, default=0.18, nullable=False)
    include_scene_bgm: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    output_video_path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    status: Mapped[str] = mapped_column(String(32), default="draft", nullable=False)
    progress: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    logs: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    cancel_requested: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )
