import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { CheckCircle2, Clock, Film } from "lucide-react";
import { StudioShell } from "@/studio/components/StudioShell";
import { fetchStudioDashboard } from "@/studio/api/studio.functions";
import type { StudioRenderJob } from "@/studio/types";

export const Route = createFileRoute("/studio/render-queue")({
  head: () => ({
    meta: [{ title: "Render Queue — AI Knowledge Video Studio" }],
  }),
  component: RenderQueuePage,
});

function RenderQueuePage() {
  const [jobs, setJobs] = useState<StudioRenderJob[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchStudioDashboard({ data: {} })
      .then((res) => setJobs(res.renderJobs))
      .finally(() => setLoading(false));
  }, []);

  return (
    <StudioShell>
      <div className="mx-auto max-w-5xl space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-white">Render Queue</h1>
          <p className="mt-1 text-sm text-slate-400">
            Persistent background render jobs and export history.
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5">
          {loading ? (
            <p className="text-sm text-slate-400 py-8 text-center">Loading render jobs...</p>
          ) : jobs.length === 0 ? (
            <div className="py-10 text-center">
              <Film className="mx-auto h-8 w-8 text-slate-600" />
              <p className="mt-2 text-sm text-slate-300">No render jobs queued yet.</p>
              <Link to="/studio/create" className="mt-2 inline-block text-xs text-indigo-400">
                Create a video to start rendering →
              </Link>
            </div>
          ) : (
            <div className="space-y-3">
              {jobs.map((job) => (
                <div
                  key={job.id}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800 bg-slate-950/60 p-4"
                >
                  <div>
                    <p className="text-sm font-semibold text-white">{job.projectTitle}</p>
                    <p className="text-xs text-slate-400">
                      {job.resolution} · {job.aspectRatio} · {job.format.toUpperCase()}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${
                        job.status === "COMPLETED"
                          ? "bg-emerald-500/15 text-emerald-300"
                          : "bg-amber-500/15 text-amber-300"
                      }`}
                    >
                      {job.status === "COMPLETED" ? (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      ) : (
                        <Clock className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {job.status} ({job.progress}%)
                      </span>
                    </span>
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
