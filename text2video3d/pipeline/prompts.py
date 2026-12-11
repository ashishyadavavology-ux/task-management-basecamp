"""Style presets and the fixed clean-object prompt wrapper."""

from __future__ import annotations

from .config import StyleLabel

BASE_POSITIVE = (
    "single object, centered, full object visible, plain white background, "
    "studio lighting, 3d render, high detail"
)
ENHANCE_POSITIVE = "clean geometry, product photo, sharp focus, no extra props, isolated subject"
NEGATIVE_PROMPT = (
    "multiple objects, text, watermark, blurry, cropped, cut off, complex background, people, hands"
)

STYLE_PRESETS: dict[StyleLabel, str] = {
    "Cartoon": "cartoon style, stylized shapes, bold clean silhouette, vibrant flat colors",
    "Realistic": "photorealistic materials, physically based shading, studio product photograph",
    "Low-poly": "low poly, faceted triangles, simple geometric surfaces, game asset",
    "Clay": "matte clay render, soft studio clay, uniform material, sculpted form",
    "Sci-fi": "science fiction prop, hard surface panels, futuristic industrial design",
    "Fantasy": "fantasy prop, handcrafted storybook object, rich but simple silhouette",
    "Toy/Plastic": "plastic toy, injection molded, smooth toy surfaces, cute product render",
}


class PromptPair:
    def __init__(self, positive: str, negative: str) -> None:
        self.positive = positive
        self.negative = negative


def build_prompts(user_prompt: str, style: StyleLabel, enhance: bool) -> PromptPair:
    """Combine the user text, the style preset, and the required clean-3D keywords."""
    text = " ".join(user_prompt.split())
    if not text:
        raise ValueError("Enter a prompt or upload an image.")
    parts = [text, STYLE_PRESETS[style], BASE_POSITIVE]
    if enhance:
        parts.append(ENHANCE_POSITIVE)
    positive = ", ".join(part.strip().strip(",") for part in parts if part.strip())
    if len(positive) > 500:
        positive = positive[:500].rsplit(" ", 1)[0]
    return PromptPair(positive=positive, negative=NEGATIVE_PROMPT)
