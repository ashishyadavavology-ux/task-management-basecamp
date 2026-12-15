import React, { useState } from "react";
import {
  Check,
  Globe,
  ImagePlus,
  Link2,
  RefreshCw,
  ShieldAlert,
  Star,
  Trash2,
  Unlink,
  UserPlus,
} from "lucide-react";
import type { CharacterProfile, ProjectDetail } from "../types/studio";

interface CharacterLibraryPanelProps {
  project: ProjectDetail;
  allCharacters: CharacterProfile[];
  onCreateCharacter: (
    payload: {
      project_id?: string | null;
      is_global?: boolean;
      name: string;
      role: string;
      description: string;
      appearance_notes: string;
    },
    files: File[],
  ) => Promise<void>;
  onUpdateCharacter: (id: string, patch: Record<string, unknown>) => Promise<void>;
  onDeleteCharacter: (id: string) => Promise<void>;
  onAttachCharacter: (charId: string) => Promise<void>;
  onDetachCharacter: (charId: string) => Promise<void>;
  onUploadImages: (charId: string, files: File[], label: string) => Promise<void>;
  onReplaceImage: (charId: string, imageId: string, file: File) => Promise<void>;
  onSetPrimaryImage: (charId: string, imageId: string) => Promise<void>;
  onDeleteImage: (charId: string, imageId: string) => Promise<void>;
}

