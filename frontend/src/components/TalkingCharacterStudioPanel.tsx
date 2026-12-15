import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Film,
  Image as ImageIcon,
  Link2,
  Mic,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  Video,
  Volume2,
  XCircle,
} from "lucide-react";
import { studioApi } from "../api/client";
import type {
  CharacterProfile,
  DialogueSegment,
  HardwareEngineReport,
  ProjectDetail,
  ProviderStatusResponse,
  TalkingClip,
} from "../types/studio";

interface TalkingCharacterStudioPanelProps {
  activeProject: ProjectDetail | null;
  allCharacters: CharacterProfile[];
  providerStatus: ProviderStatusResponse | null;
  onSceneAttached: (projectId: string) => Promise<void>;
}

const ASPECT_PRESETS = [
  { id: "9:16", label: "9:16 Vertical (Reels/Shorts)", w: 1080, h: 1920 },
  { id: "16:9", label: "16:9 Landscape (YouTube)", w: 1920, h: 1080 },
  { id: "1:1", label: "1:1 Square", w: 1080, h: 1080 },
] as const;

export const TalkingCharacterStudioPanel: React.FC<TalkingCharacterStudioPanelProps> = ({
  activeProject,
  allCharacters,
  providerStatus,
  onSceneAttached,
}) => {
  const [clips, setClips] = useState<TalkingClip[]>([]);
  const [activeClip, setActiveClip] = useState<TalkingClip | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [attachSceneId, setAttachSceneId] = useState<string>("");
  const [importSceneId, setImportSceneId] = useState<string>("");
  const [previewAudioUrl, setPreviewAudioUrl] = useState<string | null>(null);
  const [hwReport, setHwReport] = useState<HardwareEngineReport | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const patchTimerRef = useRef<number | null>(null);
  const pendingPatchRef = useRef<Record<string, unknown>>({});

  const characterPool = useMemo(() => {
    const map = new Map<string, CharacterProfile>();
    (activeProject?.characters || []).forEach((c) => map.set(c.id, c));
    allCharacters.forEach((c) => map.set(c.id, c));
    return Array.from(map.values());
  }, [activeProject?.characters, allCharacters]);

  const lipsyncProviders = useMemo(
    () => (providerStatus?.providers || []).filter((p) => p.category === "lipsync"),
    [providerStatus],
  );
  const anyLipsyncOnline = lipsyncProviders.some((p) => p.available);

  const loadClips = useCallback(async () => {
    try {
      const list = await studioApi.listTalkingClips(activeProject?.id);
      setClips(list);
      setActiveClip((prev) => {
        if (prev && list.some((c) => c.id === prev.id)) {
          return list.find((c) => c.id === prev.id) || null;
        }
        return list[0] || null;
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load talking clips.");
    } finally {
      setLoading(false);
    }
  }, [activeProject?.id]);

  useEffect(() => {
    loadClips();
    studioApi.getLocalHardwareReport().then(setHwReport).catch(() => {});
  }, [loadClips]);

  useEffect(() => {
    if (activeProject?.scenes.length && !attachSceneId) {
      setAttachSceneId(activeProject.scenes[0].id);
      setImportSceneId(activeProject.scenes[0].id);
    }
  }, [activeProject?.scenes, attachSceneId]);

  // Poll while generating lip-sync video
  useEffect(() => {
    if (!activeClip || (activeClip.status !== "queued" && activeClip.status !== "generating")) {
      return;
    }
    const timer = window.setInterval(async () => {
      try {
        const refreshed = await studioApi.getTalkingClip(activeClip.id);
        setActiveClip(refreshed);
        setClips((prev) => prev.map((c) => (c.id === refreshed.id ? refreshed : c)));
      } catch {
        // ignore transient poll glitch
      }
    }, 1500);
    return () => window.clearInterval(timer);
  }, [activeClip]);

  const createNewClip = async (fromSceneId?: string) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusyAction("creating");
    try {
      const created = await studioApi.createTalkingClip({
        project_id: activeProject?.id || null,
        scene_id: fromSceneId || null,
        aspect_ratio:
          activeProject?.aspect_ratio === "16:9"
            ? "16:9"
            : activeProject?.aspect_ratio === "1:1"
            ? "1:1"
            : "9:16",
        fps: activeProject?.fps === 24 ? 24 : 30,
      });
      setClips((prev) => [created, ...prev]);
      setActiveClip(created);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to create talking clip.");
    } finally {
      setBusyAction(null);
    }
  };

  const patchClipDebounced = (patch: Record<string, unknown>) => {
    if (!activeClip) return;
    const cid = activeClip.id;
    setActiveClip((prev) => (prev ? { ...prev, ...patch } : prev));
    pendingPatchRef.current = { ...pendingPatchRef.current, ...patch };
    if (patchTimerRef.current) window.clearTimeout(patchTimerRef.current);

    patchTimerRef.current = window.setTimeout(async () => {
      const toSend = { ...pendingPatchRef.current };
      pendingPatchRef.current = {};
      try {
        const updated = await studioApi.updateTalkingClip(cid, toSend);
        setActiveClip(updated);
        setClips((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Failed to save clip settings.");
      }
    }, 450);
  };

  const flushPendingPatch = async () => {
    if (!activeClip || Object.keys(pendingPatchRef.current).length === 0) return;
    if (patchTimerRef.current) window.clearTimeout(patchTimerRef.current);
    const toSend = { ...pendingPatchRef.current };
    pendingPatchRef.current = {};
    const updated = await studioApi.updateTalkingClip(activeClip.id, toSend);
    setActiveClip(updated);
  };

  const updateSegmentLocal = (segId: string, patch: Partial<DialogueSegment>) => {
    if (!activeClip) return;
    const nextSegs = activeClip.dialogue_segments.map((s) =>
      s.id === segId ? { ...s, ...patch } : s,
    );
    patchClipDebounced({ dialogue_segments: nextSegs });
  };

  const addDialogueSegment = () => {
    if (!activeClip) return;
    const newSeg: DialogueSegment = {
      id: `seg_${Date.now().toString(36)}`,
      character_id: activeClip.character_id,
      character_name: "",
      image_url: activeClip.source_image_url,
      text: "",
      language: activeProject?.language.toLowerCase().includes("hindi") ? "Hindi" : "English",
      gender: "female",
      provider: "auto",
      voice: activeProject?.language.toLowerCase().includes("hindi")
        ? "edge:hi-IN-SwaraNeural"
        : "edge:en-IN-NeerjaNeural",
      speed: 1.0,
      pitch_hz: 0,
      volume: 1.0,
      audio_url: null,
      audio_source: "none",
      duration_sec: null,
    };
    patchClipDebounced({
      dialogue_segments: [...activeClip.dialogue_segments, newSeg],
    });
  };

  const removeDialogueSegment = (segId: string) => {
    if (!activeClip || activeClip.dialogue_segments.length <= 1) return;
    patchClipDebounced({
      dialogue_segments: activeClip.dialogue_segments.filter((s) => s.id !== segId),
    });
  };

  const handlePreviewSegmentVoice = async (seg: DialogueSegment) => {
    setErrorMsg(null);
    setBusyAction(`preview_${seg.id}`);
    try {
      const sample =
        seg.text.trim().slice(0, 240) ||
        (seg.language === "Hindi"
          ? "नमस्ते! कथा स्टूडियो एआई में आपका स्वागत है।"
          : "Welcome to KathaStudio AI Talking Character Studio.");
      const res = await studioApi.previewTtsVoice({
        text: sample,
        provider: seg.provider,
        language: seg.language,
        gender: seg.gender,
        voice: seg.voice,
        speed: seg.speed,
        pitch_hz: seg.pitch_hz,
        volume: seg.volume,
      });
      setPreviewAudioUrl(res.audio_url);
      if (previewAudioRef.current) {
        previewAudioRef.current.src = res.audio_url;
        previewAudioRef.current.play().catch(() => {});
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Voice preview failed.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleGenerateSegmentAudio = async (seg: DialogueSegment) => {
    if (!activeClip) return;
    setErrorMsg(null);
    setBusyAction(`tts_${seg.id}`);
    try {
      await flushPendingPatch();
      const updated = await studioApi.generateSegmentSpeech(activeClip.id, seg.id, {
        provider: seg.provider,
        language: seg.language,
        gender: seg.gender,
        voice: seg.voice,
        speed: seg.speed,
        pitch_hz: seg.pitch_hz,
        volume: seg.volume,
      });
      setActiveClip(updated);
      setClips((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Speech generation failed.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleGenerateAllAudio = async () => {
    if (!activeClip) return;
    setErrorMsg(null);
    setBusyAction("all_audio");
    try {
      await flushPendingPatch();
      const updated = await studioApi.generateAllTalkingAudio(activeClip.id);
      setActiveClip(updated);
      setClips((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setSuccessMsg("Generated & merged dialogue speech audio.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Audio generation failed.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleGenerateVideo = async () => {
    if (!activeClip) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusyAction("video");
    try {
      await flushPendingPatch();
      const updated = await studioApi.generateTalkingVideo(activeClip.id, {
        lipsync_provider: activeClip.lipsync_provider,
        expression_style: activeClip.expression_style,
        head_motion: activeClip.head_motion,
        aspect_ratio: activeClip.aspect_ratio,
        resolution_width: activeClip.resolution_width,
        resolution_height: activeClip.resolution_height,
        fps: activeClip.fps,
        include_scene_bgm: activeClip.include_scene_bgm,
        bgm_volume: activeClip.bgm_volume,
      });
      setActiveClip(updated);
      setClips((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to start talking video generation.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleAttachToScene = async () => {
    if (!activeClip || !attachSceneId || !activeProject) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusyAction("attach");
    try {
      await studioApi.attachTalkingToScene(activeClip.id, attachSceneId);
      await onSceneAttached(activeProject.id);
      setSuccessMsg("Talking video & synced dialogue audio attached to story scene timeline.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to attach clip to scene.");
    } finally {
      setBusyAction(null);
    }
  };

  const voicesForSegment = (seg: DialogueSegment) => {
    const all = providerStatus?.voices || [];
    const byLang = all.filter(
      (v) => !v.language || v.language.toLowerCase() === seg.language.toLowerCase(),
    );
    const pool = byLang.length ? byLang : all;
    const byGender = pool.filter((v) => !v.gender || v.gender === seg.gender);
    return byGender.length ? byGender : pool;
  };

  return (
    <div className="mx-auto max-w-[1440px] space-y-5 p-5">
      {/* Header & Clip Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-zinc-800 bg-[#12151c] p-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-violet-400">
            <Sparkles className="h-3.5 w-3.5" />
            <span>AI Talking Character Studio · Lip-Sync Engine</span>
          </div>
          <h1 className="mt-0.5 text-xl font-bold text-white">
            Static Character Portrait to Talking MP4 Video
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {clips.length > 0 && (
            <select
              value={activeClip?.id || ""}
              onChange={(e) => {
                const found = clips.find((c) => c.id === e.target.value) || null;
                setActiveClip(found);
                setErrorMsg(null);
                setSuccessMsg(null);
              }}
              className="rounded-xl border border-zinc-700 bg-[#0d1016] px-3 py-2 text-xs text-white"
            >
              {clips.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title} ({c.status})
                </option>
              ))}
            </select>
          )}

          {activeProject && activeProject.scenes.length > 0 && (
            <div className="flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-[#0d1016] px-2 py-1">
              <select
                value={importSceneId}
                onChange={(e) => setImportSceneId(e.target.value)}
                className="bg-transparent text-xs text-zinc-200 focus:outline-none"
              >
                {activeProject.scenes.map((sc) => (
                  <option key={sc.id} value={sc.id} className="bg-[#12151c]">
                    Scene {sc.order_index + 1}: {sc.title.slice(0, 26)}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={busyAction === "creating"}
                onClick={() => createNewClip(importSceneId)}
                className="rounded-lg bg-emerald-600/20 px-2.5 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-600 hover:text-white"
              >
                Import Scene
              </button>
            </div>
          )}

          <button
            type="button"
            disabled={busyAction === "creating"}
            onClick={() => createNewClip()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-violet-500"
          >
            <Plus className="h-4 w-4" />
            <span>New Talking Clip</span>
          </button>

          {activeClip && (
            <button
              type="button"
              title="Delete clip"
              onClick={async () => {
                if (!window.confirm(`Delete "${activeClip.title}"?`)) return;
                await studioApi.deleteTalkingClip(activeClip.id);
                setActiveClip(null);
                await loadClips();
              }}
              className="rounded-xl border border-zinc-800 p-2 text-zinc-400 hover:text-rose-400"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-400" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-400" />
          <span>{successMsg}</span>
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl border border-zinc-800 bg-[#12151c] p-12 text-center text-sm text-zinc-400">
          Loading Talking Character Studio...
        </div>
      ) : !activeClip ? (
        <div className="rounded-2xl border border-dashed border-zinc-800 bg-[#12151c]/60 p-14 text-center space-y-3">
          <Video className="mx-auto h-10 w-10 text-violet-400/70" />
          <h2 className="text-base font-semibold text-white">Create Your First Talking Character Video</h2>
          <p className="mx-auto max-w-lg text-xs text-zinc-400">
            Upload a portrait of Lord Rama, Krishna, Shiva, or any character, enter Hindi or English dialogue, synthesize natural Edge TTS speech, and generate lip-synced MP4 clips via MuseTalk / Wav2Lip / ComfyUI.
          </p>
          <button
            type="button"
            onClick={() => createNewClip()}
            className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-violet-500"
          >
            <Plus className="h-4 w-4" />
            <span>Create Talking Character Clip</span>
          </button>
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-12">
          {/* LEFT: Portrait Image + Video & Lip-Sync Config */}
          <div className="space-y-4 lg:col-span-3">
            <div className="rounded-2xl border border-zinc-800 bg-[#12151c] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                  <ImageIcon className="h-3.5 w-3.5 text-violet-400" />
                  Character Portrait
                </h2>
                <span className="text-[10px] text-zinc-500">
                  {activeClip.source_image_origin === "uploaded"
                    ? "Original Uploaded"
                    : activeClip.source_image_origin === "character_library"
                    ? "Library Ref"
                    : "None"}
                </span>
              </div>

              <div className="overflow-hidden rounded-xl border border-zinc-800 bg-[#0d1016]">
                {activeClip.source_image_url ? (
                  <img
                    src={activeClip.source_image_url}
                    alt={activeClip.title}
                    className="h-56 w-full object-contain bg-black"
                  />
                ) : (
                  <div className="flex h-44 flex-col items-center justify-center p-4 text-center text-xs text-zinc-500">
                    <ImageIcon className="h-7 w-7 mb-2 text-zinc-600" />
                    Upload JPG, PNG, or WebP portrait (original file preserved)
                  </div>
                )}
              </div>

              <label className="cursor-pointer flex w-full items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-medium text-white hover:bg-zinc-800">
                <Upload className="h-3.5 w-3.5 text-emerald-400" />
                <span>Upload Portrait Image</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    setErrorMsg(null);
                    try {
                      const updated = await studioApi.uploadTalkingPortrait(activeClip.id, f);
                      setActiveClip(updated);
                    } catch (err) {
                      setErrorMsg(err instanceof Error ? err.message : "Image upload failed.");
                    }
                    e.target.value = "";
                  }}
                />
              </label>

              {characterPool.length > 0 && (
                <div>
                  <label className="mb-1 block text-[11px] text-zinc-400">
                    Or Pick from Character Library
                  </label>
                  <div className="grid grid-cols-2 gap-1.5 max-h-36 overflow-y-auto pr-1">
                    {characterPool
                      .filter((c) => c.images.length > 0)
                      .map((ch) => (
                        <button
                          key={ch.id}
                          type="button"
                          onClick={async () => {
                            setErrorMsg(null);
                            try {
                              const updated = await studioApi.useCharacterPortrait(
                                activeClip.id,
                                ch.id,
                              );
                              setActiveClip(updated);
                            } catch (err) {
                              setErrorMsg(
                                err instanceof Error ? err.message : "Failed to select character.",
                              );
                            }
                          }}
                          className={`flex items-center gap-1.5 rounded-lg border p-1.5 text-left text-[11px] ${
                            activeClip.character_id === ch.id
                              ? "border-violet-500 bg-violet-500/15 text-white"
                              : "border-zinc-800 bg-[#0d1016] text-zinc-300 hover:border-zinc-700"
                          }`}
                        >
                          <img
                            src={ch.images[0].file_url}
                            alt={ch.name}
                            className="h-7 w-7 rounded object-cover shrink-0"
                          />
                          <span className="truncate">{ch.name}</span>
                        </button>
                      ))}
                  </div>
                </div>
              )}
            </div>

            {/* Video Format & Lip-Sync Animation Controls */}
            <div className="rounded-2xl border border-zinc-800 bg-[#12151c] p-4 space-y-3 text-xs">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Video & Lip-Sync Settings
              </h2>

              <div>
                <label className="mb-1 block text-[11px] text-zinc-400">Clip Title</label>
                <input
                  value={activeClip.title}
                  onChange={(e) => patchClipDebounced({ title: e.target.value })}
                  className="w-full rounded-lg border border-zinc-800 bg-[#0d1016] px-2.5 py-1.5 text-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] text-zinc-400">Aspect Ratio</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {ASPECT_PRESETS.map((ap) => (
                    <button
                      key={ap.id}
                      type="button"
                      onClick={() =>
                        patchClipDebounced({
                          aspect_ratio: ap.id,
                          resolution_width: ap.w,
                          resolution_height: ap.h,
                        })
                      }
                      className={`rounded-lg border py-1.5 text-center font-mono text-[11px] ${
                        activeClip.aspect_ratio === ap.id
                          ? "border-violet-500 bg-violet-600/20 text-white"
                          : "border-zinc-800 bg-[#0d1016] text-zinc-400"
                      }`}
                    >
                      {ap.id}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <div>
                  <label className="mb-1 block text-[10px] text-zinc-400">Width</label>
                  <input
                    type="number"
                    min={256}
                    max={3840}
                    step={2}
                    value={activeClip.resolution_width}
                    onChange={(e) =>
                      patchClipDebounced({ resolution_width: Number(e.target.value) || 1080 })
                    }
                    className="w-full rounded-lg border border-zinc-800 bg-[#0d1016] px-2 py-1 font-mono text-[11px] text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] text-zinc-400">Height</label>
                  <input
                    type="number"
                    min={256}
                    max={3840}
                    step={2}
                    value={activeClip.resolution_height}
                    onChange={(e) =>
                      patchClipDebounced({ resolution_height: Number(e.target.value) || 1920 })
                    }
                    className="w-full rounded-lg border border-zinc-800 bg-[#0d1016] px-2 py-1 font-mono text-[11px] text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] text-zinc-400">FPS</label>
                  <select
                    value={activeClip.fps}
                    onChange={(e) => patchClipDebounced({ fps: Number(e.target.value) })}
                    className="w-full rounded-lg border border-zinc-800 bg-[#0d1016] px-2 py-1 text-[11px] text-white"
                  >
                    <option value={24}>24</option>
                    <option value={30}>30</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] text-zinc-400">AI Lip-Sync Model</label>
                <select
                  value={activeClip.lipsync_provider}
                  onChange={(e) => patchClipDebounced({ lipsync_provider: e.target.value })}
                  className="w-full rounded-lg border border-zinc-800 bg-[#0d1016] px-2.5 py-1.5 text-white"
                >
                  <option value="musetalk">MuseTalk 1.5 Local Worker (MIT)</option>
                  <option value="comfyui_lipsync">ComfyUI (MuseTalk / SadTalker)</option>
                  <option value="wav2lip">Wav2Lip (Non-Commercial LRS2 Restricted)</option>
                  <option value="custom_http">Custom Local GPU Endpoint</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[11px] text-zinc-400">Expression</label>
                  <select
                    value={activeClip.expression_style}
                    onChange={(e) => patchClipDebounced({ expression_style: e.target.value })}
                    className="w-full rounded-lg border border-zinc-800 bg-[#0d1016] px-2 py-1.5 text-white"
                  >
                    <option value="natural">Natural</option>
                    <option value="serene">Serene / Calm</option>
                    <option value="expressive">Expressive</option>
                    <option value="dramatic">Dramatic</option>
                  </select>
                </div>
                <label className="flex items-center gap-2 pt-5 text-[11px] text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={activeClip.head_motion}
                    onChange={(e) => patchClipDebounced({ head_motion: e.target.checked })}
                    className="accent-violet-500"
                  />
                  <span>Subtle Head Motion</span>
                </label>
              </div>

              {activeProject?.bgm_track_url && (
                <div className="border-t border-zinc-800 pt-2 space-y-1.5">
                  <label className="flex items-center gap-2 text-[11px] text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={activeClip.include_scene_bgm}
                      onChange={(e) => patchClipDebounced({ include_scene_bgm: e.target.checked })}
                      className="accent-amber-400"
                    />
                    <span>Mix Project BGM (Ducked)</span>
                  </label>
                  {activeClip.include_scene_bgm && (
                    <input
                      type="range"
                      min={0.05}
                      max={0.6}
                      step={0.02}
                      value={activeClip.bgm_volume}
                      onChange={(e) => patchClipDebounced({ bgm_volume: Number(e.target.value) })}
                      className="w-full accent-amber-400"
                    />
                  )}
                </div>
              )}
            </div>
          </div>

          {/* CENTER: Multi-Segment Dialogue & Voice Editor */}
          <div className="space-y-4 lg:col-span-5">
            <div className="rounded-2xl border border-zinc-800 bg-[#12151c] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                  <Mic className="h-3.5 w-3.5 text-emerald-400" />
                  Dialogue Segments & Speech ({activeClip.dialogue_segments.length})
                </h2>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={addDialogueSegment}
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] text-zinc-200 hover:bg-zinc-800"
                  >
                    <Plus className="h-3 w-3" /> Add Segment
                  </button>
                  <button
                    type="button"
                    disabled={busyAction === "all_audio"}
                    onClick={handleGenerateAllAudio}
                    className="rounded-lg bg-emerald-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                  >
                    {busyAction === "all_audio" ? "Generating..." : "Generate All Voices"}
                  </button>
                </div>
              </div>

              <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
                {activeClip.dialogue_segments.map((seg, idx) => {
                  const vList = voicesForSegment(seg);
                  return (
                    <div
                      key={seg.id}
                      className="rounded-xl border border-zinc-800 bg-[#0d1016] p-3.5 space-y-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-violet-500/20 px-2 py-0.5 font-mono text-[10px] text-violet-300">
                            Segment {idx + 1}
                          </span>
                          {characterPool.length > 0 && (
                            <select
                              value={seg.character_id || ""}
                              onChange={(e) => {
                                const cid = e.target.value || null;
                                const found = characterPool.find((c) => c.id === cid);
                                updateSegmentLocal(seg.id, {
                                  character_id: cid,
                                  character_name: found?.name || "",
                                  image_url: found?.images[0]?.file_url || activeClip.source_image_url,
                                });
                              }}
                              className="rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1 text-[11px] text-zinc-200"
                            >
                              <option value="">Main Portrait</option>
                              {characterPool.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                        {activeClip.dialogue_segments.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeDialogueSegment(seg.id)}
                            className="text-zinc-500 hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>

                      <textarea
                        rows={4}
                        value={seg.text}
                        onChange={(e) => updateSegmentLocal(seg.id, { text: e.target.value })}
                        placeholder="Enter dialogue in Hindi (देवनागरी), English, or any Unicode language...&#10;&#10;उदाहरण: हे पार्थ! सत्य और धर्म के मार्ग पर सदैव अडिग रहो।"
                        className="w-full rounded-xl border border-zinc-800 bg-[#12151c] p-3 text-sm leading-relaxed text-white placeholder:text-zinc-600 focus:border-violet-500 focus:outline-none"
                      />

                      <div className="grid grid-cols-3 gap-1.5">
                        <select
                          value={seg.language}
                          onChange={(e) => {
                            const lang = e.target.value;
                            const nextVoice =
                              lang === "Hindi"
                                ? seg.gender === "male"
                                  ? "edge:hi-IN-MadhurNeural"
                                  : "edge:hi-IN-SwaraNeural"
                                : seg.gender === "male"
                                ? "edge:en-IN-PrabhatNeural"
                                : "edge:en-IN-NeerjaNeural";
                            updateSegmentLocal(seg.id, { language: lang, voice: nextVoice });
                          }}
                          className="rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-[11px] text-white"
                        >
                          <option value="Hindi">Hindi (हिन्दी)</option>
                          <option value="English">English</option>
                        </select>
                        <select
                          value={seg.gender}
                          onChange={(e) => {
                            const g = e.target.value === "male" ? "male" : "female";
                            const nextVoice =
                              seg.language === "Hindi"
                                ? g === "male"
                                  ? "edge:hi-IN-MadhurNeural"
                                  : "edge:hi-IN-SwaraNeural"
                                : g === "male"
                                ? "edge:en-IN-PrabhatNeural"
                                : "edge:en-IN-NeerjaNeural";
                            updateSegmentLocal(seg.id, { gender: g, voice: nextVoice });
                          }}
                          className="rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-[11px] text-white"
                        >
                          <option value="female">Female</option>
                          <option value="male">Male</option>
                        </select>
                        <select
                          value={seg.voice}
                          onChange={(e) => updateSegmentLocal(seg.id, { voice: e.target.value })}
                          className="rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-[11px] text-white"
                        >
                          {vList.map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="grid grid-cols-2 gap-3 text-[10px] text-zinc-400">
                        <div>
                          <div className="flex justify-between">
                            <span>Speed</span>
                            <span className="font-mono">{seg.speed.toFixed(2)}x</span>
                          </div>
                          <input
                            type="range"
                            min={0.7}
                            max={1.4}
                            step={0.05}
                            value={seg.speed}
                            onChange={(e) =>
                              updateSegmentLocal(seg.id, { speed: Number(e.target.value) })
                            }
                            className="w-full accent-emerald-500"
                          />
                        </div>
                        <div>
                          <div className="flex justify-between">
                            <span>Pitch</span>
                            <span className="font-mono">
                              {seg.pitch_hz >= 0 ? "+" : ""}
                              {seg.pitch_hz}Hz
                            </span>
                          </div>
                          <input
                            type="range"
                            min={-20}
                            max={20}
                            step={2}
                            value={seg.pitch_hz}
                            onChange={(e) =>
                              updateSegmentLocal(seg.id, { pitch_hz: Number(e.target.value) })
                            }
                            className="w-full accent-violet-500"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          disabled={busyAction === `preview_${seg.id}`}
                          onClick={() => handlePreviewSegmentVoice(seg)}
                          className="inline-flex items-center gap-1 rounded-lg border border-violet-500/40 bg-violet-500/15 px-2.5 py-1.5 text-[11px] text-violet-200 hover:bg-violet-500/25"
                        >
                          <Volume2 className="h-3.5 w-3.5" />
                          <span>{busyAction === `preview_${seg.id}` ? "Loading..." : "Preview"}</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyAction === `tts_${seg.id}` || !seg.text.trim()}
                          onClick={() => handleGenerateSegmentAudio(seg)}
                          className="flex-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                        >
                          {busyAction === `tts_${seg.id}`
                            ? "Synthesizing..."
                            : seg.audio_url
                            ? "Regenerate Speech"
                            : "Generate Speech"}
                        </button>
                        <label className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-[11px] text-zinc-200 hover:bg-zinc-800">
                          <Upload className="h-3 w-3" />
                          <span>Upload Audio</span>
                          <input
                            type="file"
                            accept="audio/*"
                            className="hidden"
                            onChange={async (e) => {
                              const f = e.target.files?.[0];
                              if (!f) return;
                              setErrorMsg(null);
                              try {
                                const updated = await studioApi.uploadSegmentAudio(
                                  activeClip.id,
                                  seg.id,
                                  f,
                                );
                                setActiveClip(updated);
                              } catch (err) {
                                setErrorMsg(
                                  err instanceof Error ? err.message : "Audio upload failed.",
                                );
                              }
                              e.target.value = "";
                            }}
                          />
                        </label>
                      </div>

                      {seg.audio_url && (
                        <div className="space-y-1 pt-1">
                          <div className="flex justify-between text-[10px] text-emerald-300">
                            <span>{seg.audio_source}</span>
                            <span className="font-mono">{seg.duration_sec ?? "?"}s</span>
                          </div>
                          <audio controls src={seg.audio_url} className="w-full h-8" />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {activeClip.combined_audio_url && (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-1.5 text-xs">
                  <div className="flex justify-between font-medium text-emerald-300">
                    <span>Merged Speech Track Ready</span>
                    <span className="font-mono">{activeClip.audio_duration_sec ?? "?"}s</span>
                  </div>
                  <audio controls src={activeClip.combined_audio_url} className="w-full h-8" />
                </div>
              )}
              <audio ref={previewAudioRef} src={previewAudioUrl || undefined} className="hidden" />
            </div>
          </div>

          {/* RIGHT: Lip-Sync Video Generation, Progress & MP4 Preview */}
          <div className="space-y-4 lg:col-span-4">
            <div className="rounded-2xl border border-zinc-800 bg-[#12151c] p-4 space-y-4 text-xs">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                  <Film className="h-3.5 w-3.5 text-violet-400" />
                  Talking Video Output
                </h2>
                <span className="font-mono text-[11px] text-zinc-400">
                  {activeClip.status.toUpperCase()} · {activeClip.progress}%
                </span>
              </div>

              {/* Local AI Engine, GPU & Model Download Status */}
              {hwReport && (
                <div className="rounded-xl border border-zinc-800 bg-[#0d1016] p-3 space-y-2 text-[11px]">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-zinc-200">Local AI Engine & Hardware</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        hwReport.gpu.cuda_available
                          ? "bg-emerald-500/15 text-emerald-300"
                          : "bg-amber-500/15 text-amber-300"
                      }`}
                    >
                      {hwReport.gpu.cuda_available
                        ? `CUDA (${hwReport.gpu.gpu_name})`
                        : "CPU Only · No NVIDIA GPU"}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5 text-[10px] text-zinc-400">
                    <div>
                      RAM: <strong className="text-zinc-200">{hwReport.memory.total_gb} GB</strong>
                    </div>
                    <div>
                      FP16:{" "}
                      <strong className={hwReport.gpu.fp16_supported ? "text-emerald-300" : "text-amber-300"}>
                        {hwReport.gpu.fp16_supported ? "Supported" : "Unavailable (CPU FP32)"}
                      </strong>
                    </div>
                    <div>
                      Py 3.10 Venv:{" "}
                      <strong className={hwReport.musetalk.venv310_ready ? "text-emerald-300" : "text-amber-300"}>
                        {hwReport.musetalk.venv310_ready ? "Ready" : "Not Installed"}
                      </strong>
                    </div>
                    <div>
                      MuseTalk 1.5 Weights:{" "}
                      <strong className={hwReport.musetalk.weights_ready ? "text-emerald-300" : "text-amber-300"}>
                        {hwReport.musetalk.weights_ready ? "Downloaded" : "Pending Download"}
                      </strong>
                    </div>
                  </div>

                  {hwReport.warnings.length > 0 && (
                    <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 text-[10px] text-amber-200 space-y-1">
                      {hwReport.warnings.map((w, i) => (
                        <div key={i}>• {w}</div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {!anyLipsyncOnline && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-[11px] text-amber-200 space-y-1">
                  <div className="font-semibold">Local MuseTalk 1.5 Setup Required</div>
                  <p className="text-amber-200/80">
                    No paid APIs required. Install Python 3.10 + MuseTalk 1.5 weights locally into{" "}
                    <code className="rounded bg-black/40 px-1">backend/engines/musetalk/</code> (recommended on an NVIDIA CUDA GPU with ≥ 6–8 GB VRAM), or set{" "}
                    <code className="rounded bg-black/40 px-1">MUSETALK_REPO_DIR</code> in{" "}
                    <code className="rounded bg-black/40 px-1">backend/.env</code>.
                  </p>
                </div>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={
                    busyAction === "video" ||
                    activeClip.status === "queued" ||
                    activeClip.status === "generating"
                  }
                  onClick={handleGenerateVideo}
                  className="flex-1 rounded-xl bg-violet-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
                >
                  {activeClip.status === "queued" || activeClip.status === "generating"
                    ? `Generating Lip-Sync (${activeClip.progress}%)...`
                    : "Generate Talking Video (MP4)"}
                </button>
                {(activeClip.status === "queued" || activeClip.status === "generating") && (
                  <button
                    type="button"
                    onClick={async () => {
                      const updated = await studioApi.cancelTalkingVideo(activeClip.id);
                      setActiveClip(updated);
                    }}
                    className="inline-flex items-center gap-1 rounded-xl bg-rose-600 px-3 py-2.5 text-xs font-semibold text-white"
                  >
                    <XCircle className="h-4 w-4" /> Cancel
                  </button>
                )}
              </div>

              {(activeClip.logs.length > 0 || activeClip.error_message) && (
                <div className="space-y-2 rounded-xl border border-zinc-800 bg-[#0d1016] p-3">
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                    <div
                      className={`h-full transition-all ${
                        activeClip.status === "failed" || activeClip.status === "unconfigured"
                          ? "bg-rose-500"
                          : activeClip.status === "completed"
                          ? "bg-emerald-500"
                          : "bg-violet-500"
                      }`}
                      style={{ width: `${activeClip.progress}%` }}
                    />
                  </div>
                  {activeClip.error_message && (
                    <p className="text-[11px] text-rose-300">{activeClip.error_message}</p>
                  )}
                  <div className="max-h-28 overflow-y-auto rounded bg-black/50 p-2 font-mono text-[10px] text-zinc-400 space-y-0.5">
                    {activeClip.logs.map((line, i) => (
                      <div key={i}>{line}</div>
                    ))}
                  </div>
                </div>
              )}

              {activeClip.output_video_url ? (
                <div className="space-y-3">
                  <video
                    controls
                    src={activeClip.output_video_url}
                    className="max-h-80 w-full rounded-xl border border-zinc-800 bg-black"
                  />
                  <a
                    href={activeClip.output_video_url}
                    download={`${activeClip.title.replace(/\s+/g, "_")}.mp4`}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
                  >
                    <Download className="h-4 w-4" />
                    <span>Download Talking MP4</span>
                  </a>

                  {activeProject && activeProject.scenes.length > 0 && (
                    <div className="rounded-xl border border-zinc-800 bg-[#0d1016] p-3 space-y-2">
                      <label className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-300">
                        <UserCheck className="h-3.5 w-3.5 text-emerald-400" />
                        Attach Talking Video to Story Scene
                      </label>
                      <div className="flex gap-2">
                        <select
                          value={attachSceneId}
                          onChange={(e) => setAttachSceneId(e.target.value)}
                          className="flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-[11px] text-white"
                        >
                          {activeProject.scenes.map((sc) => (
                            <option key={sc.id} value={sc.id}>
                              {sc.order_index + 1}. {sc.title}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={busyAction === "attach"}
                          onClick={handleAttachToScene}
                          className="inline-flex items-center gap-1 rounded-lg bg-violet-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-violet-500"
                        >
                          <Link2 className="h-3.5 w-3.5" />
                          <span>Attach</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-zinc-800 p-8 text-center text-[11px] text-zinc-500">
                  No talking MP4 generated yet. Upload or pick a portrait, generate Hindi/English dialogue speech, and run AI Lip-Sync.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
