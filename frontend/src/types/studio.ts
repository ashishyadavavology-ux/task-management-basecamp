export type GenreType =
  | "Mythology"
  | "Devotional"
  | "Horror"
  | "Historical"
  | "Educational"
  | "Kids"
  | "Motivational"
  | "Fantasy"
  | "Custom";

export type NarrativeStyleType =
  | "Emotional"
  | "Cinematic"
  | "Documentary"
  | "Dramatic"
  | "Children-friendly";

export type FormatPresetType =
  | "instagram_reels"
  | "youtube_shorts"
  | "youtube_landscape"
  | "custom";

export type CameraMovementType =
  | "zoom_in"
  | "zoom_out"
  | "pan_left"
  | "pan_right"
  | "parallax_drift"
  | "static";

export type TransitionType =
  | "crossfade"
  | "fade_black"
  | "slide_left"
  | "zoom_blur"
  | "cut";

export type VfxEffectType =
  | "clouds"
  | "rain"
  | "fog"
  | "fire"
  | "particles"
  | "light_rays";

export interface LightingVfx {
  lighting: string;
  effects: string[];
  intensity?: number;
}

export interface CharacterImage {
  id: string;
  character_id: string;
  file_url: string;
  original_filename: string;
  mime_type: string;
  width: number;
  height: number;
  size_bytes: number;
  is_primary: boolean;
  label: string;
  created_at: string;
}

export interface CharacterProfile {
  id: string;
  owner_project_id: string | null;
  is_global: boolean;
  name: string;
  role: string;
  description: string;
  appearance_notes: string;
  images: CharacterImage[];
  created_at: string;
  updated_at: string;
}

export interface Scene {
  id: string;
  project_id: string;
  order_index: number;
  title: string;
  narration_text: string;
  estimated_duration_sec: number;
  trim_start_sec: number;
  trim_end_sec: number | null;
  effective_duration_sec: number;
  character_ids: string[];
  background_description: string;
  image_prompt: string;
  animation_prompt: string;
  camera_movement: CameraMovementType | string;
  lighting_vfx: LightingVfx;
  background_audio: string;
  transition: TransitionType | string;
  aspect_ratio: string;
  animation_mode: "cinematic_3d" | "ai_i2v";
  image_source: "uploaded" | "generated" | "none";
  image_url: string | null;
  foreground_layer_url: string | null;
  video_clip_url: string | null;
  narration_audio_url: string | null;
  narration_audio_source: string;
  narration_duration_sec: number | null;
  sfx_audio_url: string | null;
  sfx_volume: number;
  image_status: string;
  image_error: string | null;
  video_status: string;
  video_error: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProposedOutlineScene {
  scene_number: number;
  title: string;
  narration_text: string;
  estimated_duration_sec: number;
  character_ids: string[];
  background_description: string;
  image_prompt: string;
  animation_prompt: string;
  camera_movement: string;
  lighting_vfx: LightingVfx;
  background_audio: string;
  transition: string;
  aspect_ratio: string;
}

export interface ProposedOutline {
  provider_used: string;
  is_llm_generated: boolean;
  title: string;
  summary: string;
  narrative_arc: string;
  original_story_preserved: boolean;
  generated_at: string;
  scenes: ProposedOutlineScene[];
}

export interface ProjectSummary {
  id: string;
  title: string;
  genre: string;
  custom_genre: string | null;
  language: string;
  narrative_style: string;
  target_duration_sec: number;
  total_scene_duration_sec: number;
  scene_count: number;
  format_preset: FormatPresetType | string;
  aspect_ratio: string;
  resolution_width: number;
  resolution_height: number;
  fps: number;
  render_status: string;
  thumbnail_url: string | null;
  folder_tag: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProjectDetail extends ProjectSummary {
  story_text: string;
  proposed_outline: ProposedOutline | null;
  latest_export_url: string | null;
  latest_srt_url: string | null;
  bgm_track_url: string | null;
  bgm_label: string | null;
  bgm_volume: number;
  narration_volume: number;
  subtitles_enabled: boolean;
  burn_subtitles: boolean;
  tts_provider: string;
  tts_voice: string;
  tts_speed: number;
  scenes: Scene[];
  characters: CharacterProfile[];
}

export interface BackgroundTask {
  id: string;
  project_id: string;
  scene_id: string | null;
  task_type: string;
  provider: string;
  status: "queued" | "running" | "completed" | "failed" | "cancelled";
  progress: number;
  logs: string[];
  error_message: string | null;
  output_url: string | null;
  metadata_json: Record<string, unknown>;
  cancel_requested: boolean;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

export interface ProviderCapability {
  id: string;
  name: string;
  category: string;
  kind: "local" | "external_api";
  configured: boolean;
  available: boolean;
  detail: string;
  requires_env: string[];
}

export interface VoiceOption {
  id: string;
  label: string;
  provider: string;
  language?: string;
  gender?: string;
  supports_pitch?: boolean;
}

export interface ProviderStatusResponse {
  ffmpeg: { available: boolean; path: string | null };
  providers: ProviderCapability[];
  voices: VoiceOption[];
  music_presets: { id: string; label: string }[];
}

export interface DialogueSegment {
  id: string;
  character_id: string | null;
  character_name: string;
  image_url: string | null;
  text: string;
  language: string;
  gender: "female" | "male";
  provider: string;
  voice: string;
  speed: number;
  pitch_hz: number;
  volume: number;
  audio_url: string | null;
  audio_source: string;
  duration_sec: number | null;
}

export interface TalkingClip {
  id: string;
  project_id: string | null;
  scene_id: string | null;
  character_id: string | null;
  title: string;
  source_image_url: string | null;
  source_image_origin: string;
  dialogue_segments: DialogueSegment[];
  combined_audio_url: string | null;
  audio_duration_sec: number | null;
  lipsync_provider: string;
  expression_style: string;
  head_motion: boolean;
  aspect_ratio: string;
  resolution_width: number;
  resolution_height: number;
  fps: number;
  bgm_volume: number;
  include_scene_bgm: boolean;
  output_video_url: string | null;
  status: string;
  progress: number;
  logs: string[];
  error_message: string | null;
  cancel_requested: boolean;
  created_at: string;
  updated_at: string;
}

export interface HardwareEngineReport {
  cpu: { processor: string; cores: number };
  memory: { total_gb: number; available_gb: number };
  disk: { path: string; free_gb: number };
  gpu: {
    has_nvidia_gpu: boolean;
    gpu_name: string | null;
    vram_total_mb: number;
    vram_free_mb: number;
    driver_version: string | null;
    cuda_available: boolean;
    fp16_supported: boolean;
  };
  python: { backend_version: string; python310_found: boolean };
  musetalk: {
    python310_executable: string | null;
    venv310_ready: boolean;
    venv310_path: string;
    repo_ready: boolean;
    repo_path: string;
    weights_ready: boolean;
    unet_v15_ready: boolean;
    vae_ready: boolean;
    whisper_ready: boolean;
    torch_version: string | null;
    torch_cuda_available: boolean;
  };
  warnings: string[];
  licenses: {
    id: string;
    name: string;
    code_license: string;
    weights_license: string;
    commercial_allowed: boolean;
    enabled: boolean;
  }[];
}
