import type { StudioProject, StudioScene, VideoStyle } from "../types";
import type { CameraMove, SceneDocument, SceneTransitionKind, TemplateId, Vec3 } from "./scene-schema";
import { finalizeSceneDocument } from "./validate-scene";

export interface KnowledgeRequest {
  title?: string;
  topic: string;
  prompt: string;
  style: VideoStyle | string;
  language: string;
  targetDurationSec: number;
}

const PALETTES: [string, string][] = [
  ["#0f172a", "#1e3a8a"],
  ["#1e1b4b", "#4c1d95"],
  ["#064e3b", "#0f766e"],
  ["#451a03", "#b45309"],
  ["#172554", "#0284c7"],
  ["#3b0764", "#be185d"],
];

const MOVES: CameraMove[] = ["orbit", "dolly-in", "crane-up", "pan-left", "push-in", "static"];
const TRANSITIONS: SceneTransitionKind[] = ["fade", "dissolve", "zoom", "slide"];

interface TopicPack {
  test: RegExp;
  template: TemplateId;
  models: string[];
  background: SceneDocument["background"];
}

const PACKS: TopicPack[] = [
  {
    test: /black hole|spacetime|galaxy|planet|cosmos|star|orbit|space|universe|moon/i,
    template: "cosmos",
    models: ["black-hole", "planet", "star", "satellite", "rocket"],
    background: { type: "stars", colors: ["#020617", "#1e1b4b"] },
  },
  {
    test: /dna|cell|atom|molecule|biology|brain|body|virus|gene/i,
    template: "laboratory",
    models: ["dna", "cell", "molecule", "atom", "brain"],
    background: { type: "grid", colors: ["#042f2e", "#134e4a"] },
  },
  {
    test: /computer|software|chip|ai|robot|internet|data|technology|code/i,
    template: "technology",
    models: ["chip", "server", "satellite", "crystal", "atom"],
    background: { type: "grid", colors: ["#020617", "#0e7490"] },
  },
  {
    test: /myth|god|temple|legend|shiva|ramayana|mahabharat|epic/i,
    template: "mythology",
    models: ["temple", "pillar", "crystal", "sun", "monument"],
    background: { type: "horizon", colors: ["#431407", "#b45309"] },
  },
  {
    test: /history|empire|war|king|ancient|civilization|monument/i,
    template: "history",
    models: ["monument", "pillar", "book", "temple", "mountain"],
    background: { type: "horizon", colors: ["#1c1917", "#78716c"] },
  },
  {
    test: /ocean|forest|climate|earth|animal|mountain|river|nature|plant/i,
    template: "nature",
    models: ["earth", "tree", "mountain", "wave", "sun"],
    background: { type: "horizon", colors: ["#082f49", "#166534"] },
  },
];

function packFor(topic: string, style: string): TopicPack {
  const blob = `${topic} ${style}`;
  return (
    PACKS.find((pack) => pack.test.test(blob)) ?? {
      test: /./,
      template: style.toLowerCase().includes("cinematic") ? "cosmos" : "classroom",
      models: ["book", "crystal", "atom", "planet", "pillar"],
      background: { type: "gradient", colors: ["#0f172a", "#312e81"] },
    }
  );
}

function speak(language: string, english: string, hinglish: string, hindi: string): string {
  const value = language.toLowerCase();
  if (value.includes("hinglish")) return hinglish;
  if (value.includes("hindi") && !value.includes("english")) return hindi;
  return english;
}

function sceneCount(targetDurationSec: number): number {
  return Math.max(4, Math.min(6, Math.round(targetDurationSec / 12)));
}

function objectRow(modelId: string, position: Vec3, animation: SceneDocument["objects"][number]["animation"]) {
  return {
    id: modelId,
    label: modelId,
    modelId,
    primitive: "sphere" as const,
    position,
    rotation: [0, 0.4, 0] as Vec3,
    scale: [1, 1, 1] as Vec3,
    color: "#e2e8f0",
    material: "standard" as const,
    animation,
  };
}

