"""Executed inside Blender 4.2 (`blender -b -P blender_scene.py -- job.json`).

Do not import the text2video3d package here. Blender ships its own Python.
"""

from __future__ import annotations

import json
import logging
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

LOGGER = logging.getLogger("blender_scene")


def _configure_logging() -> None:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s blender_scene: %(message)s")


def _job_path() -> Path:
    if "--" not in sys.argv:
        raise SystemExit("Pass the job JSON after --")
    index = sys.argv.index("--")
    if index + 1 >= len(sys.argv):
        raise SystemExit("Job JSON path is missing after --")
    return Path(sys.argv[index + 1])


def _mesh_objects() -> list[bpy.types.Object]:
    return [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]


def _apply_transform(objects: list[bpy.types.Object]) -> None:
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


def _world_bounds(objects: list[bpy.types.Object]) -> tuple[Vector, Vector]:
    low = Vector((1e9, 1e9, 1e9))
    high = Vector((-1e9, -1e9, -1e9))
    for obj in objects:
        for corner in obj.bound_box:
            point = obj.matrix_world @ Vector(corner)
            low.x, low.y, low.z = min(low.x, point.x), min(low.y, point.y), min(low.z, point.z)
            high.x = max(high.x, point.x)
            high.y = max(high.y, point.y)
            high.z = max(high.z, point.z)
    return low, high


def _normalize(objects: list[bpy.types.Object]) -> float:
    """Center on XY, sit the bottom on z=0, and fit a bounding sphere of radius 1."""
    low, high = _world_bounds(objects)
    center = (low + high) * 0.5
    radius = max((high - low).length * 0.5, 1e-6)
    scale = 1.0 / radius
    for obj in objects:
        for vertex in obj.data.vertices:
            vertex.co = (vertex.co - center) * scale
    low, high = _world_bounds(objects)
    shift = Vector((-(low.x + high.x) * 0.5, -(low.y + high.y) * 0.5, -low.z))
    for obj in objects:
        for vertex in obj.data.vertices:
            vertex.co = vertex.co + shift
        obj.data.update()
    _low, high = _world_bounds(objects)
    return float(high.z)


def _color_attribute_name(mesh: bpy.types.Mesh) -> str | None:
    preferred = ("Col", "Color", "COLOR_0", "Col.001", "Attribute")
    names = [attr.name for attr in mesh.color_attributes]
    for name in preferred:
        if name in names:
            return name
    if names:
        return names[0]
    return None


def _assign_material(obj: bpy.types.Object) -> None:
    material = bpy.data.materials.new(name=f"VertexColor_{obj.name}")
    material.use_nodes = True
    nodes = material.node_tree.nodes
    links = material.node_tree.links
    principled = nodes.get("Principled BSDF")
    if principled is None:
        principled = nodes.new("ShaderNodeBsdfPrincipled")
    principled.inputs["Roughness"].default_value = 0.5
    layer = _color_attribute_name(obj.data)
    if layer:
        color_node = nodes.new("ShaderNodeVertexColor")
        color_node.layer_name = layer
        links.new(color_node.outputs["Color"], principled.inputs["Base Color"])
        LOGGER.info("Mesh %s uses vertex color %s", obj.name, layer)
    else:
        principled.inputs["Base Color"].default_value = (0.72, 0.64, 0.56, 1.0)
        LOGGER.info("Mesh %s has no vertex color. Using a clay base color.", obj.name)
    obj.data.materials.clear()
    obj.data.materials.append(material)


def _interpolation(obj: bpy.types.Object, mode: str) -> None:
    action = obj.animation_data.action if obj.animation_data else None
    if action is None:
        return
    curves = list(getattr(action, "fcurves", []) or [])
    if not curves and hasattr(action, "layers"):
        for layer in action.layers:
            for strip in getattr(layer, "strips", []):
                bag = getattr(strip, "channelbag", None)
                if bag is not None:
                    curves.extend(getattr(bag, "fcurves", []) or [])
    for curve in curves:
        for point in curve.keyframe_points:
            point.interpolation = mode


def _track_to(camera: bpy.types.Object, target: bpy.types.Object) -> None:
    constraint = camera.constraints.new(type="TRACK_TO")
    constraint.target = target
    constraint.track_axis = "TRACK_NEGATIVE_Z"
    constraint.up_axis = "UP_Y"


