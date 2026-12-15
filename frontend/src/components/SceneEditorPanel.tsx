import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Camera,
  Film,
  Image as ImageIcon,
  Mic,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
  Video,
  Volume2,
  XCircle,
} from "lucide-react";
import { studioApi } from "../api/client";
import type {
  BackgroundTask,
  ProjectDetail,
  ProviderStatusResponse,
  Scene,
} from "../types/studio";
import { ThreeCinematicPreview } from "./ThreeCinematicPreview";
import { TimelineEditor } from "./TimelineEditor";

interface SceneEditorPanelProps {
  project: ProjectDetail;
  providerStatus: ProviderStatusResponse | null;
  tasks: BackgroundTask[];
  selectedSceneId: string | null;
  isPlaying: boolean;
  playheadSec: number;
  progressInScene: number;
  onSelectScene: (id: string) => void;
  onTogglePlay: () => void;
  onStop: () => void;
  onSeek: (sec: number) => void;
  onAddScene: () => Promise<void>;
  onUpdateScene: (sceneId: string, patch: Record<string, unknown>) => Promise<void>;
  onDeleteScene: (sceneId: string) => Promise<void>;
  onReorderScenes: (ids: string[]) => Promise<void>;
  onRegenerateScene: (sceneId: string) => Promise<void>;
  onUploadSceneImage: (sceneId: string, file: File) => Promise<void>;
  onGenerateSceneImage: (sceneId: string, provider?: string) => Promise<void>;
  onGenerateAllImages: (provider?: string) => Promise<void>;
  onSyncDurations: () => Promise<void>;
  onGenerateSceneI2V: (sceneId: string, provider?: string) => Promise<void>;
  onCancelTask: (taskId: string) => Promise<void>;
  onGenerateTts: (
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
  ) => Promise<void>;
  onGenerateAllNarration: (opts?: {
    provider?: string;
    language?: string;
    gender?: "female" | "male";
    voice?: string;
    speed?: number;
    pitch_hz?: number;
    volume?: number;
    overwrite?: boolean;
  }) => Promise<void>;
  onUploadNarration: (sceneId: string, file: File) => Promise<void>;
  onUploadSfx: (sceneId: string, file: File) => Promise<void>;
}

const VFX_OPTIONS = [
  { id: "light_rays", label: "Light Rays" },
  { id: "particles", label: "Particles" },
  { id: "fog", label: "Fog / Mist" },
  { id: "clouds", label: "Clouds" },
  { id: "rain", label: "Rain" },
  { id: "fire", label: "Fire / Embers" },
];

const CAMERA_OPTIONS = [
  { id: "zoom_in", label: "Zoom In" },
  { id: "zoom_out", label: "Zoom Out" },
  { id: "pan_left", label: "Pan Left" },
  { id: "pan_right", label: "Pan Right" },
  { id: "parallax_drift", label: "Parallax 2.5D Drift" },
  { id: "static", label: "Static Frame" },
];

const TRANSITIONS = [
  { id: "crossfade", label: "Crossfade" },
  { id: "fade_black", label: "Fade to Black" },
  { id: "slide_left", label: "Slide Left" },
  { id: "zoom_blur", label: "Zoom Blur" },
  { id: "cut", label: "Hard Cut" },
];