export function buildSceneAt(
  input: KnowledgeRequest,
  index: number,
  count: number,
  partial?: { id?: string; title?: string; narration?: string; durationSec?: number },
): StudioScene {
  const topic = input.topic.trim() || "this idea";
  const pack = packFor(topic, String(input.style));
  const perScene = Math.max(4, Math.min(20, partial?.durationSec ?? Math.round(input.targetDurationSec / count)));
  const headings = [
    speak(input.language, "The question", "Sawal kya hai", "प्रश्न"),
    speak(input.language, "How it is built", "Yeh banta kaise hai", "बनावट"),
    speak(input.language, "How it moves", "Yeh chalta kaise hai", "गति"),
    speak(input.language, "Why it matters", "Yeh kyun zaroori hai", "महत्व"),
    speak(input.language, "A closer look", "Aur qareeb se", "नज़दीक से"),
    speak(input.language, "What to remember", "Yaad rakhne layak baat", "निष्कर्ष"),
  ];
  const title = partial?.title?.trim() || `${headings[index % headings.length]}: ${topic}`;
  const narration =
    partial?.narration?.trim() ||
    [
      speak(
        input.language,
        `We begin with ${topic}. ${input.prompt} The opening shot places the main idea in space so the rest of the story has a map.`,
        `${topic} se shuru karte hain. ${input.prompt} Pehla shot idea ko saamne rakhta hai, taaki aage ki kahani clear rahe.`,
        `${topic} से शुरुआत करते हैं। पहला दृश्य मुख्य विचार को सामने रखता है।`,
      ),
      speak(
        input.language,
        `${topic} is made of parts that stay in relationship. Watch how each form stands on its own and still belongs to the same system.`,
        `${topic} alag hisson se banta hai. Har hisse ka apna roop hai, lekin sab ek system ka hissa hain.`,
        `${topic} कई हिस्सों से बनता है। हर हिस्सा अलग दिखता है और फिर भी एक व्यवस्था में रहता है।`,
      ),
      speak(
        input.language,
        `Motion is the teacher here. As the camera travels, the same objects reveal scale, distance, and cause.`,
        `Yahan motion hi teacher hai. Camera chalta hai to scale, doori aur wajah saaf dikhti hai.`,
        `यहाँ गति समझाती है। कैमरा चलता है तो दूरी, पैमाना और कारण दिखते हैं।`,
      ),
      speak(
        input.language,
        `The useful part of ${topic} is what changes once you can see the pattern. That pattern is the takeaway of this shot.`,
        `${topic} ka asli fayda tab dikhta hai jab pattern nazar aa jaye. Yahi is shot ka takeaway hai.`,
        `${topic} का लाभ तब दिखता है जब पैटर्न दिखाई दे। यही इस दृश्य का निष्कर्ष है।`,
      ),
      speak(
        input.language,
        `Move closer. The small form in front of you is the piece people usually skip, and it explains the larger claim.`,
        `Thoda qareeb aaiye. Saamne ka chhota roop aksar skip ho jata hai, wahi badi baat ko samjhata hai.`,
        `थोड़ा पास आइए। सामने का छोटा रूप अक्सर छूट जाता है, वही बड़ी बात समझाता है।`,
      ),
      speak(
        input.language,
        `Remember ${topic} as a picture you can rotate in your mind: a few clear objects, one motion, and one reason it matters.`,
        `${topic} ko ek aisi tasveer ki tarah yaad rakhiye jise aap dimaag mein ghumaa saken: kuch clear objects, ek motion, aur ek wajah.`,
        `${topic} को एक ऐसी तस्वीर की तरह याद रखिए जिसे मन में घुमाया जा सके।`,
      ),
    ][index % 6];

  const positions: Vec3[] = [
    [0, 0.25, 0],
    [-1.35, 0.15, 0.4],
    [1.35, 0.35, -0.2],
  ];
  const animations: SceneDocument["objects"][number]["animation"][] = [
    { type: "spin-y", speed: 0.55 },
    { type: "float", speed: 0.9 },
    { type: "orbit", speed: 0.45 },
  ];
  const picked = [0, 1, 2].map((slot) => pack.models[(index + slot) % pack.models.length]);
  const draft = {
    template: pack.template,
    durationSec: perScene,
    transition: TRANSITIONS[index % TRANSITIONS.length],
    narration,
    camera: {
      position: [2.1 + (index % 3) * 0.35, 1.45, 5.2],
      lookAt: [0, 0.25, 0],
      movement: MOVES[index % MOVES.length],
      fov: 42,
    },
    lighting: {
      ambient: 0.42,
      key: { color: "#fff7ed", intensity: 1.4, position: [4, 6, 3] },
      fill: { color: "#93c5fd", intensity: 0.45, position: [-5, 1.5, -2] },
    },
    background: pack.background,
    objects: picked.map((modelId, slot) => objectRow(modelId, positions[slot], animations[slot])),
    overlays: [
      { text: title, slot: "title" as const },
      { text: topic, slot: "subtitle" as const },
    ],
  };

  const scene3d = finalizeSceneDocument(draft, {
    title,
    narration,
    durationSec: perScene,
    template: pack.template,
    transition: draft.transition,
  });

  return {
    id: partial?.id || `scene-${Date.now()}-${index + 1}`,
    orderIndex: index,
    title,
    narration: scene3d.narration,
    visualPrompt: `${pack.template} template with ${picked.join(", ")}. Camera ${scene3d.camera.movement}.`,
    visualStrategy: "THREE_JS",
    transition: scene3d.transition,
    durationSec: scene3d.durationSec,
    approved: false,
    palette: PALETTES[index % PALETTES.length],
    voiceProfile: "Local narrator",
    voiceSpeed: 1,
    scene3d,
  };
}

