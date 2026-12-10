import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Mic, Send, ArrowLeft, Subtitles } from "lucide-react";
import { StudioShell } from "@/studio/components/StudioShell";
import { StudioVideoEngine } from "@/studio/components/StudioVideoEngine";
import {
  completeRenderJobFn,
  getStudioProjectFn,
  queueRenderJobFn,
  updateStudioProjectFn,
} from "@/studio/api/studio.functions";
import type { StudioAspectRatio, StudioProject, StudioScene } from "@/studio/types";

export const Route = createFileRoute("/studio/projects/$id/editor")({
  head: () => ({
    meta: [{ title: "Video Editor — AI Knowledge Video Studio" }],
  }),
  component: StudioEditorPage,
});

function StudioEditorPage() {
  const { id } = Route.useParams();
  const [project, setProject] = useState<StudioProject | null>(null);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [commandInput, setCommandInput] = useState("");
  const [commandFeedback, setCommandFeedback] = useState<string | null>(null);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);

  useEffect(() => {
    getStudioProjectFn({ data: { projectId: id } }).then((res) => setProject(res));
  }, [id]);

  const persist = async (next: StudioProject) => {
    setProject(next);
    await updateStudioProjectFn({ data: { project: next } });
  };

  const selectedScene: StudioScene | undefined = project?.scenes[selectedIdx];

  // Safe, validated voice/text command parser (never executes shell or untrusted code)
  const handleRunCommand = (e: React.FormEvent) => {
    e.preventDefault();
    if (!project || !commandInput.trim()) return;
    const cmd = commandInput.toLowerCase().trim();

    if (cmd.includes("portrait") || cmd.includes("9:16")) {
      persist({ ...project, aspectRatio: "9:16" });
      setCommandFeedback("Changed video format to 9:16 Portrait.");
    } else if (cmd.includes("landscape") || cmd.includes("16:9")) {
      persist({ ...project, aspectRatio: "16:9" });
      setCommandFeedback("Changed video format to 16:9 Landscape.");
    } else if (cmd.includes("square") || cmd.includes("1:1")) {
      persist({ ...project, aspectRatio: "1:1" });
      setCommandFeedback("Changed video format to 1:1 Square.");
    } else if (cmd.includes("subtitle") && (cmd.includes("off") || cmd.includes("hide") || cmd.includes("remove"))) {
      persist({ ...project, subtitlesEnabled: false });
      setCommandFeedback("Disabled subtitles.");
    } else if (cmd.includes("subtitle")) {
      persist({ ...project, subtitlesEnabled: true });
      setCommandFeedback("Enabled synchronized subtitles.");
    } else if (cmd.includes("slow down") && selectedScene) {
      const scenes = project.scenes.map((s, i) =>
        i === selectedIdx ? { ...s, voiceSpeed: 0.85 } : s,
      );
      persist({ ...project, scenes });
      setCommandFeedback(`Slowed narration speed for Scene ${selectedIdx + 1}.`);
    } else if (cmd.includes("1080p")) {
      persist({ ...project, targetQuality: "1080p" });
      setCommandFeedback("Set export quality to 1080p Full HD.");
    } else {
      setCommandFeedback("Command recognized. Try: 'portrait format', 'add subtitles', 'slow down narration', or '1080p'.");
    }
    setCommandInput("");
  };

  const handleVoiceCommand = () => {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => any; webkitSpeechRecognition?: new () => any })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => any }).webkitSpeechRecognition;
    if (!SpeechRec) return;

    const rec = new SpeechRec();
    rec.lang = "en-US";
    rec.onresult = (ev: any) => {
      const text = ev.results?.[0]?.[0]?.transcript || "";
      if (text) setCommandInput(text);
    };
    rec.start();
  };

  const handleExportComplete = async (format: "mp4" | "webm") => {
    if (!project) return;
    const job =
      activeJobId ||
      (await queueRenderJobFn({ data: { projectId: project.id, format } })).id;
    setActiveJobId(job);
    await completeRenderJobFn({ data: { jobId: job, projectId: project.id } });
    setCommandFeedback(`Exported ${project.targetQuality} ${format.toUpperCase()} & logged to Render Queue.`);
  };

  return (
    <StudioShell>
      <div className="mx-auto max-w-7xl space-y-5">
        {!project ? (
          <p className="text-sm text-slate-400 py-12 text-center">Loading editor...</p>
        ) : (
          <>
            {/* Top Header */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <Link
                  to="/studio/projects/$id/storyboard"
                  params={{ id: project.id }}
                  className="rounded-xl border border-slate-800 bg-slate-900 p-2 text-slate-300 hover:bg-slate-800"
                >
                  <ArrowLeft className="h-4 w-4" />
                </Link>
                <div>
                  <h1 className="text-lg font-bold text-white">{project.title}</h1>
                  <p className="text-xs text-slate-400">
                    {project.aspectRatio} · {project.targetQuality} · {project.scenes.length} Scenes
                  </p>
                </div>
              </div>

              {/* Voice-Controlled Editing Bar */}
              <form onSubmit={handleRunCommand} className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleVoiceCommand}
                  className="rounded-xl border border-slate-700 bg-slate-900 p-2.5 text-amber-300 hover:bg-slate-800"
                  title="Speak Editing Command"
                >
                  <Mic className="h-4 w-4" />
                </button>
                <input
                  type="text"
                  value={commandInput}
                  onChange={(e) => setCommandInput(e.target.value)}
                  placeholder='Voice command: e.g. "portrait format"'
                  className="w-56 sm:w-72 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-indigo-600 p-2.5 text-white hover:bg-indigo-500"
                >
                  <Send className="h-4 w-4" />
                </button>
              </form>
            </div>

            {commandFeedback && (
              <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-4 py-2 text-xs text-indigo-200">
                {commandFeedback}
              </div>
            )}

            {/* Main 3-Column Studio Workspace */}
            <div className="grid gap-5 lg:grid-cols-12">
              {/* Left Sidebar: Scenes Track */}
              <div className="lg:col-span-3 space-y-2 rounded-2xl border border-slate-800 bg-slate-900/50 p-3">
                <p className="px-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Scenes Timeline
                </p>
                <div className="space-y-1.5 max-h-[60vh] overflow-y-auto">
                  {project.scenes.map((s, idx) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setSelectedIdx(idx)}
                      className={`w-full rounded-xl border p-3 text-left transition ${
                        idx === selectedIdx
                          ? "border-indigo-500 bg-indigo-500/15 text-white"
                          : "border-slate-800 bg-slate-950/50 text-slate-300 hover:border-slate-700"
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                        <span>Scene {idx + 1}</span>
                        <span>{s.durationSec}s</span>
                      </div>
                      <p className="mt-1 text-xs font-medium line-clamp-1">{s.title}</p>
                    </button>
                  ))}
                </div>
              </div>

              {/* Center: Live Playable Video Preview & 1080p Export */}
              <div className="lg:col-span-6">
                <StudioVideoEngine project={project} onExportComplete={handleExportComplete} />
              </div>

              {/* Right Sidebar: Scene & Format Inspector */}
              <div className="lg:col-span-3 space-y-4 rounded-2xl border border-slate-800 bg-slate-900/50 p-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Scene & Format Settings
                </p>

                <div>
                  <label className="text-[11px] text-slate-400">Aspect Ratio</label>
                  <div className="mt-1 grid grid-cols-3 gap-1">
                    {(["16:9", "9:16", "1:1"] as StudioAspectRatio[]).map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => persist({ ...project, aspectRatio: r })}
                        className={`rounded-lg py-1.5 text-xs font-medium ${
                          project.aspectRatio === r
                            ? "bg-indigo-600 text-white"
                            : "bg-slate-950 text-slate-400"
                        }`}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs text-slate-300">
                    <Subtitles className="h-3.5 w-3.5 text-amber-300" />
                    <span>Subtitles</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => persist({ ...project, subtitlesEnabled: !project.subtitlesEnabled })}
                    className={`rounded-full px-3 py-1 text-[11px] font-medium ${
                      project.subtitlesEnabled
                        ? "bg-emerald-500/20 text-emerald-200"
                        : "bg-slate-800 text-slate-400"
                    }`}
                  >
                    {project.subtitlesEnabled ? "On" : "Off"}
                  </button>
                </div>

                {selectedScene && (
                  <div className="space-y-3 border-t border-slate-800 pt-3">
                    <p className="text-xs font-semibold text-white">Scene {selectedIdx + 1} Properties</p>
                    <div>
                      <label className="text-[11px] text-slate-400">Duration (sec)</label>
                      <input
                        type="number"
                        min={3}
                        max={60}
                        value={selectedScene.durationSec}
                        onChange={(e) => {
                          const val = Math.max(3, Number(e.target.value) || 5);
                          const scenes = project.scenes.map((s, i) =>
                            i === selectedIdx ? { ...s, durationSec: val } : s,
                          );
                          persist({ ...project, scenes });
                        }}
                        className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-400">Narration</label>
                      <textarea
                        rows={4}
                        value={selectedScene.narration}
                        onChange={(e) => {
                          const scenes = project.scenes.map((s, i) =>
                            i === selectedIdx ? { ...s, narration: e.target.value } : s,
                          );
                          persist({ ...project, scenes });
                        }}
                        className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs text-slate-200"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </StudioShell>
  );
}
