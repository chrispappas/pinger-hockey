// Mutable state written from more than one engine module (ES module bindings are read-only to
// importers, so these live on one object instead of as `let`s).
import type * as THREE from 'three';
import type * as CANNON from 'cannon-es';

export interface TrailPoint {
  x: number;
  y: number;
  t: number;
}
/** A cannon body tagged by the scene builders: which prop it is, and whether the dino is down. */
export type GameBody = CANNON.Body & {
  prop?: string;
  down?: boolean;
  isNet?: boolean;
  isFrame?: boolean;
  isTutor?: boolean;
  isSpine?: boolean;
  isBase?: boolean;
};
/** cannon's collide event, as onCollide reads it. */
export interface CollideEvent {
  body: GameBody;
  contact: CANNON.ContactEquation;
}
/** A tutor-board hole in goal coords: x centre, y bottom; o* = open on that side (no lip). */
export interface TutorHole {
  x: number;
  y: number;
  w: number;
  h: number;
  k: 'top' | 'low' | 'five';
  oT?: number;
  oL?: number;
  oR?: number;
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
  tutor: { Z: number; T: number; holes: TutorHole[] } | null;
  garage: { z: number; wallW: number; wallH: number; doorW: number; doorH: number } | null;
  mat: THREE.Mesh | null;
  dino: GameBody | null;
  dinoMesh: THREE.Object3D | null;
  spareStick: { mesh: THREE.Object3D; body: CANNON.Body; loose: boolean } | null;
  rotatingBoard: {
    mesh: THREE.Mesh;
    maps: THREE.Texture[];
    i: number;
    [k: string]: unknown;
  } | null;
  /** Rink speed-clock board: canvas it draws on, and the last shot's speed (m/s) or null. */
  speedClock: {
    tex: THREE.CanvasTexture;
    g: CanvasRenderingContext2D;
    c: HTMLCanvasElement;
    mesh: THREE.Object3D;
    body: CANNON.Body;
    ms: number | null;
    mph: boolean;
  } | null;
}
export const G = {} as Shared;
