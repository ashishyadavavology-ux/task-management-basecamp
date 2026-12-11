import type { StudioProject, StudioScene } from "../types";
import {
  buildLocalPackage,
  ensureScenes,
  rebuildScene,
  type KnowledgeRequest,
} from "./build-scenes";
import { TEMPLATE_IDS, PRIMITIVES, CAMERA_MOVES, ANIMATIONS, MATERIALS } from "./scene-schema";
import { finalizeSceneDocument } from "./validate-scene";
import { MODEL_CATALOG } from "./model-catalog";

function host(): string {
  return (process.env.OLLAMA_HOST || "http://127.0.0.1:11434").replace(/\/$/, "");
}

async function resolveModel(): Promise<string | null> {
  const preferred = process.env.OLLAMA_MODEL || "llama3.2";
  try {
    const res = await fetch(`${host()}/api/tags`, { signal: AbortSignal.timeout(2000) });
    if (!res.ok) return null;
    const body = (await res.json()) as { models?: { name?: string }[] };
    const names = (body.models ?? []).map((model) => model.name).filter((name): name is string => Boolean(name));
    if (names.length === 0) return null;
    return names.find((name) => name === preferred || name.startsWith(`${preferred}:`)) ?? names[0];
  } catch {
    return null;
  }
}

function extractJson(text: string): unknown {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(trimmed.slice(start, end + 1));
    throw new Error("Ollama did not return JSON");
  }
}

async function chat(model: string, prompt: string): Promise<unknown> {
  const res = await fetch(`${host()}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(90000),
    body: JSON.stringify({
      model,
      stream: false,
      format: "json",
      messages: [
        {
          role: "system",
          content:
            "You write educational video plans as JSON only. Never return JavaScript, HTML, or code. Use only the enum values named in the user message. Unknown 3D model names are not allowed.",
        },
        { role: "user", content: prompt },
      ],
    }),
  });
  if (!res.ok) throw new Error(`Ollama responded ${res.status}`);
  const body = (await res.json()) as { message?: { content?: string } };
  const content = body.message?.content;
  if (!content) throw new Error("Ollama returned an empty message");
  return extractJson(content);
}

function promptFor(input: KnowledgeRequest, count: number): string {
  return `Create a ${count}-scene educational video plan.
Topic: ${input.topic}
Story idea: ${input.prompt}
Style: ${input.style}
Language for title and narration: ${input.language}
Target total duration seconds: ${input.targetDurationSec}

Return JSON with this shape:
{
  "title": "string",
  "introduction": "string",
  "conclusion": "string",
  "scenes": [
    {
      "title": "string",
      "narration": "spoken sentence in ${input.language}, 40 to 70 words",
      "durationSec": 8,
      "transition": "fade|slide|zoom|dissolve",
      "scene3d": {
        "template": one of ${TEMPLATE_IDS.join("|")},
        "camera": { "position": [x,y,z], "lookAt": [0,0.2,0], "movement": one of ${CAMERA_MOVES.join("|")}, "fov": 42 },
        "background": { "type": "gradient|stars|grid|horizon|solid", "colors": ["#0f172a","#1e3a8a"] },
        "objects": [
          {
            "id": "short-id",
            "label": "name",
            "modelId": one of ${Object.keys(MODEL_CATALOG).join("|")},
            "primitive": one of ${PRIMITIVES.join("|")},
            "position": [x,y,z],
            "rotation": [0,0,0],
            "scale": [1,1,1],
            "color": "#88aaff",
            "material": one of ${MATERIALS.join("|")},
            "animation": { "type": one of ${ANIMATIONS.join("|")}, "speed": 0.6 }
          }
        ]
      }
    }
  ]
}
Use 2 or 3 objects per scene. Keep coordinates between -3 and 3.`;
}

function packageFromModel(input: KnowledgeRequest, model: string, payload: unknown) {
  const root = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
  const rawScenes = Array.isArray(root.scenes) ? root.scenes : [];
  if (rawScenes.length === 0) return null;

  const scenes: StudioScene[] = rawScenes.slice(0, 6).map((row, index) => {
    const item = row && typeof row === "object" ? (row as Record<string, unknown>) : {};
    const title = typeof item.title === "string" ? item.title : `${input.topic} ${index + 1}`;
    const narration = typeof item.narration === "string" ? item.narration : "";
    const durationSec = Number(item.durationSec) || Math.round(input.targetDurationSec / rawScenes.length);
    const scene3d = finalizeSceneDocument(
      {
        ...(item.scene3d && typeof item.scene3d === "object" ? (item.scene3d as object) : {}),
        narration,
        durationSec,
        transition: item.transition,
      },
      { title, narration, durationSec, transition: "fade" },
    );
    const base = ensureScenes(input, [
      {
        id: `scene-${Date.now()}-${index + 1}`,
        orderIndex: index,
        title,
        narration: scene3d.narration,
        visualPrompt: "",
        visualStrategy: "THREE_JS",
        transition: scene3d.transition,
        durationSec: scene3d.durationSec,
        approved: false,
        palette: ["#0f172a", "#1e3a8a"],
        voiceProfile: "Local narrator",
        voiceSpeed: 1,
        scene3d,
      },
    ])[0];
    return {
      ...base,
      title: title.slice(0, 140),
      visualPrompt: `${scene3d.template} · ${scene3d.camera.movement} · ${scene3d.objects.map((obj) => obj.label).join(", ")}`,
    };
  });

  const title = typeof root.title === "string" && root.title.trim() ? root.title.trim() : input.title || input.topic;
  return {
    script: {
      title,
      introduction: typeof root.introduction === "string" ? root.introduction : scenes[0].narration,
      conclusion: typeof root.conclusion === "string" ? root.conclusion : scenes[scenes.length - 1].narration,
      providerUsed: `Ollama (${model})`,
      isDevAdapter: false,
      estimatedDurationSec: scenes.reduce((sum, scene) => sum + scene.durationSec, 0),
    },
    scenes,
  };
}

export async function generateWithOllama(input: KnowledgeRequest) {
  const model = await resolveModel();
  if (!model) return null;
  try {
    const count = Math.max(4, Math.min(6, Math.round(input.targetDurationSec / 12)));
    const payload = await chat(model, promptFor(input, count));
    return packageFromModel(input, model, payload);
  } catch (error) {
    console.warn("Ollama script generation failed:", error);
    return null;
  }
}

export async function regenerateOneScene(project: StudioProject, scene: StudioScene): Promise<StudioScene | null> {
  const model = await resolveModel();
  if (!model) return null;
  const input: KnowledgeRequest = {
    title: project.title,
    topic: project.topic,
    prompt: project.prompt,
    style: project.style,
    language: project.language,
    targetDurationSec: project.targetDurationSec,
  };
  try {
    const payload = await chat(
      model,
      `Rewrite only scene ${scene.orderIndex + 1} of a video about "${project.topic}".
Story idea: ${project.prompt}
Language: ${project.language}
Previous title: ${scene.title}
Return one JSON object: { "title", "narration", "durationSec", "transition", "scene3d" }.
${promptFor(input, 1)}`,
    );
    const packed = packageFromModel(input, model, { scenes: [payload] });
    const next = packed?.scenes[0];
    if (!next) return null;
    return { ...next, id: scene.id, orderIndex: scene.orderIndex, approved: false };
  } catch (error) {
    console.warn("Ollama scene regeneration failed:", error);
    return rebuildScene(project, scene);
  }
}

export { buildLocalPackage };
