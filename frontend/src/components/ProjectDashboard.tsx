import React, { useMemo, useState } from "react";
import {
  Copy,
  Film,
  FolderOpen,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Clock,
  MonitorPlay,
  Cpu,
} from "lucide-react";
import type { FormatPresetType, ProjectSummary, ProviderStatusResponse } from "../types/studio";

interface ProjectDashboardProps {
  projects: ProjectSummary[];
  loading: boolean;
  providerStatus: ProviderStatusResponse | null;
  onCreateProject: (payload: {
    title: string;
    genre: string;
    language: string;
    narrative_style: string;
    target_duration_sec: number;
    format_preset: FormatPresetType;
    folder_tag?: string | null;
  }) => Promise<void>;
  onOpenProject: (id: string) => void;
  onDuplicateProject: (id: string) => Promise<void>;
  onDeleteProject: (id: string) => Promise<void>;
  onOpenProviders: () => void;
}

const FORMAT_LABELS: Record<string, string> = {
  instagram_reels: "IG Reels · 9:16",
  youtube_shorts: "YT Shorts · 9:16",
  youtube_landscape: "YouTube · 16:9",
  custom: "Custom",
};

const STATUS_BADGE: Record<string, string> = {
  idle: "bg-zinc-800 text-zinc-300 border-zinc-700",
  queued: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  rendering: "bg-violet-500/20 text-violet-300 border-violet-500/40",
  completed: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  failed: "bg-rose-500/15 text-rose-300 border-rose-500/30",
  cancelled: "bg-zinc-800 text-zinc-400 border-zinc-700",
};

