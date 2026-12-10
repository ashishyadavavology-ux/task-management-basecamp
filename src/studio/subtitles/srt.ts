import type { StudioScene } from "../types";

export interface SubtitleCue {
  index: number;
  startSec: number;
  endSec: number;
  text: string;
}

function formatSrtTime(totalSec: number): string {
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = Math.floor(totalSec % 60);
  const ms = Math.round((totalSec - Math.floor(totalSec)) * 1000);
  const pad = (n: number, len = 2) => String(n).padStart(len, "0");
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)},${pad(ms, 3)}`;
}

export function buildSubtitleCues(scenes: StudioScene[]): SubtitleCue[] {
  const cues: SubtitleCue[] = [];
  let cursor = 0;
  let index = 1;

  for (const scene of scenes) {
    const words = scene.narration.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      cursor += scene.durationSec;
      continue;
    }

    const chunkSize = 10;
    const chunks: string[] = [];
    for (let i = 0; i < words.length; i += chunkSize) {
      chunks.push(words.slice(i, i + chunkSize).join(" "));
    }

    const chunkDur = scene.durationSec / chunks.length;
    for (let c = 0; c < chunks.length; c++) {
      cues.push({
        index: index++,
        startSec: cursor + c * chunkDur,
        endSec: cursor + (c + 1) * chunkDur,
        text: chunks[c],
      });
    }
    cursor += scene.durationSec;
  }

  return cues;
}

export function exportSrtString(scenes: StudioScene[]): string {
  return buildSubtitleCues(scenes)
    .map((cue) => `${cue.index}\n${formatSrtTime(cue.startSec)} --> ${formatSrtTime(cue.endSec)}\n${cue.text}\n`)
    .join("\n");
}
