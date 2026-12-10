import fs from "node:fs";
import path from "node:path";
import type { StudioMode, StudioProject, StudioRenderJob, StudioStats } from "../types";

interface StudioDatabase {
  mode: StudioMode;
  creditsRemaining: number;
  storageUsedMb: number;
  projects: StudioProject[];
  renderJobs: StudioRenderJob[];
}

const DATA_DIR = path.resolve(process.cwd(), ".studio-data");
const DB_FILE = path.join(DATA_DIR, "studio-db.json");

const DEFAULT_DB: StudioDatabase = {
  mode: "personal",
  creditsRemaining: 500,
  storageUsedMb: 12.4,
  projects: [],
  renderJobs: [],
};

function ensureDb(): StudioDatabase {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_FILE)) {
    fs.writeFileSync(DB_FILE, JSON.stringify(DEFAULT_DB, null, 2), "utf-8");
    return structuredClone(DEFAULT_DB);
  }
  try {
    const raw = fs.readFileSync(DB_FILE, "utf-8");
    return JSON.parse(raw) as StudioDatabase;
  } catch {
    return structuredClone(DEFAULT_DB);
  }
}

function saveDb(db: StudioDatabase) {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), "utf-8");
}

export function listProjectsForWorkspace(workspaceId: string): StudioProject[] {
  const db = ensureDb();
  return db.projects
    .filter((p) => p.workspaceId === workspaceId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function getProjectForWorkspace(workspaceId: string, projectId: string): StudioProject | null {
  const db = ensureDb();
  return db.projects.find((p) => p.id === projectId && p.workspaceId === workspaceId) ?? null;
}

export function upsertProject(project: StudioProject): StudioProject {
  const db = ensureDb();
  const idx = db.projects.findIndex((p) => p.id === project.id && p.workspaceId === project.workspaceId);
  const updated = { ...project, updatedAt: new Date().toISOString() };
  if (idx >= 0) {
    db.projects[idx] = updated;
  } else {
    db.projects.unshift(updated);
  }
  saveDb(db);
  return updated;
}

export function deleteProjectForWorkspace(workspaceId: string, projectId: string): boolean {
  const db = ensureDb();
  const before = db.projects.length;
  db.projects = db.projects.filter((p) => !(p.id === projectId && p.workspaceId === workspaceId));
  if (db.projects.length !== before) {
    saveDb(db);
    return true;
  }
  return false;
}

export function getStudioStats(workspaceId: string): StudioStats {
  const db = ensureDb();
  const projects = db.projects.filter((p) => p.workspaceId === workspaceId);
  return {
    totalProjects: projects.length,
    completedVideos: projects.filter((p) => p.status === "COMPLETED").length,
    renderingVideos: db.renderJobs.filter((j) => j.status === "PROCESSING" || j.status === "QUEUED").length,
    creditsRemaining: db.creditsRemaining,
    storageUsedMb: Number((db.storageUsedMb + projects.length * 4.2).toFixed(1)),
    mode: db.mode,
  };
}

export function setStudioMode(mode: StudioMode): StudioMode {
  const db = ensureDb();
  db.mode = mode;
  saveDb(db);
  return db.mode;
}

export function listRenderJobs(): StudioRenderJob[] {
  const db = ensureDb();
  return db.renderJobs.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function addRenderJob(job: StudioRenderJob): StudioRenderJob {
  const db = ensureDb();
  db.renderJobs.unshift(job);
  if (db.mode === "saas") {
    db.creditsRemaining = Math.max(0, db.creditsRemaining - 10);
  }
  saveDb(db);
  return job;
}

export function updateRenderJobStatus(
  jobId: string,
  patch: Partial<Pick<StudioRenderJob, "status" | "progress" | "completedAt" | "errorMessage">>,
): StudioRenderJob | null {
  const db = ensureDb();
  const job = db.renderJobs.find((j) => j.id === jobId);
  if (!job) return null;
  Object.assign(job, patch);
  saveDb(db);
  return job;
}
