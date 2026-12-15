import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  Cpu,
  Download,
  FileText,
  Film,
  Music,
  RefreshCw,
  ShieldCheck,
  Upload,
  XCircle,
  AlertTriangle,
} from "lucide-react";
import { studioApi } from "../api/client";
import type {
  BackgroundTask,
  HardwareEngineReport,
  ProjectDetail,
  ProviderStatusResponse,
} from "../types/studio";

interface ExportAndProvidersPanelProps {
  project: ProjectDetail | null;
  providerStatus: ProviderStatusResponse | null;
  tasks: BackgroundTask[];
  onPatchProject: (patch: Record<string, unknown>) => Promise<void>;
  onUploadBgm: (file: File) => Promise<void>;
  onGeneratePresetBgm: (presetId: string) => Promise<void>;
  onStartExport: () => Promise<void>;
  onCancelTask: (taskId: string) => Promise<void>;
  onRefreshProviders: () => Promise<void>;
}

export const ExportAndProvidersPanel: React.FC<ExportAndProvidersPanelProps> = ({
  project,
  providerStatus,
  tasks,
  onPatchProject,
  onUploadBgm,
  onGeneratePresetBgm,
  onStartExport,
  onCancelTask,
  onRefreshProviders,
}) => {
  const [selectedBgmPreset, setSelectedBgmPreset] = useState("ambient_cinematic");
  const [bgmBusy, setBgmBusy] = useState(false);
  const [exportErr, setExportErr] = useState<string | null>(null);
  const [hwReport, setHwReport] = useState<HardwareEngineReport | null>(null);

  useEffect(() => {
    studioApi.getLocalHardwareReport().then(setHwReport).catch(() => {});
  }, []);

  const activeExportTask = project
    ? tasks.find(
        (t) =>
          t.task_type === "render_export" &&
          (t.status === "queued" || t.status === "running"),
      )
    : undefined;

  const latestExportTask = project
    ? tasks.find((t) => t.task_type === "render_export")
    : undefined;

  const handleSynthBgm = async () => {
    setBgmBusy(true);
    try {
      await onGeneratePresetBgm(selectedBgmPreset);
    } finally {
      setBgmBusy(false);
    }
  };

  const handleExportClick = async () => {
    setExportErr(null);
    try {
      await onStartExport();
    } catch (err) {
      setExportErr(err instanceof Error ? err.message : "Failed to start export.");
    }
  };

  return (
    <div className="space-y-6">
      {project && (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Audio Mixing & Subtitles + Export Settings */}
          <div className="space-y-5 lg:col-span-6">
            <div className="rounded-2xl border border-zinc-800 bg-[#12151c] p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Music className="h-4 w-4 text-amber-400" />
                <h2 className="text-base font-semibold text-white">Audio Mixing, Music & Subtitles</h2>
              </div>

              {/* BGM Controls */}
              <div className="rounded-xl border border-zinc-800 bg-[#0d1016] p-3.5 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-zinc-200">Background Music Track</span>
                  <span className="text-[11px] text-amber-300">
                    {project.bgm_label || "None attached"}
                  </span>
                </div>

                <div className="flex flex-wrap gap-2">
                  <select
                    value={selectedBgmPreset}
                    onChange={(e) => setSelectedBgmPreset(e.target.value)}
                    className="flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-white"
                  >
                    {(providerStatus?.music_presets || []).map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={bgmBusy}
                    onClick={handleSynthBgm}
                    className="rounded-lg bg-amber-500/20 px-3 py-1.5 text-xs font-medium text-amber-300 hover:bg-amber-500 hover:text-black disabled:opacity-50"
                  >
                    {bgmBusy ? "Synthesizing..." : "Create Underscore"}
                  </button>
                  <label className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800">
                    <Upload className="h-3.5 w-3.5" />
                    <span>Upload Audio</span>
                    <input
                      type="file"
                      accept="audio/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) onUploadBgm(f);
                        e.target.value = "";
                      }}
                    />
                  </label>
                </div>

                {project.bgm_track_url && (
                  <audio controls src={project.bgm_track_url} className="w-full h-8" />
                )}

                <div className="grid grid-cols-2 gap-4 pt-1 text-xs">
                  <div>
                    <div className="flex justify-between text-zinc-400">
                      <span>Narration Volume</span>
                      <span className="font-mono">{Math.round(project.narration_volume * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1.5}
                      step={0.05}
                      value={project.narration_volume}
                      onChange={(e) =>
                        onPatchProject({ narration_volume: Number(e.target.value) })
                      }
                      className="w-full accent-emerald-500"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-zinc-400">
                      <span>Music Volume (Auto-ducked)</span>
                      <span className="font-mono">{Math.round(project.bgm_volume * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={0.8}
                      step={0.02}
                      value={project.bgm_volume}
                      onChange={(e) => onPatchProject({ bgm_volume: Number(e.target.value) })}
                      className="w-full accent-amber-400"
                    />
                  </div>
                </div>
              </div>

              {/* Subtitles */}
              <div className="rounded-xl border border-zinc-800 bg-[#0d1016] p-3.5 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-zinc-200">Synchronized Subtitles</span>
                  <div className="flex items-center gap-2">
                    <a
                      href={`/api/projects/${project.id}/subtitles.srt`}
                      download
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 px-2 py-1 text-[11px] text-zinc-200 hover:bg-zinc-800"
                    >
                      <FileText className="h-3 w-3" /> .SRT
                    </a>
                    <a
                      href={`/api/projects/${project.id}/subtitles.vtt`}
                      download
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 px-2 py-1 text-[11px] text-zinc-200 hover:bg-zinc-800"
                    >
                      <FileText className="h-3 w-3" /> .VTT
                    </a>
                  </div>
                </div>

                <label className="flex items-center gap-2 text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={project.subtitles_enabled}
                    onChange={(e) => onPatchProject({ subtitles_enabled: e.target.checked })}
                    className="accent-violet-500"
                  />
                  <span>Enable synchronized subtitles</span>
                </label>

                <label className="flex items-center gap-2 text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!project.subtitles_enabled}
                    checked={project.burn_subtitles}
                    onChange={(e) => onPatchProject({ burn_subtitles: e.target.checked })}
                    className="accent-violet-500"
                  />
                  <span>Burn subtitles directly into MP4 video via FFmpeg</span>
                </label>
              </div>
            </div>

            {/* Export Resolution & Render Trigger */}
            <div className="rounded-2xl border border-zinc-800 bg-[#12151c] p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Film className="h-4 w-4 text-violet-400" />
                <h2 className="text-base font-semibold text-white">FFmpeg Video Export (H.264 MP4)</h2>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="mb-1 block text-zinc-400">Format Preset</label>
                  <select
                    value={project.format_preset}
                    onChange={(e) => onPatchProject({ format_preset: e.target.value })}
                    className="w-full rounded-xl border border-zinc-800 bg-[#0d1016] px-3 py-2 text-white"
                  >
                    <option value="instagram_reels">Instagram Reels (1080×1920 · 9:16)</option>
                    <option value="youtube_shorts">YouTube Shorts (1080×1920 · 9:16)</option>
                    <option value="youtube_landscape">YouTube Landscape (1920×1080 · 16:9)</option>
                    <option value="custom">Custom Resolution</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-zinc-400">Frame Rate</label>
                  <select
                    value={project.fps}
                    onChange={(e) => onPatchProject({ fps: Number(e.target.value) })}
                    className="w-full rounded-xl border border-zinc-800 bg-[#0d1016] px-3 py-2 text-white"
                  >
                    <option value={24}>24 FPS</option>
                    <option value={30}>30 FPS</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="mb-1 block text-zinc-400">Width (px)</label>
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
                    className="w-full rounded-xl border border-zinc-800 bg-[#0d1016] px-3 py-2 font-mono text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-zinc-400">Height (px)</label>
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
                    className="w-full rounded-xl border border-zinc-800 bg-[#0d1016] px-3 py-2 font-mono text-white"
                  />
                </div>
              </div>

              {exportErr && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300">
                  {exportErr}
                </div>
              )}

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  disabled={Boolean(activeExportTask) || project.scenes.length === 0 || !providerStatus?.ffmpeg.available}
                  onClick={handleExportClick}
                  className="flex-1 rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
                >
                  {activeExportTask
                    ? `Rendering MP4 (${activeExportTask.progress}%)...`
                    : "Render Final Video (MP4)"}
                </button>
                {activeExportTask && (
                  <button
                    type="button"
                    onClick={() => onCancelTask(activeExportTask.id)}
                    className="inline-flex items-center gap-1 rounded-xl bg-rose-600 px-3 py-2.5 text-xs font-semibold text-white"
                  >
                    <XCircle className="h-4 w-4" /> Cancel
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Right: Render Progress, Logs & Final Video Preview */}
          <div className="space-y-5 lg:col-span-6">
            <div className="rounded-2xl border border-zinc-800 bg-[#12151c] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-white">Render Monitor & Final Video</h2>
                <span className="font-mono text-xs text-zinc-400">
                  Status: {project.render_status.toUpperCase()}
                </span>
              </div>

              {latestExportTask && (
                <div className="space-y-2 rounded-xl border border-zinc-800 bg-[#0d1016] p-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-zinc-300">
                      Job {latestExportTask.id.slice(0, 8)} · {latestExportTask.status}
                    </span>
                    <span className="font-mono text-violet-300">{latestExportTask.progress}%</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-800">
                    <div
                      className={`h-full transition-all ${
                        latestExportTask.status === "failed"
                          ? "bg-rose-500"
                          : latestExportTask.status === "completed"
                          ? "bg-emerald-500"
                          : "bg-violet-500"
                      }`}
                      style={{ width: `${latestExportTask.progress}%` }}
                    />
                  </div>
                  {latestExportTask.error_message && (
                    <p className="text-xs text-rose-400">{latestExportTask.error_message}</p>
                  )}
                  <div className="max-h-36 overflow-y-auto rounded-lg bg-black/50 p-2 font-mono text-[10px] text-zinc-400 space-y-0.5">
                    {latestExportTask.logs.map((line, i) => (
                      <div key={i}>{line}</div>
                    ))}
                  </div>
                </div>
              )}

              {project.latest_export_url ? (
                <div className="space-y-3">
                  <video
                    controls
                    src={project.latest_export_url}
                    className="max-h-80 w-full rounded-xl border border-zinc-800 bg-black"
                  />
                  <div className="flex flex-wrap gap-2">
                    <a
                      href={project.latest_export_url}
                      download={`${project.title.replace(/\s+/g, "_")}.mp4`}
                      className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-500"
                    >
                      <Download className="h-4 w-4" />
                      <span>Download Final MP4</span>
                    </a>
                    {project.latest_srt_url && (
                      <a
                        href={project.latest_srt_url}
                        download
                        className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 px-3 py-2 text-xs text-zinc-200 hover:bg-zinc-800"
                      >
                        <FileText className="h-4 w-4" />
                        <span>Download Exported .SRT</span>
                      </a>
                    )}
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-zinc-800 p-10 text-center text-xs text-zinc-500">
                  No final MP4 exported yet for this project. Click "Render Final Video (MP4)" to compile scenes, voice, music, and subtitles with FFmpeg.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* AI Provider Abstraction Status Matrix */}
      <div className="rounded-2xl border border-zinc-800 bg-[#12151c] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-emerald-400" />
              <h2 className="text-base font-semibold text-white">AI Providers & Local Engine Status</h2>
            </div>
            <p className="mt-0.5 text-xs text-zinc-400">
              Honest live availability check. Features requiring an external server (ComfyUI, Ollama, ElevenLabs) show exact configuration keys when offline.
            </p>
          </div>
          <button
            type="button"
            onClick={onRefreshProviders}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Re-check Providers</span>
          </button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div className="rounded-xl border border-zinc-800 bg-[#0d1016] p-3.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-white">FFmpeg Video Renderer</span>
              {providerStatus?.ffmpeg.available ? (
                <span className="inline-flex items-center gap-1 text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Ready
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-rose-400">
                  <AlertTriangle className="h-3.5 w-3.5" /> Missing
                </span>
              )}
            </div>
            <p className="mt-1 truncate font-mono text-[10px] text-zinc-500">
              {providerStatus?.ffmpeg.path || "Install FFmpeg on PATH"}
            </p>
          </div>

          {(providerStatus?.providers || []).map((p) => (
            <div key={p.id} className="rounded-xl border border-zinc-800 bg-[#0d1016] p-3.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-white">{p.name}</span>
                {p.available ? (
                  <span className="inline-flex items-center gap-1 text-emerald-400 shrink-0">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Ready
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-amber-400 shrink-0">
                    <AlertTriangle className="h-3.5 w-3.5" /> Offline
                  </span>
                )}
              </div>
              <p className="mt-1 text-[11px] text-zinc-400">{p.detail}</p>
              {p.requires_env.length > 0 && (
                <p className="mt-1.5 font-mono text-[10px] text-zinc-500">
                  Env: {p.requires_env.join(", ")}
                </p>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Hardware Compatibility & Model Licensing Audit */}
      {hwReport && (
        <div className="rounded-2xl border border-zinc-800 bg-[#12151c] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-violet-400" />
              <h2 className="text-base font-semibold text-white">
                Local Hardware Compatibility & Model Licenses
              </h2>
            </div>
            <span className="font-mono text-xs text-zinc-400">
              {hwReport.cpu.cores} Threads · {hwReport.memory.total_gb} GB RAM · {hwReport.disk.free_gb} GB Free
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-3 text-xs">
            <div className="rounded-xl border border-zinc-800 bg-[#0d1016] p-3">
              <div className="text-zinc-400">NVIDIA CUDA / VRAM</div>
              <div className="mt-1 font-semibold text-white">
                {hwReport.gpu.has_nvidia_gpu
                  ? `${hwReport.gpu.gpu_name} (${hwReport.gpu.vram_total_mb} MB)`
                  : "None detected (CPU Fallback)"}
              </div>
              <div className="mt-0.5 text-[11px] text-zinc-400">
                FP16: {hwReport.gpu.fp16_supported ? "Supported" : "Unavailable"}
              </div>
            </div>

            <div className="rounded-xl border border-zinc-800 bg-[#0d1016] p-3">
              <div className="text-zinc-400">MuseTalk 1.5 Local Worker</div>
              <div className="mt-1 font-semibold text-white">
                {hwReport.musetalk.weights_ready ? "Weights Downloaded" : "Weights Not Downloaded"}
              </div>
              <div className="mt-0.5 text-[11px] text-zinc-400">
                Python 3.10 Venv: {hwReport.musetalk.venv310_ready ? "Ready" : "Not Installed"}
              </div>
            </div>

            <div className="rounded-xl border border-zinc-800 bg-[#0d1016] p-3">
              <div className="text-zinc-400">CPU / RAM Warnings</div>
              <div className="mt-1 text-[11px] text-amber-300">
                {hwReport.warnings.length
                  ? hwReport.warnings[0]
                  : "Hardware meets CUDA GPU FP16 requirements."}
              </div>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3 text-xs">
            {hwReport.licenses.map((lic) => (
              <div
                key={lic.id}
                className={`rounded-xl border p-3 ${
                  lic.commercial_allowed
                    ? "border-emerald-500/30 bg-emerald-500/5"
                    : "border-rose-500/30 bg-rose-500/5"
                }`}
              >
                <div className="flex items-center justify-between font-semibold text-white">
                  <span>{lic.name}</span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] ${
                      lic.enabled ? "bg-emerald-500/20 text-emerald-300" : "bg-rose-500/20 text-rose-300"
                    }`}
                  >
                    {lic.enabled ? "Enabled" : "Restricted"}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-zinc-300">Code: {lic.code_license}</p>
                <p className="text-[11px] text-zinc-400">Weights: {lic.weights_license}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
