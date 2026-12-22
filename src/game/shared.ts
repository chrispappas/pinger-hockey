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
/** The speed clock's body: where it stands in the shooter's frame, and its half-width. */
export type ClockBody = CANNON.Body & { home: CANNON.Vec3; homeRot: number; halfW: number };
/** The toy T-Rex: stands back up at home after each shot. */
export type DinoBody = GameBody & {
  home: CANNON.Vec3;
  /** The big one, in net (eggs.ts). */
  mad: boolean;
};
/** The spare stick leaning in the basement corner: home pose, and its topple once knocked loose. */
export interface SpareStick {
  mesh: THREE.Object3D;
  body: GameBody & { home: { p: CANNON.Vec3; q: CANNON.Quaternion } };
  loose: boolean;
  fall?: CANNON.Vec3;
  fallT?: number;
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
  garage: {
    z: number;
    wallW: number;
    wallH: number;
    doorW: number;
    doorH: number;
    lights: THREE.Group;
  } | null;
  mat: THREE.Mesh | null;
  dino: DinoBody | null;
  /** The viewer's orbit of the camera round the ball or puck, radians (spot.ts setViewYaw). */
  viewYaw: number;
  /** Knock-over-able water bottles in the scene (bottles.ts). */
  bottles: GameBody[];
  dinoMesh: THREE.Object3D | null;
  spareStick: SpareStick | null;
  /** The right-hand rink board ad, swapping between maps every BOARD_ROTATE shots. */
  rotatingBoard: {
    mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;
    maps: THREE.Texture[];
    i: number;
  } | null;
  /** Rink speed-clock board: canvas it draws on, and the last shot's speed (m/s) or null. */
  speedClock: {
    tex: THREE.CanvasTexture;
    g: CanvasRenderingContext2D;
    c: HTMLCanvasElement;
    mesh: THREE.Object3D;
    body: ClockBody;
    ms: number | null;
    mph: boolean;
    /** Whacked once too often (eggs.ts). */
    broken?: boolean;
    swapAt?: number;
  } | null;
}
export const G = {} as Shared;
/** ?ad capture mode (menu pictures, ads): scenes are staged for the camera (basement dino forward,
 *  locker room seat and jerseys fixed) instead of placed at random. */
export const SHOWCASE = new URLSearchParams(location.search).has('ad');
