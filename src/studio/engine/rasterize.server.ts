import { Matrix4, PerspectiveCamera, Vector3, Vector4 } from "three";
import { compileFrame } from "./compile-scene";
import { unitGeometry } from "./primitives";
import type { SceneDocument } from "./scene-schema";

const GLYPHS: Record<string, number[]> = {
  A: [0b01110, 0b10001, 0b10001, 0b11111, 0b10001, 0b10001, 0b10001],
  B: [0b11110, 0b10001, 0b10001, 0b11110, 0b10001, 0b10001, 0b11110],
  C: [0b01110, 0b10001, 0b10000, 0b10000, 0b10000, 0b10001, 0b01110],
  D: [0b11110, 0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b11110],
  E: [0b11111, 0b10000, 0b10000, 0b11110, 0b10000, 0b10000, 0b11111],
  F: [0b11111, 0b10000, 0b10000, 0b11110, 0b10000, 0b10000, 0b10000],
  G: [0b01110, 0b10001, 0b10000, 0b10111, 0b10001, 0b10001, 0b01110],
  H: [0b10001, 0b10001, 0b10001, 0b11111, 0b10001, 0b10001, 0b10001],
  I: [0b01110, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100, 0b01110],
  J: [0b00111, 0b00010, 0b00010, 0b00010, 0b10010, 0b10010, 0b01100],
  K: [0b10001, 0b10010, 0b10100, 0b11000, 0b10100, 0b10010, 0b10001],
  L: [0b10000, 0b10000, 0b10000, 0b10000, 0b10000, 0b10000, 0b11111],
  M: [0b10001, 0b11011, 0b10101, 0b10101, 0b10001, 0b10001, 0b10001],
  N: [0b10001, 0b11001, 0b10101, 0b10011, 0b10001, 0b10001, 0b10001],
  O: [0b01110, 0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b01110],
  P: [0b11110, 0b10001, 0b10001, 0b11110, 0b10000, 0b10000, 0b10000],
  Q: [0b01110, 0b10001, 0b10001, 0b10001, 0b10101, 0b10010, 0b01101],
  R: [0b11110, 0b10001, 0b10001, 0b11110, 0b10100, 0b10010, 0b10001],
  S: [0b01111, 0b10000, 0b10000, 0b01110, 0b00001, 0b00001, 0b11110],
  T: [0b11111, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100],
  U: [0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b01110],
  V: [0b10001, 0b10001, 0b10001, 0b10001, 0b01010, 0b01010, 0b00100],
  W: [0b10001, 0b10001, 0b10001, 0b10101, 0b10101, 0b11011, 0b10001],
  X: [0b10001, 0b10001, 0b01010, 0b00100, 0b01010, 0b10001, 0b10001],
  Y: [0b10001, 0b10001, 0b01010, 0b00100, 0b00100, 0b00100, 0b00100],
  Z: [0b11111, 0b00001, 0b00010, 0b00100, 0b01000, 0b10000, 0b11111],
  "0": [0b01110, 0b10001, 0b10011, 0b10101, 0b11001, 0b10001, 0b01110],
  "1": [0b00100, 0b01100, 0b00100, 0b00100, 0b00100, 0b00100, 0b01110],
  "2": [0b01110, 0b10001, 0b00001, 0b00010, 0b00100, 0b01000, 0b11111],
  "3": [0b11110, 0b00001, 0b00001, 0b01110, 0b00001, 0b00001, 0b11110],
  "4": [0b00010, 0b00110, 0b01010, 0b10010, 0b11111, 0b00010, 0b00010],
  "5": [0b11111, 0b10000, 0b10000, 0b11110, 0b00001, 0b00001, 0b11110],
  "6": [0b01110, 0b10000, 0b10000, 0b11110, 0b10001, 0b10001, 0b01110],
  "7": [0b11111, 0b00001, 0b00010, 0b00100, 0b01000, 0b01000, 0b01000],
  "8": [0b01110, 0b10001, 0b10001, 0b01110, 0b10001, 0b10001, 0b01110],
  "9": [0b01110, 0b10001, 0b10001, 0b01111, 0b00001, 0b00001, 0b01110],
  " ": [0, 0, 0, 0, 0, 0, 0],
  ".": [0, 0, 0, 0, 0, 0b00100, 0b00100],
  ",": [0, 0, 0, 0, 0b00100, 0b00100, 0b01000],
  ":": [0, 0b00100, 0b00100, 0, 0b00100, 0b00100, 0],
  "-": [0, 0, 0, 0b01110, 0, 0, 0],
  "!": [0b00100, 0b00100, 0b00100, 0b00100, 0b00100, 0, 0b00100],
  "?": [0b01110, 0b10001, 0b00001, 0b00010, 0b00100, 0, 0b00100],
};

