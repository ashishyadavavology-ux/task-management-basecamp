import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

interface WaterSystemProps {
  shallowColor: string;
  deepColor: string;
  sunColor: string;
  rainIntensity: number;
  quality: "high" | "low";
}

const riverVertexShader = /* glsl */ `
  uniform float uTime;
  uniform float uRain;
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying float vWave;

  void main() {
    vUv = uv;
    vec3 pos = position;

    float wave1 = sin(pos.x * 1.6 + uTime * 1.4) * 0.035;
    float wave2 = cos(pos.y * 2.1 - uTime * 2.1) * 0.025;
    float rainWave = sin(pos.x * 9.0 + pos.y * 9.0 + uTime * 8.0) * 0.012 * uRain;

    pos.z += wave1 + wave2 + rainWave;
    vWave = wave1 + wave2;

    vec4 worldPos = modelMatrix * vec4(pos, 1.0);
    vWorldPos = worldPos.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const riverFragmentShader = /* glsl */ `
  uniform float uTime;
  uniform vec3 uShallowColor;
  uniform vec3 uDeepColor;
  uniform vec3 uSunColor;
  uniform float uRain;
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying float vWave;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  void main() {
    // Flowing river UV coordinates
    vec2 flowUv1 = vWorldPos.xz * 0.25 + vec2(0.0, -uTime * 0.35);
    vec2 flowUv2 = vWorldPos.xz * 0.45 + vec2(uTime * 0.06, -uTime * 0.55);

    float n1 = noise(flowUv1 * 3.0);
    float n2 = noise(flowUv2 * 4.5);
    float ripple = (n1 + n2) * 0.5;

    // Depth & shoreline foam
    float edgeDist = abs(vUv.x - 0.5) * 2.0;
    float depthFactor = smoothstep(0.95, 0.15, edgeDist);
    vec3 waterCol = mix(uShallowColor, uDeepColor, depthFactor * 0.8);

    // Specular highlights along wave crests
    float spec = pow(max(0.0, ripple), 5.0) * 0.55;
    waterCol += uSunColor * spec;

    // Shoreline & current foam
    float foam = smoothstep(0.74, 0.92, edgeDist + n1 * 0.14);
    float currentFoam = smoothstep(0.78, 0.95, ripple) * 0.25;
    waterCol = mix(waterCol, vec3(0.92, 0.97, 1.0), clamp(foam * 0.55 + currentFoam, 0.0, 0.75));

    // Raindrop ripple rings
    if (uRain > 0.01) {
      vec2 rainCell = floor(vWorldPos.xz * 2.4);
      vec2 rainLocal = fract(vWorldPos.xz * 2.4) - 0.5;
      float t = fract(uTime * 1.4 + hash(rainCell));
      float ring = smoothstep(0.05, 0.0, abs(length(rainLocal) - t * 0.45)) * (1.0 - t);
      waterCol += vec3(0.75, 0.88, 1.0) * ring * uRain * 0.45;
    }

    float alpha = smoothstep(1.0, 0.84, edgeDist) * 0.88;
    gl_FragColor = vec4(waterCol, alpha);
  }
`;

const waterfallVertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const waterfallFragmentShader = /* glsl */ `
  uniform float uTime;
  uniform vec3 uShallowColor;
  uniform vec3 uSunColor;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  void main() {
    // Fast downward cascade
    vec2 uvFlow = vec2(vUv.x * 5.0, vUv.y * 3.0 + uTime * 1.65);
    vec2 uvFlow2 = vec2(vUv.x * 10.0, vUv.y * 5.0 + uTime * 2.4);

    float streak1 = noise(uvFlow);
    float streak2 = noise(uvFlow2);
    float combined = streak1 * 0.6 + streak2 * 0.4;

    // White foam at top lip and bottom splash
    float topFoam = smoothstep(0.85, 1.0, vUv.y) * 0.6;
    float bottomFoam = smoothstep(0.28, 0.0, vUv.y) * 0.85;
    float streaks = smoothstep(0.45, 0.82, combined);

    vec3 baseWater = mix(uShallowColor, vec3(0.88, 0.96, 1.0), streaks * 0.78 + topFoam + bottomFoam);
    baseWater += uSunColor * 0.15;

    // Soft side edges
    float sideFade = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.84, vUv.x);
    float alpha = (0.72 + streaks * 0.25) * sideFade;

    gl_FragColor = vec4(baseWater, clamp(alpha, 0.0, 0.95));
  }
