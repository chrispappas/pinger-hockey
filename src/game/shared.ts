// Mutable state written from more than one engine module (ES module bindings are read-only to
// importers, so these live on one object instead of as `let`s).
import type * as THREE from 'three';
import type * as CANNON from 'cannon-es';

export interface TrailPoint {
  x: number;
  y: number;
  t: number;
}
export interface Shared {
  /** Swipe trail drawn on the 2D overlay canvas. */
  trailPts: TrailPoint[];
  trailColor: string;
  /** Pointer currently drawing a gesture. */
  activeId: number | null;
  /** 3D shot-trail samples, one per physics substep. */
  trPts: (TrailPoint & { z: number })[];
  /** (x, y) -> z of the net's back mesh, for in-net containment. */
  netBack: ((x: number, y: number) => number) | null;
  /** Driveway shooter-tutor board: z, thickness and its holes. */
  tutor: { Z: number; T: number; holes: { x: number; y: number; w: number; h: number }[] } | null;
  garage: { z: number; wallW: number; wallH: number; doorW: number; doorH: number } | null;
  mat: THREE.Mesh | null;
  dino: CANNON.Body | null;
  dinoMesh: THREE.Object3D | null;
  spareStick: { mesh: THREE.Object3D; body: CANNON.Body; loose: boolean } | null;
  // Shapes still typed loosely until rink.ts is checked.
  rotatingBoard: {
    mesh: THREE.Mesh;
    maps: THREE.Texture[];
    i: number;
    [k: string]: unknown;
  } | null;
  speedClock: {
    tex: THREE.CanvasTexture;
    g: CanvasRenderingContext2D;
    c: HTMLCanvasElement;
    ms: number;
    mph: number;
  } | null;
}
export const G = {} as Shared;