export function buildLocalPackage(input: KnowledgeRequest): {
  script: StudioProject["script"];
  scenes: StudioScene[];
} {
  const count = sceneCount(input.targetDurationSec);
  const scenes = Array.from({ length: count }, (_, index) => buildSceneAt(input, index, count));
  const title = input.title?.trim() || `${input.topic.trim() || "Knowledge"}: ${input.style}`;
  return {
    script: {
      title,
      introduction: scenes[0]?.narration ?? "",
      conclusion: scenes[scenes.length - 1]?.narration ?? "",
      providerUsed: "Local scene builder (Ollama was not reachable — start Ollama to draft scripts with the local model)",
      isDevAdapter: true,
      estimatedDurationSec: scenes.reduce((sum, scene) => sum + scene.durationSec, 0),
    },
    scenes,
  };
}

export function ensureScenes(input: KnowledgeRequest, scenes: StudioScene[]): StudioScene[] {
  const count = Math.max(scenes.length, 1);
  return scenes.map((scene, index) => {
    if (scene.scene3d?.version === 1 && scene.scene3d.objects.length > 0) {
      const scene3d = finalizeSceneDocument(
        { ...scene.scene3d, narration: scene.narration, durationSec: scene.durationSec },
        { title: scene.title, narration: scene.narration, durationSec: scene.durationSec, template: scene.scene3d.template },
      );
      return { ...scene, scene3d, durationSec: scene3d.durationSec, visualStrategy: "THREE_JS" as const };
    }
    const built = buildSceneAt(input, index, count, {
      id: scene.id,
      title: scene.title,
      narration: scene.narration,
      durationSec: scene.durationSec,
    });
    return { ...scene, ...built, id: scene.id, orderIndex: scene.orderIndex, approved: scene.approved };
  });
}

export function requestFromProject(project: StudioProject): KnowledgeRequest {
  return {
    title: project.title,
    topic: project.topic,
    prompt: project.prompt,
    style: project.style,
    language: project.language,
    targetDurationSec: project.targetDurationSec,
  };
}

export function ensureProjectScenes(project: StudioProject): { project: StudioProject; changed: boolean } {
  const scenes = ensureScenes(requestFromProject(project), project.scenes);
  const changed = scenes.some((scene, index) => scene.scene3d !== project.scenes[index]?.scene3d);
  return { project: { ...project, scenes }, changed };
}

export function rebuildScene(project: StudioProject, scene: StudioScene): StudioScene {
  const count = Math.max(project.scenes.length, 1);
  const built = buildSceneAt(requestFromProject(project), scene.orderIndex, count, { id: scene.id });
  return { ...built, id: scene.id, orderIndex: scene.orderIndex, approved: false };
}