`;

export function WaterSystem({ shallowColor, deepColor, sunColor, rainIntensity, quality }: WaterSystemProps) {
  const riverMatRef = useRef<THREE.ShaderMaterial>(null);
  const waterfallMatRef = useRef<THREE.ShaderMaterial>(null);
  const splashRef = useRef<THREE.Points>(null);

  const riverUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uShallowColor: { value: new THREE.Color(shallowColor) },
      uDeepColor: { value: new THREE.Color(deepColor) },
      uSunColor: { value: new THREE.Color(sunColor) },
      uRain: { value: rainIntensity },
    }),
    [],
  );

  const waterfallUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uShallowColor: { value: new THREE.Color(shallowColor) },
      uSunColor: { value: new THREE.Color(sunColor) },
    }),
    [],
  );

  // Curved river geometry flowing from waterfall pool past Shiva
  const riverGeometry = useMemo(() => {
    const geo = new THREE.PlaneGeometry(14, 72, 28, 80);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i); // maps to Z after rotation
      const z = -y;
      const curveX = 7.5 * Math.sin((z + 18) * 0.065) + (z < -12 ? 9.5 : 3.2);
      pos.setX(i, pos.getX(i) + curveX);
    }
    geo.rotateX(-Math.PI / 2);
    return geo;
  }, []);

  // Splash & mist particles at waterfall base
  const splashCount = quality === "low" ? 60 : 160;
  const splashData = useMemo(() => {
    const positions = new Float32Array(splashCount * 3);
    const speeds = new Float32Array(splashCount);
    for (let i = 0; i < splashCount; i++) {
      positions[i * 3] = 10.6 + (Math.random() - 0.5) * 4.2;
      positions[i * 3 + 1] = -0.3 + Math.random() * 2.4;
      positions[i * 3 + 2] = -15.5 + (Math.random() - 0.5) * 3.5;
      speeds[i] = 0.6 + Math.random() * 1.4;
    }
    return { positions, speeds };
  }, [splashCount]);

  useFrame((_, delta) => {
    const targetShallow = new THREE.Color(shallowColor);
    const targetDeep = new THREE.Color(deepColor);
    const targetSun = new THREE.Color(sunColor);

    if (riverMatRef.current) {
      const u = riverMatRef.current.uniforms;
      u.uTime.value += delta;
      u.uShallowColor.value.lerp(targetShallow, delta * 2.5);
      u.uDeepColor.value.lerp(targetDeep, delta * 2.5);
      u.uSunColor.value.lerp(targetSun, delta * 2.5);
      u.uRain.value = THREE.MathUtils.lerp(u.uRain.value, rainIntensity, delta * 2.5);
    }

    if (waterfallMatRef.current) {
      const u = waterfallMatRef.current.uniforms;
      u.uTime.value += delta;
      u.uShallowColor.value.lerp(targetShallow, delta * 2.5);
      u.uSunColor.value.lerp(targetSun, delta * 2.5);
    }

    if (splashRef.current) {
      const posAttr = splashRef.current.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < splashCount; i++) {
        let y = posAttr.getY(i) + splashData.speeds[i] * delta * 1.15;
        if (y > 2.6) {
          y = -0.3;
        }
        posAttr.setY(i, y);
      }
      posAttr.needsUpdate = true;
    }
  });

  return (
    <group>
      {/* Flowing Himalayan River */}
      <mesh geometry={riverGeometry} position={[0, -0.58, 12]} receiveShadow>
        <shaderMaterial
          ref={riverMatRef}
          vertexShader={riverVertexShader}
          fragmentShader={riverFragmentShader}
          uniforms={riverUniforms}
          transparent
          depthWrite={false}
        />
      </mesh>

      {/* Plunge Pool */}
      <mesh position={[10.8, -0.52, -15.6]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[5.2, 24]} />
        <meshStandardMaterial color={shallowColor} transparent opacity={0.65} roughness={0.18} />
      </mesh>

      {/* Cascading Waterfall Sheet */}
      <mesh position={[10.9, 4.4, -16.2]} rotation={[0.14, -0.22, 0]}>
        <planeGeometry args={[4.4, 10.6, 8, 16]} />
        <shaderMaterial
          ref={waterfallMatRef}
          vertexShader={waterfallVertexShader}
          fragmentShader={waterfallFragmentShader}
          uniforms={waterfallUniforms}
          transparent
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Waterfall Splash & Mist Particles */}
      <points ref={splashRef}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[splashData.positions, 3]} />
        </bufferGeometry>
        <pointsMaterial
          color="#e8f7ff"
          size={0.42}
          transparent
          opacity={0.45}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>
    </group>
  );
}
