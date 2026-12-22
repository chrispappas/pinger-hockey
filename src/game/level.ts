// Level build: scene setup for basement, driveway and rink.
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { LEVELS, LOCKER_MINI, type Level } from './levels';
import { loadStats, S } from '../store';
import { G, type GameBody } from './shared';
import { buildBasementCorner, buildClutter, buildDino } from './basement';
import { hasBallChoice, hasBarrier, hasTutor } from '../router';
import {
  buildLocker,
  dressToss,
  lockerSeat,
  miniFrame,
  noDrag,
  placeLockerBottles,
} from './locker';
import { buildDrivewayClutter, buildGarage, buildBarrier, buildMat } from './driveway';
import { buildPipeNet, buildStreetNet } from './nets';
import { M, world, type MaterialName } from './physics';
import { buildTutor } from './props';
import { key, scene } from './renderer';
import { buildRink, buildSpeedClock } from './rink';
import { onCollide, placeSpot, spot, spotMax, spotMin } from './spot';
import { buildStick } from './stick';
import { findIron } from './shot';
import { buildTires, clearTires } from './tires';
import { refreshMark, tutorUp } from './progress';
import type { ShotKind } from './sweet';
import { buildTargets } from './targets';
import { floorTexture, netTexture } from './textures';

// ---------- Level build ----------
/** The ball or puck: a cannon body with a few game fields. */
export type Projectile = CANNON.Body & { radius: number; restY: number; kind: 'ball' | 'puck' };
export let ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>,
  /** Wrist-shot charge arc drawn over the ring; geometry rebuilt by loop as it fills. */
  gauge: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>,
  /** The gauge's gold band: let go inside it for a pure shot (sweet.ts). */
  sweetBand: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>,
  L: Level,
  groundBody: CANNON.Body,
  proj: Projectile,
  projMesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>,
  levelGroup: THREE.Group,
  statics = [];
/** Swap the ball's mesh (the locker room's tape ball). */
export function setProjMesh(m: typeof projMesh) {
  projMesh = m;
}
export type ShotType = 'wrist' | 'curve' | 'slap' | 'saucer' | 'lob';
/** Session stats plus everything about the shot in progress (reset in resetProj). */
export interface GameState {
  goals: number;
  shots: number;
  streak: number;
  phase: 'ready' | 'flying' | 'done';
  shotT: number;
  shotAt: number;
  shotSpeed: number;
  /** Held or wound up past the gold band, and the sway threw it well off (a miss gets a duff card). */
  duffed: boolean;
  /** Let go in the gauge's gold band. */
  pure: boolean;
  /** Which gauge the shot was loaded on (null: a saucer, lob or toss), and how full it was. */
  kind: ShotKind | null;
  gauge: number;
  /** Where it reached the net, iron, target or tutor (mark.ts). */
  mark: { x: number; y: number; z: number; clean: boolean } | null;
  /** Hit a target too softly to break it. */
  softTarget: boolean;
  shotType?: ShotType;
  /** Predicted goal-mouth crossing, or null if the shot is going wide. */
  predict: { x: number; y: number; z: number } | null;
  scored: boolean;
  /** locker room: what a tape ball scored in */
  scoredIn?: 'can' | 'bin' | 'bath' | null;
  scoreX: number;
  scoreY: number;
  hitPost: boolean;
  /** Rang the glowing post (progress.ts). */
  hitMark: boolean;
  postT: number;
  postSoft: boolean;
  ironY: number;
  crossed: boolean;
  doneAt: number;
  impactAt: number;
  planeAt: number;
  planeX: number;
  planeY: number;
  hitTutor: boolean;
  /** the toss hit a water bottle */
  hitBottle?: boolean;
  hitDino: boolean;
  hitClock: boolean;
  /** Swinging tires this shot went through, and whether it hit one (tires.ts). */
  through: number;
  hitTire: boolean;
  /** An easter egg went off: the card's second line (eggs.ts). */
  egg: string | null;
  hitGarage: boolean;
  hitTv: boolean;
  /** Targets popped this shot (only the first can break). */
  hitTargets: number;
  noTarget: boolean;
  dinoDown: boolean;
  netInside: boolean;
  lastNet: number;
}
export const state: GameState = {
  ...loadStats(),
  phase: 'ready',
  shotT: 0,
  scored: false,
  scoredIn: null,
  hitPost: false,
  hitMark: false,
  crossed: false,
  hitTargets: 0,
  shotAt: 0,
  shotSpeed: 0,
  duffed: false,
  pure: false,
  kind: null,
  gauge: 0,
  mark: null,
  softTarget: false,
  predict: null,
  scoreX: 0,
  scoreY: 0,
  postT: 0,
  postSoft: false,
  ironY: 0,
  doneAt: 0,
  impactAt: 0,
  planeAt: 0,
  planeX: 0,
  planeY: 0,
  hitTutor: false,
  hitDino: false,
  hitClock: false,
  through: 0,
  hitTire: false,
  egg: null,
  hitGarage: false,
  hitTv: false,
  noTarget: false,
  dinoDown: false,
  netInside: false,
  lastNet: 0,
};
export const raw = new Map<CANNON.Body, string>(); // per-body material name

