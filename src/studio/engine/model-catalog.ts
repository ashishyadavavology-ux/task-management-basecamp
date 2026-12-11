import type { MaterialKind, Primitive, Vec3 } from "./scene-schema";

export interface CatalogModel {
  primitive: Primitive;
  color: string;
  material: MaterialKind;
  scale: Vec3;
  label: string;
}

/** Procedural stand-ins. Unknown model ids resolve to the fallback marker. */
export const MODEL_CATALOG: Record<string, CatalogModel> = {
  planet: { primitive: "sphere", color: "#3b82f6", material: "standard", scale: [1.15, 1.15, 1.15], label: "Planet" },
  earth: { primitive: "sphere", color: "#22c55e", material: "standard", scale: [1.1, 1.1, 1.1], label: "Earth" },
  star: { primitive: "sphere", color: "#fbbf24", material: "emissive", scale: [0.7, 0.7, 0.7], label: "Star" },
  sun: { primitive: "sphere", color: "#f59e0b", material: "emissive", scale: [1.3, 1.3, 1.3], label: "Sun" },
  "black-hole": { primitive: "torus", color: "#f8fafc", material: "emissive", scale: [1.2, 1.2, 1.2], label: "Black hole" },
  satellite: { primitive: "box", color: "#94a3b8", material: "metal", scale: [0.7, 0.28, 0.45], label: "Satellite" },
  rocket: { primitive: "cone", color: "#e2e8f0", material: "metal", scale: [0.45, 1.3, 0.45], label: "Rocket" },
  atom: { primitive: "icosahedron", color: "#67e8f9", material: "emissive", scale: [0.7, 0.7, 0.7], label: "Atom" },
  molecule: { primitive: "icosahedron", color: "#a78bfa", material: "glass", scale: [0.85, 0.85, 0.85], label: "Molecule" },
  dna: { primitive: "torusKnot", color: "#f472b6", material: "standard", scale: [0.8, 0.8, 0.8], label: "DNA" },
  cell: { primitive: "sphere", color: "#86efac", material: "glass", scale: [1, 1, 1], label: "Cell" },
  brain: { primitive: "sphere", color: "#fb7185", material: "standard", scale: [0.9, 0.75, 0.85], label: "Brain" },
  book: { primitive: "box", color: "#b45309", material: "standard", scale: [0.85, 0.18, 1.05], label: "Book" },
  pillar: { primitive: "cylinder", color: "#d6d3d1", material: "standard", scale: [0.35, 1.6, 0.35], label: "Pillar" },
  temple: { primitive: "cone", color: "#f59e0b", material: "standard", scale: [1.1, 1.2, 1.1], label: "Temple" },
  mountain: { primitive: "cone", color: "#78716c", material: "standard", scale: [1.4, 1.1, 1.4], label: "Mountain" },
  tree: { primitive: "cone", color: "#15803d", material: "standard", scale: [0.7, 1.2, 0.7], label: "Tree" },
  server: { primitive: "box", color: "#334155", material: "metal", scale: [0.7, 1.1, 0.45], label: "Server" },
  chip: { primitive: "box", color: "#22d3ee", material: "metal", scale: [0.9, 0.12, 0.9], label: "Chip" },
  crystal: { primitive: "octahedron", color: "#c4b5fd", material: "glass", scale: [0.7, 1, 0.7], label: "Crystal" },
  wave: { primitive: "torus", color: "#38bdf8", material: "glass", scale: [1.1, 0.35, 1.1], label: "Wave" },
  monument: { primitive: "box", color: "#a8a29e", material: "standard", scale: [0.7, 1.4, 0.7], label: "Monument" },
};

export const FALLBACK_MODEL: CatalogModel = {
  primitive: "octahedron",
  color: "#f59e0b",
  material: "emissive",
  scale: [0.55, 0.8, 0.55],
  label: "Fallback marker",
};

export function lookupModel(modelId: string | undefined): { model: CatalogModel; fallback: boolean; id: string } {
  if (!modelId) return { model: FALLBACK_MODEL, fallback: false, id: "" };
  const key = modelId.trim().toLowerCase();
  const found = MODEL_CATALOG[key];
  if (found) return { model: found, fallback: false, id: key };
  return { model: { ...FALLBACK_MODEL, label: `Missing: ${key}` }, fallback: true, id: key };
}
