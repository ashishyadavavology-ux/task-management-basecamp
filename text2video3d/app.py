"""Gradio UI for text → image → mesh → video."""

from __future__ import annotations

import argparse
from pathlib import Path
from typing import Optional

import gradio as gr

from pipeline.config import GenerateRequest, Settings, load_settings
from pipeline.orchestrator import Orchestrator
from pipeline.utils import PipelineError, setup_logging

LOGGER = setup_logging()

STYLES = ["Cartoon", "Realistic", "Low-poly", "Clay", "Sci-fi", "Fantasy", "Toy/Plastic"]
ANIMATIONS = ["Turntable 360°", "Camera Zoom-In", "Camera Orbit with Tilt", "Slow Float + Rotate"]


def _request_from_ui(
    prompt: str,
    enhance: bool,
    style: str,
    seed: float,
    animation: str,
    resolution: str,
    duration: float,
    fps: float,
    background_mode: str,
    background_color: str,
    shadow: bool,
    mc_resolution: float,
    samples: float,
    preset_label: str,
    upload: Optional[str],
) -> GenerateRequest:
    mode = {"Solid color": "solid", "Soft gradient": "soft_gradient", "White": "white"}[background_mode]
    preset = "fast" if preset_label == "Fast" else "quality"
    return GenerateRequest(
        prompt=prompt or "",
        enhance_prompt=bool(enhance),
        style=style,  # type: ignore[arg-type]
        seed=int(seed),
        animation=animation,  # type: ignore[arg-type]
        resolution=resolution,  # type: ignore[arg-type]
        duration_sec=float(duration),
        fps=int(fps),  # type: ignore[arg-type]
        background_mode=mode,  # type: ignore[arg-type]
        background_color=background_color or "#d0d0d0",
        shadow=bool(shadow),
        mc_resolution=int(mc_resolution),  # type: ignore[arg-type]
        samples=int(samples),  # type: ignore[arg-type]
        preset=preset,  # type: ignore[arg-type]
        upload_image=upload or None,
    )


