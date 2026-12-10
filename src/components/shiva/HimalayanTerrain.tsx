import { useMemo } from "react";
import * as THREE from "three";

// Deterministic 2D hash & value noise for Himalayan terrain
function hash2(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function noise2(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);

  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm(x: number, y: number, octaves = 5): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    value += amp * noise2(x * freq, y * freq);
    freq *= 2.04;
    amp *= 0.5;
  }
  return value;
}

function ridgeFbm(x: number, y: number, octaves = 5): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(noise2(x * freq, y * freq) * 2 - 1);
    value += amp * n * n;
    freq *= 2.1;
    amp *= 0.5;
  }
  return value;
}

function createTerrainDetailTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#d8dce2";
  ctx.fillRect(0, 0, 512, 512);

  // Subtle organic rock & snow grain (multi-scale)
  for (let i = 0; i < 4500; i++) {
    const x = (i * 97) % 512;
    const y = (i * 193) % 512;
    const v = 180 + ((i * 53) % 70);
    ctx.fillStyle = `rgba(${v},${v},${v + 4},0.22)`;
    ctx.fillRect(x, y, 2 + (i % 3), 2 + ((i * 7) % 3));
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(18, 18);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createOrganicRockGeometry(seed: number, detail = 2): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1, detail);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const n = fbm(vx * 1.4 + seed, vz * 1.4 + vy * 1.1 + seed * 0.7, 3);
    const disp = 0.78 + n * 0.44;
    pos.setXYZ(i, vx * disp, vy * disp, vz * disp);
  }
  geo.computeVertexNormals();
  return geo;
}

