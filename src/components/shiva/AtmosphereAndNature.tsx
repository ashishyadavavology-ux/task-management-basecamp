import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import gsap from "gsap";
import { EnvironmentConfig } from "./types";

interface AtmosphereAndNatureProps {
  config: EnvironmentConfig;
  quality: "high" | "low";
}

const skyVertexShader = /* glsl */ `
  varying vec3 vWorldPosition;
  void main() {
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    vWorldPosition = worldPosition.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const skyFragmentShader = /* glsl */ `
  uniform vec3 uTopColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uSunColor;
  uniform vec3 uSunDir;
  uniform float uStarsOpacity;
  uniform float uTime;
  varying vec3 vWorldPosition;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  void main() {
    vec3 dir = normalize(vWorldPosition);
    float h = clamp(dir.y, 0.0, 1.0);
    vec3 col = mix(uHorizonColor, uTopColor, pow(h, 0.52));

    // Atmospheric Mie-like sunrise/moonlight scatter around sun direction
    float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
    col += uSunColor * pow(sunDot, 6.0) * 0.35;
    col += uSunColor * pow(sunDot, 48.0) * 0.55;

    // Twinkling stars in upper hemisphere
    if (uStarsOpacity > 0.01 && h > 0.05) {
      vec3 starGrid = floor(dir * 190.0);
      float starVal = hash(starGrid);
      if (starVal > 0.9945) {
        float twinkle = 0.6 + 0.4 * sin(uTime * 2.2 + starVal * 100.0);
        col += vec3(0.9, 0.95, 1.0) * twinkle * uStarsOpacity * smoothstep(0.05, 0.35, h);
      }
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

function PineTree({
  position,
  scale = 1,
  windStrength,
  phase,
}: {
  position: [number, number, number];
  scale?: number;
  windStrength: number;
  phase: number;
}) {
  const groupRef = useRef<THREE.Group>(null);

  useFrame((state) => {
    if (groupRef.current) {
      const t = state.clock.elapsedTime;
      groupRef.current.rotation.z = Math.sin(t * (1.1 + windStrength * 0.6) + phase) * 0.03 * windStrength;
      groupRef.current.rotation.x = Math.cos(t * 0.8 + phase) * 0.018 * windStrength;
    }
  });

  return (
    <group ref={groupRef} position={position} scale={scale}>
      {/* Trunk */}
      <mesh position={[0, 1.0, 0]} castShadow>
        <cylinderGeometry args={[0.1, 0.18, 2.0, 7]} />
        <meshStandardMaterial color="#4a311e" roughness={0.92} />
      </mesh>
      {/* Layered Himalayan Deodar Foliage */}
      <mesh position={[0, 2.1, 0]} castShadow>
        <coneGeometry args={[1.15, 1.9, 9]} />
        <meshStandardMaterial color="#274e2f" roughness={0.86} />
      </mesh>
      <mesh position={[0, 3.05, 0]} castShadow>
        <coneGeometry args={[0.9, 1.65, 9]} />
        <meshStandardMaterial color="#2f5e38" roughness={0.86} />
      </mesh>
      <mesh position={[0, 3.85, 0]} castShadow>
        <coneGeometry args={[0.62, 1.35, 9]} />
        <meshStandardMaterial color="#386c42" roughness={0.84} />
      </mesh>
    </group>
  );
}

function GrassAndFlowers({ windStrength }: { windStrength: number }) {
  const groupRef = useRef<THREE.Group>(null);

  const tufts = useMemo(() => {
    const items: { pos: [number, number, number]; scale: number; hasFlower: boolean; flowerColor: string; phase: number }[] = [];
    const flowerColors = ["#ffd166", "#ff9f1c", "#f4a261", "#fff1a8"];
    for (let i = 0; i < 42; i++) {
      const angle = (i / 42) * Math.PI * 2;
      const r = 3.2 + (i % 6) * 1.45;
      const x = Math.cos(angle) * r - (i % 2 === 0 ? 0.8 : -0.6);
      const z = Math.sin(angle) * r - 1.2;
      // Skip right in the river channel
      if (x > 1.5 && x < 7.5 && z > -10) continue;
      items.push({
        pos: [x, -0.35, z],
        scale: 0.7 + (i % 4) * 0.2,
        hasFlower: i % 3 === 0,
        flowerColor: flowerColors[i % flowerColors.length],
        phase: i * 0.7,
      });
    }
    return items;
  }, []);

  useFrame((state) => {
    if (!groupRef.current) return;
    const t = state.clock.elapsedTime;
    groupRef.current.children.forEach((child, idx) => {
      child.rotation.z = Math.sin(t * (1.8 + windStrength) + idx) * 0.08 * windStrength;
    });
  });

  return (
    <group ref={groupRef}>
      {tufts.map((item, idx) => (
        <group key={idx} position={item.pos} scale={item.scale}>
          <mesh position={[0, 0.2, 0]} rotation={[0.1, 0, 0.12]}>
            <coneGeometry args={[0.16, 0.45, 5]} />
            <meshStandardMaterial color="#46733b" roughness={0.9} />
          </mesh>
          <mesh position={[0.08, 0.18, 0.05]} rotation={[-0.1, 0.5, -0.15]}>
            <coneGeometry args={[0.13, 0.38, 5]} />
            <meshStandardMaterial color="#558746" roughness={0.9} />
          </mesh>
          {item.hasFlower && (
            <mesh position={[0.03, 0.44, 0.02]}>
              <sphereGeometry args={[0.055, 6, 6]} />
              <meshStandardMaterial color={item.flowerColor} roughness={0.6} />
            </mesh>
          )}
        </group>
      ))}
    </group>
  );
}

function FlyingBirds({ visible }: { visible: boolean }) {
  const birdsRef = useRef<THREE.Group>(null);

  const birds = useMemo(
    () => [
      { x: -16, y: 12.5, z: -26, speed: 1.6, phase: 0.2 },
      { x: -18.5, y: 13.2, z: -28, speed: 1.55, phase: 1.4 },
      { x: -14.2, y: 11.8, z: -24, speed: 1.65, phase: 2.5 },
      { x: -22, y: 14.0, z: -32, speed: 1.45, phase: 3.6 },
      { x: -19.8, y: 12.9, z: -30, speed: 1.5, phase: 4.4 },
    ],
    [],
  );

  useFrame((state, delta) => {
    if (!birdsRef.current || !visible) return;
    const t = state.clock.elapsedTime;
    birdsRef.current.children.forEach((bird, idx) => {
      const cfg = birds[idx];
      bird.position.x += delta * cfg.speed;
      bird.position.y = cfg.y + Math.sin(t * 1.2 + cfg.phase) * 0.35;
      if (bird.position.x > 34) {
        bird.position.x = -34;
      }
      // Flapping wings
      const leftWing = bird.children[0];
      const rightWing = bird.children[1];
      const flap = Math.sin(t * 7.5 + cfg.phase) * 0.45;
      if (leftWing) leftWing.rotation.z = flap;
      if (rightWing) rightWing.rotation.z = -flap;
    });
  });

  if (!visible) return null;

  return (
    <group ref={birdsRef}>
      {birds.map((b, i) => (
        <group key={i} position={[b.x, b.y, b.z]}>
          <mesh position={[-0.18, 0, 0]} rotation={[0, 0, 0.2]}>
            <boxGeometry args={[0.36, 0.025, 0.1]} />
            <meshBasicMaterial color="#2a2d34" />
          </mesh>
          <mesh position={[0.18, 0, 0]} rotation={[0, 0, -0.2]}>
            <boxGeometry args={[0.36, 0.025, 0.1]} />
            <meshBasicMaterial color="#2a2d34" />
          </mesh>
        </group>
      ))}
    </group>
  );
}

export function AtmosphereAndNature({ config, quality }: AtmosphereAndNatureProps) {
  const { scene } = useThree();
  const skyMatRef = useRef<THREE.ShaderMaterial>(null);
  const sunLightRef = useRef<THREE.DirectionalLight>(null);
  const fillLightRef = useRef<THREE.DirectionalLight>(null);
  const hemiLightRef = useRef<THREE.HemisphereLight>(null);
  const ambientLightRef = useRef<THREE.AmbientLight>(null);
  const rimLightRef = useRef<THREE.PointLight>(null);
  const cloudsRef = useRef<THREE.Group>(null);
  const mistRef = useRef<THREE.Group>(null);
  const divineParticlesRef = useRef<THREE.Points>(null);
  const rainRef = useRef<THREE.Points>(null);

  const skyUniforms = useMemo(
    () => ({
      uTopColor: { value: new THREE.Color(config.skyTop) },
      uHorizonColor: { value: new THREE.Color(config.skyHorizon) },
      uSunColor: { value: new THREE.Color(config.sunColor) },
      uSunDir: { value: new THREE.Vector3(...config.sunPosition).normalize() },
      uStarsOpacity: { value: config.starsOpacity },
      uTime: { value: 0 },
    }),
    [],
  );

  // Smooth GSAP transitions on environment preset changes
  useEffect(() => {
    if (skyMatRef.current) {
      const topTarget = new THREE.Color(config.skyTop);
      const horizonTarget = new THREE.Color(config.skyHorizon);
      const sunTarget = new THREE.Color(config.sunColor);
      const sunDirTarget = new THREE.Vector3(...config.sunPosition).normalize();

      gsap.to(skyMatRef.current.uniforms.uTopColor.value, {
        r: topTarget.r,
        g: topTarget.g,
        b: topTarget.b,
        duration: 1.6,
        ease: "power2.inOut",
      });
      gsap.to(skyMatRef.current.uniforms.uHorizonColor.value, {
        r: horizonTarget.r,
        g: horizonTarget.g,
        b: horizonTarget.b,
        duration: 1.6,
        ease: "power2.inOut",
      });
      gsap.to(skyMatRef.current.uniforms.uSunColor.value, {
        r: sunTarget.r,
        g: sunTarget.g,
        b: sunTarget.b,
        duration: 1.6,
      });
      gsap.to(skyMatRef.current.uniforms.uSunDir.value, {
        x: sunDirTarget.x,
        y: sunDirTarget.y,
        z: sunDirTarget.z,
        duration: 1.6,
      });
      gsap.to(skyMatRef.current.uniforms.uStarsOpacity, {
        value: config.starsOpacity,
        duration: 1.6,
        ease: "power2.inOut",
      });
    }

    if (sunLightRef.current) {
      const sunCol = new THREE.Color(config.sunColor);
      gsap.to(sunLightRef.current.color, {
        r: sunCol.r,
        g: sunCol.g,
        b: sunCol.b,
        duration: 1.5,
      });
      gsap.to(sunLightRef.current, {
        intensity: config.sunIntensity,
        duration: 1.5,
      });
      gsap.to(sunLightRef.current.position, {
        x: config.sunPosition[0],
        y: config.sunPosition[1],
        z: config.sunPosition[2],
        duration: 1.8,
        ease: "power2.inOut",
      });
    }

    if (ambientLightRef.current) {
      const ambCol = new THREE.Color(config.ambientColor);
      gsap.to(ambientLightRef.current.color, {
        r: ambCol.r,
        g: ambCol.g,
        b: ambCol.b,
        duration: 1.5,
      });
      gsap.to(ambientLightRef.current, {
        intensity: config.ambientIntensity,
        duration: 1.5,
      });
    }

    if (hemiLightRef.current) {
      const skyCol = new THREE.Color(config.skyHorizon).lerp(new THREE.Color("#ffffff"), 0.35);
      gsap.to(hemiLightRef.current.color, { r: skyCol.r, g: skyCol.g, b: skyCol.b, duration: 1.5 });
      gsap.to(hemiLightRef.current, { intensity: config.ambientIntensity * 0.9, duration: 1.5 });
    }

    if (fillLightRef.current) {
      const fillCol = new THREE.Color(config.ambientColor);
      gsap.to(fillLightRef.current.color, { r: fillCol.r, g: fillCol.g, b: fillCol.b, duration: 1.5 });
      gsap.to(fillLightRef.current, { intensity: config.id === "night" ? 0.35 : 0.75, duration: 1.5 });
    }

    if (rimLightRef.current) {
      const rimCol = new THREE.Color(config.rimColor);
      gsap.to(rimLightRef.current.color, {
        r: rimCol.r,
        g: rimCol.g,
        b: rimCol.b,
        duration: 1.5,
      });
      gsap.to(rimLightRef.current, {
        intensity: config.rimIntensity * 8,
        duration: 1.5,
      });
    }

    if (scene.fog && scene.fog instanceof THREE.FogExp2) {
      const fogCol = new THREE.Color(config.fogColor);
      gsap.to(scene.fog.color, {
        r: fogCol.r,
        g: fogCol.g,
        b: fogCol.b,
        duration: 1.6,
      });
      gsap.to(scene.fog, {
        density: config.fogDensity,
        duration: 1.6,
      });
    }
  }, [config, scene]);

  // Tree placements along valley & flanks
  const trees = useMemo(
    () => [
      { pos: [-7.5, -0.35, -4.5] as [number, number, number], scale: 1.15, phase: 0.2 },
      { pos: [-10.2, -0.1, -8.5] as [number, number, number], scale: 1.35, phase: 1.1 },
      { pos: [-13.0, 0.4, -13.0] as [number, number, number], scale: 1.45, phase: 2.3 },
      { pos: [-6.5, -0.4, 3.5] as [number, number, number], scale: 0.95, phase: 0.8 },
      { pos: [-11.5, 0.2, 5.5] as [number, number, number], scale: 1.25, phase: 1.9 },
      { pos: [-15.5, 1.1, -3.5] as [number, number, number], scale: 1.5, phase: 3.1 },
      { pos: [-5.8, -0.3, -10.5] as [number, number, number], scale: 1.1, phase: 2.6 },
      { pos: [17.5, 0.8, -8.0] as [number, number, number], scale: 1.35, phase: 0.5 },
      { pos: [19.0, 0.4, 2.0] as [number, number, number], scale: 1.25, phase: 1.6 },
      { pos: [16.0, 0.1, 8.5] as [number, number, number], scale: 1.05, phase: 2.9 },
      { pos: [21.5, 1.5, -14.0] as [number, number, number], scale: 1.5, phase: 0.9 },
      { pos: [-18.0, 1.4, -18.0] as [number, number, number], scale: 1.6, phase: 2.1 },
    ],
    [],
  );

  // Soft multi-puff cloud clusters
  const cloudGroups = useMemo(
    () => [
      { x: -34, y: 20, z: -48, scale: 1.4 },
      { x: -10, y: 24, z: -56, scale: 1.7 },
      { x: 22, y: 21, z: -44, scale: 1.5 },
      { x: 42, y: 18, z: -34, scale: 1.25 },
      { x: -46, y: 17, z: -30, scale: 1.3 },
    ],
    [],
  );

  // Divine floating golden/blue particles
  const particleCount = quality === "low" ? 90 : 240;
  const particleData = useMemo(() => {
    const positions = new Float32Array(particleCount * 3);
    const speeds = new Float32Array(particleCount);
    for (let i = 0; i < particleCount; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 22;
      positions[i * 3 + 1] = Math.random() * 8;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 20 - 2;
      speeds[i] = 0.18 + Math.random() * 0.35;
    }
    return { positions, speeds };
  }, [particleCount]);

  // Rain particles
  const rainCount = quality === "low" ? 350 : 950;
  const rainPositions = useMemo(() => {
    const arr = new Float32Array(rainCount * 3);
    for (let i = 0; i < rainCount; i++) {
      arr[i * 3] = (Math.random() - 0.5) * 44;
      arr[i * 3 + 1] = Math.random() * 22;
      arr[i * 3 + 2] = (Math.random() - 0.5) * 44 - 5;
    }
    return arr;
  }, [rainCount]);

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;

    if (skyMatRef.current) {
      skyMatRef.current.uniforms.uTime.value = t;
    }

    if (cloudsRef.current) {
      cloudsRef.current.children.forEach((child, idx) => {
        child.position.x += delta * (0.32 + idx * 0.05) * (0.7 + config.windStrength * 0.4);
        if (child.position.x > 65) {
          child.position.x = -65;
        }
      });
    }

    if (mistRef.current) {
      mistRef.current.children.forEach((child, idx) => {
        child.position.x = Math.sin(t * 0.12 + idx * 2.1) * 8;
      });
    }

    if (divineParticlesRef.current) {
      const posAttr = divineParticlesRef.current.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < particleCount; i++) {
        let y = posAttr.getY(i) + particleData.speeds[i] * delta;
        if (y > 8.5) y = 0.1;
        posAttr.setY(i, y);
      }
      posAttr.needsUpdate = true;
    }

    if (rainRef.current && config.rainIntensity > 0.01) {
      const posAttr = rainRef.current.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < rainCount; i++) {
        let y = posAttr.getY(i) - delta * 24;
        if (y < -0.5) y = 21;
        posAttr.setY(i, y);
      }
      posAttr.needsUpdate = true;
    }
  });

  return (
    <group>
      <fogExp2 attach="fog" args={[config.fogColor, config.fogDensity]} />

      {/* Sky Dome with Sunrise Scatter */}
      <mesh>
        <sphereGeometry args={[150, 32, 24]} />
        <shaderMaterial
          ref={skyMatRef}
          vertexShader={skyVertexShader}
          fragmentShader={skyFragmentShader}
          uniforms={skyUniforms}
          side={THREE.BackSide}
          depthWrite={false}
        />
      </mesh>

      {/* Sun / Moon Celestial Disc */}
      <mesh position={config.sunPosition}>
        <sphereGeometry args={[2.8, 20, 20]} />
        <meshBasicMaterial color={config.sunColor} />
      </mesh>

      {/* Volumetric God-Ray Cones */}
      {config.godRayOpacity > 0.02 && (
        <group position={[10, 14, -30]} rotation={[0.28, -0.15, -0.32]}>
          <mesh>
            <coneGeometry args={[16, 38, 24, 1, true]} />
            <meshBasicMaterial
              color={config.sunColor}
              transparent
              opacity={config.godRayOpacity * 0.38}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
              side={THREE.DoubleSide}
            />
          </mesh>
        </group>
      )}

      {/* Scene Lighting: Hemisphere + Ambient + Sun + Front Bounce Fill */}
      <hemisphereLight ref={hemiLightRef} args={[config.skyHorizon, "#5a4d41", config.ambientIntensity * 0.9]} />
      <ambientLight ref={ambientLightRef} color={config.ambientColor} intensity={config.ambientIntensity} />
      <directionalLight
        ref={sunLightRef}
        position={config.sunPosition}
        color={config.sunColor}
        intensity={config.sunIntensity}
        castShadow
        shadow-mapSize-width={quality === "low" ? 1024 : 2048}
        shadow-mapSize-height={quality === "low" ? 1024 : 2048}
        shadow-camera-near={5}
        shadow-camera-far={95}
        shadow-camera-left={-22}
        shadow-camera-right={22}
        shadow-camera-top={22}
        shadow-camera-bottom={-22}
        shadow-bias={-0.0005}
      />
      {/* Soft front-facing sky bounce so mountain faces toward camera are never black */}
      <directionalLight
        ref={fillLightRef}
        position={[-12, 16, 26]}
        color={config.ambientColor}
        intensity={config.id === "night" ? 0.35 : 0.75}
      />
      {/* Divine Rim Light behind Shiva */}
      <pointLight
        ref={rimLightRef}
        position={[0, 3.6, -2.5]}
        color={config.rimColor}
        intensity={config.rimIntensity * 8}
        distance={18}
      />

      {/* Himalayan Pine / Deodar Trees */}
      <group>
        {trees.map((t, i) => (
          <PineTree key={i} position={t.pos} scale={t.scale} windStrength={config.windStrength} phase={t.phase} />
        ))}
      </group>

      {/* Alpine Grass & Wildflowers */}
      <GrassAndFlowers windStrength={config.windStrength} />

      {/* Distant Flying Birds (Morning & Afternoon) */}
      <FlyingBirds visible={config.id === "morning" || config.id === "afternoon"} />

      {/* Moving Clouds */}
      <group ref={cloudsRef}>
        {cloudGroups.map((c, idx) => (
          <group key={idx} position={[c.x, c.y, c.z]} scale={c.scale}>
            <mesh position={[0, 0, 0]} scale={[1.6, 0.85, 1.1]}>
              <sphereGeometry args={[2.8, 14, 12]} />
              <meshStandardMaterial color={config.cloudColor} transparent opacity={config.cloudOpacity} roughness={1} />
            </mesh>
            <mesh position={[2.8, -0.3, 0.3]} scale={[1.4, 0.8, 1.0]}>
              <sphereGeometry args={[2.1, 14, 12]} />
              <meshStandardMaterial color={config.cloudColor} transparent opacity={config.cloudOpacity} roughness={1} />
            </mesh>
            <mesh position={[-2.6, -0.4, -0.2]} scale={[1.4, 0.8, 1.0]}>
              <sphereGeometry args={[2.2, 14, 12]} />
              <meshStandardMaterial color={config.cloudColor} transparent opacity={config.cloudOpacity} roughness={1} />
            </mesh>
          </group>
        ))}
      </group>

      {/* Low-lying Valley Mist */}
      <group ref={mistRef}>
        {[-12, -2, 8].map((zPos, i) => (
          <mesh key={i} position={[0, 0.45 + i * 0.2, zPos]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[52, 16]} />
            <meshBasicMaterial
              color={config.fogColor}
              transparent
              opacity={config.rainIntensity > 0 ? 0.22 : 0.11}
              depthWrite={false}
            />
          </mesh>
        ))}
      </group>

      {/* Floating Divine Particles */}
      <points ref={divineParticlesRef}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[particleData.positions, 3]} />
        </bufferGeometry>
        <pointsMaterial
          color="#ffd97d"
          size={0.11}
          transparent
          opacity={0.75}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>

      {/* Rainfall Particles */}
      {config.rainIntensity > 0.01 && (
        <points ref={rainRef}>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[rainPositions, 3]} />
          </bufferGeometry>
          <pointsMaterial
            color="#c7e0ff"
            size={0.09}
            transparent
            opacity={0.55 * config.rainIntensity}
            depthWrite={false}
          />
        </points>
      )}
    </group>
  );
}