def build_demo(settings: Settings) -> gr.Blocks:
    """Build the Blocks app. One orchestrator is shared; Gradio runs a single job at a time."""
    orchestrator = Orchestrator(settings)

    def generate(
        prompt: str,
        enhance: bool,
        style: str,
        seed: float,
        animation: str,
        resolution: str,
        duration: float,
        fps: float,
        background_mode: str,
        background_color: str,
        shadow: bool,
        mc_resolution: float,
        samples: float,
        preset_label: str,
        upload: Optional[str],
        progress: gr.Progress = gr.Progress(track_tqdm=False),
    ):
        logs: list[str] = []

        def report(fraction: float, message: str) -> None:
            logs.append(message)
            progress(fraction, desc=message)

        try:
            request = _request_from_ui(
                prompt, enhance, style, seed, animation, resolution, duration, fps,
                background_mode, background_color, shadow, mc_resolution, samples, preset_label, upload,
            )
            result = orchestrator.generate(request, report)
        except (PipelineError, ValueError) as exc:
            LOGGER.exception("UI generation failed")
            logs.append(str(exc))
            raise gr.Error(str(exc)) from exc
        note = f"Seed {result.seed}\nFolder {result.run_dir.name}\n" + "\n".join(logs)
        return (
            str(result.image_path),
            str(result.mesh_path),
            str(result.video_path),
            str(result.video_path),
            str(result.mesh_path),
            str(result.image_path),
            note,
            str(result.run_dir),
        )

    def regenerate(
        run_dir: str,
        prompt: str,
        enhance: bool,
        style: str,
        seed: float,
        animation: str,
        resolution: str,
        duration: float,
        fps: float,
        background_mode: str,
        background_color: str,
        shadow: bool,
        mc_resolution: float,
        samples: float,
        preset_label: str,
        upload: Optional[str],
        progress: gr.Progress = gr.Progress(track_tqdm=False),
    ):
        if not run_dir:
            raise gr.Error("Generate a model first. Regenerate video only reuses that mesh.")
        logs: list[str] = ["Reusing the existing mesh."]

        def report(fraction: float, message: str) -> None:
            logs.append(message)
            progress(max(fraction, 0.55), desc=message)

        try:
            request = _request_from_ui(
                prompt, enhance, style, seed, animation, resolution, duration, fps,
                background_mode, background_color, shadow, mc_resolution, samples, preset_label, upload,
            )
            result = orchestrator.render_video_only(Path(run_dir), request, report)
        except (PipelineError, ValueError) as exc:
            logs.append(str(exc))
            raise gr.Error(str(exc)) from exc
        note = f"Seed {result.seed}\nFolder {result.run_dir.name}\n" + "\n".join(logs)
        return (
            str(result.image_path) if result.image_path.is_file() else None,
            str(result.mesh_path),
            str(result.video_path),
            str(result.video_path),
            str(result.mesh_path),
            str(result.image_path) if result.image_path.is_file() else None,
            note,
            str(result.run_dir),
        )

    def clear():
        return None, None, None, None, None, None, "", ""

    with gr.Blocks(title="Text to 3D Video") as demo:
        gr.Markdown(
            "## Text → 3D model → animated video\n"
            "Free local pipeline: SDXL, rembg, TripoSR, Blender. "
            + ("**MOCK MODE** is on, so this PC is not using a GPU." if settings.mock_mode else "GPU pipeline is active.")
        )
        with gr.Row():
            with gr.Column():
                prompt = gr.Textbox(label="Prompt", lines=3, placeholder="a small plastic robot toy, standing")
                enhance = gr.Checkbox(value=True, label="Enhance prompt (append clean-3D keywords)")
                style = gr.Dropdown(STYLES, value="Toy/Plastic", label="Style")
                seed = gr.Number(value=-1, precision=0, label="Seed (-1 = random)")
                animation = gr.Dropdown(ANIMATIONS, value="Turntable 360°", label="Animation")
                with gr.Row():
                    resolution = gr.Dropdown(["720p", "1080p"], value="720p", label="Resolution")
                    duration = gr.Slider(3, 8, value=4, step=1, label="Duration (seconds)")
                    fps = gr.Dropdown([24, 30], value=24, label="FPS")
                background_mode = gr.Dropdown(
                    ["Solid color", "Soft gradient", "White"],
                    value="Soft gradient",
                    label="Background",
                )
                background_color = gr.ColorPicker(value="#d0d0d0", label="Background color")
                shadow = gr.Checkbox(value=True, label="Ground shadow")
                with gr.Row():
                    mc_resolution = gr.Dropdown([128, 256, 320], value=256, label="TripoSR resolution")
                    samples = gr.Dropdown([16, 32, 64], value=32, label="Render samples")
                    preset_label = gr.Dropdown(["Fast", "Quality"], value="Quality", label="Render preset")
                upload = gr.Image(type="filepath", label="Or upload your own image (skips text-to-image)", sources=["upload"])
                with gr.Row():
                    go = gr.Button("Generate", variant="primary")
                    again = gr.Button("Regenerate video only")
                    wipe = gr.Button("Clear")
            with gr.Column():
                image_out = gr.Image(label="Reference image", type="filepath")
                model_out = gr.Model3D(label="3D preview")
                video_out = gr.Video(label="Rendered video")
                with gr.Row():
                    file_mp4 = gr.File(label="Download MP4")
                    file_glb = gr.File(label="Download GLB")
                    file_png = gr.File(label="Download PNG")
                status = gr.Textbox(label="Log", lines=12)
                run_dir = gr.State("")

        outputs = [image_out, model_out, video_out, file_mp4, file_glb, file_png, status, run_dir]
        inputs = [
            prompt, enhance, style, seed, animation, resolution, duration, fps,
            background_mode, background_color, shadow, mc_resolution, samples, preset_label, upload,
        ]
        go.click(generate, inputs=inputs, outputs=outputs)
        again.click(regenerate, inputs=[run_dir, *inputs], outputs=outputs)
        wipe.click(clear, outputs=outputs)
    return demo


def main() -> None:
    parser = argparse.ArgumentParser(description="Text to 3D video UI")
    parser.add_argument("--share", action="store_true", help="Create a public Gradio link")
    parser.add_argument("--mock", action="store_true", help="Force MOCK_MODE for this process")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=7860)
    args = parser.parse_args()
    if args.mock:
        import os

        os.environ["MOCK_MODE"] = "1"
    settings = load_settings()
    if args.mock:
        settings.mock_mode = True
    LOGGER.info("Starting UI mock_mode=%s", settings.mock_mode)
    demo = build_demo(settings)
    demo.queue(default_concurrency_limit=1)
    demo.launch(server_name=args.host, server_port=args.port, share=args.share)


if __name__ == "__main__":
    main()
