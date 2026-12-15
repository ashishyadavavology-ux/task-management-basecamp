from __future__ import annotations

from datetime import datetime
from typing import Any, Literal
from pydantic import BaseModel, Field


GenreType = Literal[
    "Mythology",
    "Devotional",
    "Horror",
    "Historical",
    "Educational",
    "Kids",
    "Motivational",
    "Fantasy",
    "Custom",
]

NarrativeStyleType = Literal[
    "Emotional",
    "Cinematic",
    "Documentary",
    "Dramatic",
    "Children-friendly",
]

FormatPresetType = Literal[
    "instagram_reels",
    "youtube_shorts",
    "youtube_landscape",
    "custom",
]

CameraMovementType = Literal[
    "zoom_in",
    "zoom_out",
    "pan_left",
    "pan_right",
    "parallax_drift",
    "static",
]

TransitionType = Literal[
    "crossfade",
    "fade_black",
    "slide_left",
    "zoom_blur",
    "cut",
]


class LightingVfxConfig(BaseModel):
    lighting: str = "Golden Hour Rim Light"
    effects: list[str] = Field(default_factory=list)
    intensity: float = Field(default=0.5, ge=0.0, le=1.0)


class CharacterImageOut(BaseModel):
    id: str
    character_id: str
    file_url: str
    original_filename: str
    mime_type: str
    width: int
    height: int
    size_bytes: int
    is_primary: bool
    label: str
    created_at: datetime


class CharacterCreate(BaseModel):
    project_id: str | None = None
    is_global: bool = False
    name: str = Field(min_length=1, max_length=128)
    role: str = Field(default="Protagonist", max_length=128)
    description: str = ""
    appearance_notes: str = ""


class CharacterUpdate(BaseModel):
    is_global: bool | None = None
    name: str | None = Field(default=None, min_length=1, max_length=128)
    role: str | None = Field(default=None, max_length=128)
    description: str | None = None
    appearance_notes: str | None = None


class CharacterOut(BaseModel):
    id: str
    owner_project_id: str | None
    is_global: bool
    name: str
    role: str
    description: str
    appearance_notes: str
    images: list[CharacterImageOut] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime


