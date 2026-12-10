import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type {
  StudioAspectRatio,
  StudioMode,
  StudioProject,
  StudioQuality,
  StudioRenderJob,
  StudioScene,
  VideoStyle,
} from "../types";

const DEFAULT_WORKSPACE = "personal-studio";

export const fetchStudioDashboard = createServerFn({ method: "POST" })
  .inputValidator(z.object({ workspaceId: z.string().optional() }))
  .handler(async ({ data }) => {
    const store = await import("../db/studio-store.server");
    const ws = data.workspaceId || DEFAULT_WORKSPACE;
    return {
      stats: store.getStudioStats(ws),
      projects: store.listProjectsForWorkspace(ws),
      renderJobs: store.listRenderJobs(),
    };
  });

export const toggleStudioModeFn = createServerFn({ method: "POST" })
  .inputValidator(z.object({ mode: z.enum(["personal", "saas"]) }))
  .handler(async ({ data }) => {
    const store = await import("../db/studio-store.server");
    return { mode: store.setStudioMode(data.mode as StudioMode) };
  });

export const createAndGenerateProjectFn = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({
      workspaceId: z.string().optional(),
      title: z.string().optional(),
      topic: z.string().min(2),
      prompt: z.string().min(4),
      style: z.string(),
      language: z.string().default("English"),
      aspectRatio: z.enum(["16:9", "9:16", "1:1"]).default("16:9"),
      targetQuality: z.enum(["720p", "1080p", "4K"]).default("1080p"),
      targetDurationSec: z.number().min(15).max(1800).default(60),
    }),
  )
  .handler(async ({ data }) => {
    const store = await import("../db/studio-store.server");
    const llm = await import("../adapters/llm.server");

    const ws = data.workspaceId || DEFAULT_WORKSPACE;
    const generated = await llm.generateKnowledgeScript({
      title: data.title,
      topic: data.topic,
      prompt: data.prompt,
      style: data.style as VideoStyle,
      language: data.language,
      targetDurationSec: data.targetDurationSec,
    });

    const now = new Date().toISOString();
    const project: StudioProject = {
      id: `proj-${Date.now()}`,
      workspaceId: ws,
      title: generated.script.title,
      topic: data.topic,
      prompt: data.prompt,
      style: data.style as VideoStyle,
      language: data.language,
      aspectRatio: data.aspectRatio as StudioAspectRatio,
      targetQuality: data.targetQuality as StudioQuality,
      targetDurationSec: data.targetDurationSec,
      status: "STORYBOARD_READY",
      script: generated.script,
      scenes: generated.scenes,
      bgMusicVolume: 0.25,
      narrationVolume: 1.0,
      subtitlesEnabled: true,
      createdAt: now,
      updatedAt: now,
    };

    return store.upsertProject(project);
  });

export const getStudioProjectFn = createServerFn({ method: "POST" })
  .inputValidator(z.object({ projectId: z.string().min(1), workspaceId: z.string().optional() }))
  .handler(async ({ data }) => {
    const store = await import("../db/studio-store.server");
    const ws = data.workspaceId || DEFAULT_WORKSPACE;
    return store.getProjectForWorkspace(ws, data.projectId);
  });

export const updateStudioProjectFn = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({
      project: z.any(),
    }),
  )
  .handler(async ({ data }) => {
    const store = await import("../db/studio-store.server");
    const proj = data.project as StudioProject;
    return store.upsertProject(proj);
  });

export const regenerateSceneFn = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({
      projectId: z.string().min(1),
      sceneId: z.string().min(1),
      workspaceId: z.string().optional(),
    }),
  )
  .handler(async ({ data }) => {
    const store = await import("../db/studio-store.server");
    const ws = data.workspaceId || DEFAULT_WORKSPACE;
    const proj = store.getProjectForWorkspace(ws, data.projectId);
    if (!proj) throw new Error("Project not found in workspace");

    const updatedScenes: StudioScene[] = proj.scenes.map((scene) => {
      if (scene.id !== data.sceneId) return scene;
      return {
        ...scene,
        narration: `${scene.narration} (Refined with clearer pacing and vivid detail.)`,
        visualPrompt: `${scene.visualPrompt} — enhanced cinematic lighting & depth`,
        approved: false,
      };
    });

    return store.upsertProject({ ...proj, scenes: updatedScenes });
  });

export const queueRenderJobFn = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({
      projectId: z.string().min(1),
      workspaceId: z.string().optional(),
      format: z.enum(["mp4", "webm"]).default("mp4"),
    }),
  )
  .handler(async ({ data }) => {
    const store = await import("../db/studio-store.server");
    const ws = data.workspaceId || DEFAULT_WORKSPACE;
    const proj = store.getProjectForWorkspace(ws, data.projectId);
    if (!proj) throw new Error("Project not found");

    const job: StudioRenderJob = {
      id: `job-${Date.now()}`,
      projectId: proj.id,
      projectTitle: proj.title,
      status: "PROCESSING",
      progress: 15,
      format: data.format,
      resolution: proj.targetQuality,
      aspectRatio: proj.aspectRatio,
      createdAt: new Date().toISOString(),
    };

    store.addRenderJob(job);
    store.upsertProject({ ...proj, status: "RENDERING" });
    return job;
  });

export const completeRenderJobFn = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({
      jobId: z.string().min(1),
      projectId: z.string().min(1),
      workspaceId: z.string().optional(),
    }),
  )
  .handler(async ({ data }) => {
    const store = await import("../db/studio-store.server");
    const ws = data.workspaceId || DEFAULT_WORKSPACE;
    store.updateRenderJobStatus(data.jobId, {
      status: "COMPLETED",
      progress: 100,
      completedAt: new Date().toISOString(),
    });
    const proj = store.getProjectForWorkspace(ws, data.projectId);
    if (proj) {
      store.upsertProject({ ...proj, status: "COMPLETED" });
    }
    return { ok: true };
  });
