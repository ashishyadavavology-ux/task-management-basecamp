import React, { useState } from "react";
import {
  CheckCircle2,
  FileCheck2,
  Languages,
  Layers,
  ShieldCheck,
  Sparkles,
  Wand2,
} from "lucide-react";
import type { FormatPresetType, ProjectDetail, ProviderCapability } from "../types/studio";

interface StoryInputPanelProps {
  project: ProjectDetail;
  storyProviders: ProviderCapability[];
  saveState: "saved" | "saving" | "dirty";
  onPatchProject: (patch: Record<string, unknown>) => Promise<void>;
  onGenerateOutline: (provider?: string, sceneCount?: number) => Promise<void>;
  onApplyOutline: (replaceExisting: boolean) => Promise<void>;
  onGoToScenes: () => void;
}

const GENRES = [
  "Mythology",
  "Devotional",
  "Horror",
  "Historical",
  "Educational",
  "Kids",
  "Motivational",
  "Fantasy",
  "Custom",
];

const NARRATIVE_STYLES = [
  "Emotional",
  "Cinematic",
  "Documentary",
  "Dramatic",
  "Children-friendly",
];

const DURATION_PRESETS = [
  { label: "30 sec", sec: 30 },
  { label: "1 min", sec: 60 },
  { label: "3 min", sec: 180 },
  { label: "5 min", sec: 300 },
  { label: "10 min", sec: 600 },
];

