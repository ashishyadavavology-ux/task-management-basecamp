import { z } from "zod";

/** Structured scene description. This is data only — it is never evaluated as code. */
export const TEMPLATE_IDS = [
  "cosmos",
  "laboratory",
  "classroom",
  "nature",
  "history",
  "technology",
  "mythology",
  "abstract",
] as const;

export const PRIMITIVES = [
  "box",
  "sphere",
  "cylinder",
  "cone",
  "torus",
  "plane",
  "icosahedron",
  "torusKnot",
  "octahedron",
] as const;

export const CAMERA_MOVES = [
  "static",
  "orbit",
  "dolly-in",
  "dolly-out",
  "pan-left",
  "crane-up",
  "push-in",
] as const;

export const ANIMATIONS = ["none", "spin-y", "spin-x", "float", "pulse", "orbit", "sway"] as const;
export const MATERIALS = ["standard", "metal", "glass", "emissive"] as const;
export const BACKGROUNDS = ["gradient", "stars", "grid", "horizon", "solid"] as const;
export const TRANSITIONS = ["fade", "slide", "zoom", "dissolve"] as const;
export const OVERLAY_SLOTS = ["title", "subtitle", "caption"] as const;

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const vec3 = z.tuple([z.number(), z.number(), z.number()]);

export const sceneObjectSchema = z.object({
  id: z.string().min(1).max(40),
  label: z.string().min(1).max(80),
  primitive: z.enum(PRIMITIVES),
  modelId: z.string().min(1).max(40).optional(),
  position: vec3,
  rotation: vec3,
  scale: vec3,
  color: hex,
  material: z.enum(MATERIALS),
  animation: z.object({
    type: z.enum(ANIMATIONS),
    speed: z.number().min(0).max(4),
  }),
});

export const sceneDocumentSchema = z.object({
  version: z.literal(1),
  template: z.enum(TEMPLATE_IDS),
  durationSec: z.number().min(3).max(45),
  camera: z.object({
    position: vec3,
    lookAt: vec3,
    movement: z.enum(CAMERA_MOVES),
    fov: z.number().min(20).max(70),
  }),
  lighting: z.object({
    ambient: z.number().min(0).max(1.5),
    key: z.object({ color: hex, intensity: z.number().min(0).max(4), position: vec3 }),
    fill: z.object({ color: hex, intensity: z.number().min(0).max(4), position: vec3 }),
  }),
  background: z.object({
    type: z.enum(BACKGROUNDS),
    colors: z.array(hex).min(1).max(3),
  }),
  objects: z.array(sceneObjectSchema).min(1).max(12),
  overlays: z
    .array(
      z.object({
        text: z.string().min(1).max(140),
        slot: z.enum(OVERLAY_SLOTS),
      }),
    )
    .max(4),
  transition: z.enum(TRANSITIONS),
  narration: z.string().min(1).max(900),
  usedFallbackModel: z.boolean(),
  notes: z.array(z.string().max(180)).max(8),
});

export type TemplateId = (typeof TEMPLATE_IDS)[number];
export type Primitive = (typeof PRIMITIVES)[number];
export type CameraMove = (typeof CAMERA_MOVES)[number];
export type AnimationType = (typeof ANIMATIONS)[number];
export type MaterialKind = (typeof MATERIALS)[number];
export type BackgroundKind = (typeof BACKGROUNDS)[number];
export type SceneTransitionKind = (typeof TRANSITIONS)[number];
export type SceneObject = z.infer<typeof sceneObjectSchema>;
export type SceneDocument = z.infer<typeof sceneDocumentSchema>;
export type Vec3 = [number, number, number];