def _animate(root: bpy.types.Object, rig: bpy.types.Object, camera: bpy.types.Object, job: dict, height: float) -> None:
    scene = bpy.context.scene
    frames = max(2, int(round(float(job["duration_sec"]) * int(job["fps"]))))
    scene.frame_start = 1
    scene.frame_end = frames
    scene.frame_current = 1
    name = str(job["animation"])
    if name == "Turntable 360°":
        root.rotation_euler = (0.0, 0.0, 0.0)
        root.keyframe_insert(data_path="rotation_euler", frame=1)
        root.rotation_euler = (0.0, 0.0, math.tau)
        root.keyframe_insert(data_path="rotation_euler", frame=frames)
        _interpolation(root, "LINEAR")
        return
    if name == "Camera Zoom-In":
        start = camera.location.copy()
        camera.keyframe_insert(data_path="location", frame=1)
        camera.location = start * 0.62
        camera.keyframe_insert(data_path="location", frame=frames)
        _interpolation(camera, "BEZIER")
        return
    if name == "Camera Orbit with Tilt":
        rig.rotation_euler = (math.radians(12), 0.0, 0.0)
        rig.keyframe_insert(data_path="rotation_euler", frame=1)
        rig.rotation_euler = (math.radians(-8), 0.0, math.tau)
        rig.keyframe_insert(data_path="rotation_euler", frame=frames)
        _interpolation(rig, "LINEAR")
        return
    if name == "Slow Float + Rotate":
        base = root.location.z
        steps = 9
        for step in range(steps):
            frame = 1 + int(round(step * frames / (steps - 1)))
            phase = step / (steps - 1)
            root.location.z = base + math.sin(phase * math.tau) * max(0.08, height * 0.08)
            root.rotation_euler = (0.0, 0.0, phase * math.tau)
            root.keyframe_insert(data_path="location", frame=frame)
            root.keyframe_insert(data_path="rotation_euler", frame=frame)
        _interpolation(root, "BEZIER")
        return
    raise RuntimeError(f"Unknown animation preset: {name}")


def _lights_and_world(job: dict, height: float) -> None:
    scene = bpy.context.scene
    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    world.use_nodes = True
    background = world.node_tree.nodes["Background"]
    color = job["background"]
    mode = job.get("background_mode", "solid")
    if mode == "soft_gradient":
        coords = world.node_tree.nodes.new("ShaderNodeTexCoord")
        gradient = world.node_tree.nodes.new("ShaderNodeTexGradient")
        ramp = world.node_tree.nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].color = (color[0] * 0.55, color[1] * 0.55, color[2] * 0.55, 1.0)
        ramp.color_ramp.elements[1].color = (
            min(1.0, color[0] + 0.25),
            min(1.0, color[1] + 0.25),
            min(1.0, color[2] + 0.25),
            1.0,
        )
        world.node_tree.links.new(coords.outputs["Generated"], gradient.inputs["Vector"])
        world.node_tree.links.new(gradient.outputs["Fac"], ramp.inputs["Fac"])
        world.node_tree.links.new(ramp.outputs["Color"], background.inputs["Color"])
    else:
        background.inputs["Color"].default_value = color
    background.inputs["Strength"].default_value = 0.45

    bpy.ops.object.light_add(type="SUN", location=(3.5, -2.5, height + 4.0))
    sun = bpy.context.active_object
    sun.data.energy = 3.2
    sun.rotation_euler = (math.radians(50), math.radians(8), math.radians(35))

    bpy.ops.object.light_add(type="AREA", location=(-3.0, -2.2, height + 1.5))
    fill = bpy.context.active_object
    fill.data.energy = 180
    fill.data.size = 3.0
    fill.rotation_euler = (math.radians(70), 0.0, math.radians(-40))

    bpy.ops.object.light_add(type="AREA", location=(1.5, 3.2, height + 2.0))
    rim = bpy.context.active_object
    rim.data.energy = 220
    rim.data.size = 2.0
    rim.rotation_euler = (math.radians(60), 0.0, math.radians(160))

    if job.get("shadow", True):
        bpy.ops.mesh.primitive_plane_add(size=12, location=(0.0, 0.0, 0.0))
        ground = bpy.context.active_object
        ground.name = "ShadowGround"
        ground.is_shadow_catcher = True


