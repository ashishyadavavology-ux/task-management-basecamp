import React, { useEffect, useRef } from "react";
import * as THREE from "three";
import { AlertTriangle, Film, Pause, Play, Sparkles, Square } from "lucide-react";
import type { Scene } from "../types/studio";

interface ThreeCinematicPreviewProps {
  scene: Scene | null;
  aspectRatio: string;
  isPlaying: boolean;
  progressInScene: number; // 0..1
  subtitlesEnabled: boolean;
  onTogglePlay?: () => void;
  onStop?: () => void;
}

function parseRatio(ar: string): number {
  const parts = ar.split(":").map(Number);
  if (parts.length === 2 && parts[0] > 0 && parts[1] > 0) {
    return parts[0] / parts[1];
  }
  return 9 / 16;
}

function createSoftCircleTexture(colorInner: string, colorOuter: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, colorInner);
  grad.addColorStop(1, colorOuter);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export const ThreeCinematicPreview: React.FC<ThreeCinematicPreviewProps> = ({
  scene,
  aspectRatio,
  isPlaying,
  progressInScene,
  subtitlesEnabled,
  onTogglePlay,
  onStop,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const progressRef = useRef(progressInScene);
  const playingRef = useRef(isPlaying);
  const sceneRef = useRef(scene);

  progressRef.current = progressInScene;
  playingRef.current = isPlaying;
  sceneRef.current = scene;

  const isAiClipReady =
    scene?.animation_mode === "ai_i2v" && Boolean(scene.video_clip_url);

  useEffect(() => {
    const container = mountRef.current;
    if (!container || isAiClipReady) return;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x0c0e14, 1);
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const threeScene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 50);
    camera.position.set(0, 0, 4.2);

    // Background image plane + optional foreground parallax plane (unit 1x1 plane scaled dynamically)
    const bgGeo = new THREE.PlaneGeometry(1, 1);
    const bgMat = new THREE.MeshBasicMaterial({ color: 0x1a1e2a, transparent: true, opacity: 1 });
    const bgMesh = new THREE.Mesh(bgGeo, bgMat);
    bgMesh.position.z = -0.35;
    threeScene.add(bgMesh);

    const fgGeo = new THREE.PlaneGeometry(1, 1);
    const fgMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.0, depthWrite: false });
    const fgMesh = new THREE.Mesh(fgGeo, fgMat);
    fgMesh.position.z = 0.22;
    threeScene.add(fgMesh);

    let currentImgAspect = 1;
    const fitPlanesToStage = () => {
      const stageAspect = camera.aspect || 1;
      // Visible frustum height at z=-0.35 (distance 4.55) for fov=42 deg
      const visibleH = 2 * 4.55 * Math.tan(THREE.MathUtils.degToRad(42 / 2));
      const visibleW = visibleH * stageAspect;
      // Cover stage with slight 15% overscan margin so pan/zoom never shows black edges
      let planeW = visibleW * 1.16;
      let planeH = planeW / Math.max(0.1, currentImgAspect);
      if (planeH < visibleH * 1.16) {
        planeH = visibleH * 1.16;
        planeW = planeH * currentImgAspect;
      }
      bgMesh.scale.set(planeW, planeH, 1);
      fgMesh.scale.set(planeW * 0.88, planeH * 0.88, 1);
    };

    const resize = () => {
      const w = Math.max(160, container.clientWidth);
      const h = Math.max(160, container.clientHeight);
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      fitPlanesToStage();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    // Subtle volumetric light rays plane
    const rayTex = createSoftCircleTexture("rgba(255,220,150,0.38)", "rgba(255,220,150,0)");
    const rayMat = new THREE.MeshBasicMaterial({
      map: rayTex,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const rayMesh = new THREE.Mesh(new THREE.PlaneGeometry(4.5, 4.5), rayMat);
    rayMesh.position.set(0.8, 0.9, 0.45);
    threeScene.add(rayMesh);

    // Clouds / fog drifting layer
    const mistTex = createSoftCircleTexture("rgba(220,230,245,0.22)", "rgba(220,230,245,0)");
    const mistGroup = new THREE.Group();
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(3.2, 1.6),
        new THREE.MeshBasicMaterial({
          map: mistTex,
          transparent: true,
          opacity: 0.35,
          depthWrite: false,
        }),
      );
      m.position.set((i - 2.5) * 1.1, -0.5 + (i % 3) * 0.45, 0.38 + i * 0.01);
      mistGroup.add(m);
    }
    mistGroup.visible = false;
    threeScene.add(mistGroup);

    // Particle systems (particles / fire embers / rain)
    const particleCount = 140;
    const pPositions = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i++) {
      pPositions[i * 3] = (Math.random() - 0.5) * 5.0;
      pPositions[i * 3 + 1] = (Math.random() - 0.5) * 4.5;
      pPositions[i * 3 + 2] = 0.4 + Math.random() * 0.8;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute("position", new THREE.BufferAttribute(pPositions, 3));
    const emberTex = createSoftCircleTexture("rgba(255,210,130,0.95)", "rgba(255,120,20,0)");
    const pMat = new THREE.PointsMaterial({
      size: 0.14,
      map: emberTex,
      transparent: true,
      opacity: 0.75,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const particles = new THREE.Points(pGeo, pMat);
    threeScene.add(particles);

    // Rain streaks
    const rainCount = 120;
    const rainPos = new Float32Array(rainCount * 6);
    for (let i = 0; i < rainCount; i++) {
      const rx = (Math.random() - 0.5) * 5.2;
      const ry = (Math.random() - 0.5) * 4.8;
      const rz = 0.5 + Math.random() * 0.6;
      rainPos[i * 6] = rx;
      rainPos[i * 6 + 1] = ry;
      rainPos[i * 6 + 2] = rz;
      rainPos[i * 6 + 3] = rx - 0.04;
      rainPos[i * 6 + 4] = ry - 0.24;
      rainPos[i * 6 + 5] = rz;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute("position", new THREE.BufferAttribute(rainPos, 3));
    const rainLines = new THREE.LineSegments(
      rainGeo,
      new THREE.LineBasicMaterial({ color: 0xa5c8ff, transparent: true, opacity: 0.45 }),
    );
    rainLines.visible = false;
    threeScene.add(rainLines);

    const loader = new THREE.TextureLoader();
    let loadedUrl: string | null = null;
    let loadedFgUrl: string | null = null;

    const syncTextures = () => {
      const sc = sceneRef.current;
      const imgUrl = sc?.image_url || null;
      const fgUrl = sc?.foreground_layer_url || null;

      if (imgUrl !== loadedUrl) {
        loadedUrl = imgUrl;
        if (imgUrl) {
          loader.load(imgUrl, (tex) => {
            tex.colorSpace = THREE.SRGBColorSpace;
            currentImgAspect = (tex.image?.width || 1) / Math.max(1, tex.image?.height || 1);
            fitPlanesToStage();
            bgMat.map = tex;
            bgMat.color.setHex(0xffffff);
            bgMat.needsUpdate = true;
          });
        } else {
          currentImgAspect = camera.aspect || 1;
          fitPlanesToStage();
          bgMat.map = null;
          bgMat.color.setHex(0x181c28);
          bgMat.needsUpdate = true;
        }
      }

      if (fgUrl !== loadedFgUrl) {
        loadedFgUrl = fgUrl;
        if (fgUrl) {
          loader.load(fgUrl, (tex) => {
            tex.colorSpace = THREE.SRGBColorSpace;
            fgMat.map = tex;
            fgMat.opacity = 0.85;
            fgMat.needsUpdate = true;
          });
        } else {
          fgMat.map = null;
          fgMat.opacity = 0;
          fgMat.needsUpdate = true;
        }
      }
    };

    let rafId = 0;
    const clock = new THREE.Clock();

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      syncTextures();

      const dt = clock.getDelta();
      const elapsed = clock.elapsedTime;
      const sc = sceneRef.current;
      const t = playingRef.current ? progressRef.current : (Math.sin(elapsed * 0.4) * 0.5 + 0.5) * 0.6;
      const camMove = sc?.camera_movement || "zoom_in";
      const effects = sc?.lighting_vfx?.effects || [];

      let targetZ = 4.2;
      let targetX = 0;
      let targetY = 0;
      if (camMove === "zoom_in") {
        targetZ = 4.32 - t * 0.62;
      } else if (camMove === "zoom_out") {
        targetZ = 3.7 + t * 0.62;
      } else if (camMove === "pan_left") {
        targetX = 0.28 - t * 0.56;
        targetZ = 3.92;
      } else if (camMove === "pan_right") {
        targetX = -0.28 + t * 0.56;
        targetZ = 3.92;
      } else if (camMove === "parallax_drift") {
        targetX = Math.sin(t * Math.PI * 2) * 0.18;
        targetY = Math.cos(t * Math.PI * 2) * 0.08;
        targetZ = 3.95 - t * 0.22;
      }

      camera.position.set(targetX, targetY, targetZ);
      camera.lookAt(targetX * 0.35, targetY * 0.35, 0);
      fgMesh.position.x = -targetX * 0.18;
      fgMesh.position.y = -targetY * 0.12;

      const trans = sc?.transition || "crossfade";
      let fadeAlpha = 1.0;
      if (playingRef.current && (trans === "fade_black" || trans === "crossfade")) {
        if (t < 0.08) fadeAlpha = t / 0.08;
        else if (t > 0.92) fadeAlpha = (1 - t) / 0.08;
      }
      bgMat.opacity = Math.max(0.15, Math.min(1.0, fadeAlpha));

      const hasFog = effects.includes("fog") || effects.includes("clouds");
      mistGroup.visible = hasFog;
      if (hasFog) {
        mistGroup.children.forEach((child, i) => {
          child.position.x += dt * (0.08 + i * 0.015);
          if (child.position.x > 3.4) child.position.x = -3.4;
        });
      }

      const hasRays = effects.includes("light_rays");
      rayMat.opacity = hasRays ? 0.28 + Math.sin(elapsed * 1.2) * 0.08 : 0;

      const hasFire = effects.includes("fire");
      const hasParticles = effects.includes("particles") || hasFire;
      particles.visible = hasParticles;
      if (hasParticles) {
        pMat.color.setHex(hasFire ? 0xff9248 : 0xe8d9ff);
        pMat.size = hasFire ? 0.18 : 0.12;
        const posAttr = pGeo.getAttribute("position") as THREE.BufferAttribute;
        for (let i = 0; i < particleCount; i++) {
          let py = posAttr.getY(i) + dt * (hasFire ? 0.55 : 0.16);
          const px = posAttr.getX(i) + Math.sin(elapsed + i) * dt * 0.08;
          if (py > 2.3) py = -2.3;
          posAttr.setXY(i, px, py);
        }
        posAttr.needsUpdate = true;
      }

      const hasRain = effects.includes("rain");
      rainLines.visible = hasRain;
      if (hasRain) {
        const rAttr = rainGeo.getAttribute("position") as THREE.BufferAttribute;
        for (let i = 0; i < rainCount; i++) {
          let y1 = rAttr.getY(i * 2) - dt * 3.8;
          let x1 = rAttr.getX(i * 2) - dt * 0.6;
          if (y1 < -2.4) {
            y1 = 2.4;
            x1 = (Math.random() - 0.5) * 5.2;
          }
          rAttr.setXYZ(i * 2, x1, y1, rAttr.getZ(i * 2));
          rAttr.setXYZ(i * 2 + 1, x1 - 0.04, y1 - 0.24, rAttr.getZ(i * 2 + 1));
        }
        rAttr.needsUpdate = true;
      }

      renderer.render(threeScene, camera);
    };

    animate();

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      renderer.dispose();
    };
  }, [isAiClipReady, aspectRatio]);

  const ratio = parseRatio(scene?.aspect_ratio || aspectRatio);
  const isPortrait = ratio < 1;

  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-zinc-800 bg-[#0d1016] p-4 space-y-3">
      <div className="flex w-full flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          {isAiClipReady ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-medium text-emerald-300">
              <Film className="h-3.5 w-3.5" />
              AI Image-to-Video Clip
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-violet-500/15 px-2.5 py-0.5 font-medium text-violet-300">
              <Sparkles className="h-3.5 w-3.5" />
              Three.js Camera & VFX Preview
            </span>
          )}
          {scene?.animation_mode === "ai_i2v" && !scene.video_clip_url && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] text-amber-300">
              <AlertTriangle className="h-3 w-3" />
              AI clip not generated (camera preview only)
            </span>
          )}
        </div>
        <span className="font-mono text-[11px] text-zinc-400">
          {scene?.aspect_ratio || aspectRatio} · {scene?.camera_movement || "zoom_in"}
        </span>
      </div>

      {/* Stage Box constrained cleanly */}
      <div
        className="relative overflow-hidden rounded-xl border border-zinc-800 bg-black shadow-2xl"
        style={{
          aspectRatio: `${ratio}`,
          width: isPortrait ? "min(100%, 280px)" : "min(100%, 600px)",
          maxHeight: "390px",
        }}
      >
        {isAiClipReady && scene?.video_clip_url ? (
          /\.(mp4|webm|mov)(\?|$)/i.test(scene.video_clip_url) ? (
            <video
              controls
              loop
              playsInline
              src={scene.video_clip_url}
              className="h-full w-full object-cover"
            />
          ) : (
            <img
              src={scene.video_clip_url}
              alt={scene.title}
              className="h-full w-full object-cover"
            />
          )
        ) : (
          <div ref={mountRef} className="h-full w-full" />
        )}

        {!scene?.image_url && !isAiClipReady && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-4 text-center">
            <p className="text-xs font-medium text-zinc-300">
              {scene ? scene.title : "No scene selected"}
            </p>
            <p className="mt-1 text-[11px] text-zinc-500">
              Upload a scene image or generate via ComfyUI / SD WebUI / OpenAI in Visuals & Motion.
            </p>
          </div>
        )}

        {subtitlesEnabled && scene?.narration_text && (
          <div className="pointer-events-none absolute inset-x-3 bottom-3 flex justify-center">
            <div className="rounded-lg bg-black/75 px-3 py-1.5 text-center text-xs leading-snug text-white shadow-lg backdrop-blur-sm">
              {scene.narration_text}
            </div>
          </div>
        )}
      </div>

      {/* Preview Transport Controls */}
      {onTogglePlay && (
        <div className="flex w-full items-center justify-between gap-2 border-t border-zinc-800/80 pt-2.5 text-xs">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onTogglePlay}
              className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-500"
            >
              {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              <span>{isPlaying ? "Pause" : "Play Preview"}</span>
            </button>
            {onStop && (
              <button
                type="button"
                onClick={onStop}
                className="rounded-lg border border-zinc-700 bg-zinc-900 p-1.5 text-zinc-300 hover:text-white"
                title="Stop preview"
              >
                <Square className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <span className="truncate text-[11px] text-zinc-400">
            {scene ? `${scene.order_index + 1}. ${scene.title} (${scene.effective_duration_sec}s)` : "No scene"}
          </span>
        </div>
      )}
    </div>
  );
};
