import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Mic, MicOff, Sparkles, Loader2, ArrowRight } from "lucide-react";
import { StudioShell } from "@/studio/components/StudioShell";
import { createAndGenerateProjectFn } from "@/studio/api/studio.functions";
import type { StudioAspectRatio, StudioQuality, VideoStyle } from "@/studio/types";

export const Route = createFileRoute("/studio/create")({
  head: () => ({
    meta: [{ title: "Create Video — AI Knowledge Video Studio" }],
  }),
  component: StudioCreatePage,
});

const STYLES: VideoStyle[] = [
  "Educational explainer",
  "Documentary",
  "Cinematic 3D",
  "Scientific animation",
  "Historical storytelling",
  "Mythology",
  "Technology explainer",
  "Motion graphics",
  "Mixed visual style",
];

function StudioCreatePage() {
  const navigate = useNavigate();
  const [title, setTitle] = useState("");
  const [topic, setTopic] = useState("");
  const [prompt, setPrompt] = useState("");
  const [style, setStyle] = useState<VideoStyle>("Educational explainer");
  const [language, setLanguage] = useState("English");
  const [aspectRatio, setAspectRatio] = useState<StudioAspectRatio>("16:9");
  const [quality, setQuality] = useState<StudioQuality>("1080p");
  const [durationSec, setDurationSec] = useState(60);
  const [listening, setListening] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleVoicePrompt = () => {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => any; webkitSpeechRecognition?: new () => any })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => any }).webkitSpeechRecognition;

    if (!SpeechRec) {
      setError("Voice recognition is not supported in this browser. Please type your prompt.");
      return;
    }

    const rec = new SpeechRec();
    rec.lang = language === "Hindi" ? "hi-IN" : "en-US";
    rec.interimResults = false;

    setListening(true);
    setError(null);

    rec.onresult = (event: any) => {
      const transcript = event.results?.[0]?.[0]?.transcript || "";
      if (transcript) {
        setPrompt((prev) => (prev ? `${prev} ${transcript}` : transcript));
        if (!topic) setTopic(transcript.slice(0, 60));
      }
      setListening(false);
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    rec.start();
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topic.trim() || !prompt.trim()) {
      setError("Please enter both a topic and a video prompt.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const project = await createAndGenerateProjectFn({
        data: {
          title: title.trim() || undefined,
          topic: topic.trim(),
          prompt: prompt.trim(),
          style,
          language,
          aspectRatio,
          targetQuality: quality,
          targetDurationSec: durationSec,
        },
      });
      navigate({ to: "/studio/projects/$id/storyboard", params: { id: project.id } });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate script.");
      setSubmitting(false);
    }
  };

  return (
    <StudioShell>
      <div className="mx-auto max-w-4xl space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-white">Create Knowledge Video</h1>
          <p className="mt-1 text-sm text-slate-400">
            Step 1 & 2: Describe or speak your idea, choose format, and generate your AI script & storyboard.
          </p>
        </div>

        <form onSubmit={handleGenerate} className="space-y-6 rounded-2xl border border-slate-800 bg-slate-900/60 p-6">
          {error && (
            <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs text-red-200">
              {error}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Topic *</label>
              <input
                type="text"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="e.g., How Black Holes Warp Spacetime"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Video Title (Optional)</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Auto-generated if left blank"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-medium text-slate-300">Prompt / Story Idea *</label>
              <button
                type="button"
                onClick={handleVoicePrompt}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition ${
                  listening
                    ? "bg-red-500/20 text-red-200 ring-1 ring-red-400/50 animate-pulse"
                    : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                }`}
              >
                {listening ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5 text-amber-300" />}
                <span>{listening ? "Listening..." : "Speak Idea"}</span>
              </button>
            </div>
            <textarea
              rows={4}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Explain the key concepts, target audience, and visual mood you want..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          {/* Configuration Grid */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Video Style</label>
              <select
                value={style}
                onChange={(e) => setStyle(e.target.value as VideoStyle)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white focus:border-indigo-500 focus:outline-none"
              >
                {STYLES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Language</label>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white focus:border-indigo-500 focus:outline-none"
              >
                <option value="English">English</option>
                <option value="Hindi">Hindi</option>
                <option value="Hinglish">Hinglish</option>
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Target Duration</label>
              <select
                value={durationSec}
                onChange={(e) => setDurationSec(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white focus:border-indigo-500 focus:outline-none"
              >
                <option value={30}>30 seconds (Quick Reel)</option>
                <option value={60}>1 minute</option>
                <option value={180}>3 minutes</option>
                <option value={300}>5 minutes</option>
                <option value={600}>10 minutes</option>
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Aspect Ratio</label>
              <div className="grid grid-cols-3 gap-1.5">
                {(["16:9", "9:16", "1:1"] as StudioAspectRatio[]).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setAspectRatio(r)}
                    className={`rounded-xl border py-2 text-xs font-medium transition ${
                      aspectRatio === r
                        ? "border-indigo-500 bg-indigo-500/20 text-indigo-200"
                        : "border-slate-700 bg-slate-950 text-slate-400 hover:text-white"
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Output Quality</label>
              <div className="grid grid-cols-3 gap-1.5">
                {(["720p", "1080p", "4K"] as StudioQuality[]).map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => setQuality(q)}
                    className={`rounded-xl border py-2 text-xs font-medium transition ${
                      quality === q
                        ? "border-amber-500 bg-amber-500/20 text-amber-200"
                        : "border-slate-700 bg-slate-950 text-slate-400 hover:text-white"
                    }`}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 to-amber-500 px-6 py-3 text-sm font-semibold text-white shadow-lg transition hover:opacity-95 disabled:opacity-60"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              <span>{submitting ? "Generating Script & Storyboard..." : "Generate Script & Storyboard"}</span>
              {!submitting && <ArrowRight className="h-4 w-4" />}
            </button>
          </div>
        </form>
      </div>
    </StudioShell>
  );
}