export function clearLevel() {
  G.rotatingBoard = null;
  G.speedClock = null;
  if (levelGroup) scene.remove(levelGroup);
  for (const b of world.bodies.slice()) world.removeBody(b);
  statics = [];
}
export function addStatic(
  shape: CANNON.Shape,
  pos: CANNON.Vec3,
  mat: MaterialName,
  quat?: CANNON.Quaternion,
): GameBody {
  const b: GameBody = new CANNON.Body({ mass: 0, material: M[mat] });
  b.addShape(shape);
  b.position.copy(pos);
  if (quat) b.quaternion.copy(quat);
  roomBody(b);
  raw.set(b, mat);
  return b;
}
/** While a room is built in its own frame and placed by one transform (the locker room turned so its
 *  mini-net corner sits at the goal), static bodies are moved by it too. */
export const roomXf = { on: false, q: new CANNON.Quaternion(), p: new CANNON.Vec3() };
/** Add a static body, carried by roomXf while that's on. */
export function roomBody(b: CANNON.Body) {
  if (roomXf.on) {
    b.position.copy(roomXf.q.vmult(b.position).vadd(roomXf.p));
    b.quaternion.copy(roomXf.q.mult(b.quaternion));
  }
  world.addBody(b);
}
export function buildLevel(i: number) {
  clearLevel();
  L = LEVELS[i];
  document.body.dataset.scene = L.id; // lets CSS pick text colours that read on this floor
  if (L.id === 'locker' && S.lockerMode.value === 'mini') L = { ...L, ...LOCKER_MINI };
  if (L.id === 'driveway' && S.nhlOn.value)
    L = { ...L, net: 'nhl', goalW: 1.8288, goalH: 1.2192, goalD: 1.016 }; // NHL net option
  document.getElementById('bg')!.style.background = L.bg;
  S.level.value = i;
  levelGroup = new THREE.Group();
  scene.add(levelGroup);

  // floor (the rink builds its own sheet of ice, lines and boards)
  if (L.floor === 'ice') buildRink();
  else if (L.throw) buildLocker();
  else if (L.id === 'locker') {
    // mini sticks: the room built in its own frame, then turned and moved so the mini-net corner's
    // goal mouth is at the origin, facing +z like every net
    const outer = levelGroup,
      room = new THREE.Group(),
      f = miniFrame();
    room.rotation.y = f.ang;
    room.position.set(f.x, 0, f.z);
    outer.add(room);
    levelGroup = room;
    roomXf.q.setFromEuler(0, f.ang, 0);
    roomXf.p.set(f.x, 0, f.z);
    roomXf.on = true;
    try {
      buildLocker(true);
    } finally {
      roomXf.on = false;
      levelGroup = outer;
    }
  } else buildFloor();
  // indoors under ceiling lights: the outdoor sun's long shadows would stripe the room
  const indoors = L.id === 'locker';
  key.castShadow = !indoors;
  key.intensity = indoors ? 0.9 : 2.4;
  groundBody = addStatic(
    new CANNON.Plane(),
    new CANNON.Vec3(0, 0, 0),
    L.floor,
    new CANNON.Quaternion().setFromEuler(-Math.PI / 2, 0, 0),
  );
  buildGoalAndProps();
  findIron();
  refreshMark();
}
export function buildFloor() {
  const tex = floorTexture(L.floor),
    // basement: reaches the open side; elsewhere past the camera at the farthest spot, before it fades
    size = L.id === 'basement' ? 22 : 2 * (spotMax() * 0.55 + 7);
  tex.map.repeat.set(size / 3, size / 3);
  tex.map.wrapS = tex.map.wrapT = THREE.RepeatWrapping;
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(size / 2, 96),
    new THREE.MeshStandardMaterial({
      map: tex.map,
      // the round floor fades into the backdrop, except in the basement's closed room
      ...(L.id === 'basement' ? {} : { alphaMap: tex.alphaMap, transparent: true }),
      roughness: L.floor === 'carpet' ? 1 : 0.85,
    }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.z = L.id === 'basement' ? L.dist * 0.45 : spotMax() * 0.45;
  floor.receiveShadow = true;
  levelGroup.add(floor);
  if (L.floor === 'asphalt') {
    // painted crease-ish line
    const line = new THREE.Mesh(
      new THREE.PlaneGeometry(L.goalW + 0.4, 0.05),
      new THREE.MeshBasicMaterial({ color: 0xffd400 }),
    );
    line.rotation.x = -Math.PI / 2;
    line.position.y = 0.001;
    levelGroup.add(line);
    // the round floor fades out at its edge, which let the backdrop glow through under the garage:
    // solid asphalt under the back of the driveway, from the garage wall forward
    const apron = tex.map.clone();
    apron.needsUpdate = true;
    apron.repeat.set(20 / 3, 6 / 3);
    const back = new THREE.Mesh(
      new THREE.PlaneGeometry(20, 6),
      new THREE.MeshStandardMaterial({ map: apron, roughness: 0.85 }),
    );
    back.rotation.x = -Math.PI / 2;
    back.position.set(0, -0.002, -L.goalD - 2.6 + 3 - 0.2);
    back.receiveShadow = true;
    levelGroup.add(back);
  }
}
// goal frame & net, projectile, stick, props and camera for the current level
export function buildGoalAndProps() {
  if (!L.throw) {
    // goal frame: posts + crossbar (metal), back/bottom tubing
    const r = L.proj === 'ball' ? 0.018 : 0.03,
      W = L.goalW,
      H = L.goalH,
      D = L.goalD;
    const frameMat = new THREE.MeshStandardMaterial({
      color: L.frame,
      metalness: 0.6,
      roughness: 0.25,
    });
    const tube = (len: number, pos: THREE.Vector3, axis: 'x' | 'y' | 'z', base?: number) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 24), frameMat);
      m.position.copy(pos);
      if (axis === 'x') m.rotation.z = Math.PI / 2;
      if (axis === 'z') m.rotation.x = Math.PI / 2;
      m.castShadow = true;
      levelGroup.add(m);
      const q = new CANNON.Quaternion();
      if (axis === 'x') q.setFromEuler(0, 0, Math.PI / 2);
      if (axis === 'z') q.setFromEuler(Math.PI / 2, 0, 0);
      const b = addStatic(
        new CANNON.Cylinder(r, r, len, 16),
        new CANNON.Vec3(pos.x, pos.y, pos.z),
        'metal',
        q,
      );
      if (base) b.isBase = true;
      else b.isFrame = true; // base tubing sits under the mesh: thunk, not ping
    };
    const nt = netTexture();
    nt.repeat.set(W / 0.06, H / 0.06);
    const netMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      alphaMap: nt,
      transparent: true,
      side: THREE.DoubleSide,
      roughness: 1,
      depthWrite: false,
    });
    G.netBack = null;
    if (L.net === 'street') buildStreetNet();
    else if (L.net === 'nhl')
      buildPipeNet(); // NHL net saved for a later level
    else {
      tube(H, new THREE.Vector3(-W / 2, H / 2, 0), 'y');
      tube(H, new THREE.Vector3(W / 2, H / 2, 0), 'y');
      tube(W + 2 * r, new THREE.Vector3(0, H, 0), 'x');
      tube(W, new THREE.Vector3(0, r, -D), 'x', 1);
      tube(D, new THREE.Vector3(-W / 2, r, -D / 2), 'z', 1);
      tube(D, new THREE.Vector3(W / 2, r, -D / 2), 'z', 1);
      // back upright curve (simplified as angled bars from crossbar to back base)
      for (const sx of [-1, 1]) {
        const a = new THREE.Vector3((sx * W) / 2, H, 0),
          b = new THREE.Vector3((sx * W) / 2, r, -D);
        const len = a.distanceTo(b),
          mid = a.clone().add(b).multiplyScalar(0.5);
        const m = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.7, r * 0.7, len, 16), frameMat);
        m.position.copy(mid);
        m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), a.clone().sub(b).normalize());
        m.castShadow = true;
        levelGroup.add(m);
      }
      const panel = (w: number, h: number, pos: THREE.Vector3, rotY: number, rotX = 0) => {
        const tx = nt.clone();
        tx.repeat.set(w / 0.06, h / 0.06);
        tx.needsUpdate = true;
        const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), netMat.clone());
        m.material.alphaMap = tx;
        m.position.copy(pos);
        m.rotation.set(rotX, rotY, 0);
        m.castShadow = true;
        levelGroup.add(m);
      };
      const slant = Math.hypot(H, D),
        ang = Math.atan2(D, H);
      panel(W, slant, new THREE.Vector3(0, H / 2, -D / 2), 0, ang); // back slanted
      panel(D, H, new THREE.Vector3(-W / 2, H / 2, -D / 2), Math.PI / 2); // sides (approx)
      panel(D, H, new THREE.Vector3(W / 2, H / 2, -D / 2), Math.PI / 2);
      // physics net: thick boxes
      const t = 0.05;
      addStatic(
        new CANNON.Box(new CANNON.Vec3(W / 2, slant / 2, t)),
        new CANNON.Vec3(0, H / 2 + t * Math.sin(ang), -D / 2 - t * Math.cos(ang)),
        'net',
        new CANNON.Quaternion().setFromEuler(ang, 0, 0),
      ).isNet = true; // top at crossbar, foot at back bar
      for (const sx of [-1, 1])
        addStatic(
          new CANNON.Box(new CANNON.Vec3(t, H / 2, D / 2)),
          new CANNON.Vec3(sx * (W / 2 + t), H / 2, -D / 2),
          'net',
        ).isNet = true;
      addStatic(
        new CANNON.Box(new CANNON.Vec3(W / 2, t, D / 2)),
        new CANNON.Vec3(0, H + t + r, -D / 2),
        'net',
      ).isNet = true;
    }
  }
  // projectile
  const isBall = L.proj === 'ball';
  const pr = isBall ? 0.032 : 0.038,
    ph = 0.025;
  proj = <Projectile>new CANNON.Body({
    mass: isBall ? 0.035 : 0.17,
    material: M[L.proj],
    linearDamping: isBall ? 0.05 : 0.01,
    angularDamping: isBall ? 0.3 : 0.2,
  });
  // Puck: cannon's cylinder-vs-plane contact catches edges and flips it, so the puck collides with
  // iron/net as a sphere and its ice contact + attitude are handled in the puck postStep below.
  proj.addShape(new CANNON.Sphere(isBall ? pr : 0.03));
  if (!isBall) proj.collisionFilterMask = 1;
  groundBody.collisionFilterGroup = 2;
  proj.radius = pr;
  proj.restY = isBall ? pr : ph / 2;
  proj.kind = L.proj;
  world.addBody(proj);
  projMesh = isBall
    ? new THREE.Mesh(
        new THREE.SphereGeometry(pr, 32, 20),
        new THREE.MeshStandardMaterial({ color: 0xff7a00, roughness: 0.55 }),
      )
    : new THREE.Mesh(
        new THREE.CylinderGeometry(pr, pr, ph, 40),
        new THREE.MeshStandardMaterial({ color: 0x0b0b0b, roughness: 0.92 }), // vulcanised rubber: matte black
      );
  projMesh.castShadow = true;
  levelGroup.add(projMesh);
  ring = new THREE.Mesh(
    new THREE.RingGeometry(pr * 1.6, pr * 2.1, 48),
    new THREE.MeshBasicMaterial({
      // white vanished on the ice and the driveway's white mat: Winterhawks navy on the rink, bright
      // blue elsewhere
      color: L.id === 'rink' ? 0x205888 : 0x2f8cff,
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
      // pulled toward the camera in the depth test so it never z-fights the floor (mat, ice)
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    }),
  );
  ring.rotation.x = -Math.PI / 2;
  levelGroup.add(ring);
  gauge = new THREE.Mesh(
    new THREE.RingGeometry(pr * 1.6, pr * 2.1, 48, 1, 0, 0),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -6,
      polygonOffsetUnits: -6,
    }),
  );
  gauge.userData = { r0: pr * 1.6, r1: pr * 2.1, fill: -1 };
  gauge.rotation.x = -Math.PI / 2;
  gauge.renderOrder = 1;
  gauge.visible = false;
  levelGroup.add(gauge);
  // a touch wider than the gauge and under it, so its edges still show once the fill passes over
  sweetBand = new THREE.Mesh(
    new THREE.BufferGeometry(), // drawn for the shot being loaded (updateGauge, loop.ts)
    new THREE.MeshBasicMaterial({
      color: 0xffc400,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: -5,
    }),
  );
  sweetBand.userData = { r0: pr * 1.52, r1: pr * 2.24, kind: '' };
  sweetBand.rotation.x = -Math.PI / 2;
  sweetBand.visible = false;
  levelGroup.add(sweetBand);
  proj.addEventListener('collide', onCollide);
  G.dino = null;
  G.bottles = [];
  G.spareStick = null;
  G.tutor = null;
  G.garage = null;
  G.mat = null;
  buildStick();
  // the dino and the loose props are options (the room itself always stays); the ad shows them all
  const dinoOn = S.dinoOn.value,
    propsOn = S.propsOn.value;
  if (L.id === 'basement') {
    buildBasementCorner();
    if (dinoOn) buildDino();
    if (propsOn) buildClutter();
  } else if (L.id === 'driveway') {
    buildGarage(-L.goalD - 2.6); // the house always stays; the tire leans on its wall
    if (propsOn) buildDrivewayClutter();
    if (S.matOn.value) buildMat();
  }
  if (hasBarrier(L.id) && S.barrierOn.value) buildBarrier();
  if (hasTutor(L.id) && tutorUp()) buildTutor();
  if (L.id === 'locker') placeLockerBottles(); // on the benches, either game
  if (L.throw) {
    // the locker room: no stick (you throw, stick.ts hides it), no targets; a crumpled tape ball
    dressToss();
    // buildHand(S.hand.value !== 'L'); // the throwing hand: built but off for now
  } else {
    // a mini stick can shoot a tape ball instead of the foam ball
    if (hasBallChoice(L.id) && S.stickBall.value === 'tape') dressToss('tape');
    else noDrag();
    buildTargets();
  }
  buildSpeedClock();
  clearTires();
  if (S.run.value?.mode === 'tires') buildTires(S.run.value.step);

  // camera
  const cz = L.dist + (isBall ? 1.4 : 2.2),
    cy = isBall ? 0.9 : 1.45;
  spot.r = THREE.MathUtils.clamp(L.dist, spotMin(), spotMax());
  spot.a = 0;
  spot.bag = null;
  spot.bag0 = true;
  spot.cy = cy;
  spot.back = cz - L.dist;
  if (L.throw) {
    // sat at a stall: eyes at seated height, right behind the ball
    Object.assign(spot, lockerSeat({ x: 99, z: 99 }));
    spot.cy = 1.15;
  }
  placeSpot();
}