class SceneCreate(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    narration_text: str = ""
    estimated_duration_sec: float = Field(default=8.0, ge=1.0, le=3600.0)
    character_ids: list[str] = Field(default_factory=list)
    background_description: str = ""
    image_prompt: str = ""
    animation_prompt: str = ""
    camera_movement: str = "zoom_in"
    lighting_vfx: LightingVfxConfig = Field(default_factory=LightingVfxConfig)
    background_audio: str = "ambient_cinematic"
    transition: str = "crossfade"
    aspect_ratio: str | None = None
    animation_mode: Literal["cinematic_3d", "ai_i2v"] = "cinematic_3d"


class SceneUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    narration_text: str | None = None
    estimated_duration_sec: float | None = Field(default=None, ge=1.0, le=3600.0)
    trim_start_sec: float | None = Field(default=None, ge=0.0)
    trim_end_sec: float | None = Field(default=None, ge=0.5)
    character_ids: list[str] | None = None
    background_description: str | None = None
    image_prompt: str | None = None
    animation_prompt: str | None = None
    camera_movement: str | None = None
    lighting_vfx: LightingVfxConfig | None = None
    background_audio: str | None = None
    transition: str | None = None
    aspect_ratio: str | None = None
    animation_mode: Literal["cinematic_3d", "ai_i2v"] | None = None
    sfx_volume: float | None = Field(default=None, ge=0.0, le=1.5)


class SceneOut(BaseModel):
    id: str
    project_id: str
    order_index: int
    title: str
    narration_text: str
    estimated_duration_sec: float
    trim_start_sec: float
    trim_end_sec: float | None
    effective_duration_sec: float
    character_ids: list[str]
    background_description: str
    image_prompt: str
    animation_prompt: str
    camera_movement: str
    lighting_vfx: dict[str, Any]
    background_audio: str
    transition: str
    aspect_ratio: str
    animation_mode: str
    image_source: str
    image_url: str | None
    foreground_layer_url: str | None
    video_clip_url: str | None
    narration_audio_url: str | None
    narration_audio_source: str
    narration_duration_sec: float | None
    sfx_audio_url: str | None
    sfx_volume: float
    image_status: str
    image_error: str | None
    video_status: str
    video_error: str | None
    created_at: datetime
    updated_at: datetime


class SceneReorderRequest(BaseModel):
    scene_ids: list[str]


class ProjectCreate(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    story_text: str = ""
    genre: str = "Mythology"
    custom_genre: str | None = None
    language: str = "English"
    narrative_style: str = "Cinematic"
    target_duration_sec: int = Field(default=60, ge=10, le=3600)
    format_preset: FormatPresetType = "instagram_reels"
    aspect_ratio: str | None = None
    resolution_width: int | None = Field(default=None, ge=256, le=3840)
    resolution_height: int | None = Field(default=None, ge=256, le=3840)
    fps: int = Field(default=30)
    folder_tag: str | None = None


class ProjectUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    story_text: str | None = None
    genre: str | None = None
    custom_genre: str | None = None
    language: str | None = None
    narrative_style: str | None = None
    target_duration_sec: int | None = Field(default=None, ge=10, le=3600)
    format_preset: FormatPresetType | None = None
    aspect_ratio: str | None = None
    resolution_width: int | None = Field(default=None, ge=256, le=3840)
    resolution_height: int | None = Field(default=None, ge=256, le=3840)
    fps: int | None = None
    bgm_volume: float | None = Field(default=None, ge=0.0, le=1.5)
    narration_volume: float | None = Field(default=None, ge=0.0, le=1.5)
    subtitles_enabled: bool | None = None
    burn_subtitles: bool | None = None
    tts_provider: str | None = None
    tts_voice: str | None = None
    tts_speed: float | None = Field(default=None, ge=0.6, le=1.6)
    folder_tag: str | None = None


class ProjectSummaryOut(BaseModel):
    id: str
    title: str
    genre: str
    custom_genre: str | None
    language: str
    narrative_style: str
    target_duration_sec: int
    total_scene_duration_sec: float
    scene_count: int
    format_preset: str
    aspect_ratio: str
    resolution_width: int
    resolution_height: int
    fps: int
    render_status: str
    thumbnail_url: str | None
    folder_tag: str | None
    created_at: datetime
    updated_at: datetime


class ProjectDetailOut(ProjectSummaryOut):
    story_text: str
    proposed_outline: dict[str, Any] | None
    latest_export_url: str | None
    latest_srt_url: str | None
    bgm_track_url: str | None
    bgm_label: str | None
    bgm_volume: float
    narration_volume: float
    subtitles_enabled: bool
    burn_subtitles: bool
    tts_provider: str
    tts_voice: str
    tts_speed: float
    scenes: list[SceneOut] = Field(default_factory=list)
    characters: list[CharacterOut] = Field(default_factory=list)


class BackgroundTaskOut(BaseModel):
    id: str
    project_id: str
    scene_id: str | None
    task_type: str
    provider: str
    status: str
    progress: int
    logs: list[str]
    error_message: str | None
    output_url: str | None
    metadata_json: dict[str, Any]
    cancel_requested: bool
    created_at: datetime
    updated_at: datetime
    completed_at: datetime | None


class StoryOutlineRequest(BaseModel):
    provider: str | None = None
    scene_count: int | None = Field(default=None, ge=2, le=40)


class ApplyOutlineRequest(BaseModel):
    replace_existing_scenes: bool = True
    selected_scene_indices: list[int] | None = None


class SceneRegenerateRequest(BaseModel):
    provider: str | None = None
    focus_instruction: str = ""


class ImageGenRequest(BaseModel):
    provider: str | None = None
    width: int | None = None
    height: int | None = None
    seed: int | None = None
    steps: int = Field(default=20, ge=5, le=80)
    cfg_scale: float = Field(default=7.0, ge=1.0, le=20.0)


class I2VGenRequest(BaseModel):
    provider: str | None = None
    motion_bucket_id: int = Field(default=127, ge=1, le=255)
    frames: int = Field(default=24, ge=8, le=120)


class TtsGenRequest(BaseModel):
    provider: str | None = None
    language: str | None = None
    gender: Literal["female", "male"] | None = None
    voice: str | None = None
    speed: float | None = Field(default=None, ge=0.6, le=1.6)
    pitch_hz: int = Field(default=0, ge=-30, le=30)
    volume: float = Field(default=1.0, ge=0.3, le=1.5)


class TtsPreviewRequest(BaseModel):
    text: str = Field(min_length=1, max_length=600)
    provider: str | None = None
    language: str = "Hindi"
    gender: Literal["female", "male"] = "female"
    voice: str | None = None
    speed: float = Field(default=1.0, ge=0.6, le=1.6)
    pitch_hz: int = Field(default=0, ge=-30, le=30)
    volume: float = Field(default=1.0, ge=0.3, le=1.5)


class ExportRequest(BaseModel):
    format_preset: FormatPresetType | None = None
    resolution_width: int | None = Field(default=None, ge=256, le=3840)
    resolution_height: int | None = Field(default=None, ge=256, le=3840)
    fps: int | None = Field(default=None)
    burn_subtitles: bool | None = None
    subtitles_enabled: bool | None = None
    bgm_volume: float | None = Field(default=None, ge=0.0, le=1.5)
    narration_volume: float | None = Field(default=None, ge=0.0, le=1.5)


class DialogueSegmentIn(BaseModel):
    id: str | None = None
    character_id: str | None = None
    character_name: str = ""
    image_path: str | None = None
    text: str = ""
    language: str = "Hindi"
    gender: Literal["female", "male"] = "female"
    provider: str = "auto"
    voice: str = "edge:hi-IN-SwaraNeural"
    speed: float = Field(default=1.0, ge=0.6, le=1.6)
    pitch_hz: int = Field(default=0, ge=-30, le=30)
    volume: float = Field(default=1.0, ge=0.3, le=1.5)
    audio_path: str | None = None
    audio_source: str = "none"
    duration_sec: float | None = None


class DialogueSegmentOut(BaseModel):
    id: str
    character_id: str | None = None
    character_name: str = ""
    image_url: str | None = None
    text: str = ""
    language: str = "Hindi"
    gender: str = "female"
    provider: str = "auto"
    voice: str = "edge:hi-IN-SwaraNeural"
    speed: float = 1.0
    pitch_hz: int = 0
    volume: float = 1.0
    audio_url: str | None = None
    audio_source: str = "none"
    duration_sec: float | None = None


class TalkingClipCreate(BaseModel):
    project_id: str | None = None
    scene_id: str | None = None
    character_id: str | None = None
    title: str = Field(default="Talking Character Clip", min_length=1, max_length=255)
    aspect_ratio: Literal["9:16", "16:9", "1:1"] = "9:16"
    resolution_width: int | None = Field(default=None, ge=256, le=3840)
    resolution_height: int | None = Field(default=None, ge=256, le=3840)
    fps: int = 30
    lipsync_provider: str = "musetalk"
    expression_style: str = "natural"
    head_motion: bool = True
    dialogue_segments: list[DialogueSegmentIn] = Field(default_factory=list)


class TalkingClipUpdate(BaseModel):
    project_id: str | None = None
    scene_id: str | None = None
    character_id: str | None = None
    title: str | None = Field(default=None, min_length=1, max_length=255)
    aspect_ratio: Literal["9:16", "16:9", "1:1"] | None = None
    resolution_width: int | None = Field(default=None, ge=256, le=3840)
    resolution_height: int | None = Field(default=None, ge=256, le=3840)
    fps: int | None = None
    lipsync_provider: str | None = None
    expression_style: str | None = None
    head_motion: bool | None = None
    bgm_volume: float | None = Field(default=None, ge=0.0, le=1.5)
    include_scene_bgm: bool | None = None
    dialogue_segments: list[DialogueSegmentIn] | None = None


class TalkingClipOut(BaseModel):
    id: str
    project_id: str | None
    scene_id: str | None
    character_id: str | None
    title: str
    source_image_url: str | None
    source_image_origin: str
    dialogue_segments: list[DialogueSegmentOut]
    combined_audio_url: str | None
    audio_duration_sec: float | None
    lipsync_provider: str
    expression_style: str
    head_motion: bool
    aspect_ratio: str
    resolution_width: int
    resolution_height: int
    fps: int
    bgm_volume: float
    include_scene_bgm: bool
    output_video_url: str | None
    status: str
    progress: int
    logs: list[str]
    error_message: str | None
    cancel_requested: bool
    created_at: datetime
    updated_at: datetime


class TalkingGenerateVideoRequest(BaseModel):
    lipsync_provider: str | None = None
    expression_style: str | None = None
    head_motion: bool | None = None
    aspect_ratio: Literal["9:16", "16:9", "1:1"] | None = None
    resolution_width: int | None = Field(default=None, ge=256, le=3840)
    resolution_height: int | None = Field(default=None, ge=256, le=3840)
    fps: int | None = None
    include_scene_bgm: bool | None = None
    bgm_volume: float | None = Field(default=None, ge=0.0, le=1.5)