export const StoryInputPanel: React.FC<StoryInputPanelProps> = ({
  project,
  storyProviders,
  saveState,
  onPatchProject,
  onGenerateOutline,
  onApplyOutline,
  onGoToScenes,
}) => {
  const [selectedProvider, setSelectedProvider] = useState("auto");
  const [desiredScenes, setDesiredScenes] = useState<string>("");
  const [generating, setGenerating] = useState(false);
  const [applying, setApplying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleGenerate = async () => {
    setErrorMsg(null);
    setGenerating(true);
    try {
      const count = desiredScenes ? Number(desiredScenes) : undefined;
      await onGenerateOutline(selectedProvider, count);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to generate outline.");
    } finally {
      setGenerating(false);
    }
  };

  const handleApply = async (replace: boolean) => {
    setErrorMsg(null);
    setApplying(true);
    try {
      await onApplyOutline(replace);
      onGoToScenes();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to apply outline.");
    } finally {
      setApplying(false);
    }
  };

  const isCustomDuration = !DURATION_PRESETS.some((d) => d.sec === project.target_duration_sec);

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Left: Story Input & Settings */}
      <div className="space-y-5 lg:col-span-7">
        <div className="rounded-2xl border border-zinc-800 bg-[#12151c] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-white">Story Manuscript & Creative Direction</h2>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                saveState === "saving"
                  ? "bg-amber-500/15 text-amber-300"
                  : saveState === "dirty"
                  ? "bg-zinc-800 text-zinc-300"
                  : "bg-emerald-500/15 text-emerald-300"
              }`}
            >
              {saveState === "saving" ? "Autosaving..." : saveState === "dirty" ? "Pending save" : "Autosaved"}
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-zinc-400">Story Title</label>
              <input
                value={project.title}
                onChange={(e) => onPatchProject({ title: e.target.value })}
                className="w-full rounded-xl border border-zinc-800 bg-[#0d1016] px-3 py-2 text-sm text-white focus:border-violet-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-400">Language (Unicode)</label>
              <div className="relative">
                <Languages className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-zinc-500" />
                <input
                  value={project.language}
                  onChange={(e) => onPatchProject({ language: e.target.value })}
                  placeholder="English, हिन्दी, தமிழ்..."
                  className="w-full rounded-xl border border-zinc-800 bg-[#0d1016] py-2 pl-8 pr-3 text-sm text-white focus:border-violet-500 focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="text-xs font-medium text-zinc-400">
                Full Story Description (Hindi, English, or any Unicode language)
              </label>
              <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400">
                <ShieldCheck className="h-3.5 w-3.5" />
                Original story never altered silently
              </span>
            </div>
            <textarea
              rows={9}
              value={project.story_text}
              onChange={(e) => onPatchProject({ story_text: e.target.value })}
              placeholder="Write or paste your full story here...&#10;&#10;Example (Hindi): कैलाश पर्वत की शांत वादियों में एक युवा साधु ने प्राचीन दीपक जलाया।&#10;Example (English): Under a storm-lit sky, the young sage stepped onto the stone bridge."
              className="w-full rounded-xl border border-zinc-800 bg-[#0d1016] p-3.5 text-sm leading-relaxed text-zinc-100 placeholder:text-zinc-600 focus:border-violet-500 focus:outline-none"
            />
            <div className="mt-1 flex justify-between text-[11px] text-zinc-500">
              <span>{project.story_text.trim() ? project.story_text.trim().split(/\s+/).length : 0} words</span>
              <span>{project.story_text.length} characters</span>
            </div>
          </div>

          {/* Genre + Narrative Style */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-400">Genre</label>
              <select
                value={project.genre}
                onChange={(e) => onPatchProject({ genre: e.target.value })}
                className="w-full rounded-xl border border-zinc-800 bg-[#0d1016] px-3 py-2 text-sm text-white focus:border-violet-500 focus:outline-none"
              >
                {GENRES.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
              {project.genre === "Custom" && (
                <input
                  value={project.custom_genre ?? ""}
                  onChange={(e) => onPatchProject({ custom_genre: e.target.value })}
                  placeholder="Enter custom genre..."
                  className="mt-2 w-full rounded-xl border border-zinc-800 bg-[#0d1016] px-3 py-1.5 text-xs text-white focus:border-violet-500 focus:outline-none"
                />
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-400">Narrative Style</label>
              <select
                value={project.narrative_style}
                onChange={(e) => onPatchProject({ narrative_style: e.target.value })}
                className="w-full rounded-xl border border-zinc-800 bg-[#0d1016] px-3 py-2 text-sm text-white focus:border-violet-500 focus:outline-none"
              >
                {NARRATIVE_STYLES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Target Duration */}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-400">Target Video Duration</label>
            <div className="flex flex-wrap items-center gap-2">
              {DURATION_PRESETS.map((d) => (
                <button
                  key={d.sec}
                  type="button"
                  onClick={() => onPatchProject({ target_duration_sec: d.sec })}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                    project.target_duration_sec === d.sec
                      ? "border-violet-500 bg-violet-600/20 text-violet-200"
                      : "border-zinc-800 bg-[#0d1016] text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {d.label}
                </button>
              ))}
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  min={10}
                  max={3600}
                  value={project.target_duration_sec}
                  onChange={(e) =>
                    onPatchProject({ target_duration_sec: Math.max(10, Number(e.target.value) || 30) })
                  }
                  className={`w-24 rounded-lg border px-2.5 py-1.5 text-xs text-white focus:border-violet-500 focus:outline-none ${
                    isCustomDuration ? "border-violet-500 bg-violet-950/30" : "border-zinc-800 bg-[#0d1016]"
                  }`}
                />
                <span className="text-xs text-zinc-500">sec</span>
              </div>
            </div>
          </div>

          {/* Output Format */}
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-400">Target Platform Format</label>
              <select
                value={project.format_preset}
                onChange={(e) => onPatchProject({ format_preset: e.target.value as FormatPresetType })}
                className="w-full rounded-xl border border-zinc-800 bg-[#0d1016] px-3 py-2 text-sm text-white focus:border-violet-500 focus:outline-none"
              >
                <option value="instagram_reels">Instagram Reels (1080x1920)</option>
                <option value="youtube_shorts">YouTube Shorts (1080x1920)</option>
                <option value="youtube_landscape">YouTube Landscape (1920x1080)</option>
                <option value="custom">Custom Resolution</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-400">Resolution (W x H)</label>
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  min={256}
                  max={3840}
                  step={2}
                  value={project.resolution_width}
                  onChange={(e) =>
                    onPatchProject({
                      format_preset: "custom",
                      resolution_width: Number(e.target.value) || 1080,
                    })
                  }
                  className="w-full rounded-xl border border-zinc-800 bg-[#0d1016] px-2.5 py-2 text-xs text-white"
                />
                <span className="text-zinc-500">×</span>
                <input
                  type="number"
                  min={256}
                  max={3840}
                  step={2}
                  value={project.resolution_height}
                  onChange={(e) =>
                    onPatchProject({
                      format_preset: "custom",
                      resolution_height: Number(e.target.value) || 1920,
                    })
                  }
                  className="w-full rounded-xl border border-zinc-800 bg-[#0d1016] px-2.5 py-2 text-xs text-white"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-400">Frame Rate</label>
              <select
                value={project.fps}
                onChange={(e) => onPatchProject({ fps: Number(e.target.value) })}
                className="w-full rounded-xl border border-zinc-800 bg-[#0d1016] px-3 py-2 text-sm text-white focus:border-violet-500 focus:outline-none"
              >
                <option value={24}>24 FPS (Cinema)</option>
                <option value={30}>30 FPS (Social / Standard)</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* Right: Story Outline Generator & Explicit Review */}
      <div className="space-y-5 lg:col-span-5">
        <div className="rounded-2xl border border-zinc-800 bg-[#12151c] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Wand2 className="h-4 w-4 text-violet-400" />
            <h2 className="text-base font-semibold text-white">Structured Story Outline & Scene Breakdown</h2>
          </div>
          <p className="text-xs text-zinc-400">
            Breaks your story into timed scenes with narration, character references, camera motion, lighting/VFX, and image/video prompts. You review and approve before applying.
          </p>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-400">Story Provider</label>
              <select
                value={selectedProvider}
                onChange={(e) => setSelectedProvider(e.target.value)}
                className="w-full rounded-xl border border-zinc-800 bg-[#0d1016] px-3 py-2 text-xs text-white"
              >
                <option value="auto">Auto (Ollama if online, else Local Parser)</option>
                {storyProviders.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    {sp.name} {sp.available ? "(Ready)" : "(Offline)"}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-400">Scene Count (optional)</label>
              <input
                type="number"
                min={2}
                max={40}
                value={desiredScenes}
                onChange={(e) => setDesiredScenes(e.target.value)}
                placeholder="Auto (e.g. 12 for 3m)"
                className="w-full rounded-xl border border-zinc-800 bg-[#0d1016] px-3 py-2 text-xs text-white"
              />
            </div>
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {errorMsg}
            </div>
          )}

          <button
            type="button"
            disabled={generating || (!project.story_text.trim() && !project.title.trim())}
            onClick={handleGenerate}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-violet-500 disabled:opacity-50"
          >
            <Sparkles className="h-4 w-4" />
            <span>{generating ? "Generating Proposed Outline..." : "Generate Story Outline & Scenes"}</span>
          </button>

          {project.proposed_outline && (
            <div className="space-y-3 border-t border-zinc-800 pt-4">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-xs font-semibold text-emerald-400">
                    Proposed Outline Ready ({project.proposed_outline.scenes.length} scenes ·{" "}
                    {project.proposed_outline.scenes
                      .reduce((sum, s) => sum + Number(s.estimated_duration_sec || 0), 0)
                      .toFixed(1)}
                    s total)
                  </span>
                  <p className="text-[11px] text-zinc-500">
                    Provider: {project.proposed_outline.provider_used}
                  </p>
                </div>
                <span className="rounded bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-300">
                  Story Text Untouched
                </span>
              </div>

              <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                {project.proposed_outline.scenes.map((sc) => (
                  <div
                    key={sc.scene_number}
                    className="rounded-xl border border-zinc-800 bg-[#0d1016] p-3 text-xs"
                  >
                    <div className="flex items-center justify-between font-semibold text-zinc-200">
                      <span>{sc.title}</span>
                      <span className="font-mono text-[11px] text-violet-300">
                        {sc.estimated_duration_sec}s · {sc.camera_movement}
                      </span>
                    </div>
                    <p className="mt-1 text-zinc-400">{sc.narration_text}</p>
                    <p className="mt-1.5 text-[11px] text-zinc-500 line-clamp-2">
                      Prompt: {sc.image_prompt}
                    </p>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={applying}
                  onClick={() => handleApply(true)}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>{applying ? "Applying..." : "Replace & Open Scene Editor"}</span>
                </button>
                {project.scenes.length > 0 && (
                  <button
                    type="button"
                    disabled={applying}
                    onClick={() => handleApply(false)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
                  >
                    <Layers className="h-3.5 w-3.5" />
                    <span>Append</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {project.scenes.length > 0 && (
            <button
              type="button"
              onClick={onGoToScenes}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
            >
              <FileCheck2 className="h-4 w-4 text-emerald-400" />
              <span>Go to Scene Studio ({project.scenes.length} active scenes)</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
