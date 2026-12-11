import type { MaterialKind, SceneDocument, SceneObject, Vec3 } from "./scene-schema";

export interface CompiledObject {
  id: string;
  label: string;
  primitive: SceneObject["primitive"];
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
  color: string;
  material: MaterialKind;
}

export interface CompiledFrame {
  camera: { position: Vec3; lookAt: Vec3; fov: number };
  objects: CompiledObject[];
  background: SceneDocument["background"];
  lighting: SceneDocument["lighting"];
  overlays: SceneDocument["overlays"];
  transition: SceneDocument["transition"];
  durationSec: number;
}

export function materialLook(material: MaterialKind, color: string) {
  if (material === "emissive") {
    return { color, emissive: color, emissiveIntensity: 0.9, metalness: 0.05, roughness: 0.35, opacity: 1, transparent: false };
  }
  if (material === "metal") {
    return { color, emissive: "#000000", emissiveIntensity: 0, metalness: 0.82, roughness: 0.28, opacity: 1, transparent: false };
  }
  if (material === "glass") {
    return { color, emissive: "#000000", emissiveIntensity: 0, metalness: 0.04, roughness: 0.08, opacity: 0.62, transparent: true };
  }
  return { color, emissive: "#000000", emissiveIntensity: 0, metalness: 0.06, roughness: 0.62, opacity: 1, transparent: false };
}

function pose(obj: SceneObject, timeSec: number): { position: Vec3; rotation: Vec3; scale: Vec3 } {
  const [px, py, pz] = obj.position;
  const [rx, ry, rz] = obj.rotation;
  const [sx, sy, sz] = obj.scale;
  const speed = obj.animation?.speed ?? 0;
  switch (obj.animation?.type) {
    case "spin-y":
      return { position: [px, py, pz], rotation: [rx, ry + timeSec * speed, rz], scale: [sx, sy, sz] };
    case "spin-x":
      return { position: [px, py, pz], rotation: [rx + timeSec * speed, ry, rz], scale: [sx, sy, sz] };
    case "float":
      return {
        position: [px, py + Math.sin(timeSec * Math.max(0.4, speed) * 2) * 0.22, pz],
        rotation: [rx, ry, rz],
        scale: [sx, sy, sz],
      };
    case "pulse": {
      const pulse = 1 + Math.sin(timeSec * Math.max(0.4, speed) * 2) * 0.08;
      return { position: [px, py, pz], rotation: [rx, ry, rz], scale: [sx * pulse, sy * pulse, sz * pulse] };
    }
    case "orbit": {
      const angle = timeSec * Math.max(0.25, speed);
      const radius = Math.max(0.8, Math.hypot(px, pz));
      return { position: [Math.cos(angle) * radius, py, Math.sin(angle) * radius], rotation: [rx, ry, rz], scale: [sx, sy, sz] };
    }
    case "sway":
      return {
        position: [px, py, pz],
        rotation: [rx, ry, rz + Math.sin(timeSec * Math.max(0.4, speed)) * 0.35],
        scale: [sx, sy, sz],
      };
    default:
      return { position: [px, py, pz], rotation: [rx, ry, rz], scale: [sx, sy, sz] };
  }
}

function cameraAt(doc: SceneDocument, u: number): { position: Vec3; lookAt: Vec3 } {
  const [x, y, z] = doc.camera.position;
  const look = doc.camera.lookAt;
  const travel = (k: number): Vec3 => [x * k, y * k, z * k];
  switch (doc.camera.movement) {
    case "orbit": {
      const radius = Math.max(3.2, Math.hypot(x, z));
      const angle = u * Math.PI * 1.35;
      return { position: [Math.cos(angle) * radius, y + Math.sin(u * Math.PI) * 0.25, Math.sin(angle) * radius], lookAt: look };
    }
    case "dolly-in":
      return { position: travel(1 - u * 0.28), lookAt: look };
    case "push-in":
      return { position: travel(1 - u * 0.16), lookAt: look };
    case "dolly-out":
      return { position: travel(1 + u * 0.22), lookAt: look };
    case "crane-up":
      return { position: [x, y + u * 1.4, z], lookAt: [look[0], look[1] + u * 0.35, look[2]] };
    case "pan-left":
      return { position: [x - u * 1.6, y, z], lookAt: [look[0] - u * 0.8, look[1], look[2]] };
    default:
      return { position: [x, y, z], lookAt: look };
  }
}

/** Turns a validated scene document into the pose used by Three.js templates and the renderer. */
export function compileFrame(doc: SceneDocument, timeSec: number): CompiledFrame {
  const durationSec = Math.max(3, doc.durationSec || 8);
  const u = Math.min(1, Math.max(0, timeSec / durationSec));
  let camera = cameraAt(doc, u);
  if (doc.transition === "zoom") {
    const k = 1.12 - u * 0.18;
    camera = {
      position: [camera.position[0] * k, camera.position[1] * k, camera.position[2] * k],
      lookAt: camera.lookAt,
    };
  }
  if (doc.transition === "slide") {
    const shift = (1 - u) * 1.8;
    camera = {
      position: [camera.position[0] + shift, camera.position[1], camera.position[2]],
      lookAt: [camera.lookAt[0] + shift * 0.35, camera.lookAt[1], camera.lookAt[2]],
    };
  }

  return {
    camera: { ...camera, fov: doc.camera.fov || 42 },
    objects: (doc.objects || []).map((obj) => {
      const next = pose(obj, timeSec);
      return {
        id: obj.id,
        label: obj.label,
        primitive: obj.primitive,
        position: next.position,
        rotation: next.rotation,
        scale: next.scale,
        color: obj.color,
        material: obj.material,
      };
    }),
    background: doc.background,
    lighting: doc.lighting,
    overlays: doc.overlays || [],
    transition: doc.transition,
    durationSec,
  };
}