export function HimalayanTerrain() {
  const detailTexture = useMemo(() => createTerrainDetailTexture(), []);

  // Main Himalayan Valley & Mountain Range
  const terrainGeometry = useMemo(() => {
    const width = 200;
    const depth = 200;
    const segs = 180;
    const geo = new THREE.PlaneGeometry(width, depth, segs, segs);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);

    const grassColor = new THREE.Color("#486e3e");
    const mossColor = new THREE.Color("#5b7d48");
    const rockColor = new THREE.Color("#767d8a");
    const slateRockColor = new THREE.Color("#5a6270");
    const snowColor = new THREE.Color("#f6f9ff");
    const tempColor = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);

      const distFromShiva = Math.hypot(x, z);
      const riverCenterX = 7.5 * Math.sin((z + 18) * 0.065) + (z < -12 ? 9.5 : 3.2);
      const distFromRiver = Math.abs(x - riverCenterX);

      // Base valley undulation
      let h = (fbm(x * 0.03 + 4.1, z * 0.03 - 2.3, 4) - 0.35) * 3.2;

      // Carve smooth river bed
      if (z > -24 && z < 50) {
        const riverMask = Math.exp(-(distFromRiver * distFromRiver) / 28);
        h -= riverMask * 1.65;
      }

      // Keep meditation sanctuary calm & level
      const sanctuaryMask = Math.exp(-(distFromShiva * distFromShiva) / 38);
      h = THREE.MathUtils.lerp(h, -0.15, sanctuaryMask * 0.88);

      // Rising Himalayan peaks in the background (z < -14) and flanks
      const backFactor = THREE.MathUtils.smoothstep(-z, 12, 72);
      const sideFactor = THREE.MathUtils.smoothstep(Math.abs(x), 18, 78);
      const mountainWeight = Math.max(backFactor, sideFactor * 0.72);

      if (mountainWeight > 0.01) {
        const ridge = ridgeFbm(x * 0.03 + 11.7, z * 0.03 + 5.2, 5);
        h += mountainWeight * (ridge * 36 + 2.5);
      }

      // Iconic Mount Kailash pyramid-like sacred peak centered slightly left-back
      const kailashDist = Math.hypot((x + 6) * 0.86, (z + 52) * 1.05);
      if (kailashDist < 36) {
        const kProfile = Math.pow(Math.max(0, 1 - kailashDist / 36), 1.32);
        const kDetail = ridgeFbm(x * 0.08, z * 0.08, 4) * 5.0;
        h = Math.max(h, kProfile * 40 + kDetail);
      }

      pos.setY(i, h);

      // Realistic alpine vertex coloring (no black artifacts)
      const snowNoise = fbm(x * 0.11, z * 0.11, 3) * 3.8;
      if (h > 11.5 + snowNoise) {
        const t = THREE.MathUtils.clamp((h - (11.5 + snowNoise)) / 4.2, 0, 1);
        tempColor.lerpColors(rockColor, snowColor, t);
      } else if (h > 3.0) {
        const t = THREE.MathUtils.clamp((h - 3.0) / 5.5, 0, 1);
        tempColor.lerpColors(mossColor, slateRockColor, t);
      } else if (h < -0.55) {
        tempColor.copy(slateRockColor);
      } else {
        const t = fbm(x * 0.15, z * 0.15, 2);
        tempColor.lerpColors(grassColor, mossColor, t);
      }

      colors[i * 3] = tempColor.r;
      colors[i * 3 + 1] = tempColor.g;
      colors[i * 3 + 2] = tempColor.b;
    }

    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    return geo;
  }, []);

  // Organic displaced rock geometries (replaces faceted low-poly dodecahedrons)
  const cliffGeo1 = useMemo(() => createOrganicRockGeometry(1.7, 3), []);
  const cliffGeo2 = useMemo(() => createOrganicRockGeometry(5.3, 3), []);
  const boulderGeo = useMemo(() => createOrganicRockGeometry(9.1, 2), []);

  // Waterfall Cliff Rock Formation (Right-back)
  const cliffRocks = useMemo(
    () => [
      { pos: [11.5, 5.4, -18.5] as [number, number, number], scale: [4.8, 7.0, 3.8] as [number, number, number], rot: [0.05, 0.3, 0.08] as [number, number, number], geo: cliffGeo1 },
      { pos: [15.4, 4.2, -16.8] as [number, number, number], scale: [3.6, 5.6, 3.2] as [number, number, number], rot: [0.1, -0.4, -0.1] as [number, number, number], geo: cliffGeo2 },
      { pos: [7.6, 3.8, -17.8] as [number, number, number], scale: [3.2, 5.0, 3.0] as [number, number, number], rot: [-0.08, 0.2, 0.12] as [number, number, number], geo: cliffGeo2 },
      { pos: [11.2, 10.2, -20.5] as [number, number, number], scale: [5.5, 4.0, 4.0] as [number, number, number], rot: [0.15, 0.1, 0] as [number, number, number], geo: cliffGeo1 },
    ],
    [cliffGeo1, cliffGeo2],
  );

  // Riverbank & Valley Boulders
  const boulders = useMemo(() => {
    const items: { pos: [number, number, number]; scale: [number, number, number]; rot: [number, number, number] }[] = [];
    for (let i = 0; i < 28; i++) {
      const angle = (i / 28) * Math.PI * 2;
      const dist = 4.4 + (i % 5) * 3.1;
      const x = Math.cos(angle) * dist + (i % 2 === 0 ? 1.5 : -1.2);
      const z = Math.sin(angle) * dist - 2.0;
      const s = 0.45 + ((i * 37) % 10) * 0.11;
      items.push({
        pos: [x, -0.25 + s * 0.22, z],
        scale: [s * 1.3, s * 0.75, s],
        rot: [(i * 0.5) % Math.PI, (i * 1.1) % Math.PI, (i * 0.3) % 0.6],
      });
    }
    return items;
  }, []);

  return (
    <group>
      {/* Himalayan Terrain */}
      <mesh geometry={terrainGeometry} receiveShadow>
        <meshStandardMaterial
          vertexColors
          map={detailTexture}
          roughness={0.88}
          metalness={0.03}
        />
      </mesh>

      {/* Waterfall Cliff Face */}
      <group>
        {cliffRocks.map((rock, idx) => (
          <mesh
            key={idx}
            geometry={rock.geo}
            position={rock.pos}
            scale={rock.scale}
            rotation={rock.rot}
            castShadow
            receiveShadow
          >
            <meshStandardMaterial
              color="#636b78"
              map={detailTexture}
              roughness={0.84}
              metalness={0.06}
            />
          </mesh>
        ))}
      </group>

      {/* Scattered Organic Boulders */}
      <group>
        {boulders.map((b, idx) => (
          <mesh
            key={idx}
            geometry={boulderGeo}
            position={b.pos}
            scale={b.scale}
            rotation={b.rot}
            castShadow
            receiveShadow
          >
            <meshStandardMaterial
              color={idx % 3 === 0 ? "#727b86" : "#5e6773"}
              map={detailTexture}
              roughness={0.86}
            />
          </mesh>
        ))}
      </group>
    </group>
  );
}
