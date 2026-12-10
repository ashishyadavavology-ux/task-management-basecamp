export type EnvironmentPreset = "morning" | "afternoon" | "evening" | "night" | "rain";

export type QualityTier = "auto" | "high" | "low";

export interface EnvironmentConfig {
  id: EnvironmentPreset;
  label: string;
  subtitle: string;
  skyTop: string;
  skyHorizon: string;
  fogColor: string;
  fogDensity: number;
  sunPosition: [number, number, number];
  sunColor: string;
  sunIntensity: number;
  ambientColor: string;
  ambientIntensity: number;
  rimColor: string;
  rimIntensity: number;
  auraIntensity: number;
  waterShallow: string;
  waterDeep: string;
  cloudColor: string;
  cloudOpacity: number;
  windStrength: number;
  starsOpacity: number;
  rainIntensity: number;
  godRayOpacity: number;
}

export const ENVIRONMENT_PRESETS: Record<EnvironmentPreset, EnvironmentConfig> = {
  morning: {
    id: "morning",
    label: "Morning",
    subtitle: "Golden Sunrise",
    skyTop: "#1a437d",
    skyHorizon: "#ff9e54",
    fogColor: "#e6bf98",
    fogDensity: 0.0085,
    sunPosition: [24, 15, -46],
    sunColor: "#ffd180",
    sunIntensity: 2.5,
    ambientColor: "#b4cbe8",
    ambientIntensity: 0.92,
    rimColor: "#ffb85c",
    rimIntensity: 1.9,
    auraIntensity: 0.9,
    waterShallow: "#3aa6b9",
    waterDeep: "#174b69",
    cloudColor: "#ffe5c4",
    cloudOpacity: 0.78,
    windStrength: 0.6,
    starsOpacity: 0.04,
    rainIntensity: 0,
    godRayOpacity: 0.38,
  },
  afternoon: {
    id: "afternoon",
    label: "Afternoon",
    subtitle: "Himalayan Daylight",
    skyTop: "#185adb",
    skyHorizon: "#a8d8ff",
    fogColor: "#bcd8ee",
    fogDensity: 0.0085,
    sunPosition: [14, 38, -28],
    sunColor: "#fff8eb",
    sunIntensity: 2.8,
    ambientColor: "#b8d6f0",
    ambientIntensity: 0.85,
    rimColor: "#d9f0ff",
    rimIntensity: 1.1,
    auraIntensity: 0.65,
    waterShallow: "#2ec4b6",
    waterDeep: "#0e4d64",
    cloudColor: "#ffffff",
    cloudOpacity: 0.78,
    windStrength: 0.75,
    starsOpacity: 0,
    rainIntensity: 0,
    godRayOpacity: 0.16,
  },
  evening: {
    id: "evening",
    label: "Evening",
    subtitle: "Sacred Sunset",
    skyTop: "#241642",
    skyHorizon: "#f26b3a",
    fogColor: "#c96f5b",
    fogDensity: 0.013,
    sunPosition: [-30, 8, -40],
    sunColor: "#ff7e47",
    sunIntensity: 2.1,
    ambientColor: "#7c5b8c",
    ambientIntensity: 0.52,
    rimColor: "#ff9b54",
    rimIntensity: 2.2,
    auraIntensity: 1.1,
    waterShallow: "#397a8c",
    waterDeep: "#182848",
    cloudColor: "#ffb088",
    cloudOpacity: 0.76,
    windStrength: 0.85,
    starsOpacity: 0.28,
    rainIntensity: 0,
    godRayOpacity: 0.36,
  },
  night: {
    id: "night",
    label: "Night",
    subtitle: "Moonlit Kailash",
    skyTop: "#040814",
    skyHorizon: "#102042",
    fogColor: "#0c1830",
    fogDensity: 0.012,
    sunPosition: [-18, 28, -36],
    sunColor: "#9cc2ff",
    sunIntensity: 1.15,
    ambientColor: "#263b66",
    ambientIntensity: 0.42,
    rimColor: "#6bb4ff",
    rimIntensity: 2.0,
    auraIntensity: 1.45,
    waterShallow: "#1b4b6e",
    waterDeep: "#07162b",
    cloudColor: "#334c78",
    cloudOpacity: 0.48,
    windStrength: 0.45,
    starsOpacity: 1.0,
    rainIntensity: 0,
    godRayOpacity: 0.14,
  },
  rain: {
    id: "rain",
    label: "Rain",
    subtitle: "Sacred Monsoon",
    skyTop: "#1f2937",
    skyHorizon: "#5c6f82",
    fogColor: "#536475",
    fogDensity: 0.022,
    sunPosition: [8, 24, -30],
    sunColor: "#9fb3c8",
    sunIntensity: 1.0,
    ambientColor: "#5b6e82",
    ambientIntensity: 0.62,
    rimColor: "#8ec5ff",
    rimIntensity: 1.35,
    auraIntensity: 1.15,
    waterShallow: "#2a5d6e",
    waterDeep: "#0f2736",
    cloudColor: "#637385",
    cloudOpacity: 0.9,
    windStrength: 1.5,
    starsOpacity: 0,
    rainIntensity: 1.0,
    godRayOpacity: 0.05,
  },
};

export interface ShivaSceneSettings {
  environment: EnvironmentPreset;
  quality: QualityTier;
  autoDrift: boolean;
  soundEnabled: boolean;
  masterVolume: number;
}
