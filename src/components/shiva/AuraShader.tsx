import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

interface AuraShaderProps {
  intensity?: number;
}

const auraVertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const auraFragmentShader = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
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
    vec2 centered = (vUv - 0.5) * 2.0;
    float dist = length(centered);
    float angle = atan(centered.y, centered.x);

    // Soft radial falloff
    float coreGlow = exp(-dist * 2.6) * 0.95;
    float outerHalo = smoothstep(0.95, 0.25, dist) * exp(-abs(dist - 0.42) * 3.8);

    // Gentle rotating sacred rays
    float rays = sin(angle * 12.0 + uTime * 0.35) * 0.5 + 0.5;
    float rays2 = sin(angle * 7.0 - uTime * 0.22) * 0.5 + 0.5;
    float rayPattern = mix(rays, rays2, 0.5) * smoothstep(0.92, 0.15, dist) * 0.28;

    // Subtle organic shimmer
    float shimmer = noise(centered * 3.5 + vec2(0.0, -uTime * 0.3)) * 0.22;

    // Breathing pulse
    float pulse = 0.88 + 0.12 * sin(uTime * 1.15);

    vec3 golden = vec3(1.0, 0.78, 0.32);
    vec3 celestialBlue = vec3(0.32, 0.72, 1.0);

    float colorMix = smoothstep(0.18, 0.78, dist);
    vec3 color = mix(golden, celestialBlue, colorMix);
    color += golden * rayPattern * 0.85;

    float alpha = (coreGlow * 0.65 + outerHalo * 0.55 + rayPattern + shimmer * smoothstep(0.9, 0.2, dist)) * pulse * uIntensity;
    alpha *= smoothstep(1.0, 0.68, dist);

    gl_FragColor = vec4(color, clamp(alpha, 0.0, 0.92));
  }
`;

const mandalaFragmentShader = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  varying vec2 vUv;

  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    float a = atan(p.y, p.x);

    float ring1 = smoothstep(0.03, 0.0, abs(r - 0.72));
    float ring2 = smoothstep(0.025, 0.0, abs(r - 0.54));
    float petals = smoothstep(0.04, 0.0, abs(r - (0.63 + 0.06 * cos(a * 8.0 + uTime * 0.25))));
    float innerGlow = exp(-r * 3.2) * 0.35;

    float pulse = 0.85 + 0.15 * sin(uTime * 1.15 + 1.0);
    vec3 gold = vec3(1.0, 0.8, 0.38);
    vec3 blue = vec3(0.35, 0.76, 1.0);
    vec3 col = mix(blue, gold, ring1 + petals * 0.7);

    float alpha = (ring1 * 0.45 + ring2 * 0.35 + petals * 0.4 + innerGlow) * pulse * uIntensity * 0.55;
    alpha *= smoothstep(1.0, 0.78, r);

    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.85));
  }
`;

export function DivineAura({ intensity = 1.0 }: AuraShaderProps) {
  const auraMatRef = useRef<THREE.ShaderMaterial>(null);
  const mandalaMatRef = useRef<THREE.ShaderMaterial>(null);
  const smoothIntensity = useRef(intensity);

  const auraUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uIntensity: { value: intensity },
    }),
    [],
  );

  const mandalaUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uIntensity: { value: intensity },
    }),
    [],
  );

  useFrame((_, delta) => {
    smoothIntensity.current = THREE.MathUtils.lerp(smoothIntensity.current, intensity, delta * 2.0);
    if (auraMatRef.current) {
      auraMatRef.current.uniforms.uTime.value += delta;
      auraMatRef.current.uniforms.uIntensity.value = smoothIntensity.current;
    }
    if (mandalaMatRef.current) {
      mandalaMatRef.current.uniforms.uTime.value += delta;
      mandalaMatRef.current.uniforms.uIntensity.value = smoothIntensity.current;
    }
  });

  return (
    <group>
      {/* Back Halo behind Shiva's head & shoulders */}
      <mesh position={[0, 2.35, -0.55]}>
        <planeGeometry args={[5.4, 5.4]} />
        <shaderMaterial
          ref={auraMatRef}
          vertexShader={auraVertexShader}
          fragmentShader={auraFragmentShader}
          uniforms={auraUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Sacred Mandala Energy Ring on the meditation platform */}
      <mesh position={[0, 0.06, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[5.8, 5.8]} />
        <shaderMaterial
          ref={mandalaMatRef}
          vertexShader={auraVertexShader}
          fragmentShader={mandalaFragmentShader}
          uniforms={mandalaUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
    </group>
  );
}