function hex(value: string): [number, number, number] {
  const n = Number.parseInt(value.slice(1), 16);
  if (!Number.isFinite(n)) return [15, 23, 42];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function fillBackground(rgb: Uint8Array, doc: SceneDocument, width: number, height: number) {
  const top = hex(doc.background.colors[0] || "#020617");
  const bottom = hex(doc.background.colors[1] || doc.background.colors[0] || "#0f172a");
  for (let y = 0; y < height; y++) {
    const t = y / Math.max(1, height - 1);
    const r = mix(top[0], bottom[0], t);
    const g = mix(top[1], bottom[1], t);
    const b = mix(top[2], bottom[2], t);
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3;
      rgb[i] = r;
      rgb[i + 1] = g;
      rgb[i + 2] = b;
    }
  }
  if (doc.background.type === "stars") {
    for (let i = 0; i < 90; i++) {
      const x = Math.floor(Math.abs(Math.sin(i * 12.9898) * 43758.5453) % width);
      const y = Math.floor(Math.abs(Math.sin(i * 78.233) * 24634.6345) % (height * 0.72));
      const p = (y * width + x) * 3;
      rgb[p] = 255;
      rgb[p + 1] = 255;
      rgb[p + 2] = 255;
    }
  }
  if (doc.background.type === "grid") {
    for (let y = 0; y < height; y += 18) {
      for (let x = 0; x < width; x++) {
        const p = (y * width + x) * 3;
        rgb[p] = Math.min(255, rgb[p] + 18);
        rgb[p + 1] = Math.min(255, rgb[p + 1] + 28);
        rgb[p + 2] = Math.min(255, rgb[p + 2] + 36);
      }
    }
  }
}

function blendPixel(rgb: Uint8Array, index: number, color: [number, number, number], alpha: number) {
  rgb[index] = rgb[index] * (1 - alpha) + color[0] * alpha;
  rgb[index + 1] = rgb[index + 1] * (1 - alpha) + color[1] * alpha;
  rgb[index + 2] = rgb[index + 2] * (1 - alpha) + color[2] * alpha;
}

function drawText(rgb: Uint8Array, width: number, height: number, text: string, x0: number, y0: number, scale: number) {
  const chars = text.toUpperCase().slice(0, 42);
  let cursor = x0;
  for (const ch of chars) {
    const rows = GLYPHS[ch];
    if (!rows) {
      cursor += 4 * scale;
      continue;
    }
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 5; col++) {
        if (((rows[row] >> (4 - col)) & 1) === 0) continue;
        for (let sy = 0; sy < scale; sy++) {
          for (let sx = 0; sx < scale; sx++) {
            const x = cursor + col * scale + sx;
            const y = y0 + row * scale + sy;
            if (x < 0 || y < 0 || x >= width || y >= height) continue;
            const p = (y * width + x) * 3;
            rgb[p] = 255;
            rgb[p + 1] = 255;
            rgb[p + 2] = 255;
          }
        }
      }
    }
    cursor += 6 * scale;
  }
}

function paintOverlays(rgb: Uint8Array, width: number, height: number, doc: SceneDocument) {
  const title = doc.overlays.find((item) => item.slot === "title")?.text ?? "";
  const ascii = title.replace(/[^\x20-\x7e]/g, "").trim();
  if (!ascii) return;
  for (let y = 18; y < 58 && y < height; y++) {
    for (let x = 16; x < width - 16; x++) blendPixel(rgb, (y * width + x) * 3, [0, 0, 0], 0.45);
  }
  drawText(rgb, width, height, ascii, 28, 24, 3);
}

interface ScreenPoint {
  x: number;
  y: number;
  z: number;
  behind: boolean;
}

