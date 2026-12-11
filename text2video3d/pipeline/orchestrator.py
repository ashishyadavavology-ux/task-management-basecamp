"""Run the stages in order, record timings, and always unload GPU models."""

from __future__ import annotations

import json
import random
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Callable, Iterator, Optional

from PIL import Image

from .config import GenerateRequest, Settings, load_settings
from .mock import composite_on_gray, mock_cutout, mock_mesh, mock_reference_image, mock_video
from .prompts import build_prompts
from .render_blender import render_with_blender, write_job_json
from .utils import PipelineError, is_oom, make_run_dir, release_cuda, resolve_path, setup_logging

LOGGER = setup_logging()
ProgressFn = Callable[[float, str], None]


class RunResult:
    def __init__(
        self,
        run_dir: Path,
        image_path: Path,
        cutout_path: Path,
        mesh_path: Path,
        video_path: Path,
        meta_path: Path,
        seed: int,
        positive_prompt: str,
    ) -> None:
        self.run_dir = run_dir
        self.image_path = image_path
        self.cutout_path = cutout_path
        self.mesh_path = mesh_path
        self.video_path = video_path
        self.meta_path = meta_path
        self.seed = seed
        self.positive_prompt = positive_prompt


def choose_seed(seed: int) -> int:
    if seed >= 0:
        return seed
    return random.SystemRandom().randint(0, 2_147_483_647)


