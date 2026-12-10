import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Play, Pause, Download, Subtitles, Volume2, VolumeX, Loader2 } from "lucide-react";
import type { StudioProject } from "../types";
import { buildSubtitleCues, exportSrtString } from "../subtitles/srt";

interface StudioVideoEngineProps {
  project: StudioProject;
  onExportComplete?: (format: "mp4" | "webm") => void;
}

function getDimensions(aspect: StudioProject["aspectRatio"]): { w: number; h: number } {
  if (aspect === "9:16") return { w: 1080, h: 1920 };
  if (aspect === "1:1") return { w: 1080, h: 1080 };
  return { w: 1920, h: 1080 };
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(" ");
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth) {
      if (line) lines.push(line);
      line = w;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export function StudioVideoEngine({ project, onExportComplete }: StudioVideoEngineProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [ttsEnabled, setTtsEnabled] = useState(true);
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);

  const lastSpokenSceneRef = useRef<string | null>(null);
  const { w, h } = useMemo(() => getDimensions(project.aspectRatio), [project.aspectRatio]);
  const totalDuration = useMemo(
    () => Math.max(1, project.scenes.reduce((acc, s) => acc + s.durationSec, 0)),
    [project.scenes],
  );
  const cues = useMemo(() => buildSubtitleCues(project.scenes), [project.scenes]);

  // Find active scene & local progress
  const activeInfo = useMemo(() => {
    let cursor = 0;
    for (let i = 0; i < project.scenes.length; i++) {
      const s = project.scenes[i];
      if (currentTime <= cursor + s.durationSec || i === project.scenes.length - 1) {
        return {
          scene: s,
          index: i,
          localTime: Math.max(0, currentTime - cursor),
          localProgress: Math.min(1, Math.max(0, (currentTime - cursor) / Math.max(0.1, s.durationSec))),
        };
      }
      cursor += s.durationSec;
    }
    return null;
  }, [currentTime, project.scenes]);

  // Render single composition frame to canvas
  const renderFrameAt = useCallback(
    (timeSec: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      let cursor = 0;
      let scene = project.scenes[0];
      let sceneIdx = 0;
      let localProgress = 0;

      for (let i = 0; i < project.scenes.length; i++) {
        const s = project.scenes[i];
        if (timeSec <= cursor + s.durationSec || i === project.scenes.length - 1) {
          scene = s;
          sceneIdx = i;
          localProgress = Math.min(1, Math.max(0, (timeSec - cursor) / Math.max(0.1, s.durationSec)));
          break;
        }
        cursor += s.durationSec;
      }
      if (!scene) return;

      // 1. Animated Ken-Burns Gradient Backdrop
      const [c1, c2] = scene.palette || ["#0f172a", "#1e3a8a"];
      const grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, c1);
      grad.addColorStop(1, c2);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // 2. Subtle animated atmospheric orbs (visual depth)
      ctx.save();
      const zoom = 1 + localProgress * 0.12;
      ctx.translate(w / 2, h / 2);
      ctx.scale(zoom, zoom);
      ctx.translate(-w / 2, -h / 2);

      for (let i = 0; i < 6; i++) {
        const ox = w * (0.2 + ((i * 0.17 + timeSec * 0.015) % 0.7));
        const oy = h * (0.25 + Math.sin(timeSec * 0.3 + i) * 0.2);
        const rad = Math.min(w, h) * (0.14 + (i % 3) * 0.06);
        const orbGrad = ctx.createRadialGradient(ox, oy, 10, ox, oy, rad);
        orbGrad.addColorStop(0, "rgba(255, 210, 125, 0.16)");
        orbGrad.addColorStop(1, "rgba(255, 210, 125, 0)");
        ctx.fillStyle = orbGrad;
        ctx.beginPath();
        ctx.arc(ox, oy, rad, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // 3. Chapter Badge & Title
      const padX = w * 0.08;
      ctx.fillStyle = "rgba(255,255,255,0.12)";
      ctx.beginPath();
      ctx.roundRect(padX, h * 0.12, 260, 48, 24);
      ctx.fill();

      ctx.fillStyle = "#fcd34d";
      ctx.font = `600 ${Math.round(w * 0.018)}px system-ui, sans-serif`;
      ctx.textAlign = "left";
      ctx.fillText(`SCENE ${sceneIdx + 1} / ${project.scenes.length}`, padX + 28, h * 0.12 + 32);

      ctx.fillStyle = "#ffffff";
      ctx.font = `700 ${Math.round(w * 0.044)}px system-ui, sans-serif`;
      const titleLines = wrapText(ctx, scene.title, w - padX * 2);
      titleLines.slice(0, 2).forEach((line, idx) => {
        ctx.fillText(line, padX, h * 0.24 + idx * (w * 0.055));
      });

      // 4. Visual Description Card
      ctx.fillStyle = "rgba(15, 23, 42, 0.55)";
      ctx.beginPath();
      ctx.roundRect(padX, h * 0.42, w - padX * 2, h * 0.26, 28);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.16)";
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = "#cbd5e1";
      ctx.font = `500 ${Math.round(w * 0.022)}px system-ui, sans-serif`;
      const promptLines = wrapText(ctx, scene.visualPrompt, w - padX * 2 - 80);
      promptLines.slice(0, 3).forEach((line, idx) => {
        ctx.fillText(line, padX + 40, h * 0.49 + idx * (w * 0.032));
      });

      // 5. Synchronized Subtitles
      if (project.subtitlesEnabled) {
        const activeCue = cues.find((c) => timeSec >= c.startSec && timeSec <= c.endSec);
        if (activeCue) {
          ctx.font = `600 ${Math.round(w * 0.026)}px system-ui, sans-serif`;
          ctx.textAlign = "center";
          const subLines = wrapText(ctx, activeCue.text, w * 0.78);
          const boxH = subLines.length * (w * 0.036) + 32;
          const boxY = h * 0.8 - boxH / 2;

          ctx.fillStyle = "rgba(0, 0, 0, 0.72)";
          ctx.beginPath();
          ctx.roundRect(w * 0.1, boxY, w * 0.8, boxH, 16);
          ctx.fill();

          ctx.fillStyle = "#ffffff";
          subLines.forEach((line, idx) => {
            ctx.fillText(line, w / 2, boxY + 42 + idx * (w * 0.036));
          });
        }
      }

      // 6. Subtle bottom timeline bar
      ctx.fillStyle = "rgba(255,255,255,0.18)";
      ctx.fillRect(0, h - 10, w, 10);
      ctx.fillStyle = "#f59e0b";
      ctx.fillRect(0, h - 10, w * (timeSec / totalDuration), 10);
    },
    [cues, h, project.scenes, project.subtitlesEnabled, totalDuration, w],
  );

  // Render frame whenever time changes
  useEffect(() => {
    renderFrameAt(currentTime);
  }, [currentTime, renderFrameAt]);

  // Playback loop + SpeechSynthesis TTS narration
  useEffect(() => {
    if (!isPlaying) {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      lastSpokenSceneRef.current = null;
      return;
    }

    let last = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      setCurrentTime((prev) => {
        const next = prev + dt;
        if (next >= totalDuration) {
          setIsPlaying(false);
          return totalDuration;
        }
        return next;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => cancelAnimationFrame(raf);
  }, [isPlaying, totalDuration]);

  // Trigger TTS when entering a new scene during playback
  useEffect(() => {
    if (!isPlaying || !ttsEnabled || !activeInfo) return;
    if (lastSpokenSceneRef.current === activeInfo.scene.id) return;
    lastSpokenSceneRef.current = activeInfo.scene.id;

    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(activeInfo.scene.narration);
      utter.rate = activeInfo.scene.voiceSpeed || 1.0;
      utter.volume = project.narrationVolume ?? 1.0;
      window.speechSynthesis.speak(utter);
    }
  }, [activeInfo, isPlaying, project.narrationVolume, ttsEnabled]);

  const handleDownloadSrt = () => {
    const srt = exportSrtString(project.scenes);
    const blob = new Blob([srt], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${project.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.srt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // Export real playable 1080p video using MediaRecorder on the 1920x1080 / 1080x1920 canvas
  const handleExportVideo = async () => {
    const canvas = canvasRef.current;
    if (!canvas || typeof canvas.captureStream !== "function" || isExporting) return;

    setIsPlaying(false);
    setIsExporting(true);
    setExportProgress(0);

    const stream = canvas.captureStream(30);
    const mimeTypes = ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm"];
    const mime = mimeTypes.find((m) => MediaRecorder.isTypeSupported(m)) ?? "video/webm";
    const ext: "mp4" | "webm" = mime.includes("mp4") ? "mp4" : "webm";

    const chunks: Blob[] = [];
    const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 10_000_000 });
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${project.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${project.targetQuality}.${ext}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setIsExporting(false);
      setExportProgress(100);
      onExportComplete?.(ext);
    };

    recorder.start(250);
    const startMs = performance.now();
    const renderLoop = (now: number) => {
      const elapsedSec = (now - startMs) / 1000;
      const clamped = Math.min(elapsedSec, totalDuration);
      setCurrentTime(clamped);
      renderFrameAt(clamped);
      setExportProgress(Math.round((clamped / totalDuration) * 100));

      if (elapsedSec < totalDuration) {
        requestAnimationFrame(renderLoop);
      } else {
        recorder.stop();
      }
    };
    requestAnimationFrame(renderLoop);
  };

  return (
    <div className="space-y-4">
      <div className="relative flex items-center justify-center rounded-2xl border border-slate-800 bg-black p-3 overflow-hidden">
        <canvas
          ref={canvasRef}
          width={w}
          height={h}
          className="max-h-[58vh] w-auto rounded-xl shadow-2xl"
        />
      </div>

      {/* Transport & Export Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-3.5">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            disabled={isExporting}
            onClick={() => {
              if (currentTime >= totalDuration) setCurrentTime(0);
              setIsPlaying((p) => !p);
            }}
            className="flex h-10 items-center gap-2 rounded-xl bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            <span>{isPlaying ? "Pause" : "Play Preview"}</span>
          </button>

          <button
            type="button"
            onClick={() => setTtsEnabled((v) => !v)}
            className={`flex h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium ${
              ttsEnabled
                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-200"
                : "border-slate-700 bg-slate-800 text-slate-400"
            }`}
          >
            {ttsEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            <span>Voiceover</span>
          </button>

          <span className="text-xs font-mono text-slate-400">
            {currentTime.toFixed(1)}s / {totalDuration.toFixed(0)}s
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadSrt}
            className="flex h-10 items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            <Subtitles className="h-4 w-4 text-amber-300" />
            <span>Export .SRT</span>
          </button>

          <button
            type="button"
            disabled={isExporting}
            onClick={handleExportVideo}
            className="flex h-10 items-center gap-2 rounded-xl bg-amber-500 px-4 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-60"
          >
            {isExporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            <span>{isExporting ? `Rendering ${exportProgress}%` : `Export ${project.targetQuality} Video`}</span>
          </button>
        </div>
      </div>

      {/* Scrubber */}
      <input
        type="range"
        min={0}
        max={totalDuration}
        step={0.1}
        value={currentTime}
        disabled={isExporting}
        onChange={(e) => setCurrentTime(parseFloat(e.target.value))}
        className="w-full cursor-pointer accent-amber-400"
      />
    </div>
  );
}
