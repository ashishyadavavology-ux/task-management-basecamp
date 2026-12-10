import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { ShivaUI } from "@/components/shiva/ShivaUI";
import type { EnvironmentPreset, QualityTier, ShivaSceneSettings } from "@/components/shiva/types";
import { shivaAudio } from "@/lib/shiva-audio";

const ShivaCanvas = lazy(() =>
  import("@/components/shiva/ShivaCanvas").then((mod) => ({ default: mod.ShivaCanvas })),
);

export const Route = createFileRoute("/shiva")({
  head: () => ({
    meta: [
      { title: "ॐ Mount Kailash — Meditating Lord Shiva 3D Experience" },
      {
        name: "description",
        content:
          "An immersive 3D devotional experience featuring Lord Shiva meditating peacefully at Mount Kailash in the Himalayas.",
      },
    ],
  }),
  component: ShivaExperiencePage,
});

function ShivaExperiencePage() {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);

  const [mounted, setMounted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPortrait, setIsPortrait] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [resetTrigger, setResetTrigger] = useState(0);

  const [settings, setSettings] = useState<ShivaSceneSettings>({
    environment: "morning",
    quality: "auto",
    autoDrift: true,
    soundEnabled: false,
    masterVolume: 0.65,
  });

  useEffect(() => {
    setMounted(true);
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      if (timerRef.current !== null) clearInterval(timerRef.current);
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        recorderRef.current.stop();
      }
      shivaAudio.stop();
    };
  }, []);

  const handleSelectEnvironment = useCallback((env: EnvironmentPreset) => {
    setSettings((prev) => ({ ...prev, environment: env }));
    shivaAudio.setEnvironment(env);
  }, []);

  const handleToggleDayNight = useCallback(() => {
    setSettings((prev) => {
      const nextEnv: EnvironmentPreset = prev.environment === "night" ? "morning" : "night";
      shivaAudio.setEnvironment(nextEnv);
      return { ...prev, environment: nextEnv };
    });
  }, []);

  const handleToggleSound = useCallback(() => {
    setSettings((prev) => {
      const next = !prev.soundEnabled;
      if (next) {
        shivaAudio.start(prev.environment, prev.masterVolume);
      } else {
        shivaAudio.stop();
      }
      return { ...prev, soundEnabled: next };
    });
  }, []);

  const handleVolumeChange = useCallback((vol: number) => {
    setSettings((prev) => ({ ...prev, masterVolume: vol }));
    shivaAudio.setVolume(vol);
  }, []);

  const handleQualityChange = useCallback((q: QualityTier) => {
    setSettings((prev) => ({ ...prev, quality: q }));
  }, []);

  const handleToggleAutoDrift = useCallback(() => {
    setSettings((prev) => ({ ...prev, autoDrift: !prev.autoDrift }));
  }, []);

  const handleResetCamera = useCallback(() => {
    setResetTrigger((n) => n + 1);
  }, []);

  const handleTogglePortrait = useCallback(() => {
    setIsPortrait((p) => !p);
  }, []);

  const handleToggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      containerRef.current?.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }, []);

  const handleToggleRecord = useCallback(() => {
    if (isRecording) {
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        recorderRef.current.stop();
      }
      if (timerRef.current !== null) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      setIsRecording(false);
      return;
    }

    const srcCanvas = canvasRef.current;
    if (!srcCanvas) return;

    // Target Full HD 1080px resolution: 1080x1920 for 9:16, 1920x1080 for Wide
    const targetWidth = isPortrait ? 1080 : 1920;
    const targetHeight = isPortrait ? 1920 : 1080;

    const exportCanvas = document.createElement("canvas");
    exportCanvas.width = targetWidth;
    exportCanvas.height = targetHeight;
    const ctx = exportCanvas.getContext("2d");
    if (!ctx || typeof exportCanvas.captureStream !== "function") return;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    const drawFrame = () => {
      const sw = srcCanvas.width;
      const sh = srcCanvas.height;
      if (sw > 0 && sh > 0) {
        // Cover-fit source WebGL canvas into exact 1080p frame
        const scale = Math.max(targetWidth / sw, targetHeight / sh);
        const dw = sw * scale;
        const dh = sh * scale;
        const dx = (targetWidth - dw) / 2;
        const dy = (targetHeight - dh) / 2;
        ctx.drawImage(srcCanvas, dx, dy, dw, dh);
      }
      rafRef.current = requestAnimationFrame(drawFrame);
    };
    drawFrame();

    const stream = exportCanvas.captureStream(30);
    const mimeTypes = [
      "video/mp4;codecs=avc1",
      "video/mp4",
      "video/webm;codecs=vp9",
      "video/webm;codecs=vp8",
      "video/webm",
    ];
    const supportedMime = mimeTypes.find((m) => MediaRecorder.isTypeSupported(m)) ?? "";

    chunksRef.current = [];
    const recorder = supportedMime
      ? new MediaRecorder(stream, { mimeType: supportedMime, videoBitsPerSecond: 12_000_000 })
      : new MediaRecorder(stream, { videoBitsPerSecond: 12_000_000 });

    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        chunksRef.current.push(e.data);
      }
    };

    recorder.onstop = () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      const ext = supportedMime.includes("mp4") ? "mp4" : "webm";
      const blob = new Blob(chunksRef.current, { type: supportedMime || "video/webm" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `mount-kailash-shiva-${settings.environment}-${isPortrait ? "1080x1920" : "1920x1080"}.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };

    recorderRef.current = recorder;
    recorder.start(250);
    setRecordingSeconds(0);
    setIsRecording(true);

    timerRef.current = window.setInterval(() => {
      setRecordingSeconds((s) => s + 1);
    }, 1000);
  }, [isRecording, isPortrait, settings.environment]);

  return (
    <div
      ref={containerRef}
      className="relative flex h-screen w-screen items-center justify-center overflow-hidden bg-slate-950 select-none"
    >
      <div
        className={
          isPortrait
            ? "relative aspect-[9/16] h-[min(92vh,calc(100vw*16/9))] max-w-full overflow-hidden rounded-3xl border border-white/15 bg-black shadow-[0_0_80px_rgba(0,0,0,0.9)]"
            : "relative h-full w-full overflow-hidden"
        }
      >
        {mounted ? (
          <Suspense
            fallback={
              <div className="flex h-full w-full flex-col items-center justify-center bg-slate-950 text-white">
                <span className="text-3xl text-amber-300 animate-pulse">ॐ</span>
                <p className="mt-3 text-sm tracking-widest text-white/70 uppercase">
                  Entering Mount Kailash...
                </p>
              </div>
            }
          >
            <ShivaCanvas
              environment={settings.environment}
              quality={settings.quality}
              autoDrift={settings.autoDrift}
              resetTrigger={resetTrigger}
              isPortrait={isPortrait}
              isRecording={isRecording}
              onCanvasReady={(el) => {
                canvasRef.current = el;
              }}
            />
          </Suspense>
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center bg-slate-950 text-white">
            <span className="text-3xl text-amber-300">ॐ</span>
            <p className="mt-3 text-sm tracking-widest text-white/70 uppercase">
              Entering Mount Kailash...
            </p>
          </div>
        )}
      </div>

      <ShivaUI
        settings={settings}
        isFullscreen={isFullscreen}
        isPortrait={isPortrait}
        isRecording={isRecording}
        recordingSeconds={recordingSeconds}
        onSelectEnvironment={handleSelectEnvironment}
        onToggleDayNight={handleToggleDayNight}
        onToggleSound={handleToggleSound}
        onVolumeChange={handleVolumeChange}
        onQualityChange={handleQualityChange}
        onToggleAutoDrift={handleToggleAutoDrift}
        onResetCamera={handleResetCamera}
        onToggleFullscreen={handleToggleFullscreen}
        onTogglePortrait={handleTogglePortrait}
        onToggleRecord={handleToggleRecord}
      />
    </div>
  );
}
