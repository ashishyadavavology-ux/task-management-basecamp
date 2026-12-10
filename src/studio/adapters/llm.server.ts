import type { StudioScene, StudioScript, VideoStyle } from "../types";

export interface ScriptGenerationInput {
  title?: string;
  topic: string;
  prompt: string;
  style: VideoStyle;
  language: string;
  targetDurationSec: number;
}

export interface GeneratedPackage {
  script: StudioScript;
  scenes: StudioScene[];
}

const PALETTES: [string, string][] = [
  ["#0f172a", "#1e3a8a"],
  ["#1e1b4b", "#4c1d95"],
  ["#064e3b", "#0f766e"],
  ["#451a03", "#b45309"],
  ["#172554", "#0284c7"],
  ["#3b0764", "#be185d"],
];

function buildDevelopmentScript(input: ScriptGenerationInput): GeneratedPackage {
  const sceneCount = Math.max(4, Math.min(8, Math.round(input.targetDurationSec / 12)));
  const perScene = Math.max(6, Math.round(input.targetDurationSec / sceneCount));
  const cleanTopic = input.topic.trim() || "Knowledge Discovery";
  const finalTitle = input.title?.trim() || `${cleanTopic}: A ${input.style}`;

  const chapterTemplates = [
    {
      heading: "Introduction & Core Question",
      narr: `Welcome to this ${input.style.toLowerCase()} on ${cleanTopic}. ${input.prompt.slice(0, 140)} Let us uncover how this concept shapes our world.`,
      visual: `Wide cinematic establishing shot introducing ${cleanTopic}, atmospheric lighting, clean typography overlay`,
      strategy: "MOTION_GRAPHICS" as const,
      transition: "fade" as const,
    },
    {
      heading: "Origins & Fundamental Principles",
      narr: `To understand ${cleanTopic}, we start with its foundational building blocks and why researchers and creators study it closely.`,
      visual: `Layered diagram and animated visual breakdown of ${cleanTopic} fundamentals with subtle camera push-in`,
      strategy: "IMAGE_ANIMATION" as const,
      transition: "dissolve" as const,
    },
    {
      heading: "How It Works in Practice",
      narr: `Now let us look at the real-world mechanics. Each stage interacts dynamically, transforming simple inputs into remarkable outcomes.`,
      visual: `3D spatial visualization showing interconnected components of ${cleanTopic} in smooth motion`,
      strategy: input.style === "Cinematic 3D" || input.style === "Scientific animation" ? ("THREE_JS" as const) : ("MOTION_GRAPHICS" as const),
      transition: "slide" as const,
    },
    {
      heading: "Key Breakthroughs & Insights",
      narr: `What makes ${cleanTopic} truly transformative is how these principles scale across modern science, culture, and technology.`,
      visual: `High-contrast editorial visual with animated timeline markers and golden rim lighting`,
      strategy: "IMAGE_ANIMATION" as const,
      transition: "zoom" as const,
    },
    {
      heading: "Real-World Impact",
      narr: `From everyday applications to long-term breakthroughs, ${cleanTopic} continues to inspire new ways of thinking and building.`,
      visual: `Dynamic montage with parallax depth layers and clean kinetic callouts`,
      strategy: "MOTION_GRAPHICS" as const,
      transition: "fade" as const,
    },
    {
      heading: "Conclusion & Key Takeaway",
      narr: `In summary, ${cleanTopic} reminds us that deep understanding begins with curiosity. Thank you for watching.`,
      visual: `Serene closing frame with summary card and subtle ambient particle glow`,
      strategy: "IMAGE_ANIMATION" as const,
      transition: "dissolve" as const,
    },
  ];

  const scenes: StudioScene[] = [];
  for (let i = 0; i < sceneCount; i++) {
    const tpl = chapterTemplates[i % chapterTemplates.length];
    scenes.push({
      id: `scene-${Date.now()}-${i + 1}`,
      orderIndex: i,
      title: i === 0 ? tpl.heading : i === sceneCount - 1 ? "Conclusion & Key Takeaway" : `${tpl.heading}`,
      narration:
        input.language === "Hinglish"
          ? `${tpl.narr} (Hinglish tone: simple, engaging aur clear explanation.)`
          : tpl.narr,
      visualPrompt: tpl.visual,
      visualStrategy: tpl.strategy,
      transition: tpl.transition,
      durationSec: perScene,
      approved: false,
      palette: PALETTES[i % PALETTES.length],
      voiceProfile: "Acharya (Calm Narrator)",
      voiceSpeed: 1.0,
    });
  }

  return {
    script: {
      title: finalTitle,
      introduction: scenes[0]?.narration ?? "",
      conclusion: scenes[scenes.length - 1]?.narration ?? "",
      providerUsed: "Development Script Adapter (Configure OPENAI_API_KEY or GEMINI_API_KEY in .env for live LLM)",
      isDevAdapter: true,
      estimatedDurationSec: scenes.reduce((acc, s) => acc + s.durationSec, 0),
    },
    scenes,
  };
}