export const ProjectDashboard: React.FC<ProjectDashboardProps> = ({
  projects,
  loading,
  providerStatus,
  onCreateProject,
  onOpenProject,
  onDuplicateProject,
  onDeleteProject,
  onOpenProviders,
}) => {
  const [search, setSearch] = useState("");
  const [folderFilter, setFolderFilter] = useState("ALL");
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);

  const [title, setTitle] = useState("");
  const [genre, setGenre] = useState("Mythology");
  const [language, setLanguage] = useState("Hindi + English");
  const [narrativeStyle, setNarrativeStyle] = useState("Cinematic");
  const [targetDuration, setTargetDuration] = useState(60);
  const [formatPreset, setFormatPreset] = useState<FormatPresetType>("instagram_reels");
  const [folderTag, setFolderTag] = useState("");

  const folders = useMemo(() => {
    const set = new Set<string>();
    projects.forEach((p) => {
      if (p.folder_tag) set.add(p.folder_tag);
    });
    return ["ALL", ...Array.from(set)];
  }, [projects]);

  const filtered = useMemo(() => {
    return projects.filter((p) => {
      const matchFolder = folderFilter === "ALL" || p.folder_tag === folderFilter;
      const q = search.trim().toLowerCase();
      const matchSearch =
        !q ||
        p.title.toLowerCase().includes(q) ||
        p.genre.toLowerCase().includes(q) ||
        p.language.toLowerCase().includes(q);
      return matchFolder && matchSearch;
    });
  }, [projects, folderFilter, search]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setCreating(true);
    try {
      await onCreateProject({
        title: title.trim(),
        genre,
        language,
        narrative_style: narrativeStyle,
        target_duration_sec: targetDuration,
        format_preset: formatPreset,
        folder_tag: folderTag.trim() || null,
      });
      setTitle("");
      setFolderTag("");
      setShowCreate(false);
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-6">
      {/* Top Hero Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-zinc-800/80 bg-[#12151c] p-6">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-violet-400">
            <Sparkles className="h-3.5 w-3.5" />
            <span>KathaStudio AI · Production Studio</span>
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">
            Story to Cinematic Video Projects
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Write stories in Hindi, English, or any Unicode script, attach your character art, animate scenes in 3D or AI Video, and export MP4.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onOpenProviders}
            className="inline-flex items-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-200 transition hover:border-zinc-600 hover:bg-zinc-800"
          >
            <Cpu className="h-4 w-4 text-emerald-400" />
            <span>
              FFmpeg {providerStatus?.ffmpeg.available ? "Ready" : "Missing"} · Providers
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-violet-950/50 transition hover:bg-violet-500"
          >
            <Plus className="h-4 w-4" />
            <span>New Story Project</span>
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative min-w-[260px] flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search projects by title, genre, language..."
            className="w-full rounded-xl border border-zinc-800 bg-[#12151c] py-2 pl-9 pr-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-violet-500 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {folders.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFolderFilter(f)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                folderFilter === f
                  ? "border-violet-500/60 bg-violet-500/15 text-violet-200"
                  : "border-zinc-800 bg-[#12151c] text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span>{f === "ALL" ? "All Folders" : f}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Create Project Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleCreate}
            className="w-full max-w-lg space-y-4 rounded-2xl border border-zinc-800 bg-[#141820] p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-white">Create New Story Project</h2>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="text-xs text-zinc-400 hover:text-zinc-200"
              >
                Close
              </button>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-300">Project Title *</label>
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., मीरा बाई की भक्ति कथा / The Lost Lantern"
                className="w-full rounded-xl border border-zinc-700 bg-[#0d1016] px-3 py-2 text-sm text-white focus:border-violet-500 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">Genre</label>
                <select
                  value={genre}
                  onChange={(e) => setGenre(e.target.value)}
                  className="w-full rounded-xl border border-zinc-700 bg-[#0d1016] px-3 py-2 text-sm text-white focus:border-violet-500 focus:outline-none"
                >
                  {[
                    "Mythology",
                    "Devotional",
                    "Horror",
                    "Historical",
                    "Educational",
                    "Kids",
                    "Motivational",
                    "Fantasy",
                    "Custom",
                  ].map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">Narrative Style</label>
                <select
                  value={narrativeStyle}
                  onChange={(e) => setNarrativeStyle(e.target.value)}
                  className="w-full rounded-xl border border-zinc-700 bg-[#0d1016] px-3 py-2 text-sm text-white focus:border-violet-500 focus:outline-none"
                >
                  {["Emotional", "Cinematic", "Documentary", "Dramatic", "Children-friendly"].map(
                    (s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ),
                  )}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">Format Preset</label>
                <select
                  value={formatPreset}
                  onChange={(e) => setFormatPreset(e.target.value as FormatPresetType)}
                  className="w-full rounded-xl border border-zinc-700 bg-[#0d1016] px-3 py-2 text-sm text-white focus:border-violet-500 focus:outline-none"
                >
                  <option value="instagram_reels">Instagram Reels (1080x1920 · 9:16)</option>
                  <option value="youtube_shorts">YouTube Shorts (1080x1920 · 9:16)</option>
                  <option value="youtube_landscape">YouTube Landscape (1920x1080 · 16:9)</option>
                  <option value="custom">Custom Resolution</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">Target Duration</label>
                <select
                  value={targetDuration}
                  onChange={(e) => setTargetDuration(Number(e.target.value))}
                  className="w-full rounded-xl border border-zinc-700 bg-[#0d1016] px-3 py-2 text-sm text-white focus:border-violet-500 focus:outline-none"
                >
                  <option value={30}>30 seconds</option>
                  <option value={60}>1 minute</option>
                  <option value={180}>3 minutes</option>
                  <option value={300}>5 minutes</option>
                  <option value={600}>10 minutes</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">Language</label>
                <input
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  placeholder="English, Hindi, हिन्दी..."
                  className="w-full rounded-xl border border-zinc-700 bg-[#0d1016] px-3 py-2 text-sm text-white focus:border-violet-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">Folder / Series Tag</label>
                <input
                  value={folderTag}
                  onChange={(e) => setFolderTag(e.target.value)}
                  placeholder="Optional (e.g., Mythic Shorts)"
                  className="w-full rounded-xl border border-zinc-700 bg-[#0d1016] px-3 py-2 text-sm text-white focus:border-violet-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="rounded-xl border border-zinc-700 px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating || !title.trim()}
                className="rounded-xl bg-violet-600 px-5 py-2 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
              >
                {creating ? "Creating..." : "Create & Open Studio"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Project Grid */}
      {loading ? (
        <div className="rounded-2xl border border-zinc-800 bg-[#12151c] p-12 text-center text-sm text-zinc-400">
          Loading studio projects...
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-800 bg-[#12151c]/60 p-14 text-center">
          <Film className="mx-auto h-10 w-10 text-zinc-600" />
          <h3 className="mt-3 text-base font-semibold text-zinc-200">No story projects yet</h3>
          <p className="mt-1 text-sm text-zinc-500">
            Create your first story project to write scripts, upload character sheets, and render animated videos.
          </p>
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-500"
          >
            <Plus className="h-4 w-4" />
            <span>Create First Project</span>
          </button>
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((p) => {
            const durSec = p.total_scene_duration_sec > 0 ? p.total_scene_duration_sec : p.target_duration_sec;
            return (
              <div
                key={p.id}
                className="group flex flex-col overflow-hidden rounded-2xl border border-zinc-800/90 bg-[#12151c] transition hover:border-violet-500/50"
              >
                {/* Thumbnail */}
                <button
                  type="button"
                  onClick={() => onOpenProject(p.id)}
                  className="relative h-44 w-full overflow-hidden bg-gradient-to-br from-[#191d28] via-[#131620] to-[#0f1118] text-left"
                >
                  {p.thumbnail_url ? (
                    <img
                      src={p.thumbnail_url}
                      alt={p.title}
                      className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                    />
                  ) : (
                    <div className="flex h-full flex-col items-center justify-center gap-2 text-zinc-500">
                      <MonitorPlay className="h-8 w-8 text-violet-400/60" />
                      <span className="text-xs">{p.genre} · {p.narrative_style}</span>
                    </div>
                  )}
                  <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/90 via-black/50 to-transparent px-3 py-2.5">
                    <span className="rounded-md bg-black/70 px-2 py-0.5 font-mono text-[11px] text-zinc-200">
                      {FORMAT_LABELS[p.format_preset] ?? p.aspect_ratio} · {p.resolution_width}x{p.resolution_height}
                    </span>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase ${
                        STATUS_BADGE[p.render_status] ?? STATUS_BADGE.idle
                      }`}
                    >
                      {p.render_status}
                    </span>
                  </div>
                </button>

                {/* Body */}
                <div className="flex flex-1 flex-col justify-between p-4">
                  <div>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
                      <span>{p.genre} · {p.language}</span>
                      {p.folder_tag && (
                        <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300">
                          {p.folder_tag}
                        </span>
                      )}
                    </div>
                    <h3
                      onClick={() => onOpenProject(p.id)}
                      className="mt-1.5 cursor-pointer text-base font-semibold text-white hover:text-violet-300"
                    >
                      {p.title}
                    </h3>
                    <div className="mt-2 flex items-center gap-4 text-xs text-zinc-400">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5 text-zinc-500" />
                        {Math.round(durSec)}s
                      </span>
                      <span>{p.scene_count} scenes</span>
                      <span>{p.fps} fps</span>
                    </div>
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-zinc-800/80 pt-3">
                    <span className="text-[11px] text-zinc-500">
                      Updated {new Date(p.updated_at).toLocaleDateString()}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        title="Duplicate project"
                        onClick={() => onDuplicateProject(p.id)}
                        className="rounded-lg border border-zinc-800 p-1.5 text-zinc-400 hover:border-zinc-700 hover:text-white"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Delete project"
                        onClick={() => {
                          if (window.confirm(`Delete "${p.title}" and all its generated assets?`)) {
                            onDeleteProject(p.id);
                          }
                        }}
                        className="rounded-lg border border-zinc-800 p-1.5 text-zinc-400 hover:border-rose-500/40 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenProject(p.id)}
                        className="rounded-lg bg-violet-600/90 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-500"
                      >
                        Open Studio
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
