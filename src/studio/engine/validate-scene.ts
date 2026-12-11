import { lookupModel } from "./model-catalog";
import {
  ANIMATIONS,
  BACKGROUNDS,
  CAMERA_MOVES,
  MATERIALS,
  PRIMITIVES,
  TEMPLATE_IDS,
  TRANSITIONS,
  sceneDocumentSchema,
  type AnimationType,
  type BackgroundKind,
  type CameraMove,
  type MaterialKind,
  type Primitive,
  type SceneDocument,
  type SceneObject,
  type SceneTransitionKind,
  type TemplateId,
  type Vec3,
} from "./scene-schema";

function num(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function vec(value: unknown, fallback: Vec3, min: number, max: number): Vec3 {
  const arr = Array.isArray(value) ? value : fallback;
  return [
    num(arr[0], min, max, fallback[0]),
    num(arr[1], min, max, fallback[1]),
    num(arr[2], min, max, fallback[2]),
  ];
}

function angle(value: unknown): number {
  const n = num(value, -720, 720, 0);
  if (Math.abs(n) > Math.PI * 2 + 0.05) return (n * Math.PI) / 180;
  return n;
}

function rotation(value: unknown): Vec3 {
  const arr = Array.isArray(value) ? value : [0, 0, 0];
  return [angle(arr[0]), angle(arr[1]), angle(arr[2])];
}

const HEX = /^#[0-9a-fA-F]{6}$/;
function color(value: unknown, fallback: string): string {
  return typeof value === "string" && HEX.test(value) ? value : fallback;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

function slug(value: string, fallback: string): string {
  const clean = value
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
  return clean || fallback;
}

export interface SceneRepairHints {
  narration?: string;
  title?: string;
  durationSec?: number;
  template?: TemplateId;
  transition?: SceneTransitionKind;
}

function dressing(template: TemplateId): SceneObject[] {
  const still = { type: "none" as const, speed: 0 };
  const ground = (colorHex: string): SceneObject => ({
    id: "env-ground",
    label: "Ground",
    primitive: "plane",
    position: [0, -1.25, 0],
    rotation: [-Math.PI / 2, 0, 0],
    scale: [5.5, 5.5, 1],
    color: colorHex,
    material: "standard",
    animation: still,
  });

  if (template === "cosmos") {
    return [
      ground("#020617"),
      {
        id: "env-star",
        label: "Distant star",
        primitive: "sphere",
        position: [-2.6, 1.8, -1.6],
        rotation: [0, 0, 0],
        scale: [0.16, 0.16, 0.16],
        color: "#fef3c7",
        material: "emissive",
        animation: { type: "pulse", speed: 1.2 },
      },
    ];
  }
  if (template === "laboratory" || template === "technology") {
    return [
      ground("#0f172a"),
      {
        id: "env-bench",
        label: "Bench",
        primitive: "box",
        position: [0, -0.95, 0],
        rotation: [0, 0, 0],
        scale: [3.2, 0.16, 1.4],
        color: "#1e293b",
        material: "metal",
        animation: still,
      },
    ];
  }
  if (template === "nature") {
    return [
      ground("#14532d"),
      {
        id: "env-sun",
        label: "Sun",
        primitive: "sphere",
        modelId: "sun",
        position: [2.4, 2.1, -1.8],
        rotation: [0, 0, 0],
        scale: [0.45, 0.45, 0.45],
        color: "#f59e0b",
        material: "emissive",
        animation: { type: "pulse", speed: 0.8 },
      },
    ];
  }
  if (template === "history" || template === "mythology") {
    return [
      ground("#292524"),
      {
        id: "env-pillar",
        label: "Pillar",
        primitive: "cylinder",
        position: [-1.8, -0.2, -0.6],
        rotation: [0, 0, 0],
        scale: [0.28, 1.3, 0.28],
        color: "#d6d3d1",
        material: "standard",
        animation: still,
      },
    ];
  }
  return [
    ground("#111827"),
    {
      id: "env-crystal",
      label: "Marker",
      primitive: "octahedron",
      position: [2, 0.4, -0.8],
      rotation: [0.2, 0.4, 0],
      scale: [0.35, 0.5, 0.35],
      color: "#818cf8",
      material: "emissive",
      animation: { type: "float", speed: 1 },
    },
  ];
}

function genericDocument(hints: SceneRepairHints): SceneDocument {
  const template = hints.template ?? "abstract";
  const title = (hints.title || "Scene").slice(0, 140);
  const narration = (hints.narration || `${title}.`).slice(0, 900);
  const doc: SceneDocument = {
    version: 1,
    template,
    durationSec: num(hints.durationSec, 3, 45, 8),
    camera: { position: [2.2, 1.6, 5.4], lookAt: [0, 0.2, 0], movement: "orbit", fov: 42 },
    lighting: {
      ambient: 0.38,
      key: { color: "#fff7ed", intensity: 1.35, position: [4, 6, 3] },
      fill: { color: "#93c5fd", intensity: 0.45, position: [-4, 2, -2] },
    },
    background: {
      type: template === "cosmos" ? "stars" : template === "technology" ? "grid" : "gradient",
      colors: template === "nature" ? ["#082f49", "#14532d"] : ["#0f172a", "#1e3a8a"],
    },
    objects: [
      ...dressing(template),
      {
        id: "subject",
        label: title.slice(0, 80) || "Subject",
        primitive: "sphere",
        position: [0, 0.2, 0],
        rotation: [0, 0, 0],
        scale: [0.9, 0.9, 0.9],
        color: "#f8fafc",
        material: "standard",
        animation: { type: "spin-y", speed: 0.6 },
      },
    ],
    overlays: [
      { text: title, slot: "title" },
      { text: narration.slice(0, 140), slot: "caption" },
    ],
    transition: hints.transition ?? "fade",
    narration,
    usedFallbackModel: false,
    notes: ["Scene was rebuilt from the safe template because the draft JSON was incomplete."],
  };
  return doc;
}

function coerceObject(raw: unknown, index: number, notes: string[]): SceneObject | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const requestedModel = typeof row.modelId === "string" ? row.modelId : undefined;
  const looked = lookupModel(requestedModel);
  const primitive = oneOf<Primitive>(row.primitive, PRIMITIVES, looked.model.primitive);
  const modelMissing = Boolean(requestedModel) && looked.fallback;
  const usePrimitive = modelMissing ? looked.model.primitive : primitive;
  if (modelMissing) notes.push(`Model "${looked.id}" is not in the catalog. Using the fallback marker.`);

  const scale = modelMissing ? looked.model.scale : vec(row.scale, looked.model.scale, 0.05, 5);
  return {
    id: slug(typeof row.id === "string" ? row.id : `obj-${index + 1}`, `obj-${index + 1}`),
    label: (typeof row.label === "string" && row.label.trim() ? row.label : looked.model.label).slice(0, 80),
    primitive: usePrimitive,
    modelId: requestedModel ? slug(requestedModel, "model") : undefined,
    position: vec(row.position, [index * 0.4 - 0.4, 0.2, 0], -8, 8),
    rotation: rotation(row.rotation),
    scale,
    color: color(row.color, modelMissing ? looked.model.color : "#e2e8f0"),
    material: oneOf<MaterialKind>(row.material, MATERIALS, modelMissing ? looked.model.material : "standard"),
    animation: {
      type: oneOf<AnimationType>(
        row.animation && typeof row.animation === "object" ? (row.animation as { type?: unknown }).type : undefined,
        ANIMATIONS,
        "spin-y",
      ),
      speed: num(
        row.animation && typeof row.animation === "object" ? (row.animation as { speed?: unknown }).speed : undefined,
        0,
        4,
        0.7,
      ),
    },
  };
}

/**
 * Accepts untrusted model output and returns a schema-valid scene.
 * Unknown fields are dropped. No string from the model is executed.
 */
export function finalizeSceneDocument(input: unknown, hints: SceneRepairHints = {}): SceneDocument {
  const notes: string[] = [];
  const root = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const template = oneOf<TemplateId>(root.template, TEMPLATE_IDS, hints.template ?? "abstract");
  const rawObjects = Array.isArray(root.objects) ? root.objects : [];
  const objects = rawObjects
    .map((row, index) => coerceObject(row, index, notes))
    .filter((row): row is SceneObject => Boolean(row))
    .slice(0, 8);

  const seen = new Set(objects.map((obj) => obj.id));
  for (const prop of dressing(template)) {
    if (objects.length >= 12) break;
    if (seen.has(prop.id)) continue;
    objects.unshift(prop);
    seen.add(prop.id);
  }

  const narration = (typeof root.narration === "string" && root.narration.trim()
    ? root.narration
    : hints.narration || hints.title || "This scene explains the idea."
  ).slice(0, 900);

  const title = (hints.title || "Scene").slice(0, 140);
  const rawOverlays = Array.isArray(root.overlays) ? root.overlays : [];
  const overlays = rawOverlays
    .map((row) => {
      if (!row || typeof row !== "object") return null;
      const text = typeof (row as { text?: unknown }).text === "string" ? (row as { text: string }).text.trim() : "";
      if (!text) return null;
      const slot = oneOf((row as { slot?: unknown }).slot, ["title", "subtitle", "caption"] as const, "caption");
      return { text: text.slice(0, 140), slot };
    })
    .filter((row): row is { text: string; slot: "title" | "subtitle" | "caption" } => Boolean(row))
    .slice(0, 4);

  if (!overlays.some((row) => row.slot === "title")) overlays.unshift({ text: title, slot: "title" });

  const cameraRaw = root.camera && typeof root.camera === "object" ? (root.camera as Record<string, unknown>) : {};
  const lightRaw = root.lighting && typeof root.lighting === "object" ? (root.lighting as Record<string, unknown>) : {};
  const keyRaw = lightRaw.key && typeof lightRaw.key === "object" ? (lightRaw.key as Record<string, unknown>) : {};
  const fillRaw = lightRaw.fill && typeof lightRaw.fill === "object" ? (lightRaw.fill as Record<string, unknown>) : {};
  const bgRaw = root.background && typeof root.background === "object" ? (root.background as Record<string, unknown>) : {};
  const bgColors = Array.isArray(bgRaw.colors) ? bgRaw.colors.map((c) => color(c, "")).filter(Boolean) : [];

  const candidate = {
    version: 1 as const,
    template,
    durationSec: num(root.durationSec ?? hints.durationSec, 3, 45, 8),
    camera: {
      position: vec(cameraRaw.position, [2.2, 1.6, 5.4], -14, 14),
      lookAt: vec(cameraRaw.lookAt, [0, 0.2, 0], -8, 8),
      movement: oneOf<CameraMove>(cameraRaw.movement, CAMERA_MOVES, "orbit"),
      fov: num(cameraRaw.fov, 20, 70, 42),
    },
    lighting: {
      ambient: num(lightRaw.ambient, 0, 1.5, 0.4),
      key: {
        color: color(keyRaw.color, "#fff7ed"),
        intensity: num(keyRaw.intensity, 0, 4, 1.3),
        position: vec(keyRaw.position, [4, 6, 3], -12, 12),
      },
      fill: {
        color: color(fillRaw.color, "#93c5fd"),
        intensity: num(fillRaw.intensity, 0, 4, 0.4),
        position: vec(fillRaw.position, [-4, 2, -2], -12, 12),
      },
    },
    background: {
      type: oneOf<BackgroundKind>(bgRaw.type, BACKGROUNDS, template === "cosmos" ? "stars" : "gradient"),
      colors: (bgColors.length ? bgColors : ["#0f172a", "#1e3a8a"]).slice(0, 3),
    },
    objects,
    overlays,
    transition: oneOf<SceneTransitionKind>(root.transition, TRANSITIONS, hints.transition ?? "fade"),
    narration,
    usedFallbackModel: notes.some((note) => note.startsWith("Model ")),
    notes,
  };

  const parsed = sceneDocumentSchema.safeParse(candidate);
  if (parsed.success) return parsed.data;
  const fallback = genericDocument(hints);
  fallback.notes = [...fallback.notes, "Validator rejected the repaired draft and substituted the generic scene."];
  return fallback;
}