export async function generateKnowledgeScript(input: ScriptGenerationInput): Promise<GeneratedPackage> {
  const openAiKey = process.env.OPENAI_API_KEY;
  if (openAiKey) {
    try {
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${openAiKey}`,
        },
        body: JSON.stringify({
          model: "gpt-4o-mini",
          response_format: { type: "json_object" },
          messages: [
            {
              role: "system",
              content:
                "You are an expert documentary & educational video scriptwriter. Return strict JSON: { title, introduction, conclusion, scenes: [{ title, narration, visualPrompt, visualStrategy, transition, durationSec }] }.",
            },
            {
              role: "user",
              content: `Topic: ${input.topic}\nPrompt: ${input.prompt}\nStyle: ${input.style}\nLanguage: ${input.language}\nTarget Duration (sec): ${input.targetDurationSec}`,
            },
          ],
        }),
      });
      if (res.ok) {
        const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
        const content = json.choices?.[0]?.message?.content;
        if (content) {
          const parsed = JSON.parse(content) as {
            title?: string;
            introduction?: string;
            conclusion?: string;
            scenes?: Array<{
              title?: string;
              narration?: string;
              visualPrompt?: string;
              visualStrategy?: StudioScene["visualStrategy"];
              transition?: StudioScene["transition"];
              durationSec?: number;
            }>;
          };
          if (Array.isArray(parsed.scenes) && parsed.scenes.length > 0) {
            const scenes: StudioScene[] = parsed.scenes.map((s, idx) => ({
              id: `scene-${Date.now()}-${idx + 1}`,
              orderIndex: idx,
              title: s.title || `Scene ${idx + 1}`,
              narration: s.narration || "",
              visualPrompt: s.visualPrompt || "",
              visualStrategy: s.visualStrategy || "IMAGE_ANIMATION",
              transition: s.transition || "fade",
              durationSec: Math.max(4, Number(s.durationSec) || 8),
              approved: false,
              palette: PALETTES[idx % PALETTES.length],
              voiceProfile: "Acharya (Calm Narrator)",
              voiceSpeed: 1.0,
            }));
            return {
              script: {
                title: parsed.title || input.title || input.topic,
                introduction: parsed.introduction || scenes[0].narration,
                conclusion: parsed.conclusion || scenes[scenes.length - 1].narration,
                providerUsed: "OpenAI (gpt-4o-mini)",
                isDevAdapter: false,
                estimatedDurationSec: scenes.reduce((a, b) => a + b.durationSec, 0),
              },
              scenes,
            };
          }
        }
      }
    } catch (err) {
      console.warn("OpenAI adapter failed, falling back to Development Script Adapter:", err);
    }
  }

  return buildDevelopmentScript(input);
}
