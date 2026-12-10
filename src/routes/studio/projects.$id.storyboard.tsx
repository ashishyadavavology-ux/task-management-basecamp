import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Check,
  RefreshCw,
  ArrowUp,
  ArrowDown,
  ArrowRight,
  AlertTriangle,
} from "lucide-react";
import { StudioShell } from "@/studio/components/StudioShell";
import {
  getStudioProjectFn,
  regenerateSceneFn,
  updateStudioProjectFn,
} from "@/studio/api/studio.functions";
import type { StudioProject, StudioScene } from "@/studio/types";

export const Route = createFileRoute("/studio/projects/$id/storyboard")({
  head: () => ({
    meta: [{ title: "Storyboard — AI Knowledge Video Studio" }],
  }),
  component: StoryboardPage,
});

function StoryboardPage() {
  const { id } = Route.useParams();
  const [project, setProject] = useState<StudioProject | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getStudioProjectFn({ data: { projectId: id } })
      .then((res) => setProject(res))
      .finally(() => setLoading(false));
  }, [id]);

  const persist = async (next: StudioProject) => {
    setProject(next);
    setSaving(true);
    try {
      await updateStudioProjectFn({ data: { project: next } });
    } finally {
      setSaving(false);
    }
  };

  const updateScene = (sceneId: string, patch: Partial<StudioScene>) => {
    if (!project) return;
    const scenes = project.scenes.map((s) => (s.id === sceneId ? { ...s, ...patch } : s));
    persist({ ...project, scenes });
  };

  const moveScene = (index: number, dir: -1 | 1) => {
    if (!project) return;
    const target = index + dir;
    if (target < 0 || target >= project.scenes.length) return;
    const copy = [...project.scenes];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    const reindexed = copy.map((s, idx) => ({ ...s, orderIndex: idx }));
    persist({ ...project, scenes: reindexed });
  };

  const handleRegenerate = async (sceneId: string) => {
    const updated = await regenerateSceneFn({ data: { projectId: id, sceneId } });
    setProject(updated);
  };

  const handleApproveAll = () => {
    if (!project) return;
    persist({
      ...project,
      scenes: project.scenes.map((s) => ({ ...s, approved: true })),
    });
  };

  return (
    <StudioShell>
      <div className="mx-auto max-w-6xl space-y-6">
        {loading ? (
          <p className="text-sm text-slate-400 py-12 text-center">Loading storyboard...</p>
        ) : !project ? (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-10 text-center">
            <p className="text-sm text-slate-300">Project not found.</p>
            <Link to="/studio" className="mt-3 inline-block text-xs text-indigo-400">
              Return to Dashboard
            </Link>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="text-2xl font-bold text-white">{project.title}</h1>
                <p className="mt-1 text-xs text-slate-400">
                  {project.style} · {project.aspectRatio} · {project.targetQuality} ·{" "}
                  {saving ? "Saving..." : "Saved"}
                </p>
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleApproveAll}
                  className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-4 py-2 text-xs font-medium text-emerald-200 hover:bg-emerald-500/25"
                >
                  Approve All Scenes
                </button>
                <Link
                  to="/studio/projects/$id/editor"
                  params={{ id: project.id }}
                  className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-5 py-2.5 text-xs font-semibold text-slate-950 hover:bg-amber-400"
                >
                  <span>Open Video Editor</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>

            {project.script?.isDevAdapter && (
              <div className="flex items-center gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                <span>{project.script.providerUsed}</span>
              </div>
            )}

            <div className="grid gap-5 md:grid-cols-2">
              {project.scenes.map((scene, idx) => (
                <div
                  key={scene.id}
                  className={`flex flex-col justify-between rounded-2xl border p-5 transition ${
                    scene.approved
                      ? "border-emerald-500/40 bg-slate-900/70"
                      : "border-slate-800 bg-slate-900/50"
                  }`}
                >
                  <div className="space-y-3">
                    {/* Procedural Visual Thumbnail Preview */}
                    <div
                      className="flex h-32 flex-col justify-between rounded-xl p-4 border border-white/10"
                      style={{
                        background: `linear-gradient(135deg, ${scene.palette[0]}, ${scene.palette[1]})`,
                      }}
                    >
                      <div className="flex items-center justify-between text-[11px] font-mono text-white/80">
                        <span>SCENE {idx + 1}</span>
                        <span>{scene.visualStrategy}</span>
                      </div>
                      <p className="text-sm font-semibold text-white line-clamp-2">{scene.title}</p>
                    </div>

                    <div>
                      <label className="text-[11px] font-medium text-slate-400">Narration</label>
                      <textarea
                        rows={3}
                        value={scene.narration}
                        onChange={(e) => updateScene(scene.id, { narration: e.target.value })}
                        className="mt-1 w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] font-medium text-slate-400">Visual Prompt</label>
                      <input
                        type="text"
                        value={scene.visualPrompt}
                        onChange={(e) => updateScene(scene.id, { visualPrompt: e.target.value })}
                        className="mt-1 w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs text-slate-300 focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-3">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => moveScene(idx, -1)}
                        disabled={idx === 0}
                        className="rounded-lg border border-slate-700 p-1.5 text-slate-300 hover:bg-slate-800 disabled:opacity-30"
                        title="Move Up"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveScene(idx, 1)}
                        disabled={idx === project.scenes.length - 1}
                        className="rounded-lg border border-slate-700 p-1.5 text-slate-300 hover:bg-slate-800 disabled:opacity-30"
                        title="Move Down"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <span className="ml-1 text-[11px] text-slate-400">{scene.durationSec}s</span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleRegenerate(scene.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
                      >
                        <RefreshCw className="h-3 w-3" />
                        <span>Regenerate</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => updateScene(scene.id, { approved: !scene.approved })}
                        className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium ${
                          scene.approved
                            ? "bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-500/40"
                            : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                        }`}
                      >
                        <Check className="h-3 w-3" />
                        <span>{scene.approved ? "Approved" : "Approve"}</span>
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </StudioShell>
  );
}
