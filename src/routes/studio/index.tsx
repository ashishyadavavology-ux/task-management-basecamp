import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { PlusCircle, Film, CheckCircle2, Clock, Coins, HardDrive, ArrowRight } from "lucide-react";
import { StudioShell } from "@/studio/components/StudioShell";
import { fetchStudioDashboard, toggleStudioModeFn } from "@/studio/api/studio.functions";
import type { StudioMode, StudioProject, StudioStats } from "@/studio/types";

export const Route = createFileRoute("/studio/")({
  head: () => ({
    meta: [{ title: "AI Knowledge Video Studio — Dashboard" }],
  }),
  component: StudioDashboardPage,
});

function StudioDashboardPage() {
  const [stats, setStats] = useState<StudioStats>({
    totalProjects: 0,
    completedVideos: 0,
    renderingVideos: 0,
    creditsRemaining: 500,
    storageUsedMb: 12.4,
    mode: "personal",
  });
  const [projects, setProjects] = useState<StudioProject[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    try {
      const res = await fetchStudioDashboard({ data: {} });
      setStats(res.stats);
      setProjects(res.projects);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleToggleMode = async (mode: StudioMode) => {
    await toggleStudioModeFn({ data: { mode } });
    setStats((s) => ({ ...s, mode }));
  };

  return (
    <StudioShell mode={stats.mode} onToggleMode={handleToggleMode}>
      <div className="mx-auto max-w-6xl space-y-8">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
              AI Knowledge Video Studio
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Describe your idea. Generate your story. Create your video. Edit it with your voice.
            </p>
          </div>

          <Link
            to="/studio/create"
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 to-amber-500 px-5 py-2.5 text-sm font-semibold text-white shadow-lg transition hover:opacity-95"
          >
            <PlusCircle className="h-4 w-4" />
            <span>Create New Video</span>
          </Link>
        </div>

        {/* Stats Grid */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="flex items-center justify-between text-slate-400 text-xs">
              <span>Total Projects</span>
              <Film className="h-4 w-4 text-indigo-400" />
            </div>
            <p className="mt-2 text-2xl font-bold text-white">{stats.totalProjects}</p>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="flex items-center justify-between text-slate-400 text-xs">
              <span>Completed Videos</span>
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            </div>
            <p className="mt-2 text-2xl font-bold text-white">{stats.completedVideos}</p>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="flex items-center justify-between text-slate-400 text-xs">
              <span>Rendering</span>
              <Clock className="h-4 w-4 text-amber-400" />
            </div>
            <p className="mt-2 text-2xl font-bold text-white">{stats.renderingVideos}</p>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="flex items-center justify-between text-slate-400 text-xs">
              <span>{stats.mode === "saas" ? "Credits" : "Personal Mode"}</span>
              <Coins className="h-4 w-4 text-amber-300" />
            </div>
            <p className="mt-2 text-2xl font-bold text-white">
              {stats.mode === "saas" ? stats.creditsRemaining : "Unlimited"}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="flex items-center justify-between text-slate-400 text-xs">
              <span>Storage Used</span>
              <HardDrive className="h-4 w-4 text-sky-400" />
            </div>
            <p className="mt-2 text-2xl font-bold text-white">{stats.storageUsedMb} MB</p>
          </div>
        </div>

        {/* Recent Projects */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-semibold text-white">Recent Video Projects</h2>
            <Link to="/studio/render-queue" className="text-xs font-medium text-indigo-400 hover:text-indigo-300">
              View Render Queue →
            </Link>
          </div>

          {loading ? (
            <p className="text-sm text-slate-400 py-8 text-center">Loading studio projects...</p>
          ) : projects.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-800 p-10 text-center">
              <p className="text-sm text-slate-300">No video projects yet.</p>
              <p className="mt-1 text-xs text-slate-500">
                Start with a topic or speak into your microphone to generate a complete educational video.
              </p>
              <Link
                to="/studio/create"
                className="mt-4 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
              >
                <PlusCircle className="h-4 w-4" />
                <span>Create First Video</span>
              </Link>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {projects.map((p) => (
                <div
                  key={p.id}
                  className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-950/60 p-4 hover:border-slate-700 transition"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded-full bg-indigo-500/15 px-2.5 py-0.5 text-[11px] font-medium text-indigo-300">
                        {p.style}
                      </span>
                      <span className="text-[11px] font-mono text-slate-400">
                        {p.aspectRatio} · {p.targetQuality}
                      </span>
                    </div>
                    <h3 className="mt-2.5 text-base font-semibold text-white">{p.title}</h3>
                    <p className="mt-1 line-clamp-2 text-xs text-slate-400">{p.prompt}</p>
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-slate-800/80 pt-3">
                    <span className="text-[11px] text-slate-400">{p.scenes.length} scenes</span>
                    <div className="flex items-center gap-2">
                      <Link
                        to="/studio/projects/$id/storyboard"
                        params={{ id: p.id }}
                        className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
                      >
                        Storyboard
                      </Link>
                      <Link
                        to="/studio/projects/$id/editor"
                        params={{ id: p.id }}
                        className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400"
                      >
                        <span>Editor</span>
                        <ArrowRight className="h-3 w-3" />
                      </Link>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </StudioShell>
  );
}