class Orchestrator:
    """Single-GPU pipeline. Create one instance and run one job at a time."""

    def __init__(self, settings: Optional[Settings] = None) -> None:
        self.settings = settings or load_settings()

    def generate(
        self,
        request: GenerateRequest,
        progress: Optional[ProgressFn] = None,
    ) -> RunResult:
        report = progress or (lambda _fraction, _message: None)
        seed = choose_seed(request.seed)
        run_dir = make_run_dir(resolve_path(self.settings.output_dir), seed)
        timings: dict[str, float] = {}
        LOGGER.info("Run %s mock=%s", run_dir.name, self.settings.mock_mode)
        try:
            if self.settings.mock_mode:
                return self._generate_mock(request, seed, run_dir, timings, report)
            return self._generate_real(request, seed, run_dir, timings, report)
        except Exception:
            LOGGER.exception("Generation failed for %s", run_dir.name)
            raise

    def render_video_only(
        self,
        run_dir: Path,
        request: GenerateRequest,
        progress: Optional[ProgressFn] = None,
    ) -> RunResult:
        """Reuse mesh.glb and render again. Does not load SDXL or TripoSR."""
        report = progress or (lambda _fraction, _message: None)
        mesh_path = run_dir / "mesh.glb"
        image_path = run_dir / "image.png"
        cutout_path = run_dir / "image_nobg.png"
        if not mesh_path.is_file():
            raise PipelineError("There is no mesh to reuse. Generate a model first.")
        meta = _read_meta(run_dir / "meta.json")
        seed = int(meta.get("seed", request.seed if request.seed >= 0 else 0))
        positive = str(meta.get("positive_prompt", request.prompt))
        video_path = run_dir / "video.mp4"
        timings = dict(meta.get("timings_sec", {}))
        report(0.55, "Rendering video from the existing mesh")
        with _timed(timings, "render_video_only"):
            self._render(run_dir, mesh_path, video_path, request, report, seed)
        report(0.97, "Saving metadata")
        meta_path = self._write_meta(
            run_dir,
            request,
            seed,
            positive,
            str(meta.get("negative_prompt", "")),
            timings,
            reused_mesh=True,
        )
        report(1.0, "Video ready")
        return RunResult(run_dir, image_path, cutout_path, mesh_path, video_path, meta_path, seed, positive)

    def _generate_mock(
        self,
        request: GenerateRequest,
        seed: int,
        run_dir: Path,
        timings: dict[str, float],
        report: ProgressFn,
    ) -> RunResult:
        positive, negative = self._prompt_text(request)
        report(0.02, "Text to image (mock)")
        with _timed(timings, "text2image"):
            if request.upload_image:
                image = Image.open(request.upload_image).convert("RGB")
            else:
                image = mock_reference_image(positive, seed)
            image_path = run_dir / "image.png"
            image.save(image_path)
        report(0.25, "Removing background (mock)")
        with _timed(timings, "remove_background"):
            cutout = mock_cutout(image)
            cutout_path = run_dir / "image_nobg.png"
            cutout.save(cutout_path)
            composite_on_gray(cutout, self.settings.rembg.composite_gray)
        report(0.32, "Image to 3D mesh (mock)")
        with _timed(timings, "image2mesh"):
            mesh_path = run_dir / "mesh.glb"
            mock_mesh(mesh_path, seed)
        report(0.55, "Rendering video (mock)")
        video_path = run_dir / "video.mp4"
        with _timed(timings, "render"):
            self._render(run_dir, mesh_path, video_path, request, report, seed)
        report(0.96, "Writing metadata")
        meta_path = self._write_meta(run_dir, request, seed, positive, negative, timings, reused_mesh=False)
        report(1.0, "Done")
        return RunResult(run_dir, image_path, cutout_path, mesh_path, video_path, meta_path, seed, positive)

    def _generate_real(
        self,
        request: GenerateRequest,
        seed: int,
        run_dir: Path,
        timings: dict[str, float],
        report: ProgressFn,
    ) -> RunResult:
        from .image2mesh import ImageToMesh
        from .remove_bg import BackgroundRemover
        from .text2image import TextToImage

        positive, negative = self._prompt_text(request)
        image_path = run_dir / "image.png"
        report(0.02, "Text to image")
        with _timed(timings, "text2image"):
            if request.upload_image:
                image = Image.open(request.upload_image).convert("RGB")
            else:
                stage = TextToImage(self.settings)
                image = self._call_model(stage, lambda: stage.run(positive, negative, seed))
            image.save(image_path)
        report(0.25, "Removing background")
        remover = BackgroundRemover(self.settings)
        with _timed(timings, "remove_background"):
            cutout, composite = self._call_model(remover, lambda: remover.run(Image.open(image_path)))
        cutout_path = run_dir / "image_nobg.png"
        cutout.save(cutout_path)
        report(0.30, "Image to 3D mesh")
        mesher = ImageToMesh(self.settings)
        mesh_path = run_dir / "mesh.glb"
        with _timed(timings, "image2mesh"):
            self._call_model(
                mesher,
                lambda: mesher.run(composite, mesh_path, request.mc_resolution),
            )
        report(0.55, "Rendering video in Blender")
        video_path = run_dir / "video.mp4"
        with _timed(timings, "render"):
            self._render(run_dir, mesh_path, video_path, request, report, seed)
        report(0.96, "Writing metadata")
        meta_path = self._write_meta(run_dir, request, seed, positive, negative, timings, reused_mesh=False)
        report(1.0, "Done")
        return RunResult(run_dir, image_path, cutout_path, mesh_path, video_path, meta_path, seed, positive)

    def _prompt_text(self, request: GenerateRequest) -> tuple[str, str]:
        if request.upload_image and not request.prompt:
            return "uploaded image", ""
        pair = build_prompts(request.prompt, request.style, request.enhance_prompt)
        return pair.positive, pair.negative

    def _call_model(self, stage: object, fn: Callable[[], object]) -> object:
        load = getattr(stage, "load")
        unload = getattr(stage, "unload")
        try:
            load()
            try:
                return fn()
            except Exception as exc:
                unload()
                if not is_oom(exc):
                    raise
                LOGGER.warning("CUDA out of memory. Clearing the cache and retrying once.")
                release_cuda()
                load()
                try:
                    return fn()
                except Exception as retry_exc:
                    unload()
                    if is_oom(retry_exc):
                        raise PipelineError(
                            "CUDA ran out of memory. Lower mc_resolution (128), use 720p, "
                            "or switch the render preset to Fast."
                        ) from retry_exc
                    raise
        finally:
            if not self.settings.keep_models_loaded:
                unload()

    def _render(
        self,
        run_dir: Path,
        mesh_path: Path,
        video_path: Path,
        request: GenerateRequest,
        report: ProgressFn,
        seed: int,
    ) -> None:
        if self.settings.mock_mode:
            from .config import resolution_pixels

            width, height = resolution_pixels(request.resolution)
            mock_video(video_path, seed, request.fps, request.duration_sec, width, height)
            report(0.9, "Mock video encoded")
            return
        job_path = run_dir / "blender_job.json"
        write_job_json(job_path, mesh_path, video_path, self.settings, request)
        frames = max(1, int(round(request.duration_sec * request.fps)))
        render_with_blender(
            job_path,
            self.settings,
            on_log=lambda line: LOGGER.info("%s", line),
            on_progress=report,
            frame_count=frames,
        )

    def _write_meta(
        self,
        run_dir: Path,
        request: GenerateRequest,
        seed: int,
        positive: str,
        negative: str,
        timings: dict[str, float],
        reused_mesh: bool,
    ) -> Path:
        payload = {
            "prompt": request.prompt,
            "positive_prompt": positive,
            "negative_prompt": negative,
            "style": request.style,
            "seed": seed,
            "enhance_prompt": request.enhance_prompt,
            "animation": request.animation,
            "resolution": request.resolution,
            "duration_sec": request.duration_sec,
            "fps": request.fps,
            "background_mode": request.background_mode,
            "background_color": request.background_color,
            "shadow": request.shadow,
            "mc_resolution": request.mc_resolution,
            "samples": request.samples,
            "preset": request.preset,
            "mock_mode": self.settings.mock_mode,
            "reused_mesh": reused_mesh,
            "timings_sec": timings,
            "files": {
                "image": "image.png",
                "cutout": "image_nobg.png",
                "mesh": "mesh.glb",
                "video": "video.mp4",
            },
        }
        path = run_dir / "meta.json"
        path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
        return path


def _read_meta(path: Path) -> dict:
    if not path.is_file():
        return {}
    return json.loads(path.read_text(encoding="utf-8"))


@contextmanager
def _timed(bucket: dict[str, float], key: str) -> Iterator[None]:
    started = time.perf_counter()
    try:
        yield
    finally:
        bucket[key] = round(time.perf_counter() - started, 3)