function shadeFor(
  a: Vector3,
  b: Vector3,
  c: Vector3,
  key: Vector3,
  fill: Vector3,
  ambient: number,
  keyI: number,
  fillI: number,
  emissive: boolean,
): number {
  if (emissive) return 1;
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abz = b.z - a.z;
  const acx = c.x - a.x;
  const acy = c.y - a.y;
  const acz = c.z - a.z;
  let nx = aby * acz - abz * acy;
  let ny = abz * acx - abx * acz;
  let nz = abx * acy - aby * acx;
  const len = Math.hypot(nx, ny, nz) || 1;
  nx /= len;
  ny /= len;
  nz /= len;
  const keyDot = Math.max(0, nx * key.x + ny * key.y + nz * key.z);
  const fillDot = Math.max(0, nx * fill.x + ny * fill.y + nz * fill.z);
  return Math.min(1.45, Math.max(0.16, ambient + keyI * keyDot * 0.55 + fillI * fillDot * 0.35));
}

function rasterTriangle(
  p0: ScreenPoint,
  p1: ScreenPoint,
  p2: ScreenPoint,
  color: [number, number, number],
  shade: number,
  rgb: Uint8Array,
  zbuf: Float32Array,
  width: number,
  height: number,
) {
  if (p0.behind || p1.behind || p2.behind) return;
  const minX = Math.max(0, Math.floor(Math.min(p0.x, p1.x, p2.x)));
  const maxX = Math.min(width - 1, Math.ceil(Math.max(p0.x, p1.x, p2.x)));
  const minY = Math.max(0, Math.floor(Math.min(p0.y, p1.y, p2.y)));
  const maxY = Math.min(height - 1, Math.ceil(Math.max(p0.y, p1.y, p2.y)));
  if (maxX < minX || maxY < minY) return;
  const area = (p1.x - p0.x) * (p2.y - p0.y) - (p1.y - p0.y) * (p2.x - p0.x);
  if (Math.abs(area) < 0.5) return;
  const r = Math.min(255, color[0] * shade);
  const g = Math.min(255, color[1] * shade);
  const b = Math.min(255, color[2] * shade);
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const w0 = (p1.x - p0.x) * (y - p0.y) - (p1.y - p0.y) * (x - p0.x);
      const w1 = (p2.x - p1.x) * (y - p1.y) - (p2.y - p1.y) * (x - p1.x);
      const w2 = (p0.x - p2.x) * (y - p2.y) - (p0.y - p2.y) * (x - p2.x);
      if (area > 0 ? w0 < 0 || w1 < 0 || w2 < 0 : w0 > 0 || w1 > 0 || w2 > 0) continue;
      const inv = 1 / area;
      const z = p0.z * (w0 * inv) + p1.z * ((p2.x - p0.x) * (y - p0.y) - (p2.y - p0.y) * (x - p0.x)) * inv + p2.z * ((p0.x - p1.x) * (y - p1.y) - (p0.y - p1.y) * (x - p1.x)) * inv;
      // Recompute barycentric z with the same edge weights used for coverage.
      const b0 = w0 / area;
      const b1 = ((p2.x - p0.x) * (y - p0.y) - (p2.y - p0.y) * (x - p0.x)) / area;
      const b2 = 1 - b0 - b1;
      const depth = p0.z * b0 + p1.z * b1 + p2.z * b2;
      void z;
      if (depth < -1.2 || depth > 1.2) continue;
      const idx = y * width + x;
      if (depth >= zbuf[idx]) continue;
      zbuf[idx] = depth;
      const p = idx * 3;
      rgb[p] = r;
      rgb[p + 1] = g;
      rgb[p + 2] = b;
    }
  }
}

function project(vertex: Vector3, viewProj: Matrix4, clip: Vector4, width: number, height: number): ScreenPoint {
  clip.set(vertex.x, vertex.y, vertex.z, 1).applyMatrix4(viewProj);
  if (clip.w <= 0.05) return { x: 0, y: 0, z: 1, behind: true };
  const inv = 1 / clip.w;
  return {
    x: (clip.x * inv * 0.5 + 0.5) * width,
    y: (1 - (clip.y * inv * 0.5 + 0.5)) * height,
    z: clip.z * inv,
    behind: false,
  };
}

function normalize(v: Vector3) {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  v.multiplyScalar(1 / len);
}

