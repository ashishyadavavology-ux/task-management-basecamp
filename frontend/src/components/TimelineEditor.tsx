import React, { useState } from "react";
import {
  Captions,
  GripVertical,
  Music,
  Pause,
  Play,
  Square,
  Volume2,
  RefreshCw,
} from "lucide-react";
import type { ProjectDetail, Scene } from "../types/studio";

interface TimelineEditorProps {
  project: ProjectDetail;
  selectedSceneId: string | null;
  isPlaying: boolean;
  playheadSec: number;
  onSelectScene: (sceneId: string) => void;
  onTogglePlay: () => void;
  onStop: () => void;
  onSeek: (sec: number) => void;
  onReorderScenes: (sceneIds: string[]) => Promise<void>;
  onUpdateScene: (sceneId: string, patch: Record<string, unknown>) => Promise<void>;
  onRegenerateScene: (sceneId: string) => Promise<void>;
  onSyncDurations?: () => Promise<void>;
}

function formatTimecode(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = (sec % 60).toFixed(1).padStart(4, "0");
  return `${String(m).padStart(2, "0")}:${s}`;
}

export const TimelineEditor: React.FC<TimelineEditorProps> = ({
  project,
  selectedSceneId,
  isPlaying,
  playheadSec,
  onSelectScene,
  onTogglePlay,
  onStop,
  onSeek,
  onReorderScenes,
  onUpdateScene,
  onRegenerateScene,
  onSyncDurations,
}) => {
  const [dragId, setDragId] = useState<string | null>(null);
  const totalSec = Math.max(
    1,
    project.scenes.reduce((acc, sc) => acc + sc.effective_duration_sec, 0),
  );

  const handleDrop = async (targetId: string) => {
    if (!dragId || dragId === targetId) return;
    const ids = project.scenes.map((s) => s.id);
    const fromIdx = ids.indexOf(dragId);
    const toIdx = ids.indexOf(targetId);
    if (fromIdx < 0 || toIdx < 0) return;
    ids.splice(fromIdx, 1);
    ids.splice(toIdx, 0, dragId);
    setDragId(null);
    await onReorderScenes(ids);
  };

  let cursor = 0;
  const sceneOffsets = project.scenes.map((sc) => {
    const start = cursor;
    cursor += sc.effective_duration_sec;
    return { scene: sc, start, end: cursor };
  });

  return (
    <div className="rounded-2xl border border-zinc-800 bg-[#11141b] p-4 space-y-3">
      {/* Transport & Total Duration Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 pb-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onTogglePlay}
            className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-500"
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            <span>{isPlaying ? "Pause" : "Preview Timeline"}</span>
          </button>
          <button
            type="button"
            onClick={onStop}
            className="rounded-lg border border-zinc-700 bg-zinc-900 p-1.5 text-zinc-300 hover:text-white"
            title="Stop & rewind"
          >
            <Square className="h-3.5 w-3.5" />
          </button>
          <span className="ml-2 font-mono text-xs text-zinc-300">
            {formatTimecode(playheadSec)} / {formatTimecode(totalSec)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span className="text-zinc-400">
            Target: <strong className="text-zinc-200">{project.target_duration_sec}s</strong>
          </span>
          <span
            className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] ${
              Math.abs(totalSec - project.target_duration_sec) <= 0.5
                ? "bg-emerald-500/15 text-emerald-300"
                : "bg-amber-500/15 text-amber-300"
            }`}
          >
            Timeline: {totalSec.toFixed(1)}s
          </span>
          {onSyncDurations &&
            project.scenes.length > 0 &&
            Math.abs(totalSec - project.target_duration_sec) > 0.3 && (
              <button
                type="button"
                onClick={onSyncDurations}
                className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-200 hover:bg-amber-500/20"
              >
                <RefreshCw className="h-3 w-3" />
                <span>Sync to {project.target_duration_sec}s</span>
              </button>
            )}
        </div>
      </div>

      {/* Scrub Slider */}
      <input
        type="range"
        min={0}
        max={totalSec}
        step={0.1}
        value={Math.min(playheadSec, totalSec)}
        onChange={(e) => onSeek(Number(e.target.value))}
        className="w-full accent-violet-500 h-1.5 cursor-pointer"
      />

      {project.scenes.length === 0 ? (
        <div className="py-6 text-center text-xs text-zinc-500">
          Timeline is empty. Generate scenes from your story or click "+ Add Scene".
        </div>
      ) : (
        <div className="space-y-2 overflow-x-auto pb-1">
          {/* Video / Scene Track */}
          <div className="flex min-w-max items-stretch gap-1.5">
            <div className="flex w-28 shrink-0 items-center text-[11px] font-medium text-zinc-400">
              V1 · Scenes
            </div>
            {sceneOffsets.map(({ scene, start, end }) => {
              const widthPx = Math.max(136, Math.round(scene.effective_duration_sec * 18));
              const isSelected = scene.id === selectedSceneId;
              const isActivePlayhead = playheadSec >= start && playheadSec < end;
              return (
                <div
                  key={scene.id}
                  draggable
                  onDragStart={() => setDragId(scene.id)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => handleDrop(scene.id)}
                  onClick={() => {
                    onSelectScene(scene.id);
                    onSeek(start);
                  }}
                  style={{ width: `${widthPx}px` }}
                  className={`group relative flex shrink-0 cursor-pointer flex-col justify-between rounded-xl border p-2 transition ${
                    isSelected
                      ? "border-violet-500 bg-violet-950/30"
                      : isActivePlayhead
                      ? "border-emerald-500/70 bg-zinc-900"
                      : "border-zinc-800 bg-[#171b24] hover:border-zinc-700"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1 min-w-0">
                      <GripVertical className="h-3 w-3 shrink-0 text-zinc-500 cursor-grab" />
                      <span className="truncate text-[11px] font-semibold text-white">
                        {scene.order_index + 1}. {scene.title}
                      </span>
                    </div>
                    <button
                      type="button"
                      title="Regenerate scene prompts"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRegenerateScene(scene.id);
                      }}
                      className="opacity-0 group-hover:opacity-100 rounded p-0.5 text-zinc-400 hover:text-white"
                    >
                      <RefreshCw className="h-3 w-3" />
                    </button>
                  </div>

                  <div className="mt-1.5 flex items-center gap-2">
                    {scene.image_url ? (
                      <img
                        src={scene.image_url}
                        alt={scene.title}
                        className="h-9 w-12 rounded object-cover border border-zinc-700"
                      />
                    ) : (
                      <div className="flex h-9 w-12 items-center justify-center rounded bg-zinc-900 text-[9px] text-zinc-500 border border-zinc-800">
                        No img
                      </div>
                    )}
                    <div className="min-w-0 flex-1 text-[10px] text-zinc-400">
                      <div className="font-mono text-zinc-200">{scene.effective_duration_sec}s</div>
                      <div className="truncate">{scene.transition}</div>
                    </div>
                  </div>

                  {/* Trim end quick control */}
                  <div className="mt-1.5 flex items-center justify-between gap-1 text-[10px] text-zinc-500">
                    <span>Trim End:</span>
                    <input
                      type="number"
                      min={1}
                      max={180}
                      step={0.5}
                      value={scene.trim_end_sec ?? scene.estimated_duration_sec}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) =>
                        onUpdateScene(scene.id, {
                          trim_end_sec: Math.max(1, Number(e.target.value) || scene.estimated_duration_sec),
                        })
                      }
                      className="w-14 rounded border border-zinc-800 bg-[#0d1016] px-1 py-0.5 font-mono text-[10px] text-zinc-200"
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Narration Audio Track */}
          <div className="flex min-w-max items-center gap-1.5">
            <div className="flex w-28 shrink-0 items-center gap-1 text-[11px] font-medium text-zinc-400">
              <Volume2 className="h-3 w-3 text-emerald-400" />
              <span>A1 · Voice</span>
            </div>
            {sceneOffsets.map(({ scene }) => {
              const widthPx = Math.max(136, Math.round(scene.effective_duration_sec * 18));
              return (
                <div
                  key={scene.id}
                  style={{ width: `${widthPx}px` }}
                  className={`shrink-0 rounded-lg border px-2 py-1 text-[10px] ${
                    scene.narration_audio_url
                      ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                      : "border-zinc-800/80 bg-zinc-900/50 text-zinc-500"
                  }`}
                >
                  {scene.narration_audio_url
                    ? `Audio (${scene.narration_duration_sec ?? scene.effective_duration_sec}s)`
                    : "No narration audio"}
                </div>
              );
            })}
          </div>

          {/* Subtitle Track */}
          <div className="flex min-w-max items-center gap-1.5">
            <div className="flex w-28 shrink-0 items-center gap-1 text-[11px] font-medium text-zinc-400">
              <Captions className="h-3 w-3 text-violet-400" />
              <span>S1 · Subtitles</span>
            </div>
            {sceneOffsets.map(({ scene }) => {
              const widthPx = Math.max(136, Math.round(scene.effective_duration_sec * 18));
              return (
                <div
                  key={scene.id}
                  style={{ width: `${widthPx}px` }}
                  className="shrink-0 truncate rounded-lg border border-zinc-800 bg-[#141822] px-2 py-1 text-[10px] text-zinc-300"
                >
                  {project.subtitles_enabled ? scene.narration_text || "(empty)" : "Subtitles disabled"}
                </div>
              );
            })}
          </div>

          {/* Background Music Track */}
          <div className="flex min-w-max items-center gap-1.5">
            <div className="flex w-28 shrink-0 items-center gap-1 text-[11px] font-medium text-zinc-400">
              <Music className="h-3 w-3 text-amber-400" />
              <span>A2 · BGM</span>
            </div>
            <div
              style={{
                width: `${sceneOffsets.reduce(
                  (sum, item) => sum + Math.max(136, Math.round(item.scene.effective_duration_sec * 18)) + 6,
                  -6,
                )}px`,
              }}
              className={`rounded-lg border px-3 py-1 text-[11px] ${
                project.bgm_track_url
                  ? "border-amber-500/40 bg-amber-500/10 text-amber-200"
                  : "border-zinc-800 bg-zinc-900/40 text-zinc-500"
              }`}
            >
              {project.bgm_track_url
                ? `${project.bgm_label || "Background Music"} · Volume ${Math.round(
                    project.bgm_volume * 100,
                  )}% (auto-ducked under narration)`
                : "No background music attached (configure in Export & Audio tab)"}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
