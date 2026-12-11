"""TripoSR image-to-mesh. Weights: stabilityai/TripoSR (public, no token)."""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any, Optional

import numpy as np
from PIL import Image

from .config import Settings
from .utils import PipelineError, project_root, release_cuda, resolve_path, setup_logging

LOGGER = setup_logging()


def install_torchmcubes_shim() -> str:
    """Use the real torchmcubes package, or a scikit-image stand-in under the same import name.

    TripoSR calls ``torchmcubes.marching_cubes(volume, 0.0)`` and then swaps axes
    ``v_pos[..., [2, 1, 0]]``. The CUDA build returns vertices as (k, j, i), so the
    shim pre-swaps scikit-image's (i, j, k) vertices to that convention.
    """
    try:
        import torchmcubes  # type: ignore

        del torchmcubes
        return "torchmcubes"
    except ImportError:
        pass
    try:
        from skimage.measure import marching_cubes as sk_marching_cubes
    except ImportError as exc:
        raise PipelineError(
            "Neither torchmcubes nor scikit-image is installed. "
            "On Colab, rerun scripts/setup_colab.sh."
        ) from exc
    import torch
    import types

    module = types.ModuleType("torchmcubes")

    def marching_cubes(volume: Any, thresh: float) -> tuple[Any, Any]:
        array = volume.detach().float().cpu().numpy()
        verts, faces, _normals, _values = sk_marching_cubes(array, level=float(thresh))
        swapped = np.ascontiguousarray(verts[:, [2, 1, 0]])
        vertices = torch.from_numpy(swapped).to(dtype=torch.float32)
        triangles = torch.from_numpy(np.ascontiguousarray(faces.astype(np.int64)))
        return vertices, triangles

    module.marching_cubes = marching_cubes  # type: ignore[attr-defined]
    sys.modules["torchmcubes"] = module
    LOGGER.warning("torchmcubes is missing. Using the scikit-image marching-cubes shim.")
    return "skimage"


class ImageToMesh:
    """Load TripoSR, extract a vertex-colored mesh, write a .glb, then free the weights."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.model: Any = None
        self.device: str = "cpu"

    def _repo(self) -> Path:
        root = resolve_path(self.settings.triposr_root)
        if not (root / "tsr" / "system.py").is_file():
            raise PipelineError(
                f"TripoSR is not cloned at {root}. Run: bash scripts/setup_colab.sh"
            )
        if str(root) not in sys.path:
            sys.path.insert(0, str(root))
        return root

    def load(self) -> None:
        if self.model is not None:
            return
        install_torchmcubes_shim()
        self._repo()
        import torch
        from tsr.system import TSR

        self.device = self.settings.device
        if self.device.startswith("cuda") and not torch.cuda.is_available():
            LOGGER.warning("CUDA was requested but is not available. TripoSR will run on CPU.")
            self.device = "cpu"
        cfg = self.settings.triposr
        self.model = TSR.from_pretrained(
            cfg.model_id,
            config_name=cfg.config_name,
            weight_name=cfg.weight_name,
        )
        self.model.renderer.set_chunk_size(cfg.chunk_size)
        self.model.to(self.device)
        LOGGER.info("TripoSR loaded on %s", self.device)

    def run(self, image: Image.Image, output_path: Path, mc_resolution: int) -> Path:
        if self.model is None:
            raise PipelineError("TripoSR is not loaded.")
        import torch
        import trimesh

        cfg = self.settings.triposr
        rgb = image.convert("RGB")
        with torch.no_grad():
            scene_codes = self.model([rgb], device=self.device)
        meshes = self.model.extract_mesh(
            scene_codes,
            True,
            resolution=mc_resolution,
            threshold=cfg.threshold,
        )
        mesh = meshes[0]
        if mesh.faces is None or len(mesh.faces) == 0:
            raise PipelineError("TripoSR extracted an empty mesh. Retry with a clearer single-object image.")
        if cfg.auto_orient:
            matrix = trimesh.transformations.rotation_matrix(
                np.deg2rad(cfg.rotate_x_deg),
                [1.0, 0.0, 0.0],
            )
            mesh.apply_transform(matrix)
        output_path.parent.mkdir(parents=True, exist_ok=True)
        mesh.export(output_path)
        if not output_path.is_file():
            raise PipelineError(f"Mesh export did not create {output_path}")
        LOGGER.info("Wrote mesh %s (%s faces)", output_path.name, len(mesh.faces))
        return output_path

    def unload(self) -> None:
        model: Optional[Any] = self.model
        self.model = None
        if model is not None:
            del model
            LOGGER.info("Unloaded TripoSR")
        release_cuda()


def default_triposr_root() -> Path:
    return project_root() / "third_party" / "TripoSR"
