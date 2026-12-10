import { useMemo, useRef } from "react";
import { useFrame, useLoader } from "@react-three/fiber";
import * as THREE from "three";
import { DivineAura } from "./AuraShader";

interface ShivaFigureProps {
  auraIntensity: number;
  windStrength: number;
  envTint?: string;
}

const shivaCutoutVertexShader = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;

  void main() {
    vUv = uv;
    vec3 pos = position;

    // Gentle meditative breathing wave concentrated on torso/shoulders
    float torsoMask = smoothstep(0.18, 0.45, uv.y) * smoothstep(0.82, 0.52, uv.y);
    float breath = sin(uTime * 1.15) * 0.018 * torsoMask;
    pos.y += breath * 0.65;
    pos.z += breath * 1.2;

    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const shivaCutoutFragmentShader = /* glsl */ `
  uniform sampler2D uTexture;
  uniform float uTime;
  uniform float uAuraIntensity;
  uniform vec3 uEnvTint;
  varying vec2 vUv;

  // Smooth ellipse distance helper
  float ellipseMask(vec2 uv, vec2 center, vec2 radii, float feather) {
    vec2 d = (uv - center) / radii;
    float dist = length(d);
    return smoothstep(1.0 + feather, 1.0 - feather, dist);
  }

  void main() {
    vec4 tex = texture2D(uTexture, vUv);

    // Multi-zone anatomical silhouette mask to extract Lord Shiva & tiger-skin rock
    float crown = ellipseMask(vUv, vec2(0.505, 0.83), vec2(0.085, 0.115), 0.25);
    float gangaArc = ellipseMask(vUv, vec2(0.555, 0.77), vec2(0.055, 0.12), 0.3);
    float head = ellipseMask(vUv, vec2(0.50, 0.67), vec2(0.095, 0.11), 0.22);
    float torso = ellipseMask(vUv, vec2(0.50, 0.46), vec2(0.165, 0.18), 0.22);
    float legs = ellipseMask(vUv, vec2(0.50, 0.24), vec2(0.225, 0.115), 0.22);
    float tigerBase = ellipseMask(vUv, vec2(0.50, 0.09), vec2(0.285, 0.115), 0.25);

    float silhouette = max(max(crown, gangaArc * 0.85), max(head, max(torso, max(legs, tigerBase))));

    // Feather out bright distant sky/clouds near the outer boundary
    float luma = dot(tex.rgb, vec3(0.299, 0.587, 0.114));
    float isBlueSky = clamp((tex.b - tex.r) * 2.2, 0.0, 1.0) * smoothstep(0.45, 0.78, vUv.y);
    float edgeFade = smoothstep(0.18, 0.72, silhouette);
    float alpha = silhouette * (1.0 - isBlueSky * (1.0 - edgeFade) * 0.75);

    // Soft bottom & side fade so rock ledge blends into 3D dais
    alpha *= smoothstep(0.0, 0.06, vUv.y);
    alpha *= smoothstep(0.16, 0.26, vUv.x) * smoothstep(0.84, 0.74, vUv.x);

    if (alpha < 0.02) discard;

    // Apply subtle environmental lighting tint so Shiva harmonizes with Morning/Night/Evening/Rain
    vec3 col = tex.rgb * mix(vec3(1.0), uEnvTint, 0.32);

    // Subtle divine glow on Third Eye & Crescent Moon
    float thirdEyeGlow = ellipseMask(vUv, vec2(0.50, 0.715), vec2(0.018, 0.024), 0.5);
    float moonGlow = ellipseMask(vUv, vec2(0.465, 0.805), vec2(0.032, 0.042), 0.5);
    float pulse = 0.85 + 0.15 * sin(uTime * 1.6);
    col += vec3(1.0, 0.78, 0.35) * thirdEyeGlow * 0.45 * pulse * uAuraIntensity;
    col += vec3(0.95, 0.96, 1.0) * moonGlow * 0.35 * pulse * uAuraIntensity;

    // Subtle rim light around silhouette
    float rim = smoothstep(0.55, 0.15, silhouette) * 0.28 * uAuraIntensity;
    col += mix(vec3(0.35, 0.75, 1.0), vec3(1.0, 0.78, 0.35), 0.4) * rim;

    gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
  }
`;

export function ShivaFigure({ auraIntensity, windStrength, envTint = "#ffffff" }: ShivaFigureProps) {
  const cutoutMatRef = useRef<THREE.ShaderMaterial>(null);
  const clothRef = useRef<THREE.Mesh>(null);

  const shivaTex = useLoader(THREE.TextureLoader, "/images/shiva-kailash.jpg");
  useMemo(() => {
    shivaTex.colorSpace = THREE.SRGBColorSpace;
  }, [shivaTex]);

  const cutoutUniforms = useMemo(
    () => ({
      uTexture: { value: shivaTex },
      uTime: { value: 0 },
      uAuraIntensity: { value: auraIntensity },
      uEnvTint: { value: new THREE.Color(envTint) },
    }),
    [shivaTex],
  );

  const bronzeMaterial = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: "#d49b38",
        roughness: 0.28,
        metalness: 0.82,
      }),
    [],
  );

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    if (cutoutMatRef.current) {
      cutoutMatRef.current.uniforms.uTime.value = t;
      cutoutMatRef.current.uniforms.uAuraIntensity.value = THREE.MathUtils.lerp(
        cutoutMatRef.current.uniforms.uAuraIntensity.value,
        auraIntensity,
        delta * 2.5,
      );
      cutoutMatRef.current.uniforms.uEnvTint.value.lerp(new THREE.Color(envTint), delta * 2.5);
    }

    if (clothRef.current) {
      clothRef.current.rotation.z = -0.18 + Math.sin(t * (1.8 + windStrength)) * (0.08 + windStrength * 0.08);
      clothRef.current.rotation.x = Math.cos(t * (1.4 + windStrength)) * 0.06;
    }
  });

  return (
    <group position={[0, 0.2, 0]}>
      {/* 3D Divine Aura & Sacred Mandala */}
      <DivineAura intensity={auraIntensity} />

      {/* 3D Snow-Dusted Himalayan Meditation Rock Dais */}
      <group position={[0, -0.45, 0]}>
        <mesh position={[0, 0, 0]} receiveShadow castShadow>
          <cylinderGeometry args={[2.35, 2.85, 0.78, 16]} />
          <meshStandardMaterial color="#3c434d" roughness={0.92} metalness={0.08} />
        </mesh>
        <mesh position={[0, 0.4, 0]} receiveShadow castShadow>
          <cylinderGeometry args={[2.05, 2.28, 0.18, 16]} />
          <meshStandardMaterial color="#cfdbe8" roughness={0.88} metalness={0.04} />
        </mesh>
      </group>

      {/* Extracted Photorealistic Lord Shiva Centerpiece */}
      <mesh position={[0, 1.98, 0]}>
        <planeGeometry args={[7.1, 4.0, 24, 24]} />
        <shaderMaterial
          ref={cutoutMatRef}
          vertexShader={shivaCutoutVertexShader}
          fragmentShader={shivaCutoutFragmentShader}
          uniforms={cutoutUniforms}
          transparent
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* 3D Trishula (Trident) & Damaru beside Lord Shiva */}
      <group position={[-1.95, 0.0, 0.25]} rotation={[0.04, 0.12, -0.04]}>
        <mesh position={[0, 1.5, 0]} castShadow material={bronzeMaterial}>
          <cylinderGeometry args={[0.028, 0.032, 3.3, 12]} />
        </mesh>
        <mesh position={[0, 3.4, 0]} castShadow material={bronzeMaterial}>
          <coneGeometry args={[0.05, 0.55, 10]} />
        </mesh>
        <mesh position={[0, 3.12, 0]} rotation={[0, 0, Math.PI / 2]} castShadow material={bronzeMaterial}>
          <cylinderGeometry args={[0.02, 0.02, 0.48, 8]} />
        </mesh>
        <mesh position={[-0.22, 3.32, 0]} rotation={[0, 0, 0.16]} castShadow material={bronzeMaterial}>
          <coneGeometry args={[0.036, 0.42, 10]} />
        </mesh>
        <mesh position={[0.22, 3.32, 0]} rotation={[0, 0, -0.16]} castShadow material={bronzeMaterial}>
          <coneGeometry args={[0.036, 0.42, 10]} />
        </mesh>

        {/* Damaru */}
        <group position={[0, 2.55, 0]} rotation={[0, 0, Math.PI / 2]}>
          <mesh position={[0, 0.09, 0]} castShadow>
            <coneGeometry args={[0.11, 0.18, 14]} />
            <meshStandardMaterial color="#704214" roughness={0.65} />
          </mesh>
          <mesh position={[0, -0.09, 0]} rotation={[Math.PI, 0, 0]} castShadow>
            <coneGeometry args={[0.11, 0.18, 14]} />
            <meshStandardMaterial color="#704214" roughness={0.65} />
          </mesh>
        </group>

        {/* Swaying Saffron Cloth Ribbon */}
        <mesh ref={clothRef} position={[0.12, 2.32, 0.04]} rotation={[0, 0, -0.18]}>
          <planeGeometry args={[0.18, 0.65]} />
          <meshStandardMaterial color="#e86a17" roughness={0.75} side={THREE.DoubleSide} />
        </mesh>
      </group>

      {/* 3D Kamandalu (Sacred Brass Pot) */}
      <group position={[1.85, 0.22, 0.35]}>
        <mesh castShadow material={bronzeMaterial}>
          <sphereGeometry args={[0.16, 16, 14]} />
        </mesh>
        <mesh position={[0, 0.16, 0]} castShadow material={bronzeMaterial}>
          <cylinderGeometry args={[0.06, 0.09, 0.1, 12]} />
        </mesh>
        <mesh position={[0, 0.22, 0]} material={bronzeMaterial}>
          <torusGeometry args={[0.14, 0.015, 8, 16, Math.PI]} />
        </mesh>
      </group>
    </group>
  );
}
