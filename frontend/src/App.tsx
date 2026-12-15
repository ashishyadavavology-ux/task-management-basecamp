import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  Clapperboard,
  Download,
  Film,
  LayoutDashboard,
  MessageSquareText,
  Users,
  AlertCircle,
  X,
} from "lucide-react";
import { studioApi } from "./api/client";
import { CharacterLibraryPanel } from "./components/CharacterLibraryPanel";
import { ExportAndProvidersPanel } from "./components/ExportAndProvidersPanel";
import { ProjectDashboard } from "./components/ProjectDashboard";
import { SceneEditorPanel } from "./components/SceneEditorPanel";
import { StoryInputPanel } from "./components/StoryInputPanel";
import { TalkingCharacterStudioPanel } from "./components/TalkingCharacterStudioPanel";
import type {
  BackgroundTask,
  CharacterProfile,
  FormatPresetType,
  ProjectDetail,
  ProjectSummary,
  ProviderStatusResponse,
} from "./types/studio";

type StudioView = "dashboard" | "story" | "characters" | "scenes" | "export" | "talking";

export function App() {
  const [view, setView] = useState<StudioView>("dashboard");
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [activeProject, setActiveProject] = useState<ProjectDetail | null>(null);
  const [allCharacters, setAllCharacters] = useState<CharacterProfile[]>([]);
  const [tasks, setTasks] = useState<BackgroundTask[]>([]);
  const [providerStatus, setProviderStatus] = useState<ProviderStatusResponse | null>(null);
  const [selectedSceneId, setSelectedSceneId] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<"saved" | "saving" | "dirty">("saved");
  const [bannerError, setBannerError] = useState<string | null>(null);

  // Playback state for Timeline & Three.js Stage
  const [isPlaying, setIsPlaying] = useState(false);
  const [playheadSec, setPlayheadSec] = useState(0);
  const narrationAudioRef = useRef<HTMLAudioElement | null>(null);
  const bgmAudioRef = useRef<HTMLAudioElement | null>(null);
  const lastPlayedSceneIdRef = useRef<string | null>(null);

  const projectTimerRef = useRef<number | null>(null);
  const pendingProjectPatchRef = useRef<Record<string, unknown>>({});
  const sceneTimersRef = useRef<Record<string, number>>({});
  const pendingScenePatchesRef = useRef<Record<string, Record<string, unknown>>>({});

  const sumEffectiveDuration = (scenes: ProjectDetail["scenes"]) =>
    Number(
      scenes
        .reduce((acc, s) => {
          const end = s.trim_end_sec ?? s.estimated_duration_sec;
          const eff = Math.max(1, end - Math.max(0, s.trim_start_sec || 0));
          return acc + eff;
        }, 0)
        .toFixed(2),
    );

  const refreshDashboard = useCallback(async () => {
    try {
      const [list, chars] = await Promise.all([
        studioApi.listProjects(),
        studioApi.listCharacters(),
      ]);
      setProjects(list);
      setAllCharacters(chars);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : "Failed to connect to backend API.");
    } finally {
      setLoadingProjects(false);
    }
  }, []);

  const refreshProviders = useCallback(async () => {
    try {
      const status = await studioApi.providerStatus();
      setProviderStatus(status);
    } catch {
      // handled by health/dashboard error if backend down
    }
  }, []);

  const loadProject = useCallback(async (projectId: string) => {
    try {
      const [detail, charList, taskList] = await Promise.all([
        studioApi.getProject(projectId),
        studioApi.listCharacters(),
        studioApi.listTasks(projectId),
      ]);
      setActiveProject(detail);
      setAllCharacters(charList);
      setTasks(taskList);
      setSelectedSceneId((prev) =>
        detail.scenes.some((s) => s.id === prev) ? prev : detail.scenes[0]?.id ?? null,
      );
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : "Failed to load project.");
    }
  }, []);

  useEffect(() => {
    refreshDashboard();
    refreshProviders();
  }, [refreshDashboard, refreshProviders]);

  // Poll background tasks when any task is queued/running
  useEffect(() => {
    if (!activeProject) return;
    const hasActive = tasks.some((t) => t.status === "queued" || t.status === "running");
    if (!hasActive) return;

    const timer = window.setInterval(async () => {
      try {
        const nextTasks = await studioApi.listTasks(activeProject.id);
        setTasks(nextTasks);
        const stillRunning = nextTasks.some((t) => t.status === "queued" || t.status === "running");
        if (!stillRunning) {
          await loadProject(activeProject.id);
          await refreshDashboard();
        }
      } catch {
        // ignore transient poll glitch
      }
    }, 1500);

    return () => window.clearInterval(timer);
  }, [activeProject, tasks, loadProject, refreshDashboard]);

  // Synchronized timeline playback loop
  const sceneTimeline = useMemo(() => {
    if (!activeProject) return [];
    let cursor = 0;
    return activeProject.scenes.map((sc) => {
      const start = cursor;
      const dur = sc.effective_duration_sec;
      cursor += dur;
      return { scene: sc, start, end: cursor, duration: dur };
    });
  }, [activeProject]);

  const totalTimelineSec = sceneTimeline.length
    ? sceneTimeline[sceneTimeline.length - 1].end
    : 0;

  const currentTimelineItem = useMemo(() => {
    if (!sceneTimeline.length) return null;
    return (
      sceneTimeline.find((item) => playheadSec >= item.start && playheadSec < item.end) ||
      sceneTimeline[sceneTimeline.length - 1]
    );
  }, [sceneTimeline, playheadSec]);

  const progressInScene = useMemo(() => {
    if (!currentTimelineItem) return 0;
    const local = playheadSec - currentTimelineItem.start;
    return Math.max(0, Math.min(1, local / Math.max(0.1, currentTimelineItem.duration)));
  }, [currentTimelineItem, playheadSec]);

  useEffect(() => {
    if (!isPlaying || !totalTimelineSec) {
      narrationAudioRef.current?.pause();
      bgmAudioRef.current?.pause();
      return;
    }

    // Play BGM track if available
    if (activeProject?.bgm_track_url) {
      if (!bgmAudioRef.current || bgmAudioRef.current.src !== window.location.origin + activeProject.bgm_track_url) {
        bgmAudioRef.current = new Audio(activeProject.bgm_track_url);
        bgmAudioRef.current.loop = true;
      }
      bgmAudioRef.current.volume = Math.min(1, Math.max(0, activeProject.bgm_volume));
      bgmAudioRef.current.play().catch(() => {});
    }

    const tickInterval = 50;
    const id = window.setInterval(() => {
      setPlayheadSec((prev) => {
        const next = prev + tickInterval / 1000;
        if (next >= totalTimelineSec) {
          setIsPlaying(false);
          return 0;
        }
        return next;
      });
    }, tickInterval);

    return () => window.clearInterval(id);
  }, [isPlaying, totalTimelineSec, activeProject?.bgm_track_url, activeProject?.bgm_volume]);

  // Sync active scene + narration audio during playback
  useEffect(() => {
    if (!currentTimelineItem) return;
    const sc = currentTimelineItem.scene;
    if (isPlaying) {
      setSelectedSceneId(sc.id);
      if (lastPlayedSceneIdRef.current !== sc.id) {
        lastPlayedSceneIdRef.current = sc.id;
        narrationAudioRef.current?.pause();
        if (sc.narration_audio_url) {
          const aud = new Audio(sc.narration_audio_url);
          aud.volume = Math.min(1, activeProject?.narration_volume ?? 1);
          aud.currentTime = Math.max(0, playheadSec - currentTimelineItem.start);
          aud.play().catch(() => {});
          narrationAudioRef.current = aud;
        }
      }
    } else {
      lastPlayedSceneIdRef.current = null;
    }
  }, [currentTimelineItem, isPlaying, playheadSec, activeProject?.narration_volume]);

  const handleCreateProject = async (payload: {
    title: string;
    genre: string;
    language: string;
    narrative_style: string;
    target_duration_sec: number;
    format_preset: FormatPresetType;
    folder_tag?: string | null;
  }) => {
    const created = await studioApi.createProject(payload);
    setActiveProject(created);
    setTasks([]);
    setSelectedSceneId(created.scenes[0]?.id ?? null);
    setView("story");
    await refreshDashboard();
  };

  const handleOpenProject = async (id: string) => {
    setIsPlaying(false);
    setPlayheadSec(0);
    await loadProject(id);
    setView("story");
  };

  const handlePatchProject = (patch: Record<string, unknown>): Promise<void> => {
    if (!activeProject) return Promise.resolve();
    const projectId = activeProject.id;
    setActiveProject((prev) => (prev ? { ...prev, ...patch } : prev));
    pendingProjectPatchRef.current = { ...pendingProjectPatchRef.current, ...patch };
    setSaveState("dirty");

    if (projectTimerRef.current) window.clearTimeout(projectTimerRef.current);

    return new Promise((resolve) => {
      projectTimerRef.current = window.setTimeout(async () => {
        const toSend = { ...pendingProjectPatchRef.current };
        pendingProjectPatchRef.current = {};
        setSaveState("saving");
        try {
          const updated = await studioApi.updateProject(projectId, toSend);
          setActiveProject(updated);
          setSaveState("saved");
          refreshDashboard();
        } catch (err) {
          setSaveState("dirty");
          setBannerError(err instanceof Error ? err.message : "Autosave failed.");
        }
        resolve();
      }, 650);
    });
  };

  const handleUpdateScene = (sceneId: string, patch: Record<string, unknown>): Promise<void> => {
    if (!activeProject) return Promise.resolve();
    const projectId = activeProject.id;

    // Optimistic update so UI & total duration stay 100% responsive and synchronized
    setActiveProject((prev) => {
      if (!prev) return prev;
      const nextScenes = prev.scenes.map((s) => {
        if (s.id !== sceneId) return s;
        const merged = { ...s, ...patch };
        const end = merged.trim_end_sec ?? merged.estimated_duration_sec;
        merged.effective_duration_sec = Math.max(
          1,
          Number((end - Math.max(0, merged.trim_start_sec || 0)).toFixed(2)),
        );
        return merged;
      });
      return {
        ...prev,
        scenes: nextScenes,
        total_scene_duration_sec: sumEffectiveDuration(nextScenes),
      };
    });

    pendingScenePatchesRef.current[sceneId] = {
      ...(pendingScenePatchesRef.current[sceneId] || {}),
      ...patch,
    };
    setSaveState("dirty");

    if (sceneTimersRef.current[sceneId]) {
      window.clearTimeout(sceneTimersRef.current[sceneId]);
    }

    return new Promise((resolve) => {
      sceneTimersRef.current[sceneId] = window.setTimeout(async () => {
        const toSend = { ...(pendingScenePatchesRef.current[sceneId] || {}) };
        delete pendingScenePatchesRef.current[sceneId];
        setSaveState("saving");
        try {
          const updatedScene = await studioApi.updateScene(projectId, sceneId, toSend);
          setActiveProject((prev) => {
            if (!prev) return prev;
            const nextScenes = prev.scenes.map((s) => (s.id === sceneId ? updatedScene : s));
            return {
              ...prev,
              scenes: nextScenes,
              total_scene_duration_sec: sumEffectiveDuration(nextScenes),
            };
          });
          setSaveState("saved");
        } catch (err) {
          setSaveState("dirty");
          setBannerError(err instanceof Error ? err.message : "Failed to save scene.");
        }
        resolve();
      }, 450);
    });
  };

  const storyProviders = useMemo(
    () => (providerStatus?.providers || []).filter((p) => p.category === "story"),
    [providerStatus],
  );

  return (
    <div className="flex min-h-screen bg-[#0b0d11] text-zinc-100">
      {/* Sidebar Navigation */}
      <aside className="sticky top-0 flex h-screen w-60 shrink-0 flex-col justify-between border-r border-zinc-800/80 bg-[#0f1218] p-4">
        <div className="space-y-6">
          <button
            type="button"
            onClick={() => setView("dashboard")}
            className="flex w-full items-center gap-2.5 px-2 text-left"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600 to-emerald-500 shadow-lg">
              <Clapperboard className="h-5 w-5 text-white" />
            </div>
            <div>
              <div className="text-sm font-bold tracking-tight text-white">KathaStudio AI</div>
              <div className="text-[10px] text-zinc-400">Story to Cinema Studio</div>
            </div>
          </button>

          <nav className="space-y-1 text-xs font-medium">
            <button
              type="button"
              onClick={() => setView("dashboard")}
              className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 transition ${
                view === "dashboard"
                  ? "bg-violet-600/20 text-violet-200 border border-violet-500/30"
                  : "text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-200"
              }`}
            >
              <LayoutDashboard className="h-4 w-4" />
              <span>Project Dashboard</span>
            </button>

            <div className="pt-3 pb-1 px-3 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              {activeProject ? activeProject.title.slice(0, 22) : "Open a Project"}
            </div>

            {(
              [
                { id: "story", label: "1. Story & Outline", icon: BookOpen, requiresProject: true },
                { id: "characters", label: "2. Character Library", icon: Users, requiresProject: true },
                { id: "scenes", label: "3. Scenes & Timeline", icon: Film, requiresProject: true },
                { id: "export", label: "4. Export & Providers", icon: Download, requiresProject: false },
                { id: "talking", label: "5. Talking Character Studio", icon: MessageSquareText, requiresProject: false },
              ] as const
            ).map((item) => {
              const disabled = item.requiresProject && !activeProject;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => setView(item.id)}
                  className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 transition ${
                    view === item.id
                      ? "bg-violet-600/20 text-violet-200 border border-violet-500/30"
                      : disabled
                      ? "cursor-not-allowed text-zinc-600"
                      : "text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-200"
                  }`}
                >
                  <item.icon className="h-4 w-4" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Active Project Summary Pill */}
        {activeProject && (
          <div className="rounded-xl border border-zinc-800 bg-[#141822] p-3 text-[11px] space-y-1">
            <div className="font-semibold text-white truncate">{activeProject.title}</div>
            <div className="text-zinc-400">
              {activeProject.aspect_ratio} · {activeProject.resolution_width}×
              {activeProject.resolution_height}
            </div>
            <div className="flex items-center justify-between text-zinc-500">
              <span>{activeProject.scenes.length} scenes</span>
              <span className="text-emerald-400">{activeProject.total_scene_duration_sec}s</span>
            </div>
          </div>
        )}
      </aside>

      {/* Main Studio Workspace */}
      <main className="flex-1 overflow-y-auto">
        {bannerError && (
          <div className="mx-6 mt-4 flex items-center justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 text-rose-400" />
              <span>{bannerError}</span>
            </div>
            <button type="button" onClick={() => setBannerError(null)}>
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {view === "dashboard" && (
          <ProjectDashboard
            projects={projects}
            loading={loadingProjects}
            providerStatus={providerStatus}
            onCreateProject={handleCreateProject}
            onOpenProject={handleOpenProject}
            onDuplicateProject={async (id) => {
              await studioApi.duplicateProject(id);
              await refreshDashboard();
            }}
            onDeleteProject={async (id) => {
              await studioApi.deleteProject(id);
              if (activeProject?.id === id) {
                setActiveProject(null);
              }
              await refreshDashboard();
            }}
            onOpenProviders={() => setView("export")}
          />
        )}

        {view === "story" && activeProject && (
          <div className="mx-auto max-w-7xl p-6">
            <StoryInputPanel
              project={activeProject}
              storyProviders={storyProviders}
              saveState={saveState}
              onPatchProject={handlePatchProject}
              onGenerateOutline={async (provider, count) => {
                // Flush pending edits first so backend has latest story text
                if (Object.keys(pendingProjectPatchRef.current).length > 0) {
                  const flush = { ...pendingProjectPatchRef.current };
                  pendingProjectPatchRef.current = {};
                  await studioApi.updateProject(activeProject.id, flush);
                }
                const updated = await studioApi.generateOutline(activeProject.id, provider, count);
                setActiveProject(updated);
              }}
              onApplyOutline={async (replace) => {
                const updated = await studioApi.applyOutline(activeProject.id, replace);
                setActiveProject(updated);
                setSelectedSceneId(updated.scenes[0]?.id ?? null);
                await refreshDashboard();
              }}
              onGoToScenes={() => setView("scenes")}
            />
          </div>
        )}

        {view === "characters" && activeProject && (
          <div className="mx-auto max-w-7xl p-6">
            <CharacterLibraryPanel
              project={activeProject}
              allCharacters={allCharacters}
              onCreateCharacter={async (payload, files) => {
                const created = await studioApi.createCharacter(payload);
                if (files.length > 0) {
                  await studioApi.uploadCharacterImages(created.id, files);
                }
                await loadProject(activeProject.id);
              }}
              onUpdateCharacter={async (id, patch) => {
                await studioApi.updateCharacter(id, patch);
                await loadProject(activeProject.id);
              }}
              onDeleteCharacter={async (id) => {
                await studioApi.deleteCharacter(id);
                await loadProject(activeProject.id);
              }}
              onAttachCharacter={async (charId) => {
                await studioApi.attachCharacter(charId, activeProject.id);
                await loadProject(activeProject.id);
              }}
              onDetachCharacter={async (charId) => {
                await studioApi.detachCharacter(charId, activeProject.id);
                await loadProject(activeProject.id);
              }}
              onUploadImages={async (charId, files, label) => {
                await studioApi.uploadCharacterImages(charId, files, label);
                await loadProject(activeProject.id);
              }}
              onReplaceImage={async (charId, imageId, file) => {
                await studioApi.replaceCharacterImage(charId, imageId, file);
                await loadProject(activeProject.id);
              }}
              onSetPrimaryImage={async (charId, imageId) => {
                await studioApi.setPrimaryCharacterImage(charId, imageId);
                await loadProject(activeProject.id);
              }}
              onDeleteImage={async (charId, imageId) => {
                await studioApi.deleteCharacterImage(charId, imageId);
                await loadProject(activeProject.id);
              }}
            />
          </div>
        )}

        {view === "scenes" && activeProject && (
          <div className="mx-auto max-w-[1440px] p-5">
            <SceneEditorPanel
              project={activeProject}
              providerStatus={providerStatus}
              tasks={tasks}
              selectedSceneId={selectedSceneId}
              isPlaying={isPlaying}
              playheadSec={playheadSec}
              progressInScene={progressInScene}
              onSelectScene={(id) => setSelectedSceneId(id)}
              onTogglePlay={() => setIsPlaying((p) => !p)}
              onStop={() => {
                setIsPlaying(false);
                setPlayheadSec(0);
              }}
              onSeek={(sec) => setPlayheadSec(sec)}
              onAddScene={async () => {
                const sc = await studioApi.addScene(activeProject.id, {
                  title: `Scene ${activeProject.scenes.length + 1}`,
                  narration_text: "",
                  estimated_duration_sec: 6,
                  aspect_ratio: activeProject.aspect_ratio,
                });
                await loadProject(activeProject.id);
                setSelectedSceneId(sc.id);
              }}
              onUpdateScene={handleUpdateScene}
              onDeleteScene={async (sceneId) => {
                await studioApi.deleteScene(activeProject.id, sceneId);
                await loadProject(activeProject.id);
              }}
              onReorderScenes={async (ids) => {
                const reordered = await studioApi.reorderScenes(activeProject.id, ids);
                setActiveProject((prev) => (prev ? { ...prev, scenes: reordered } : prev));
              }}
              onRegenerateScene={async (sceneId) => {
                const updated = await studioApi.regenerateScene(activeProject.id, sceneId);
                setActiveProject((prev) => {
                  if (!prev) return prev;
                  const nextScenes = prev.scenes.map((s) => (s.id === sceneId ? updated : s));
                  return {
                    ...prev,
                    scenes: nextScenes,
                    total_scene_duration_sec: sumEffectiveDuration(nextScenes),
                  };
                });
              }}
              onUploadSceneImage={async (sceneId, file) => {
                const updated = await studioApi.uploadSceneImage(activeProject.id, sceneId, file);
                setActiveProject((prev) =>
                  prev
                    ? {
                        ...prev,
                        scenes: prev.scenes.map((s) => (s.id === sceneId ? updated : s)),
                      }
                    : prev,
                );
                refreshDashboard();
              }}
              onGenerateSceneImage={async (sceneId, provider) => {
                const task = await studioApi.generateSceneImage(activeProject.id, sceneId, {
                  provider,
                });
                setTasks((prev) => [task, ...prev]);
              }}
              onGenerateAllImages={async (provider) => {
                const created = await studioApi.generateAllSceneImages(activeProject.id, {
                  provider,
                });
                if (created.length > 0) {
                  setTasks((prev) => [...created, ...prev]);
                }
              }}
              onSyncDurations={async () => {
                const updated = await studioApi.syncSceneDurations(activeProject.id);
                setActiveProject(updated);
                await refreshDashboard();
              }}
              onGenerateSceneI2V={async (sceneId, provider) => {
                const task = await studioApi.generateSceneI2V(activeProject.id, sceneId, {
                  provider,
                });
                setTasks((prev) => [task, ...prev]);
              }}
              onCancelTask={async (taskId) => {
                await studioApi.cancelTask(activeProject.id, taskId);
                await loadProject(activeProject.id);
              }}
              onGenerateTts={async (sceneId, opts) => {
                const updated = await studioApi.generateSceneTts(activeProject.id, sceneId, opts);
                setActiveProject((prev) => {
                  if (!prev) return prev;
                  const nextScenes = prev.scenes.map((s) => (s.id === sceneId ? updated : s));
                  return {
                    ...prev,
                    scenes: nextScenes,
                    total_scene_duration_sec: sumEffectiveDuration(nextScenes),
                  };
                });
                await refreshDashboard();
              }}
              onGenerateAllNarration={async (opts) => {
                const updatedScenes = await studioApi.generateAllNarration(activeProject.id, opts);
                setActiveProject((prev) =>
                  prev
                    ? {
                        ...prev,
                        scenes: updatedScenes,
                        total_scene_duration_sec: sumEffectiveDuration(updatedScenes),
                      }
                    : prev,
                );
                await refreshDashboard();
              }}
              onUploadNarration={async (sceneId, file) => {
                const updated = await studioApi.uploadSceneNarration(activeProject.id, sceneId, file);
                setActiveProject((prev) =>
                  prev
                    ? {
                        ...prev,
                        scenes: prev.scenes.map((s) => (s.id === sceneId ? updated : s)),
                      }
                    : prev,
                );
              }}
              onUploadSfx={async (sceneId, file) => {
                const updated = await studioApi.uploadSceneSfx(activeProject.id, sceneId, file);
                setActiveProject((prev) =>
                  prev
                    ? {
                        ...prev,
                        scenes: prev.scenes.map((s) => (s.id === sceneId ? updated : s)),
                      }
                    : prev,
                );
              }}
            />
          </div>
        )}

        {view === "export" && (
          <div className="mx-auto max-w-7xl p-6">
            <ExportAndProvidersPanel
              project={activeProject}
              providerStatus={providerStatus}
              tasks={tasks}
              onPatchProject={handlePatchProject}
              onUploadBgm={async (file) => {
                if (!activeProject) return;
                const updated = await studioApi.uploadProjectBgm(activeProject.id, file);
                setActiveProject(updated);
              }}
              onGeneratePresetBgm={async (presetId) => {
                if (!activeProject) return;
                const updated = await studioApi.generatePresetBgm(activeProject.id, presetId);
                setActiveProject(updated);
              }}
              onStartExport={async () => {
                if (!activeProject) return;
                const task = await studioApi.startExport(activeProject.id, {
                  format_preset: activeProject.format_preset,
                  resolution_width: activeProject.resolution_width,
                  resolution_height: activeProject.resolution_height,
                  fps: activeProject.fps,
                  burn_subtitles: activeProject.burn_subtitles,
                  subtitles_enabled: activeProject.subtitles_enabled,
                  bgm_volume: activeProject.bgm_volume,
                  narration_volume: activeProject.narration_volume,
                });
                setTasks((prev) => [task, ...prev]);
              }}
              onCancelTask={async (taskId) => {
                if (!activeProject) return;
                await studioApi.cancelTask(activeProject.id, taskId);
                await loadProject(activeProject.id);
              }}
              onRefreshProviders={refreshProviders}
            />
          </div>
        )}

        {view === "talking" && (
          <TalkingCharacterStudioPanel
            activeProject={activeProject}
            allCharacters={allCharacters}
            providerStatus={providerStatus}
            onSceneAttached={async (projectId) => {
              await loadProject(projectId);
              await refreshDashboard();
            }}
          />
        )}
      </main>
    </div>
  );
}

export default App;
