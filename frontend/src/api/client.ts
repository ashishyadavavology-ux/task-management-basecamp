import type {
  BackgroundTask,
  CharacterProfile,
  HardwareEngineReport,
  ProjectDetail,
  ProjectSummary,
  ProviderStatusResponse,
  Scene,
  TalkingClip,
} from "../types/studio";

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const data = await res.json();
      if (data?.detail) {
        message = typeof data.detail === "string" ? data.detail : JSON.stringify(data.detail);
      }
    } catch {
      const txt = await res.text();
      if (txt) message = txt;
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

function jsonInit(method: string, body?: unknown): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  };
}

export const studioApi = {
  health: () => request<{ status: string; app: string }>("/api/health"),
  providerStatus: () => request<ProviderStatusResponse>("/api/providers/status"),

  // Projects
  listProjects: (folderTag?: string) =>
    request<ProjectSummary[]>(
      folderTag ? `/api/projects?folder_tag=${encodeURIComponent(folderTag)}` : "/api/projects",
    ),
  createProject: (payload: {
    title: string;
    story_text?: string;
    genre?: string;
    custom_genre?: string | null;
    language?: string;
    narrative_style?: string;
    target_duration_sec?: number;
    format_preset?: string;
    resolution_width?: number;
    resolution_height?: number;
    fps?: number;
    folder_tag?: string | null;
  }) => request<ProjectDetail>("/api/projects", jsonInit("POST", payload)),

  getProject: (id: string) => request<ProjectDetail>(`/api/projects/${id}`),
  updateProject: (id: string, patch: Record<string, unknown>) =>
    request<ProjectDetail>(`/api/projects/${id}`, jsonInit("PATCH", patch)),
  duplicateProject: (id: string) =>
    request<ProjectDetail>(`/api/projects/${id}/duplicate`, { method: "POST" }),
  deleteProject: (id: string) =>
    request<{ deleted: boolean }>(`/api/projects/${id}`, { method: "DELETE" }),

  // Story Outline & Apply
  generateOutline: (projectId: string, provider?: string, sceneCount?: number) =>
    request<ProjectDetail>(
      `/api/projects/${projectId}/story/outline`,
      jsonInit("POST", { provider, scene_count: sceneCount }),
    ),
  applyOutline: (projectId: string, replaceExistingScenes = true, selectedIndices?: number[]) =>
    request<ProjectDetail>(
      `/api/projects/${projectId}/story/apply-outline`,
      jsonInit("POST", {
        replace_existing_scenes: replaceExistingScenes,
        selected_scene_indices: selectedIndices,
      }),
    ),

  // Characters
  listCharacters: (projectId?: string) =>
    request<CharacterProfile[]>(
      projectId ? `/api/characters?project_id=${encodeURIComponent(projectId)}` : "/api/characters",
    ),
  createCharacter: (payload: {
    project_id?: string | null;
    is_global?: boolean;
    name: string;
    role: string;
    description: string;
    appearance_notes: string;
  }) => request<CharacterProfile>("/api/characters", jsonInit("POST", payload)),
  updateCharacter: (id: string, patch: Record<string, unknown>) =>
    request<CharacterProfile>(`/api/characters/${id}`, jsonInit("PATCH", patch)),
  deleteCharacter: (id: string) =>
    request<{ deleted: boolean }>(`/api/characters/${id}`, { method: "DELETE" }),
  attachCharacter: (characterId: string, projectId: string) =>
    request<CharacterProfile>(`/api/characters/${characterId}/attach/${projectId}`, { method: "POST" }),
  detachCharacter: (characterId: string, projectId: string) =>
    request<{ detached: boolean }>(`/api/characters/${characterId}/detach/${projectId}`, {
      method: "DELETE",
    }),
  uploadCharacterImages: (characterId: string, files: File[], label = "Reference") => {
    const fd = new FormData();
    files.forEach((f) => fd.append("files", f));
    fd.append("label", label);
    return request<CharacterProfile>(`/api/characters/${characterId}/images`, {
      method: "POST",
      body: fd,
    });
  },
  replaceCharacterImage: (characterId: string, imageId: string, file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return request<CharacterProfile>(`/api/characters/${characterId}/images/${imageId}/replace`, {
      method: "POST",
      body: fd,
    });
  },
  setPrimaryCharacterImage: (characterId: string, imageId: string) =>
    request<CharacterProfile>(`/api/characters/${characterId}/images/${imageId}/primary`, {
      method: "POST",
    }),
  deleteCharacterImage: (characterId: string, imageId: string) =>
    request<CharacterProfile>(`/api/characters/${characterId}/images/${imageId}`, {
      method: "DELETE",
    }),

  // Scenes
  addScene: (projectId: string, payload: Record<string, unknown>) =>
    request<Scene>(`/api/projects/${projectId}/scenes`, jsonInit("POST", payload)),
  updateScene: (projectId: string, sceneId: string, patch: Record<string, unknown>) =>
    request<Scene>(`/api/projects/${projectId}/scenes/${sceneId}`, jsonInit("PATCH", patch)),
  deleteScene: (projectId: string, sceneId: string) =>
    request<{ deleted: boolean }>(`/api/projects/${projectId}/scenes/${sceneId}`, {
      method: "DELETE",
    }),
  reorderScenes: (projectId: string, sceneIds: string[]) =>
    request<Scene[]>(`/api/projects/${projectId}/scenes/reorder`, jsonInit("POST", { scene_ids: sceneIds })),
  regenerateScene: (projectId: string, sceneId: string, focusInstruction = "") =>
    request<Scene>(
      `/api/projects/${projectId}/scenes/${sceneId}/regenerate`,
      jsonInit("POST", { focus_instruction: focusInstruction }),
    ),
  uploadSceneImage: (projectId: string, sceneId: string, file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return request<Scene>(`/api/projects/${projectId}/scenes/${sceneId}/image/upload`, {
      method: "POST",
      body: fd,
    });
  },
  generateSceneImage: (
    projectId: string,
    sceneId: string,
    opts?: { provider?: string; steps?: number; cfg_scale?: number },
  ) =>
    request<BackgroundTask>(
      `/api/projects/${projectId}/scenes/${sceneId}/image/generate`,
      jsonInit("POST", opts ?? {}),
    ),
  generateAllSceneImages: (
    projectId: string,
    opts?: { provider?: string; steps?: number; cfg_scale?: number; overwrite?: boolean },
  ) => {
    const q = opts?.overwrite ? "?overwrite=true" : "";
    return request<BackgroundTask[]>(
      `/api/projects/${projectId}/scenes/generate-images${q}`,
      jsonInit("POST", {
        provider: opts?.provider,
        steps: opts?.steps ?? 20,
        cfg_scale: opts?.cfg_scale ?? 7.0,
      }),
    );
  },
  syncSceneDurations: (projectId: string) =>
    request<ProjectDetail>(`/api/projects/${projectId}/scenes/sync-durations`, {
      method: "POST",
    }),
  generateSceneI2V: (
    projectId: string,
    sceneId: string,
    opts?: { provider?: string; motion_bucket_id?: number; frames?: number },
  ) =>
    request<BackgroundTask>(
      `/api/projects/${projectId}/scenes/${sceneId}/video/generate`,
      jsonInit("POST", opts ?? {}),
    ),
  generateSceneTts: (
    projectId: string,
    sceneId: string,
    opts?: {
      provider?: string;
      language?: string;
      gender?: "female" | "male";
      voice?: string;
      speed?: number;
      pitch_hz?: number;
      volume?: number;
    },
  ) =>
    request<Scene>(
      `/api/projects/${projectId}/scenes/${sceneId}/audio/tts`,
      jsonInit("POST", opts ?? {}),
    ),
  generateAllNarration: (
    projectId: string,
    opts?: {
      provider?: string;
      language?: string;
      gender?: "female" | "male";
      voice?: string;
      speed?: number;
      pitch_hz?: number;
      volume?: number;
      overwrite?: boolean;
    },
  ) => {
    const q = opts?.overwrite ? "?overwrite=true" : "";
    return request<Scene[]>(
      `/api/projects/${projectId}/scenes/generate-narration${q}`,
      jsonInit("POST", {
        provider: opts?.provider,
        language: opts?.language,
        gender: opts?.gender,
        voice: opts?.voice,
        speed: opts?.speed,
        pitch_hz: opts?.pitch_hz ?? 0,
        volume: opts?.volume ?? 1.0,
      }),
    );
  },
  previewTtsVoice: (payload: {
    text: string;
    provider?: string;
    language: string;
    gender: "female" | "male";
    voice?: string;
    speed: number;
    pitch_hz: number;
    volume: number;
  }) =>
    request<{ audio_url: string; provider_used: string; duration_sec: number | null }>(
      "/api/providers/tts/preview",
      jsonInit("POST", payload),
    ),
  uploadSceneNarration: (projectId: string, sceneId: string, file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return request<Scene>(`/api/projects/${projectId}/scenes/${sceneId}/audio/upload`, {
      method: "POST",
      body: fd,
    });
  },
  uploadSceneSfx: (projectId: string, sceneId: string, file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return request<Scene>(`/api/projects/${projectId}/scenes/${sceneId}/sfx/upload`, {
      method: "POST",
      body: fd,
    });
  },

  // BGM, Subtitles, Tasks & Export
  uploadProjectBgm: (projectId: string, file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return request<ProjectDetail>(`/api/projects/${projectId}/bgm/upload`, {
      method: "POST",
      body: fd,
    });
  },
  generatePresetBgm: (projectId: string, presetId: string) => {
    const fd = new FormData();
    fd.append("preset_id", presetId);
    return request<ProjectDetail>(`/api/projects/${projectId}/bgm/preset`, {
      method: "POST",
      body: fd,
    });
  },
  fetchSrtText: async (projectId: string) => {
    const res = await fetch(`/api/projects/${projectId}/subtitles.srt`);
    if (!res.ok) throw new Error("Failed to load SRT subtitles");
    return res.text();
  },
  listTasks: (projectId: string) =>
    request<BackgroundTask[]>(`/api/projects/${projectId}/tasks`),
  cancelTask: (projectId: string, taskId: string) =>
    request<BackgroundTask>(`/api/projects/${projectId}/tasks/${taskId}/cancel`, {
      method: "POST",
    }),
  startExport: (
    projectId: string,
    payload: {
      format_preset?: string;
      resolution_width?: number;
      resolution_height?: number;
      fps?: number;
      burn_subtitles?: boolean;
      subtitles_enabled?: boolean;
      bgm_volume?: number;
      narration_volume?: number;
    },
  ) => request<BackgroundTask>(`/api/projects/${projectId}/export`, jsonInit("POST", payload)),

  // AI Talking Character Studio
  listTalkingClips: (projectId?: string) =>
    request<TalkingClip[]>(
      projectId ? `/api/talking-studio?project_id=${encodeURIComponent(projectId)}` : "/api/talking-studio",
    ),
  createTalkingClip: (payload: {
    project_id?: string | null;
    scene_id?: string | null;
    character_id?: string | null;
    title?: string;
    aspect_ratio?: "9:16" | "16:9" | "1:1";
    fps?: number;
    lipsync_provider?: string;
  }) => request<TalkingClip>("/api/talking-studio", jsonInit("POST", payload)),
  getTalkingClip: (clipId: string) => request<TalkingClip>(`/api/talking-studio/${clipId}`),
  updateTalkingClip: (clipId: string, patch: Record<string, unknown>) =>
    request<TalkingClip>(`/api/talking-studio/${clipId}`, jsonInit("PATCH", patch)),
  deleteTalkingClip: (clipId: string) =>
    request<{ deleted: boolean }>(`/api/talking-studio/${clipId}`, { method: "DELETE" }),
  uploadTalkingPortrait: (clipId: string, file: File, segmentId?: string) => {
    const fd = new FormData();
    fd.append("file", file);
    const q = segmentId ? `?segment_id=${encodeURIComponent(segmentId)}` : "";
    return request<TalkingClip>(`/api/talking-studio/${clipId}/image/upload${q}`, {
      method: "POST",
      body: fd,
    });
  },
  useCharacterPortrait: (clipId: string, characterId: string, segmentId?: string) => {
    const q = segmentId ? `?segment_id=${encodeURIComponent(segmentId)}` : "";
    return request<TalkingClip>(
      `/api/talking-studio/${clipId}/image/from-character/${characterId}${q}`,
      { method: "POST" },
    );
  },
  generateSegmentSpeech: (
    clipId: string,
    segmentId: string,
    opts?: {
      provider?: string;
      language?: string;
      gender?: "female" | "male";
      voice?: string;
      speed?: number;
      pitch_hz?: number;
      volume?: number;
    },
  ) =>
    request<TalkingClip>(
      `/api/talking-studio/${clipId}/segments/${segmentId}/audio/tts`,
      jsonInit("POST", opts ?? {}),
    ),
  uploadSegmentAudio: (clipId: string, segmentId: string, file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return request<TalkingClip>(
      `/api/talking-studio/${clipId}/segments/${segmentId}/audio/upload`,
      { method: "POST", body: fd },
    );
  },
  generateAllTalkingAudio: (clipId: string) =>
    request<TalkingClip>(`/api/talking-studio/${clipId}/audio/generate`, { method: "POST" }),
  generateTalkingVideo: (clipId: string, payload?: Record<string, unknown>) =>
    request<TalkingClip>(`/api/talking-studio/${clipId}/generate-video`, jsonInit("POST", payload ?? {})),
  cancelTalkingVideo: (clipId: string) =>
    request<TalkingClip>(`/api/talking-studio/${clipId}/cancel`, { method: "POST" }),
  attachTalkingToScene: (clipId: string, sceneId: string) =>
    request<Scene>(`/api/talking-studio/${clipId}/attach-to-scene/${sceneId}`, { method: "POST" }),
  getLocalHardwareReport: () => request<HardwareEngineReport>("/api/local-ai/hardware"),
};
