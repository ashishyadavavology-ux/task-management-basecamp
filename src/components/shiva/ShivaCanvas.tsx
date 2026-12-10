import { Suspense, useMemo } from "react";
import { Canvas } from "@react-three/fiber";
import * as THREE from "three";
import { ENVIRONMENT_PRESETS, EnvironmentPreset, QualityTier } from "./types";
import { ShivaFigure } from "./ShivaFigure";
import { HimalayanTerrain } from "./HimalayanTerrain";
import { WaterSystem } from "./WaterSystem";
import { AtmosphereAndNature } from "./AtmosphereAndNature";
import { CameraRig } from "./CameraRig";

interface ShivaCanvasProps {
  environment: EnvironmentPreset;
  quality: QualityTier;
  autoDrift: boolean;
  resetTrigger: number;
  isPortrait?: boolean;
  isRecording?: boolean;
  onCanvasReady?: (canvas: HTMLCanvasElement) => void;
}

export function ShivaCanvas({
  environment,
  quality,
  autoDrift,
  resetTrigger,
  isPortrait = false,
  isRecording = false,
  onCanvasReady,
}: ShivaCanvasProps) {
  const config = ENVIRONMENT_PRESETS[environment];

  const resolvedQuality = useMemo<"high" | "low">(() => {
    if (quality === "high" || quality === "low") return quality;
    if (typeof window !== "undefined") {
      const lowCores = (navigator.hardwareConcurrency ?? 4) <= 4;
      const smallScreen = window.innerWidth < 768;
      return lowCores || smallScreen ? "low" : "high";
    }
    return "high";
  }, [quality]);

  return (
    <Canvas
      shadows
      dpr={isRecording ? 2.5 : resolvedQuality === "low" ? [1, 1.25] : [1, 2]}
      camera={{ fov: 46, near: 0.2, far: 260, position: [0.8, 3.1, 9.6] }}
      gl={{
        antialias: resolvedQuality === "high",
        powerPreference: "high-performance",
        preserveDrawingBuffer: true,
        toneMapping: THREE.ACESFilmicToneMapping,
        toneMappingExposure: 1.08,
      }}
      onCreated={({ gl }) => onCanvasReady?.(gl.domElement)}
      className="h-full w-full"
    >
      <Suspense fallback={null}>
        <AtmosphereAndNature config={config} quality={resolvedQuality} />
        <HimalayanTerrain />
        <WaterSystem
          shallowColor={config.waterShallow}
          deepColor={config.waterDeep}
          sunColor={config.sunColor}
          rainIntensity={config.rainIntensity}
          quality={resolvedQuality}
        />
        <ShivaFigure
          auraIntensity={config.auraIntensity}
          windStrength={config.windStrength}
          envTint={config.sunColor}
        />
        <CameraRig autoDrift={autoDrift} resetTrigger={resetTrigger} isPortrait={isPortrait} />
      </Suspense>
    </Canvas>
  );
}