export function rasterizeFrame(doc: SceneDocument, timeSec: number, width: number, height: number): Uint8Array {
  const frame = compileFrame(doc, timeSec);
  const rgb = new Uint8Array(width * height * 3);
  const zbuf = new Float32Array(width * height);
  zbuf.fill(2);
  fillBackground(rgb, doc, width, height);

  const camera = new PerspectiveCamera(frame.camera.fov, width / height, 0.08, 80);
  camera.position.set(frame.camera.position[0], frame.camera.position[1], frame.camera.position[2]);
  camera.up.set(0, 1, 0);
  camera.lookAt(frame.camera.lookAt[0], frame.camera.lookAt[1], frame.camera.lookAt[2]);
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();
  const viewProj = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);

  const key = new Vector3(...frame.lighting.key.position);
  const fill = new Vector3(...frame.lighting.fill.position);
  normalize(key);
  normalize(fill);
  const world = new Matrix4();
  const clip = new Vector4();
  const va = new Vector3();
  const vb = new Vector3();
  const vc = new Vector3();

  for (const obj of frame.objects) {
    const geometry = unitGeometry(obj.primitive);
    const position = geometry.getAttribute("position");
    const index = geometry.getIndex();
    world.compose(
      new Vector3(obj.position[0], obj.position[1], obj.position[2]),
      new Vector3(obj.rotation[0], obj.rotation[1], obj.rotation[2]).length
        ? undefined
        : undefined,
    );
  }

  // The compose call above is completed per object below. This block is replaced by the real loop.
  void world;
  void positionOf;
  return paint(doc, frame, rgb, zbuf, width, height, viewProj, key, fill, clip, va, vb, vc, timeSec);
}

function positionOf() {
  return null;
}

function paint(
  doc: SceneDocument,
  frame: ReturnType<typeof compileFrame>,
  rgb: Uint8Array,
  zbuf: Float32Array,
  width: number,
  height: number,
  viewProj: Matrix4,
  key: Vector3,
  fill: Vector3,
  clip: Vector4,
  va: Vector3,
  vb: Vector3,
  vc: Vector3,
  timeSec: number,
) {
  const quatFromEuler = (rx: number, ry: number, rz: number) => {
    const cx = Math.cos(rx / 2);
    const sx = Math.sin(rx / 2);
    const cy = Math.cos(ry / 2);
    const sy = Math.sin(ry / 2);
    const cz = Math.cos(rz / 2);
    const sz = Math.sin(rz / 2);
    return {
      x: sx * cy * cz - cx * sy * sz,
      y: cx * sy * cz + sx * cy * sz,
      z: cx * cy * sz - sx * sy * cz,
      w: cx * cy * cz + sx * sy * sz,
    };
  };

  for (const obj of frame.objects) {
    const geometry = unitGeometry(obj.primitive);
    const position = geometry.getAttribute("position");
    const index = geometry.getIndex();
    const q = quatFromEuler(obj.rotation[0], obj.rotation[1], obj.rotation[2]);
    const world = new Matrix4().compose(
      new Vector3(obj.position[0], obj.position[1], obj.position[2]),
      { x: q.x, y: q.y, z: q.z, w: q.w, isQuaternion: true } as never,
      new Vector3(obj.scale[0], obj.scale[1], obj.scale[2]),
    );
    const count = index ? index.count : position.count;
    const base = hex(obj.color);
    for (let i = 0; i < count; i += 3) {
      const ia = index ? index.getX(i) : i;
      const ib = index ? index.getX(i + 1) : i + 1;
      const ic = index ? index.getX(i + 2) : i + 2;
      va.fromBufferAttribute(position, ia).applyMatrix4(world);
      const ax = va.x;
      const ay = va.y;
      const az = va.z;
      vb.fromBufferAttribute(position, ib).applyMatrix4(world);
      const bx = vb.x;
      const by = vb.y;
      const bz = vb.z;
      vc.fromBufferAttribute(position, ic).applyMatrix4(world);
      va.set(ax, ay, az);
      vb.set(bx, by, bz);
      const shade = shadeFor(va, vb, vc, key, fill, frame.lighting.ambient, frame.lighting.key.intensity, frame.lighting.fill.intensity, obj.material === "emissive");
      const p0 = project(va, viewProj, clip, width, height);
      const p1 = project(vb, viewProj, clip, width, height);
      const p2 = project(vc, viewProj, clip, width, height);
      rasterTriangle(p0, p1, p2, base, shade, rgb, zbuf, width, height);
    }
  }

  paintOverlays(rgb, width, height, doc);
  const duration = frame.durationSec;
  if (doc.transition === "fade" || doc.transition === "dissolve") {
    const edge = duration * 0.12;
    let alpha = 1;
    if (timeSec < edge) alpha = timeSec / edge;
    if (timeSec > duration - edge) alpha = Math.max(0, (duration - timeSec) / edge);
    if (alpha < 0.999) {
      for (let i = 0; i < rgb.length; i++) rgb[i] *= alpha;
    }
  }
  return rgb;
}