export const SceneEditorPanel: React.FC<SceneEditorPanelProps> = ({
  project,
  providerStatus,
  tasks,
  selectedSceneId,
  isPlaying,
  playheadSec,
  progressInScene,
  onSelectScene,
  onTogglePlay,
  onStop,
  onSeek,
  onAddScene,
  onUpdateScene,
  onDeleteScene,
  onReorderScenes,
  onRegenerateScene,
  onUploadSceneImage,
  onGenerateSceneImage,
  onGenerateAllImages,
  onSyncDurations,
  onGenerateSceneI2V,
  onCancelTask,
  onGenerateTts,
  onGenerateAllNarration,
  onUploadNarration,
  onUploadSfx,
}) => {
  const [inspectorTab, setInspectorTab] = useState<"narrative" | "visuals" | "audio">("narrative");
  const [ttsLoading, setTtsLoading] = useState(false);
  const [batchTtsLoading, setBatchTtsLoading] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewAudioUrl, setPreviewAudioUrl] = useState<string | null>(null);
  const [ttsError, setTtsError] = useState<string | null>(null);
  const [imageProvider, setImageProvider] = useState("comfyui");
  const [i2vProvider, setI2vProvider] = useState("comfyui_svd");
  const [ttsProvider, setTtsProvider] = useState(project.tts_provider || "auto");
  const [ttsLanguage, setTtsLanguage] = useState(() =>
    project.language.toLowerCase().includes("hindi") ? "Hindi" : "English",
  );
  const [ttsGender, setTtsGender] = useState<"female" | "male">("female");
  const [ttsVoice, setTtsVoice] = useState(
    project.tts_voice && project.tts_voice !== "default"
      ? project.tts_voice
      : project.language.toLowerCase().includes("hindi")
      ? "edge:hi-IN-SwaraNeural"
      : "edge:en-IN-NeerjaNeural",
  );
  const [ttsSpeed, setTtsSpeed] = useState(project.tts_speed || 1.0);
  const [ttsPitchHz, setTtsPitchHz] = useState(0);
  const [ttsVoiceVolume, setTtsVoiceVolume] = useState(1.0);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const sceneAudioRef = useRef<HTMLAudioElement | null>(null);
  const [sceneAudioPlaying, setSceneAudioPlaying] = useState(false);

  const filteredVoices = useMemo(() => {
    const voices = providerStatus?.voices || [];
    const byProvider =
      ttsProvider === "auto"
        ? voices
        : voices.filter((v) => v.provider === ttsProvider);
    const byLang = byProvider.filter(
      (v) => !v.language || v.language.toLowerCase() === ttsLanguage.toLowerCase(),
    );
    const pool = byLang.length ? byLang : byProvider;
    const byGender = pool.filter((v) => !v.gender || v.gender === ttsGender);
    return byGender.length ? byGender : pool;
  }, [providerStatus?.voices, ttsProvider, ttsLanguage, ttsGender]);

  useEffect(() => {
    if (filteredVoices.length > 0 && !filteredVoices.some((v) => v.id === ttsVoice)) {
      setTtsVoice(filteredVoices[0].id);
    }
  }, [filteredVoices, ttsVoice]);

  const selectedVoiceMeta = filteredVoices.find((v) => v.id === ttsVoice);
  const pitchSupported =
    ttsProvider === "edge_tts" ||
    ttsProvider === "auto" ||
    Boolean(selectedVoiceMeta?.supports_pitch);

  const selectedScene: Scene | null =
    project.scenes.find((s) => s.id === selectedSceneId) || project.scenes[0] || null;

  const totalSceneSec = project.scenes.reduce(
    (sum, s) => sum + Number(s.effective_duration_sec || 0),
    0,
  );
  const remainingBudget = Number((project.target_duration_sec - totalSceneSec).toFixed(1));
  const imageProviders = (providerStatus?.providers || []).filter((p) => p.category === "image");
  const anyImageProviderOnline = imageProviders.some((p) => p.available);
  const missingImagesCount = project.scenes.filter((s) => !s.image_url).length;

  const getImageStatusBadge = (sc: Scene) => {
    if (sc.image_url && sc.image_status === "ready") {
      return { label: "Completed", cls: "bg-emerald-500/15 text-emerald-300" };
    }
    if (sc.image_status === "queued") {
      return { label: "Pending", cls: "bg-amber-500/15 text-amber-300" };
    }
    if (sc.image_status === "generating") {
      return { label: "Generating", cls: "bg-violet-500/20 text-violet-300" };
    }
    if (sc.image_status === "unconfigured") {
      return { label: "No Provider", cls: "bg-amber-500/15 text-amber-300" };
    }
    if (sc.image_status === "failed") {
      return { label: "Failed", cls: "bg-rose-500/15 text-rose-300" };
    }
    return { label: "Pending", cls: "bg-zinc-800 text-zinc-400" };
  };

  const activeImageTask = selectedScene
    ? tasks.find(
        (t) =>
          t.scene_id === selectedScene.id &&
          t.task_type === "image_gen" &&
          (t.status === "queued" || t.status === "running"),
      )
    : undefined;

  const activeI2VTask = selectedScene
    ? tasks.find(
        (t) =>
          t.scene_id === selectedScene.id &&
          t.task_type === "i2v_gen" &&
          (t.status === "queued" || t.status === "running"),
      )
    : undefined;

  const toggleCharacterOnScene = (charId: string) => {
    if (!selectedScene) return;
    const set = new Set(selectedScene.character_ids);
    if (set.has(charId)) set.delete(charId);
    else set.add(charId);
    onUpdateScene(selectedScene.id, { character_ids: Array.from(set) });
  };

  const toggleEffectOnScene = (eff: string) => {
    if (!selectedScene) return;
    const cur = selectedScene.lighting_vfx?.effects || [];
    const next = cur.includes(eff) ? cur.filter((e) => e !== eff) : [...cur, eff];
    onUpdateScene(selectedScene.id, {
      lighting_vfx: {
        lighting: selectedScene.lighting_vfx?.lighting || "Cinematic Key Light",
        effects: next,
        intensity: selectedScene.lighting_vfx?.intensity ?? 0.5,
      },
    });
  };

  const handleRunTts = async () => {
    if (!selectedScene) return;
    setTtsError(null);
    setTtsLoading(true);
    try {
      await onGenerateTts(selectedScene.id, {
        provider: ttsProvider,
        language: ttsLanguage,
        gender: ttsGender,
        voice: ttsVoice,
        speed: ttsSpeed,
        pitch_hz: ttsPitchHz,
        volume: ttsVoiceVolume,
      });
    } catch (err) {
      setTtsError(err instanceof Error ? err.message : "TTS failed.");
    } finally {
      setTtsLoading(false);
    }
  };

  const handleBatchTts = async () => {
    setTtsError(null);
    setBatchTtsLoading(true);
    try {
      await onGenerateAllNarration({
        provider: ttsProvider,
        language: ttsLanguage,
        gender: ttsGender,
        voice: ttsVoice,
        speed: ttsSpeed,
        pitch_hz: ttsPitchHz,
        volume: ttsVoiceVolume,
        overwrite: true,
      });
    } catch (err) {
      setTtsError(err instanceof Error ? err.message : "Batch narration generation failed.");
    } finally {
      setBatchTtsLoading(false);
    }
  };

  const handlePreviewVoice = async () => {
    setTtsError(null);
    setPreviewLoading(true);
    try {
      const sampleText =
        selectedScene?.narration_text.trim().slice(0, 260) ||
        (ttsLanguage === "Hindi"
          ? "प्राचीन समय में अयोध्या नगरी में राजा दशरथ का राज्य था।"
          : "In ancient times, golden light awakened the quiet valley.");
      const res = await studioApi.previewTtsVoice({
        text: sampleText,
        provider: ttsProvider,
        language: ttsLanguage,
        gender: ttsGender,
        voice: ttsVoice,
        speed: ttsSpeed,
        pitch_hz: ttsPitchHz,
        volume: ttsVoiceVolume,
      });
      setPreviewAudioUrl(res.audio_url);
      if (previewAudioRef.current) {
        previewAudioRef.current.src = res.audio_url;
        previewAudioRef.current.play().catch(() => {});
      }
    } catch (err) {
      setTtsError(err instanceof Error ? err.message : "Voice preview failed.");
    } finally {
      setPreviewLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Duration Budget & Batch Image Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-800 bg-[#12151c] px-4 py-3 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-zinc-400">
            Project Target: <strong className="font-mono text-white">{project.target_duration_sec}s</strong>
          </span>
          <span className="text-zinc-400">
            Scenes Total:{" "}
            <strong className="font-mono text-white">{totalSceneSec.toFixed(1)}s</strong>
          </span>
          <span
            className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] ${
              Math.abs(remainingBudget) <= 0.5
                ? "bg-emerald-500/15 text-emerald-300"
                : remainingBudget > 0
                ? "bg-violet-500/15 text-violet-300"
                : "bg-rose-500/15 text-rose-300"
            }`}
          >
            {Math.abs(remainingBudget) <= 0.5
              ? "Budget Synced"
              : remainingBudget > 0
              ? `Remaining: +${remainingBudget}s`
              : `Over Budget: ${remainingBudget}s`}
          </span>
          {project.scenes.length > 0 && Math.abs(remainingBudget) > 0.3 && (
            <button
              type="button"
              onClick={onSyncDurations}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-200 hover:bg-amber-500/20"
            >
              <RefreshCw className="h-3 w-3" />
              <span>Sync Durations to {project.target_duration_sec}s</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={imageProvider}
            onChange={(e) => setImageProvider(e.target.value)}
            className="rounded-lg border border-zinc-800 bg-[#0d1016] px-2.5 py-1.5 text-[11px] text-zinc-200"
          >
            <option value="comfyui">ComfyUI (Local)</option>
            <option value="sd_webui">SD WebUI (Local)</option>
            <option value="openai">OpenAI (API)</option>
          </select>
          <button
            type="button"
            disabled={missingImagesCount === 0}
            onClick={() => onGenerateAllImages(imageProvider)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-violet-500 disabled:opacity-40"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>
              {missingImagesCount > 0
                ? `Generate Missing Images (${missingImagesCount})`
                : "All Scene Images Ready"}
            </span>
          </button>
        </div>
      </div>

      {!anyImageProviderOnline && missingImagesCount > 0 && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-amber-400" />
          <div>
            <strong>No AI Image Provider is currently online.</strong> To generate scene images automatically, start{" "}
            <code className="rounded bg-black/40 px-1">ComfyUI</code> on <code className="rounded bg-black/40 px-1">127.0.0.1:8188</code>, start{" "}
            <code className="rounded bg-black/40 px-1">Automatic1111 SD WebUI --api</code> on <code className="rounded bg-black/40 px-1">127.0.0.1:7860</code>, or add{" "}
            <code className="rounded bg-black/40 px-1">OPENAI_API_KEY</code> to <code className="rounded bg-black/40 px-1">backend/.env</code> — or upload custom scene images directly in <strong>Visuals & Motion</strong>.
          </div>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-12">
        {/* Left: Scene Stack */}
        <div className="rounded-2xl border border-zinc-800 bg-[#12151c] p-3 lg:col-span-3 flex flex-col max-h-[540px]">
          <div className="mb-3 flex items-center justify-between px-1">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Scenes ({project.scenes.length})
            </h3>
            <button
              type="button"
              onClick={onAddScene}
              className="inline-flex items-center gap-1 rounded-lg bg-violet-600/20 px-2.5 py-1 text-xs font-medium text-violet-300 hover:bg-violet-600 hover:text-white"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add</span>
            </button>
          </div>

          <div className="flex-1 space-y-2 overflow-y-auto pr-1">
            {project.scenes.length === 0 ? (
              <p className="py-8 text-center text-xs text-zinc-500">
                No scenes yet. Add one manually or generate from the Story tab.
              </p>
            ) : (
              project.scenes.map((sc) => {
                const active = sc.id === selectedScene?.id;
                return (
                  <div
                    key={sc.id}
                    onClick={() => onSelectScene(sc.id)}
                    className={`cursor-pointer rounded-xl border p-2.5 transition ${
                      active
                        ? "border-violet-500 bg-violet-950/25"
                        : "border-zinc-800/90 bg-[#0d1016] hover:border-zinc-700"
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      {sc.image_url ? (
                        <img
                          src={sc.image_url}
                          alt={sc.title}
                          className="h-11 w-14 shrink-0 rounded-lg object-cover border border-zinc-700"
                        />
                      ) : (
                        <div className="flex h-11 w-14 shrink-0 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-[10px] text-zinc-500">
                          No img
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate text-xs font-semibold text-white">
                            {sc.order_index + 1}. {sc.title}
                          </span>
                          <span className="font-mono text-[10px] text-zinc-400">
                            {sc.effective_duration_sec}s
                          </span>
                        </div>
                        <p className="mt-0.5 line-clamp-1 text-[11px] text-zinc-400">
                          {sc.narration_text || "No narration"}
                        </p>
                        <div className="mt-1.5 flex items-center gap-1.5 text-[10px]">
                          {(() => {
                            const badge = getImageStatusBadge(sc);
                            return (
                              <span className={`rounded px-1.5 py-0.5 ${badge.cls}`}>
                                {badge.label}
                              </span>
                            );
                          })()}
                          <span
                            className={`rounded px-1.5 py-0.5 ${
                              sc.narration_audio_url
                                ? "bg-emerald-500/15 text-emerald-300"
                                : "bg-zinc-800 text-zinc-500"
                            }`}
                          >
                            {sc.narration_audio_url ? "Voice" : "No Voice"}
                          </span>
                          <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-zinc-300">
                            {sc.animation_mode === "ai_i2v" ? "AI I2V" : "3D Cam"}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Center: Live Three.js / Video Stage */}
        <div className="lg:col-span-5">
          <ThreeCinematicPreview
            scene={selectedScene}
            aspectRatio={project.aspect_ratio}
            isPlaying={isPlaying}
            progressInScene={progressInScene}
            subtitlesEnabled={project.subtitles_enabled}
            onTogglePlay={onTogglePlay}
            onStop={onStop}
          />
        </div>

        {/* Right: Multi-tab Scene Inspector */}
        <div className="rounded-2xl border border-zinc-800 bg-[#12151c] p-4 lg:col-span-4 flex flex-col max-h-[540px]">
          {!selectedScene ? (
            <div className="flex flex-1 items-center justify-center text-xs text-zinc-500">
              Select or add a scene to edit its properties.
            </div>
          ) : (
            <>
              <div className="mb-3 flex items-center justify-between gap-2 border-b border-zinc-800 pb-2.5">
                <div className="flex items-center gap-1">
                  {(
                    [
                      { id: "narrative", label: "Script & Prompts" },
                      { id: "visuals", label: "Visuals & Motion" },
                      { id: "audio", label: "Voice & SFX" },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setInspectorTab(t.id)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                        inspectorTab === t.id
                          ? "bg-violet-600 text-white"
                          : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  title="Delete scene"
                  onClick={() => {
                    if (window.confirm(`Delete "${selectedScene.title}"?`)) {
                      onDeleteScene(selectedScene.id);
                    }
                  }}
                  className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-rose-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="flex-1 space-y-3 overflow-y-auto pr-1 text-xs">
                {inspectorTab === "narrative" && (
                  <>
                    <div className="grid grid-cols-3 gap-2">
                      <div className="col-span-2">
                        <label className="mb-1 block text-[11px] text-zinc-400">Scene Title</label>
                        <input
                          value={selectedScene.title}
                          onChange={(e) =>
                            onUpdateScene(selectedScene.id, { title: e.target.value })
                          }
                          className="w-full rounded-lg border border-zinc-800 bg-[#0d1016] px-2.5 py-1.5 text-white"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] text-zinc-400">Duration (sec)</label>
                        <input
                          type="number"
                          min={1}
                          max={3600}
                          step={0.5}
                          value={selectedScene.estimated_duration_sec}
                          onChange={(e) =>
                            onUpdateScene(selectedScene.id, {
                              estimated_duration_sec: Math.max(1, Math.min(3600, Number(e.target.value) || 4)),
                            })
                          }
                          className="w-full rounded-lg border border-zinc-800 bg-[#0d1016] px-2.5 py-1.5 font-mono text-white"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-[11px] text-zinc-400">
                        Narration Text (Unicode / Hindi / English)
                      </label>
                      <textarea
                        rows={3}
                        value={selectedScene.narration_text}
                        onChange={(e) =>
                          onUpdateScene(selectedScene.id, { narration_text: e.target.value })
                        }
                        className="w-full rounded-lg border border-zinc-800 bg-[#0d1016] p-2 text-zinc-100"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-[11px] text-zinc-400">
                        Characters in Scene (Consistency Injection)
                      </label>
                      {project.characters.length === 0 ? (
                        <p className="text-[11px] text-zinc-500">
                          No characters in project yet. Add characters in the Character Library tab.
                        </p>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {project.characters.map((ch) => {
                            const checked = selectedScene.character_ids.includes(ch.id);
                            return (
                              <button
                                key={ch.id}
                                type="button"
                                onClick={() => toggleCharacterOnScene(ch.id)}
                                className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] ${
                                  checked
                                    ? "border-violet-500 bg-violet-500/20 text-violet-200"
                                    : "border-zinc-800 bg-[#0d1016] text-zinc-400"
                                }`}
                              >
                                {ch.name}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="mb-1 block text-[11px] text-zinc-400">
                        Background & Environment Description
                      </label>
                      <textarea
                        rows={2}
                        value={selectedScene.background_description}
                        onChange={(e) =>
                          onUpdateScene(selectedScene.id, { background_description: e.target.value })
                        }
                        className="w-full rounded-lg border border-zinc-800 bg-[#0d1016] p-2 text-zinc-200"
                      />
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <label className="text-[11px] text-zinc-400">Image Generation Prompt</label>
                        <button
                          type="button"
                          onClick={() => onRegenerateScene(selectedScene.id)}
                          className="inline-flex items-center gap-1 text-[11px] text-violet-400 hover:text-violet-300"
                        >
                          <RefreshCw className="h-3 w-3" />
                          <span>Rebuild Prompts</span>
                        </button>
                      </div>
                      <textarea
                        rows={3}
                        value={selectedScene.image_prompt}
                        onChange={(e) =>
                          onUpdateScene(selectedScene.id, { image_prompt: e.target.value })
                        }
                        className="w-full rounded-lg border border-zinc-800 bg-[#0d1016] p-2 text-zinc-200"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-[11px] text-zinc-400">
                        Image-to-Video Animation Prompt
                      </label>
                      <textarea
                        rows={2}
                        value={selectedScene.animation_prompt}
                        onChange={(e) =>
                          onUpdateScene(selectedScene.id, { animation_prompt: e.target.value })
                        }
                        className="w-full rounded-lg border border-zinc-800 bg-[#0d1016] p-2 text-zinc-200"
                      />
                    </div>
                  </>
                )}

                {inspectorTab === "visuals" && (
                  <>
                    {/* Scene Image Source: Upload or AI Generate */}
                    <div className="rounded-xl border border-zinc-800 bg-[#0d1016] p-3 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-zinc-200 flex items-center gap-1.5">
                          <ImageIcon className="h-3.5 w-3.5 text-violet-400" />
                          Scene Visual Asset
                        </span>
                        {(() => {
                          const badge = getImageStatusBadge(selectedScene);
                          return (
                            <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${badge.cls}`}>
                              {badge.label}
                              {selectedScene.image_url
                                ? selectedScene.image_source === "uploaded"
                                  ? " · Uploaded"
                                  : " · Generated"
                                : ""}
                            </span>
                          );
                        })()}
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-zinc-800">
                          <Upload className="h-3.5 w-3.5 text-emerald-400" />
                          <span>Upload Manual Image</span>
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) onUploadSceneImage(selectedScene.id, f);
                              e.target.value = "";
                            }}
                          />
                        </label>

                        <select
                          value={imageProvider}
                          onChange={(e) => setImageProvider(e.target.value)}
                          className="rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1 text-[11px] text-zinc-200"
                        >
                          <option value="comfyui">ComfyUI (Local)</option>
                          <option value="sd_webui">SD WebUI (Local)</option>
                          <option value="openai">OpenAI (API)</option>
                        </select>

                        <button
                          type="button"
                          disabled={Boolean(activeImageTask)}
                          onClick={() => onGenerateSceneImage(selectedScene.id, imageProvider)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                          <span>{activeImageTask ? `Generating ${activeImageTask.progress}%` : "Generate AI Image"}</span>
                        </button>
                      </div>

                      {selectedScene.image_error && (
                        <div className="flex items-start gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 p-2 text-[11px] text-rose-300">
                          <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                          <span>{selectedScene.image_error}</span>
                        </div>
                      )}
                    </div>

                    {/* Animation Mode Selector */}
                    <div className="rounded-xl border border-zinc-800 bg-[#0d1016] p-3 space-y-2.5">
                      <span className="block font-semibold text-zinc-200">Animation Mode</span>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateScene(selectedScene.id, { animation_mode: "cinematic_3d" })
                          }
                          className={`rounded-lg border p-2 text-left transition ${
                            selectedScene.animation_mode === "cinematic_3d"
                              ? "border-violet-500 bg-violet-500/15 text-white"
                              : "border-zinc-800 bg-zinc-950 text-zinc-400"
                          }`}
                        >
                          <div className="font-semibold">A. Cinematic 3D</div>
                          <div className="text-[10px] text-zinc-400">
                            Camera pan/zoom, parallax & VFX
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateScene(selectedScene.id, { animation_mode: "ai_i2v" })
                          }
                          className={`rounded-lg border p-2 text-left transition ${
                            selectedScene.animation_mode === "ai_i2v"
                              ? "border-emerald-500 bg-emerald-500/15 text-white"
                              : "border-zinc-800 bg-zinc-950 text-zinc-400"
                          }`}
                        >
                          <div className="font-semibold">B. AI Image-to-Video</div>
                          <div className="text-[10px] text-zinc-400">
                            Real video clip via SVD/I2V API
                          </div>
                        </button>
                      </div>

                      {selectedScene.animation_mode === "ai_i2v" && (
                        <div className="space-y-2 border-t border-zinc-800 pt-2">
                          <div className="flex items-center gap-2">
                            <select
                              value={i2vProvider}
                              onChange={(e) => setI2vProvider(e.target.value)}
                              className="flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-[11px] text-zinc-200"
                            >
                              <option value="comfyui_svd">ComfyUI SVD (Local)</option>
                              <option value="custom_http">Custom I2V API</option>
                            </select>
                            {activeI2VTask ? (
                              <button
                                type="button"
                                onClick={() => onCancelTask(activeI2VTask.id)}
                                className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1.5 text-[11px] font-semibold text-white"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                <span>Cancel ({activeI2VTask.progress}%)</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={!selectedScene.image_url}
                                onClick={() => onGenerateSceneI2V(selectedScene.id, i2vProvider)}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                              >
                                <Video className="h-3.5 w-3.5" />
                                <span>Generate AI Clip</span>
                              </button>
                            )}
                          </div>
                          {selectedScene.video_error && (
                            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2 text-[11px] text-amber-200">
                              {selectedScene.video_error}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Camera, Transition, Lighting & VFX */}
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="mb-1 flex items-center gap-1 text-[11px] text-zinc-400">
                          <Camera className="h-3 w-3" /> Camera Motion
                        </label>
                        <select
                          value={selectedScene.camera_movement}
                          onChange={(e) =>
                            onUpdateScene(selectedScene.id, { camera_movement: e.target.value })
                          }
                          className="w-full rounded-lg border border-zinc-800 bg-[#0d1016] px-2 py-1.5 text-white"
                        >
                          {CAMERA_OPTIONS.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 flex items-center gap-1 text-[11px] text-zinc-400">
                          <Film className="h-3 w-3" /> Transition
                        </label>
                        <select
                          value={selectedScene.transition}
                          onChange={(e) =>
                            onUpdateScene(selectedScene.id, { transition: e.target.value })
                          }
                          className="w-full rounded-lg border border-zinc-800 bg-[#0d1016] px-2 py-1.5 text-white"
                        >
                          {TRANSITIONS.map((tr) => (
                            <option key={tr.id} value={tr.id}>
                              {tr.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-[11px] text-zinc-400">Lighting Mood</label>
                      <input
                        value={selectedScene.lighting_vfx?.lighting || ""}
                        onChange={(e) =>
                          onUpdateScene(selectedScene.id, {
                            lighting_vfx: {
                              ...(selectedScene.lighting_vfx || {}),
                              lighting: e.target.value,
                              effects: selectedScene.lighting_vfx?.effects || [],
                            },
                          })
                        }
                        className="w-full rounded-lg border border-zinc-800 bg-[#0d1016] px-2.5 py-1.5 text-white"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-[11px] text-zinc-400">Atmospheric VFX Layers</label>
                      <div className="flex flex-wrap gap-1.5">
                        {VFX_OPTIONS.map((vfx) => {
                          const on = (selectedScene.lighting_vfx?.effects || []).includes(vfx.id);
                          return (
                            <button
                              key={vfx.id}
                              type="button"
                              onClick={() => toggleEffectOnScene(vfx.id)}
                              className={`rounded-lg border px-2 py-1 text-[11px] ${
                                on
                                  ? "border-violet-500 bg-violet-500/20 text-violet-200"
                                  : "border-zinc-800 bg-[#0d1016] text-zinc-400"
                              }`}
                            >
                              {vfx.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </>
                )}

                {inspectorTab === "audio" && (
                  <>
                    <div className="rounded-xl border border-zinc-800 bg-[#0d1016] p-3 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-zinc-200 flex items-center gap-1.5">
                          <Mic className="h-3.5 w-3.5 text-emerald-400" />
                          AI Voice & Narration
                        </span>
                        <span className="font-mono text-[10px] text-emerald-300">
                          {selectedScene.narration_duration_sec
                            ? `${selectedScene.narration_duration_sec}s · ${selectedScene.narration_audio_source}`
                            : selectedScene.narration_audio_source !== "none"
                            ? selectedScene.narration_audio_source
                            : "Not generated"}
                        </span>
                      </div>

                      {/* Provider, Language & Gender */}
                      <div className="grid grid-cols-3 gap-1.5">
                        <div>
                          <label className="mb-0.5 block text-[10px] text-zinc-400">Provider</label>
                          <select
                            value={ttsProvider}
                            onChange={(e) => setTtsProvider(e.target.value)}
                            className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-[11px] text-white"
                          >
                            <option value="auto">Auto (Edge Neural)</option>
                            <option value="edge_tts">Edge TTS (Hindi/EN)</option>
                            <option value="piper">Piper TTS (Local)</option>
                            <option value="windows_sapi">Windows SAPI</option>
                            <option value="espeak">eSpeak-NG</option>
                            <option value="elevenlabs">ElevenLabs API</option>
                          </select>
                        </div>
                        <div>
                          <label className="mb-0.5 block text-[10px] text-zinc-400">Language</label>
                          <select
                            value={ttsLanguage}
                            onChange={(e) => setTtsLanguage(e.target.value)}
                            className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-[11px] text-white"
                          >
                            <option value="Hindi">Hindi (हिन्दी)</option>
                            <option value="English">English</option>
                          </select>
                        </div>
                        <div>
                          <label className="mb-0.5 block text-[10px] text-zinc-400">Gender</label>
                          <select
                            value={ttsGender}
                            onChange={(e) =>
                              setTtsGender(e.target.value === "male" ? "male" : "female")
                            }
                            className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-[11px] text-white"
                          >
                            <option value="female">Female</option>
                            <option value="male">Male</option>
                          </select>
                        </div>
                      </div>

                      {/* Available Voice */}
                      <div>
                        <label className="mb-0.5 block text-[10px] text-zinc-400">
                          Available Voice
                        </label>
                        <select
                          value={ttsVoice}
                          onChange={(e) => setTtsVoice(e.target.value)}
                          className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-[11px] text-white"
                        >
                          {(filteredVoices.length
                            ? filteredVoices
                            : [{ id: "default", label: "Default Voice" }]
                          ).map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Speed, Pitch & Volume */}
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <div className="flex justify-between text-[10px] text-zinc-400">
                            <span>Speed</span>
                            <span className="font-mono">{ttsSpeed.toFixed(2)}x</span>
                          </div>
                          <input
                            type="range"
                            min={0.7}
                            max={1.4}
                            step={0.05}
                            value={ttsSpeed}
                            onChange={(e) => setTtsSpeed(Number(e.target.value))}
                            className="w-full accent-emerald-500"
                          />
                        </div>
                        <div>
                          <div className="flex justify-between text-[10px] text-zinc-400">
                            <span>Pitch</span>
                            <span className="font-mono">
                              {pitchSupported ? `${ttsPitchHz >= 0 ? "+" : ""}${ttsPitchHz}Hz` : "N/A"}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={-20}
                            max={20}
                            step={2}
                            disabled={!pitchSupported}
                            value={ttsPitchHz}
                            onChange={(e) => setTtsPitchHz(Number(e.target.value))}
                            className="w-full accent-violet-500 disabled:opacity-40"
                          />
                        </div>
                        <div>
                          <div className="flex justify-between text-[10px] text-zinc-400">
                            <span>Volume</span>
                            <span className="font-mono">{Math.round(ttsVoiceVolume * 100)}%</span>
                          </div>
                          <input
                            type="range"
                            min={0.5}
                            max={1.5}
                            step={0.05}
                            value={ttsVoiceVolume}
                            onChange={(e) => setTtsVoiceVolume(Number(e.target.value))}
                            className="w-full accent-emerald-500"
                          />
                        </div>
                      </div>

                      {/* Preview, Generate, Batch Generate, Upload */}
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          disabled={previewLoading}
                          onClick={handlePreviewVoice}
                          className="inline-flex items-center gap-1 rounded-lg border border-violet-500/40 bg-violet-500/15 px-2.5 py-1.5 text-[11px] font-medium text-violet-200 hover:bg-violet-500/25 disabled:opacity-50"
                        >
                          <Volume2 className="h-3.5 w-3.5" />
                          <span>{previewLoading ? "Loading..." : "Preview Voice"}</span>
                        </button>

                        <button
                          type="button"
                          disabled={ttsLoading || !selectedScene.narration_text.trim()}
                          onClick={handleRunTts}
                          className="flex-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                        >
                          {ttsLoading
                            ? "Generating..."
                            : selectedScene.narration_audio_url
                            ? "Regenerate Narration"
                            : "Generate Narration"}
                        </button>

                        <label className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-[11px] text-zinc-200 hover:bg-zinc-800">
                          <Upload className="h-3 w-3" />
                          <span>Upload</span>
                          <input
                            type="file"
                            accept="audio/*"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) onUploadNarration(selectedScene.id, f);
                              e.target.value = "";
                            }}
                          />
                        </label>
                      </div>

                      <button
                        type="button"
                        disabled={batchTtsLoading || project.scenes.length === 0}
                        onClick={handleBatchTts}
                        className="w-full rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50"
                      >
                        {batchTtsLoading
                          ? "Generating Narration Across All Scenes..."
                          : `Generate Narration for All Scenes (${project.scenes.length})`}
                      </button>

                      <audio ref={previewAudioRef} src={previewAudioUrl || undefined} className="hidden" />

                      {ttsError && (
                        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2 text-[11px] text-rose-300">
                          {ttsError}
                        </div>
                      )}

                      {selectedScene.narration_audio_url && (
                        <div className="space-y-1.5 rounded-lg border border-zinc-800 bg-zinc-950/70 p-2">
                          <div className="flex items-center justify-between text-[10px] text-zinc-400">
                            <button
                              type="button"
                              onClick={() => {
                                const el = sceneAudioRef.current;
                                if (!el) return;
                                if (el.paused) {
                                  el.play().catch(() => {});
                                } else {
                                  el.pause();
                                }
                              }}
                              className="inline-flex items-center gap-1 rounded bg-emerald-600/20 px-2 py-0.5 font-medium text-emerald-300 hover:bg-emerald-600/30"
                            >
                              {sceneAudioPlaying ? (
                                <>
                                  <Pause className="h-3 w-3" /> Pause Scene Audio
                                </>
                              ) : (
                                <>
                                  <Play className="h-3 w-3" /> Play Scene Audio
                                </>
                              )}
                            </button>
                            <span className="font-mono">
                              {selectedScene.narration_duration_sec
                                ? `${selectedScene.narration_duration_sec}s`
                                : "Ready"}
                            </span>
                          </div>
                          <audio
                            ref={sceneAudioRef}
                            controls
                            src={selectedScene.narration_audio_url}
                            onPlay={() => setSceneAudioPlaying(true)}
                            onPause={() => setSceneAudioPlaying(false)}
                            onEnded={() => setSceneAudioPlaying(false)}
                            className="w-full h-8"
                          />
                        </div>
                      )}
                    </div>

                    {/* Scene Sound Effects */}
                    <div className="rounded-xl border border-zinc-800 bg-[#0d1016] p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-zinc-200 flex items-center gap-1.5">
                          <Volume2 className="h-3.5 w-3.5 text-amber-400" />
                          Scene Sound Effect (SFX)
                        </span>
                        <label className="cursor-pointer rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-200 hover:bg-zinc-800">
                          Upload SFX
                          <input
                            type="file"
                            accept="audio/*"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) onUploadSfx(selectedScene.id, f);
                              e.target.value = "";
                            }}
                          />
                        </label>
                      </div>
                      <div>
                        <div className="flex justify-between text-[11px] text-zinc-400">
                          <span>SFX Volume</span>
                          <span>{Math.round(selectedScene.sfx_volume * 100)}%</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={1.2}
                          step={0.05}
                          value={selectedScene.sfx_volume}
                          onChange={(e) =>
                            onUpdateScene(selectedScene.id, { sfx_volume: Number(e.target.value) })
                          }
                          className="w-full accent-amber-400"
                        />
                      </div>
                      {selectedScene.sfx_audio_url && (
                        <audio controls src={selectedScene.sfx_audio_url} className="w-full h-8" />
                      )}
                    </div>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Bottom NLE Timeline */}
      <TimelineEditor
        project={project}
        selectedSceneId={selectedScene?.id || null}
        isPlaying={isPlaying}
        playheadSec={playheadSec}
        onSelectScene={onSelectScene}
        onTogglePlay={onTogglePlay}
        onStop={onStop}
        onSeek={onSeek}
        onReorderScenes={onReorderScenes}
        onUpdateScene={onUpdateScene}
        onRegenerateScene={onRegenerateScene}
        onSyncDurations={onSyncDurations}
      />
    </div>
  );
};
