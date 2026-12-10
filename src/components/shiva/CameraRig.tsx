import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import gsap from "gsap";

interface CameraRigProps {
  autoDrift: boolean;
  resetTrigger: number;
  isPortrait?: boolean;
}

const DEFAULT_TARGET: [number, number, number] = [0, 1.85, 0];

export function CameraRig({ autoDrift, resetTrigger, isPortrait = false }: CameraRigProps) {
  const controlsRef = useRef<OrbitControlsImpl>(null);
  const { camera, size } = useThree();
  const isInteracting = useRef(false);

  const isMobile = size.width < 768;
  const defaultPos: [number, number, number] =
    isPortrait || isMobile ? [0.4, 3.2, 12.2] : [0.8, 3.1, 9.6];

  // Set initial responsive camera position
  useEffect(() => {
    camera.position.set(...defaultPos);
    if (controlsRef.current) {
      controlsRef.current.target.set(...DEFAULT_TARGET);
      controlsRef.current.update();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMobile, isPortrait]);

  // Smooth GSAP camera reset when resetTrigger increments
  useEffect(() => {
    if (resetTrigger === 0) return;
    gsap.to(camera.position, {
      x: defaultPos[0],
      y: defaultPos[1],
      z: defaultPos[2],
      duration: 1.4,
      ease: "power3.inOut",
    });
    if (controlsRef.current) {
      gsap.to(controlsRef.current.target, {
        x: DEFAULT_TARGET[0],
        y: DEFAULT_TARGET[1],
        z: DEFAULT_TARGET[2],
        duration: 1.4,
        ease: "power3.inOut",
        onUpdate: () => controlsRef.current?.update(),
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetTrigger]);

  // Subtle peaceful breathing / parallax drift when not dragging
  useFrame((state, delta) => {
    if (!autoDrift || isInteracting.current || !controlsRef.current) return;
    const t = state.clock.elapsedTime;
    camera.position.x += Math.sin(t * 0.22) * delta * 0.14;
    camera.position.y += Math.cos(t * 0.18) * delta * 0.04;
    controlsRef.current.update();
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping
      dampingFactor={0.055}
      enablePan={false}
      minDistance={4.8}
      maxDistance={24}
      minPolarAngle={0.35}
      maxPolarAngle={Math.PI / 2 - 0.05}
      rotateSpeed={0.65}
      zoomSpeed={0.75}
      onStart={() => {
        isInteracting.current = true;
      }}
      onEnd={() => {
        isInteracting.current = false;
      }}
    />
  );
}
