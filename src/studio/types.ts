export type StudioMode = "personal" | "saas";

export type VideoStyle =
  | "Educational explainer"
  | "Documentary"
  | "Cinematic 3D"
  | "Scientific animation"
  | "Historical storytelling"
  | "Mythology"
  | "Technology explainer"
  | "Motion graphics"
  | "Mixed visual style";

export type StudioAspectRatio = "16:9" | "9:16" | "1:1";
export type StudioQuality = "720p" | "1080p" | "4K";
export type VisualStrategy = "IMAGE_ANIMATION" | "THREE_JS" | "MOTION_GRAPHICS" | "AI_VIDEO";
export type SceneTransition = "fade" | "slide" | "zoom" | "dissolve";
export type ProjectStatus = "DRAFT" | "SCRIPT_READY" | "STORYBOARD_READY" | "RENDERING" | "COMPLETED" | "FAILED";

export interface StudioScene {
  id: string;
  orderIndex: number;
  title: string;
  narration: string;
  visualPrompt: string;
  visualStrategy: VisualStrategy;
  transition: SceneTransition;
  durationSec: number;
  approved: boolean;
  palette: [string, string];
  voiceProfile: string;
  voiceSpeed: number;
}

export interface StudioScript {
  title: string;
  introduction: string;
  conclusion: string;
  providerUsed: string;
  isDevAdapter: boolean;
  estimatedDurationSec: number;
}

export interface StudioProject {
  id: string;
  workspaceId: string;
  title: string;
  topic: string;
  prompt: string;
  style: VideoStyle;
  language: string;
  aspectRatio: StudioAspectRatio;
  targetQuality: StudioQuality;
  targetDurationSec: number;
  status: ProjectStatus;
  script: StudioScript | null;
  scenes: StudioScene[];
  bgMusicVolume: number;
  narrationVolume: number;
  subtitlesEnabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StudioRenderJob {
  id: string;
  projectId: string;
  projectTitle: string;
  status: "QUEUED" | "PROCESSING" | "COMPLETED" | "FAILED" | "CANCELLED";
  progress: number;
  format: "mp4" | "webm";
  resolution: StudioQuality;
  aspectRatio: StudioAspectRatio;
  createdAt: string;
  completedAt?: string;
  errorMessage?: string;
}

export interface StudioStats {
  totalProjects: number;
  completedVideos: number;
  renderingVideos: number;
  creditsRemaining: number;
  storageUsedMb: number;
  mode: StudioMode;
}
