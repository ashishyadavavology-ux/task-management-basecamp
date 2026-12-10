import { useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  Sun,
  Moon,
  Sunrise,
  Sunset,
  CloudRain,
  Volume2,
  VolumeX,
  RotateCcw,
  Maximize2,
  Minimize2,
  Settings2,
  ArrowLeft,
  Sparkles,
  Smartphone,
  Monitor,
  Video,
  Square,
} from "lucide-react";
import { ENVIRONMENT_PRESETS, EnvironmentPreset, QualityTier, ShivaSceneSettings } from "./types";

interface ShivaUIProps {
  settings: ShivaSceneSettings;
  isFullscreen: boolean;
  isPortrait: boolean;
  isRecording: boolean;
  recordingSeconds: number;
  onSelectEnvironment: (env: EnvironmentPreset) => void;
  onToggleDayNight: () => void;
  onToggleSound: () => void;
  onVolumeChange: (vol: number) => void;
  onQualityChange: (q: QualityTier) => void;
  onToggleAutoDrift: () => void;
  onResetCamera: () => void;
  onToggleFullscreen: () => void;
  onTogglePortrait: () => void;
  onToggleRecord: () => void;
}

const ENV_ICONS: Record<EnvironmentPreset, typeof Sun> = {
  morning: Sunrise,
  afternoon: Sun,
  evening: Sunset,
  night: Moon,
  rain: CloudRain,
};