export const CharacterLibraryPanel: React.FC<CharacterLibraryPanelProps> = ({
  project,
  allCharacters,
  onCreateCharacter,
  onUpdateCharacter,
  onDeleteCharacter,
  onAttachCharacter,
  onDetachCharacter,
  onUploadImages,
  onReplaceImage,
  onSetPrimaryImage,
  onDeleteImage,
}) => {
  const [name, setName] = useState("");
  const [role, setRole] = useState("Protagonist");
  const [description, setDescription] = useState("");
  const [appearanceNotes, setAppearanceNotes] = useState("");
  const [isGlobal, setIsGlobal] = useState(true);
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const attachedIds = new Set(project.characters.map((c) => c.id));
  const reusablePool = allCharacters.filter((c) => !attachedIds.has(c.id));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await onCreateCharacter(
        {
          project_id: project.id,
          is_global: isGlobal,
          name: name.trim(),
          role: role.trim() || "Character",
          description: description.trim(),
          appearance_notes: appearanceNotes.trim(),
        },
        pendingFiles,
      );
      setName("");
      setRole("Protagonist");
      setDescription("");
      setAppearanceNotes("");
      setPendingFiles([]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to create character.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Left: Create Character */}
      <form
        onSubmit={handleSubmit}
        className="space-y-4 rounded-2xl border border-zinc-800 bg-[#12151c] p-5 lg:col-span-4 h-fit"
      >
        <div className="flex items-center gap-2">
          <UserPlus className="h-4 w-4 text-violet-400" />
          <h2 className="text-base font-semibold text-white">Add Character Profile</h2>
        </div>

        <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3 text-[11px] text-emerald-300 flex gap-2">
          <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
          <span>
            User-uploaded character references are preserved verbatim and passed to AI prompts & ComfyUI reference conditioning to maintain facial, clothing, and proportion consistency.
          </span>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-zinc-400">Character Name *</label>
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g., Meera, Arjun, Sage Vashistha"
            className="w-full rounded-xl border border-zinc-800 bg-[#0d1016] px-3 py-2 text-sm text-white focus:border-violet-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-zinc-400">Role</label>
          <input
            value={role}
            onChange={(e) => setRole(e.target.value)}
            placeholder="Protagonist, Mentor, Antagonist, Narrator..."
            className="w-full rounded-xl border border-zinc-800 bg-[#0d1016] px-3 py-2 text-sm text-white focus:border-violet-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-zinc-400">Personality & Story Description</label>
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Who is this character in the story?"
            className="w-full rounded-xl border border-zinc-800 bg-[#0d1016] p-2.5 text-xs text-white focus:border-violet-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-zinc-400">
            Visual Consistency Notes (Clothing, Face, Proportions)
          </label>
          <textarea
            rows={3}
            value={appearanceNotes}
            onChange={(e) => setAppearanceNotes(e.target.value)}
            placeholder="e.g., Saffron silk robe, silver rudraksha beads, calm eyes, long braided dark hair, slender build"
            className="w-full rounded-xl border border-zinc-800 bg-[#0d1016] p-2.5 text-xs text-white focus:border-violet-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-zinc-400">
            Upload Reference Images (Multiple Supported)
          </label>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            multiple
            onChange={(e) => setPendingFiles(Array.from(e.target.files || []))}
            className="block w-full text-xs text-zinc-400 file:mr-3 file:rounded-lg file:border-0 file:bg-zinc-800 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-zinc-200 hover:file:bg-zinc-700"
          />
          {pendingFiles.length > 0 && (
            <p className="mt-1 text-[11px] text-violet-300">
              {pendingFiles.length} image(s) queued for upload
            </p>
          )}
        </div>

        <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
          <input
            type="checkbox"
            checked={isGlobal}
            onChange={(e) => setIsGlobal(e.target.checked)}
            className="rounded border-zinc-700 bg-zinc-900 accent-violet-500"
          />
          <span>Save as reusable character profile across projects</span>
        </label>

        {errorMsg && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-2.5 text-xs text-rose-300">
            {errorMsg}
          </div>
        )}

        <button
          type="submit"
          disabled={submitting || !name.trim()}
          className="w-full rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
        >
          {submitting ? "Saving Character..." : "Create Character"}
        </button>
      </form>

      {/* Right: Project Characters + Reusable Library */}
      <div className="space-y-6 lg:col-span-8">
        <div className="space-y-4">
          <h3 className="text-sm font-semibold uppercase tracking-wider text-zinc-400">
            Characters in This Story ({project.characters.length})
          </h3>

          {project.characters.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-zinc-800 bg-[#12151c]/50 p-10 text-center text-sm text-zinc-500">
              No characters linked to this project yet. Create one on the left or attach a reusable profile below.
            </div>
          ) : (
            <div className="space-y-4">
              {project.characters.map((ch) => (
                <div
                  key={ch.id}
                  className="rounded-2xl border border-zinc-800 bg-[#12151c] p-5 space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          defaultValue={ch.name}
                          onBlur={(e) => {
                            if (e.target.value.trim() && e.target.value !== ch.name) {
                              onUpdateCharacter(ch.id, { name: e.target.value.trim() });
                            }
                          }}
                          className="rounded-lg border border-transparent bg-transparent px-1.5 py-0.5 text-base font-semibold text-white hover:border-zinc-700 focus:border-violet-500 focus:bg-[#0d1016] focus:outline-none"
                        />
                        <span className="rounded-full bg-violet-500/15 px-2.5 py-0.5 text-[11px] font-medium text-violet-300">
                          {ch.role}
                        </span>
                        {ch.is_global && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-300">
                            <Globe className="h-3 w-3" />
                            Reusable
                          </span>
                        )}
                      </div>

                      <input
                        defaultValue={ch.appearance_notes}
                        placeholder="Add clothing / facial consistency notes..."
                        onBlur={(e) => {
                          if (e.target.value !== ch.appearance_notes) {
                            onUpdateCharacter(ch.id, { appearance_notes: e.target.value });
                          }
                        }}
                        className="w-full rounded-lg border border-zinc-800/80 bg-[#0d1016] px-2.5 py-1.5 text-xs text-zinc-300 focus:border-violet-500 focus:outline-none"
                      />
                    </div>

                    <div className="flex items-center gap-1.5">
                      <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800">
                        <ImagePlus className="h-3.5 w-3.5 text-violet-400" />
                        <span>Add Images</span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          multiple
                          className="hidden"
                          onChange={(e) => {
                            const files = Array.from(e.target.files || []);
                            if (files.length) onUploadImages(ch.id, files, "Reference");
                            e.target.value = "";
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        title="Detach from project"
                        onClick={() => onDetachCharacter(ch.id)}
                        className="rounded-lg border border-zinc-800 p-1.5 text-zinc-400 hover:text-white"
                      >
                        <Unlink className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Delete character permanently"
                        onClick={() => {
                          if (window.confirm(`Delete character "${ch.name}" and all reference images?`)) {
                            onDeleteCharacter(ch.id);
                          }
                        }}
                        className="rounded-lg border border-zinc-800 p-1.5 text-zinc-400 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Multi-image Reference Strip */}
                  {ch.images.length === 0 ? (
                    <p className="text-xs text-zinc-500">
                      No reference images uploaded yet. Click "Add Images" to upload portraits or outfits.
                    </p>
                  ) : (
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      {ch.images.map((img) => (
                        <div
                          key={img.id}
                          className={`group relative overflow-hidden rounded-xl border bg-[#0d1016] ${
                            img.is_primary ? "border-violet-500" : "border-zinc-800"
                          }`}
                        >
                          <img
                            src={img.file_url}
                            alt={img.original_filename}
                            className="h-32 w-full object-cover"
                          />
                          {img.is_primary && (
                            <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded bg-violet-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                              <Star className="h-2.5 w-2.5 fill-current" /> Primary
                            </span>
                          )}
                          <div className="flex items-center justify-between gap-1 px-2 py-1.5 text-[10px] text-zinc-400">
                            <span className="truncate">{img.width}×{img.height}</span>
                            <div className="flex items-center gap-1">
                              {!img.is_primary && (
                                <button
                                  type="button"
                                  title="Set as primary reference"
                                  onClick={() => onSetPrimaryImage(ch.id, img.id)}
                                  className="rounded p-1 hover:bg-zinc-800 hover:text-violet-300"
                                >
                                  <Check className="h-3 w-3" />
                                </button>
                              )}
                              <label
                                title="Replace image"
                                className="cursor-pointer rounded p-1 hover:bg-zinc-800 hover:text-white"
                              >
                                <RefreshCw className="h-3 w-3" />
                                <input
                                  type="file"
                                  accept="image/png,image/jpeg,image/webp"
                                  className="hidden"
                                  onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    if (f) onReplaceImage(ch.id, img.id, f);
                                    e.target.value = "";
                                  }}
                                />
                              </label>
                              <button
                                type="button"
                                title="Delete reference image"
                                onClick={() => onDeleteImage(ch.id, img.id)}
                                className="rounded p-1 hover:bg-zinc-800 hover:text-rose-400"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Reusable Global Characters Pool */}
        {reusablePool.length > 0 && (
          <div className="space-y-3 rounded-2xl border border-zinc-800 bg-[#12151c] p-5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Reusable Character Library ({reusablePool.length} available)
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              {reusablePool.map((ch) => (
                <div
                  key={ch.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-[#0d1016] p-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {ch.images[0] ? (
                      <img
                        src={ch.images[0].file_url}
                        alt={ch.name}
                        className="h-11 w-11 rounded-lg object-cover shrink-0"
                      />
                    ) : (
                      <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-zinc-800 text-xs font-bold text-zinc-400 shrink-0">
                        {ch.name.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-white">{ch.name}</p>
                      <p className="truncate text-[11px] text-zinc-400">
                        {ch.role} · {ch.images.length} ref(s)
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onAttachCharacter(ch.id)}
                    className="inline-flex items-center gap-1 rounded-lg bg-violet-600/20 px-2.5 py-1.5 text-xs font-medium text-violet-300 hover:bg-violet-600 hover:text-white"
                  >
                    <Link2 className="h-3.5 w-3.5" />
                    <span>Attach</span>
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
