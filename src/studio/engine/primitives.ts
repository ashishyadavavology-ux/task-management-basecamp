import {
  BoxGeometry,
  ConeGeometry,
  CylinderGeometry,
  IcosahedronGeometry,
  OctahedronGeometry,
  PlaneGeometry,
  SphereGeometry,
  TorusGeometry,
  TorusKnotGeometry,
  type BufferGeometry,
} from "three";
import type { Primitive } from "./scene-schema";

const cache = new Map<Primitive, BufferGeometry>();

function build(primitive: Primitive): BufferGeometry {
  switch (primitive) {
    case "box":
      return new BoxGeometry(1, 1, 1);
    case "sphere":
      return new SphereGeometry(0.5, 12, 8);
    case "cylinder":
      return new CylinderGeometry(0.5, 0.5, 1, 10);
    case "cone":
      return new ConeGeometry(0.5, 1, 10);
    case "torus":
      return new TorusGeometry(0.55, 0.16, 8, 14);
    case "plane":
      return new PlaneGeometry(1, 1);
    case "icosahedron":
      return new IcosahedronGeometry(0.55, 0);
    case "torusKnot":
      return new TorusKnotGeometry(0.4, 0.12, 28, 4);
    case "octahedron":
      return new OctahedronGeometry(0.55, 0);
    default:
      return new BoxGeometry(1, 1, 1);
  }
}

/** Shared unit meshes. Callers that let a view dispose geometry should clone first. */
export function unitGeometry(primitive: Primitive): BufferGeometry {
  let geometry = cache.get(primitive);
  if (!geometry) {
    geometry = build(primitive);
    cache.set(primitive, geometry);
  }
  return geometry;
}