export function ShivaUI({
  settings,
  isFullscreen,
  isPortrait,
  isRecording,
  recordingSeconds,
  onSelectEnvironment,
  onToggleDayNight,
  onToggleSound,
  onVolumeChange,
  onQualityChange,
  onToggleAutoDrift,
  onResetCamera,
  onToggleFullscreen,
  onTogglePortrait,
  onToggleRecord,
}: ShivaUIProps) {
  const [showSettings, setShowSettings] = useState(false);
  const activePreset = ENVIRONMENT_PRESETS[settings.environment];
  const isNight = settings.environment === "night";

  const formatTime = (sec: number) => {
    const m = Math.floor(sec / 60)
      .toString()
      .padStart(2, "0");
    const s = (sec % 60).toString().padStart(2, "0");
    return `${m}:${s}`;
  };

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-4 sm:p-6">
      {/* Top Bar */}
      <div className="flex items-start justify-between gap-4">
        {/* Title & Back Link */}
        <div className="pointer-events-auto flex items-center gap-3">
          <Link
            to="/"
            className="flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-black/30 text-white/80 backdrop-blur-md transition hover:bg-black/50 hover:text-white"
            title="Return to Basecamp"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="rounded-2xl border border-white/15 bg-black/30 px-4 py-2 text-white backdrop-blur-md">
            <div className="flex items-center gap-2">
              <span className="text-amber-300">ॐ</span>
              <h1 className="text-sm font-semibold tracking-wide sm:text-base">Mount Kailash</h1>
            </div>
            <p className="text-[11px] text-white/70">
              {activePreset.label} · {activePreset.subtitle}
            </p>
          </div>
        </div>

        {/* Top-Right Quick Controls */}
        <div className="pointer-events-auto relative flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={onTogglePortrait}
            className={`flex h-10 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium backdrop-blur-md transition ${
              isPortrait
                ? "border-amber-300/40 bg-amber-400/20 text-amber-100"
                : "border-white/15 bg-black/30 text-white/85 hover:bg-black/50"
            }`}
            title={isPortrait ? "Switch to Wide Fullscreen" : "Switch to 9:16 Reels / Portrait"}
          >
            {isPortrait ? <Monitor className="h-4 w-4" /> : <Smartphone className="h-4 w-4" />}
            <span className="hidden sm:inline">{isPortrait ? "Wide" : "9:16"}</span>
          </button>

          <button
            type="button"
            onClick={onToggleRecord}
            className={`flex h-10 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium backdrop-blur-md transition ${
              isRecording
                ? "border-red-400/60 bg-red-500/30 text-red-100 animate-pulse"
                : "border-white/15 bg-black/30 text-white/85 hover:bg-black/50"
            }`}
            title={isRecording ? "Stop & Download Video" : "Record Clean 3D Video"}
          >
            {isRecording ? (
              <>
                <Square className="h-3.5 w-3.5 fill-current" />
                <span>REC {formatTime(recordingSeconds)}</span>
              </>
            ) : (
              <>
                <Video className="h-4 w-4 text-rose-300" />
                <span className="hidden sm:inline">Record Video</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onToggleDayNight}
            className="flex h-10 items-center gap-1.5 rounded-full border border-white/15 bg-black/30 px-3.5 text-xs font-medium text-white/90 backdrop-blur-md transition hover:bg-black/50"
            title={isNight ? "Switch to Daylight" : "Switch to Moonlight"}
          >
            {isNight ? <Sun className="h-4 w-4 text-amber-300" /> : <Moon className="h-4 w-4 text-sky-300" />}
            <span className="hidden sm:inline">{isNight ? "Day" : "Night"}</span>
          </button>

          <button
            type="button"
            onClick={onToggleSound}
            className={`flex h-10 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium backdrop-blur-md transition ${
              settings.soundEnabled
                ? "border-amber-300/40 bg-amber-400/20 text-amber-100"
                : "border-white/15 bg-black/30 text-white/85 hover:bg-black/50"
            }`}
            title={settings.soundEnabled ? "Mute ambient audio" : "Play devotional soundscape"}
          >
            {settings.soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            <span className="hidden sm:inline">{settings.soundEnabled ? "Sound On" : "Sound Off"}</span>
          </button>

          <button
            type="button"
            onClick={onResetCamera}
            className="flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-black/30 text-white/85 backdrop-blur-md transition hover:bg-black/50 hover:text-white"
            title="Reset Camera"
          >
            <RotateCcw className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onToggleFullscreen}
            className="flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-black/30 text-white/85 backdrop-blur-md transition hover:bg-black/50 hover:text-white"
            title={isFullscreen ? "Exit Fullscreen" : "Enter Fullscreen"}
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={() => setShowSettings((prev) => !prev)}
            className={`flex h-10 w-10 items-center justify-center rounded-full border backdrop-blur-md transition ${
              showSettings
                ? "border-amber-300/40 bg-amber-400/20 text-amber-100"
                : "border-white/15 bg-black/30 text-white/85 hover:bg-black/50"
            }`}
            title="Scene Settings"
          >
            <Settings2 className="h-4 w-4" />
          </button>

          {/* Compact Settings Panel */}
          {showSettings && (
            <div className="absolute right-0 top-12 w-64 rounded-2xl border border-white/15 bg-slate-950/80 p-4 text-white shadow-2xl backdrop-blur-xl">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-white/75">
                  Sanctuary Settings
                </span>
                <Sparkles className="h-3.5 w-3.5 text-amber-300" />
              </div>

              <div className="space-y-3.5 text-xs">
                <div>
                  <label className="mb-1.5 block text-white/70">Graphics Quality</label>
                  <div className="grid grid-cols-3 gap-1 rounded-xl bg-white/5 p-1">
                    {(["auto", "high", "low"] as QualityTier[]).map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => onQualityChange(q)}
                        className={`rounded-lg py-1.5 capitalize transition ${
                          settings.quality === q
                            ? "bg-amber-400/25 font-medium text-amber-100"
                            : "text-white/65 hover:text-white"
                        }`}
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-white/75">Gentle Camera Drift</span>
                  <button
                    type="button"
                    onClick={onToggleAutoDrift}
                    className={`rounded-full px-3 py-1 text-[11px] font-medium transition ${
                      settings.autoDrift
                        ? "bg-amber-400/25 text-amber-100"
                        : "bg-white/10 text-white/60"
                    }`}
                  >
                    {settings.autoDrift ? "On" : "Off"}
                  </button>
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between text-white/70">
                    <span>Audio Volume</span>
                    <span>{Math.round(settings.masterVolume * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.05}
                    max={1}
                    step={0.05}
                    value={settings.masterVolume}
                    onChange={(e) => onVolumeChange(parseFloat(e.target.value))}
                    className="h-1.5 w-full cursor-pointer accent-amber-400"
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Environment Selector */}
      <div className="flex flex-col items-center gap-2">
        <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-1.5 rounded-full border border-white/15 bg-black/35 p-1.5 backdrop-blur-md">
          {(Object.keys(ENVIRONMENT_PRESETS) as EnvironmentPreset[]).map((key) => {
            const preset = ENVIRONMENT_PRESETS[key];
            const Icon = ENV_ICONS[key];
            const active = settings.environment === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => onSelectEnvironment(key)}
                className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                  active
                    ? "bg-amber-400/25 text-amber-100 shadow-sm ring-1 ring-amber-300/40"
                    : "text-white/75 hover:bg-white/10 hover:text-white"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{preset.label}</span>
              </button>
            );
          })}
        </div>
        <p className="text-[11px] tracking-wide text-white/50">
          Drag to orbit · Scroll or pinch to zoom
        </p>
      </div>
    </div>
  );
}