def _configure_engine(job: dict) -> None:
    scene = bpy.context.scene
    scene.view_settings.view_transform = "Standard"
    scene.render.resolution_x = int(job["width"])
    scene.render.resolution_y = int(job["height"])
    scene.render.resolution_percentage = 100
    scene.render.fps = int(job["fps"])
    scene.render.film_transparent = False
    if job.get("preset") == "fast":
        scene.render.engine = "BLENDER_EEVEE_NEXT"
        eevee = getattr(scene, "eevee", None)
        if eevee is not None and hasattr(eevee, "taa_render_samples"):
            eevee.taa_render_samples = max(16, int(job["samples"]))
        LOGGER.info("Render engine BLENDER_EEVEE_NEXT")
        return
    scene.render.engine = "CYCLES"
    scene.cycles.samples = int(job["samples"])
    scene.cycles.use_denoising = True
    scene.cycles.use_adaptive_sampling = True
    prefs = bpy.context.preferences.addons["cycles"].preferences
    chosen = None
    for device_type in ("OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = device_type
            prefs.get_devices()
            if any(device.type == device_type for device in prefs.devices):
                chosen = device_type
                break
        except Exception as exc:
            LOGGER.warning("Cycles device %s is unavailable: %s", device_type, exc)
    if chosen:
        for device in prefs.devices:
            device.use = device.type == chosen
        scene.cycles.device = "GPU"
        LOGGER.info("Cycles GPU device %s", chosen)
    else:
        scene.cycles.device = "CPU"
        LOGGER.warning("No CUDA or OPTIX device found. Cycles will use the CPU.")


def _output(job: dict) -> None:
    scene = bpy.context.scene
    output = Path(job["output_path"])
    output.parent.mkdir(parents=True, exist_ok=True)
    scene.render.image_settings.file_format = "FFMPEG"
    scene.render.ffmpeg.format = "MPEG4"
    scene.render.ffmpeg.codec = "H264"
    scene.render.ffmpeg.constant_rate_factor = "MEDIUM"
    scene.render.ffmpeg.ffmpeg_preset = "GOOD"
    scene.render.ffmpeg.audio_codec = "NONE"
    scene.render.filepath = str(output)
    LOGGER.info("Encoding %s", output)


def build_scene(job: dict) -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mesh_path = str(job["mesh_path"])
    if not Path(mesh_path).is_file():
        raise RuntimeError(f"Mesh file does not exist: {mesh_path}")
    bpy.ops.import_scene.gltf(filepath=mesh_path)
    meshes = _mesh_objects()
    if not meshes:
        raise RuntimeError("glTF import produced no mesh objects.")
    if job.get("auto_orient"):
        for obj in meshes:
            obj.rotation_euler.x += math.radians(float(job.get("rotate_x_deg", -90)))
        _apply_transform(meshes)
    else:
        _apply_transform(meshes)
    for obj in meshes:
        _assign_material(obj)
    height = _normalize(meshes)

    scene = bpy.context.scene
    root = bpy.data.objects.new("Subject", None)
    scene.collection.objects.link(root)
    for obj in meshes:
        obj.parent = root
        obj.matrix_parent_inverse = root.matrix_world.inverted()

    target = bpy.data.objects.new("LookTarget", None)
    target.location = (0.0, 0.0, max(height * 0.5, 0.2))
    scene.collection.objects.link(target)

    fov = math.radians(float(job.get("camera_fov_deg", 40)))
    distance = 1.15 / max(math.sin(fov / 2.0), 1e-3)
    rig = bpy.data.objects.new("CameraRig", None)
    scene.collection.objects.link(rig)
    camera_data = bpy.data.cameras.new("Camera")
    camera_data.lens_unit = "FOV"
    camera_data.angle = fov
    camera = bpy.data.objects.new("Camera", camera_data)
    scene.collection.objects.link(camera)
    camera.parent = rig
    camera.matrix_parent_inverse.identity()
    camera.location = (0.0, -distance, target.location.z + distance * 0.05)
    _track_to(camera, target)
    scene.camera = camera

    _lights_and_world(job, height)
    _animate(root, rig, camera, job, height)
    _configure_engine(job)
    _output(job)
    bpy.ops.render.render(animation=True)
    produced = Path(job["output_path"])
    if not produced.is_file():
        matches = sorted(produced.parent.glob("*.mp4"), key=lambda item: item.stat().st_mtime)
        if not matches:
            raise RuntimeError("Blender finished without writing an MP4.")
        matches[-1].replace(produced)
    LOGGER.info("Render finished: %s", produced)


def main() -> None:
    _configure_logging()
    job = json.loads(_job_path().read_text(encoding="utf-8"))
    build_scene(job)


if __name__ == "__main__":
    try:
        main()
    except Exception:
        LOGGER.exception("Blender scene failed")
        sys.exit(1)
