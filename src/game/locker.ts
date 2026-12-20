// Locker room: a throwing scene. Painted cinder-block walls, wooden benches on steel frames with a row
// of open boxes along the top and hooks all the way round, rubber floor, a pillar for no good reason, the rink door at
// one end and the bathroom door propped open at the other. Tape balls go in the garbage can, the
// blue bin, or the bathroom. The player sits at a stall and moves to a random one when they press the move button.
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { ctx2d } from './textures';
import { L, addStatic, levelGroup, proj, projMesh, roomBody, setProjMesh, state } from './level';
import { M, STEP, world, type MaterialName } from './physics';
import { S, type TossId } from '../store';
import { BOTTLE_KINDS, placeBottle } from './bottles';
import { resolve } from './hud';
import { JERSEYS, KITS, hangJersey } from './jerseys';
import { SHOWCASE } from './shared';

/** The room's size against its first layout: ×√1.1 each way, 10% more floor. */
export const ROOM_SCALE = Math.sqrt(1.1);
const K = ROOM_SCALE;
/** Room outline (x, z), metres, clockwise from above: an L, the notch cut out of one corner. */
export const ROOM = {
  pts: (
    [
      [-4.2, -3.2],
      [4.2, -3.2],
      [4.2, 1.0],
      [2.4, 1.0],
      [2.4, 3.2],
      [-4.2, 3.2],
    ] as [number, number][]
  ).map(([x, z]) => [x * K, z * K] as [number, number]),
  h: 2.7,
  /** doorways in wall segments (index into pts → next): centre along the wall from its start, width */
  rinkDoor: { seg: 5, at: 3.2 * K, w: 1.0 },
  bathDoor: { seg: 1, at: 1.0, w: 1.0 },
  pillar: { x: -3.1 * K, z: -2.0 * K, s: 0.45 },
};
/** Where the bathroom is: beyond the east wall, from the room's back corner. */
export const BATH = { x0: 4.2 * K, x1: 4.2 * K + 2.4, z0: -3.2 * K, z1: -3.2 * K + 3.8 };
/** The garbage can and the recycling bin: in the middle of the room for tossing (HOME); for mini
 *  sticks (MINI_SPOT), moved off to the bathroom wall's other corner, out of the shooting lanes. */
export const CAN = { x: -0.3, z: 0.1, r: 0.32, h: 0.82 },
  BIN = { x: 0.42, z: 0.05, w: 0.42, d: 0.6, h: 0.62 };
const BINS_HOME = { can: { x: CAN.x, z: CAN.z }, bin: { x: BIN.x, z: BIN.z } },
  BINS_MINI = {
    can: { x: 4.2 * K - 0.42, z: 1.0 * K - 0.42 },
    bin: { x: 4.2 * K - 0.32, z: 1.0 * K - 1.2 },
  };
/** Mini sticks: the net sits in the room corner to the left of the bathroom door (seen from inside),
 *  square across the corner, its goal mouth d metres out along the corner's diagonal. Stalls within
 *  clear metres of the corner (or of the moved bins) are left out so the net and bins have room. */
export const MINI_NET = { corner: 1, d: 1.2, clear: 2.0, binClear: 1.0 };
/** Where the mini net's goal mouth sits in the room, and the room's turn about it: the transform that
 *  puts that mouth at the origin facing +z. */
export function miniFrame() {
  const [cx, cz] = ROOM.pts[MINI_NET.corner],
    // into the room along the corner's diagonal (the north-east corner: toward -x, +z)
    dx = -Math.SQRT1_2,
    dz = Math.SQRT1_2,
    mx = cx + dx * MINI_NET.d,
    mz = cz + dz * MINI_NET.d,
    ang = Math.atan2(-dx, dz), // turns (dx, dz) onto +z
    c = Math.cos(ang),
    s = Math.sin(ang);
  return { ang, x: -(mx * c + mz * s), z: -(-mx * s + mz * c), mx, mz };
}
/** Captures (SHOWCASE): the camera sits across the room looking at the corner beside the rink door
 *  (room corner index), and these jerseys (JERSEYS indices) hang on the stalls nearest it. */
export const LOCKER_SHOWCASE = { corner: 5, jerseys: [1, 8, 9, 10] };
/** Seat stalls: one every STALL metres along the benches. */
/** The tape ball, held: this far out in front of your eyes and this high, metres. */
/** A tape ball's mass, kg. */
export const TAPE_MASS = 0.012;
/** Each stall's pair of coat hooks: how far either side of its middle, and their height, m. */
export const WALL_HOOK = { t: 0.18, y: 1.55 };
/** Most the bins sit off the middle of your view from a seat, radians. */
export const SEAT_TURN = 0.42;
export const SEAT_REACH = 0.5,
  HOLD_Y = 0.72,
  STALL = 0.75,
  BENCH = { d: 0.45, h: 0.45 },
  /** The row of open boxes along the top: depth from the wall, height, and the height of its floor. */
  CUBBY = { d: 0.36, h: 0.42, y: 2.0 },
  /** The bench's steel frame: tube size, and the most spacing between its diagonal wall braces. */
  FRAME = { tube: 0.04, brace: 2 };

/** Whether the room was last built for mini sticks (turned by miniFrame). */
let builtMini = false;
type Seat = { x: number; z: number; nx: number; nz: number };
export let seats: Seat[] = [];

const wallTex = () => blockTexture('#c9d3dc', '#aeb9c3'),
  bathTex = () => tileTexture('#e9eef0', '#b9c4c8', 0.15);

/** Build the room. */
export function buildLocker(mini = false) {
  seats = [];
  builtMini = mini;
  const homes = mini ? BINS_MINI : BINS_HOME;
  Object.assign(CAN, homes.can);
  Object.assign(BIN, homes.bin);
  const net = mini ? miniFrame() : null,
    [ncx, ncz] = ROOM.pts[MINI_NET.corner],
    keepClear = (x: number, z: number) =>
      !!net &&
      (Math.hypot(x - ncx, z - ncz) < MINI_NET.clear ||
        Math.hypot(x - (CAN.x + BIN.x) / 2, z - (CAN.z + BIN.z) / 2) < MINI_NET.binClear + 0.5);
  const g = levelGroup,
    H = ROOM.h,
    P = ROOM.pts;
  // floor: rubber tiles, speckled
  const shape = new THREE.Shape(P.map(([x, z]) => new THREE.Vector2(x, -z)));
  const floorMat = new THREE.MeshStandardMaterial({ map: rubberTexture(), roughness: 0.95 });
  const floor = new THREE.Mesh(new THREE.ShapeGeometry(shape), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  g.add(floor);
  const ceil = new THREE.Mesh(
    new THREE.ShapeGeometry(shape),
    new THREE.MeshStandardMaterial({ color: 0xe8e8e2, roughness: 1, side: THREE.DoubleSide }),
  );
  ceil.rotation.x = -Math.PI / 2;
  ceil.position.y = H;
  g.add(ceil);
  addStatic(
    new CANNON.Box(new CANNON.Vec3(10, 0.2, 10)),
    new CANNON.Vec3(0, H + 0.2, 0),
    'plastic',
  );
  // fluorescent panels
  const glow = new THREE.MeshBasicMaterial({ color: 0xfdfdf4 });
  for (const [x, z] of [
    [-2.4 * K, -1.6 * K],
    [0, -1.6 * K],
    [2.4 * K, -1.6 * K],
    [-2.4 * K, 1.6 * K],
    [0, 1.6 * K],
  ]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.3), glow);
    p.rotation.x = Math.PI / 2;
    p.position.set(x, H - 0.005, z);
    g.add(p);
  }
  const roomLight = new THREE.PointLight(0xfff8ee, 6, 12, 1.4);
  roomLight.position.set(0, H - 0.3, 0);
  g.add(roomLight);

  const wallMat = new THREE.MeshStandardMaterial({ map: wallTex(), roughness: 0.9 });
  for (let i = 0; i < P.length; i++) {
    const [ax, az] = P[i],
      [bx, bz] = P[(i + 1) % P.length],
      len = Math.hypot(bx - ax, bz - az),
      ux = (bx - ax) / len,
      uz = (bz - az) / len,
      // inward normal (clockwise outline seen from above, x right z down: inward is to the right)
      nx = -uz,
      nz = ux;
    const door =
      i === ROOM.rinkDoor.seg ? ROOM.rinkDoor : i === ROOM.bathDoor.seg ? ROOM.bathDoor : null;
    // wall pieces either side of a doorway, and the header over it
    const pieces: [number, number, number, number][] = door
      ? [
          [0, door.at - door.w / 2, 0, H],
          [door.at + door.w / 2, len, 0, H],
          [door.at - door.w / 2, door.at + door.w / 2, 2.1, H],
        ]
      : [[0, len, 0, H]];
    for (const [s0, s1, y0, y1] of pieces) {
      const w = s1 - s0,
        h = y1 - y0,
        cx = ax + ux * (s0 + w / 2),
        cz = az + uz * (s0 + w / 2);
      const tex = wallMat.map!.clone();
      tex.needsUpdate = true;
      tex.repeat.set(w / 1.6, h / 1.6);
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }),
      );
      m.position.set(cx, y0 + h / 2, cz);
      m.rotation.y = Math.atan2(nx, nz);
      m.receiveShadow = true;
      g.add(m);
      const q = new CANNON.Quaternion().setFromEuler(0, Math.atan2(nx, nz), 0);
      addStatic(
        new CANNON.Box(new CANNON.Vec3(w / 2, h / 2, 0.1)),
        new CANNON.Vec3(cx - nx * 0.1, y0 + h / 2, cz - nz * 0.1),
        'plastic',
        q,
      );
    }
    if (i === ROOM.rinkDoor.seg) rinkDoor(ax + ux * door!.at, az + uz * door!.at, nx, nz);
    // benches with stalls, leaving the doorways and the pillar's corner clear
    // kept a cubby's depth clear of each end, so boxes on walls meeting at a corner never overlap
    const n = Math.floor((len - 2 * CUBBY.d) / STALL);
    const off = (len - n * STALL) / 2;
    // runs of side-by-side stalls (a doorway or the pillar breaks one): each gets one bench frame
    let run: [number, number] | null = null;
    const endRun = () => {
      if (run) benchRun(ax, az, ux, uz, nx, nz, run[0] - STALL / 2, run[1] + STALL / 2);
      run = null;
    };
    for (let k = 0; k < n; k++) {
      const s = off + STALL * (k + 0.5);
      const x = ax + ux * s + nx * (BENCH.d / 2),
        z = az + uz * s + nz * (BENCH.d / 2);
      if (
        (door && Math.abs(s - door.at) < door.w / 2 + STALL * 0.6) ||
        Math.hypot(x - ROOM.pillar.x, z - ROOM.pillar.z) < 0.7 ||
        keepClear(x, z)
      ) {
        endRun();
        continue;
      }
      run = run ? [run[0], s] : [s, s];
      stall(x, z, ux, uz, nx, nz);
      const seat = { x: x + nx * 0.25, z: z + nz * 0.25, nx, nz };
      // no seat whose view of the bins runs past the pillar (you'd stare at cinder block)
      if (segDist(ROOM.pillar.x, ROOM.pillar.z, seat.x, seat.z, CAN.x, CAN.z) > 0.75)
        seats.push(seat);
    }
    endRun();
  }
  // the pillar, near a corner
  {
    const { x, z, s } = ROOM.pillar;
    const tex = wallMat.map!.clone();
    tex.needsUpdate = true;
    tex.repeat.set(s / 1.6, H / 1.6);
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(s, H, s),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }),
    );
    m.position.set(x, H / 2, z);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
    addStatic(
      new CANNON.Box(new CANNON.Vec3(s / 2, H / 2, s / 2)),
      new CANNON.Vec3(x, H / 2, z),
      'plastic',
    );
  }
  // the jerseys, one per stall, spread evenly round the room from a random start
  const n = Math.min(JERSEYS.length, seats.length),
    start = (Math.random() * seats.length) | 0,
    slots = JERSEYS.slice(0, n).map(
      (_, i) => seats[(start + Math.round((i * seats.length) / n)) % seats.length],
    );
  if (SHOWCASE) {
    // swap the featured jerseys onto the spread's stalls nearest the showcase corner
    const [cx, cz] = ROOM.pts[LOCKER_SHOWCASE.corner],
      d = (s: Seat) => Math.hypot(s.x - cx, s.z - cz),
      byNear = slots.map((_, i) => i).sort((a, b) => d(slots[a]) - d(slots[b])),
      who = slots.map((_, i) => i);
    LOCKER_SHOWCASE.jerseys.forEach((j, k) => {
      const at = who.indexOf(j),
        to = byNear[k];
      [who[at], who[to]] = [who[to], who[at]];
    });
    slots.splice(0, n, ...who.map((_, i) => slots[who.indexOf(i)]));
  }
  for (let i = 0; i < n; i++) {
    const s = slots[i],
      { name, num, front, kit } = JERSEYS[i];
    // on the stall's right-hand coat hook: the wall behind the seat, along the wall to the hook
    const back = 0.25 + BENCH.d / 2,
      ux = s.nz,
      uz = -s.nx;
    hangJersey(
      name,
      num,
      s.x - s.nx * back + ux * WALL_HOOK.t,
      s.z - s.nz * back + uz * WALL_HOOK.t,
      s.nx,
      s.nz,
      WALL_HOOK.y,
      front,
      KITS[kit ?? 'home'],
    );
  }
  buildBathroom();
  buildCan();
  buildBin();
}

/** Distance from point (px, pz) to the segment a → b. */
function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax,
    dz = bz - az,
    t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
}
const wood = () => new THREE.MeshStandardMaterial({ color: 0xb98a55, roughness: 0.6 });
/** One stall: bench seat, a divider on its left, a hook pair and the shelf above. */
function stall(x: number, z: number, ux: number, uz: number, nx: number, nz: number) {
  const g = levelGroup,
    rot = Math.atan2(nx, nz),
    seatMat = wood();
  const add = (
    w: number,
    h: number,
    d: number,
    px: number,
    py: number,
    pz: number,
    mat: THREE.Material,
    solid = true,
  ) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(px, py, pz);
    m.rotation.y = rot;
    m.castShadow = m.receiveShadow = true;
    g.add(m);
    if (solid)
      addStatic(
        new CANNON.Box(new CANNON.Vec3(w / 2, h / 2, d / 2)),
        new CANNON.Vec3(px, py, pz),
        'plastic',
        new CANNON.Quaternion().setFromEuler(0, rot, 0),
      );
  };
  // seat (local: x along the wall, z out from it)
  add(STALL, 0.05, BENCH.d, x, BENCH.h, z, seatMat);
  // the stall's open box in the row along the top: floor, roof and its left side (the next box's
  // left side is this one's right; benchRun closes off the end of the row)
  const cx = x - nx * (BENCH.d / 2) + nx * (CUBBY.d / 2),
    cz = z - nz * (BENCH.d / 2) + nz * (CUBBY.d / 2);
  add(STALL, 0.03, CUBBY.d, cx, CUBBY.y, cz, seatMat);
  add(STALL, 0.03, CUBBY.d, cx, CUBBY.y + CUBBY.h, cz, seatMat);
  add(
    0.03,
    CUBBY.h,
    CUBBY.d,
    cx - ux * (STALL / 2),
    CUBBY.y + CUBBY.h / 2,
    cz - uz * (STALL / 2),
    seatMat,
  );
  // hooks
  const hookMat = new THREE.MeshStandardMaterial({
    color: 0x9aa0a6,
    metalness: 0.8,
    roughness: 0.3,
  });
  for (const t of [-WALL_HOOK.t, WALL_HOOK.t]) {
    const h = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.08, 8), hookMat);
    h.rotation.x = Math.PI / 2.6;
    h.position.set(
      x + ux * t - nx * (BENCH.d / 2 - 0.04),
      WALL_HOOK.y,
      z + uz * t - nz * (BENCH.d / 2 - 0.04),
    );
    h.rotation.y = rot;
    g.add(h);
  }
}

/** Under a run of benches from s0 to s1 along a wall: a rectangular steel frame (front and back rails,
 *  end pieces) bolted to the wall by diagonal braces at most FRAME.brace apart, and the side that
 *  closes off the run's last cubby. */
function benchRun(
  ax: number,
  az: number,
  ux: number,
  uz: number,
  nx: number,
  nz: number,
  s0: number,
  s1: number,
) {
  const g = levelGroup,
    rot = Math.atan2(nx, nz),
    steel = new THREE.MeshStandardMaterial({ color: 0x6d747a, metalness: 0.6, roughness: 0.35 }),
    t = FRAME.tube,
    y = BENCH.h - 0.025 - t / 2,
    len = s1 - s0,
    at = (s: number, out: number) => [ax + ux * s + nx * out, az + uz * s + nz * out] as const;
  const box = (w: number, h: number, d: number, s: number, out: number, py: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), steel);
    const [px, pz] = at(s, out);
    m.position.set(px, py, pz);
    m.rotation.y = rot;
    m.castShadow = true;
    g.add(m);
  };
  const mid = (s0 + s1) / 2;
  box(len, t, t, mid, t / 2 + 0.01, y); // back rail, along the wall
  box(len, t, t, mid, BENCH.d - t / 2 - 0.02, y); // front rail
  for (const s of [s0 + t / 2, s1 - t / 2]) box(t, t, BENCH.d - 0.03, s, BENCH.d / 2, y); // ends
  // braces: from low on the wall up and out to the front rail, evenly spaced, none more than
  // FRAME.brace apart
  const nB = Math.max(2, Math.ceil((len - 0.3) / FRAME.brace) + 1);
  for (let i = 0; i < nB; i++) {
    const s = s0 + 0.15 + ((len - 0.3) * i) / (nB - 1),
      [wx, wz] = at(s, 0.01),
      [fx, fz] = at(s, BENCH.d - 0.04),
      a = new THREE.Vector3(wx, y - 0.32, wz),
      b = new THREE.Vector3(fx, y, fz),
      dir = b.clone().sub(a),
      m = new THREE.Mesh(new THREE.BoxGeometry(t * 0.8, dir.length(), t * 0.8), steel);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    m.castShadow = true;
    g.add(m);
    // a wall plate where it's bolted on
    const [px, pz] = at(s, 0.005);
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 0.01), steel);
    plate.position.set(px, y - 0.32, pz);
    plate.rotation.y = rot;
    g.add(plate);
  }
  // the cubby row's closing side
  const [cx, cz] = at(s1, CUBBY.d / 2);
  const side = new THREE.Mesh(new THREE.BoxGeometry(0.03, CUBBY.h, CUBBY.d), wood());
  side.position.set(cx, CUBBY.y + CUBBY.h / 2, cz);
  side.rotation.y = rot;
  side.castShadow = true;
  g.add(side);
}

/** The rink door, closed: navy with a small window. */
function rinkDoor(x: number, z: number, nx: number, nz: number) {
  const g = levelGroup,
    rot = Math.atan2(nx, nz);
  const d = new THREE.Mesh(
    new THREE.BoxGeometry(0.96, 2.08, 0.05),
    new THREE.MeshStandardMaterial({ color: 0x1b2d55, metalness: 0.3, roughness: 0.5 }),
  );
  d.position.set(x - nx * 0.03, 1.04, z - nz * 0.03);
  d.rotation.y = rot;
  g.add(d);
  const win = new THREE.Mesh(
    new THREE.PlaneGeometry(0.3, 0.4),
    new THREE.MeshBasicMaterial({ color: 0xcfe8ff }),
  );
  win.position.set(x - nx * 0.004, 1.5, z - nz * 0.004); // just proud of the door's room face
  win.rotation.y = rot;
  g.add(win);
  addStatic(
    new CANNON.Box(new CANNON.Vec3(0.5, 1.05, 0.05)),
    new CANNON.Vec3(x - nx * 0.05, 1.05, z - nz * 0.05),
    'plastic',
    new CANNON.Quaternion().setFromEuler(0, rot, 0),
  );
}

/** Through the propped door: tile floor and walls, and a shower stall at the back. */
function buildBathroom() {
  const g = levelGroup,
    { x0, x1, z0, z1 } = BATH,
    H = ROOM.h,
    w = x1 - x0,
    d = z1 - z0;
  const tile = bathTex();
  const floorTex = tile.clone();
  floorTex.needsUpdate = true;
  floorTex.repeat.set(w / 0.9, d / 0.9);
  const fl = new THREE.Mesh(
    new THREE.PlaneGeometry(w, d),
    new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.35 }),
  );
  fl.rotation.x = -Math.PI / 2;
  fl.position.set((x0 + x1) / 2, 0.001, (z0 + z1) / 2);
  fl.receiveShadow = true;
  g.add(fl);
  const wall = (len: number, cx: number, cz: number, rotY: number) => {
    const t = tile.clone();
    t.needsUpdate = true;
    t.repeat.set(len / 0.9, H / 0.9);
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(len, H),
      new THREE.MeshStandardMaterial({ map: t, roughness: 0.3 }),
    );
    m.position.set(cx, H / 2, cz);
    m.rotation.y = rotY;
    g.add(m);
    addStatic(
      new CANNON.Box(new CANNON.Vec3(len / 2, H / 2, 0.1)),
      new CANNON.Vec3(cx - Math.sin(rotY) * 0.1, H / 2, cz - Math.cos(rotY) * 0.1),
      'plastic',
      new CANNON.Quaternion().setFromEuler(0, rotY, 0),
    );
  };
  wall(d, x1, (z0 + z1) / 2, -Math.PI / 2); // far wall
  wall(w, (x0 + x1) / 2, z0, 0); // side walls
  wall(w, (x0 + x1) / 2, z1, Math.PI);
  const ceil = new THREE.Mesh(
    new THREE.PlaneGeometry(w, d),
    new THREE.MeshStandardMaterial({ color: 0xe8e8e2 }),
  );
  ceil.rotation.x = Math.PI / 2;
  ceil.position.set((x0 + x1) / 2, H, (z0 + z1) / 2);
  g.add(ceil);
  const lt = new THREE.PointLight(0xf4fbff, 3, 5, 1.5);
  lt.position.set((x0 + x1) / 2, H - 0.3, (z0 + z1) / 2);
  g.add(lt);
  // the shower: a tiled alcove in the far corner with a curb, a head and a curtain pulled aside
  const sx = x1 - 0.55,
    sz = z0 + 0.6;
  const wallMat = new THREE.MeshStandardMaterial({ map: tile, roughness: 0.3 });
  const part = new THREE.Mesh(new THREE.BoxGeometry(1.1, H - 0.4, 0.08), wallMat);
  part.position.set(sx, (H - 0.4) / 2, z0 + 1.2);
  g.add(part);
  const curb = new THREE.Mesh(
    new THREE.BoxGeometry(0.06, 0.1, 1.2),
    new THREE.MeshStandardMaterial({ color: 0xdfe6e8, roughness: 0.4 }),
  );
  curb.position.set(x1 - 1.1, 0.05, z0 + 0.6);
  g.add(curb);
  const chrome = new THREE.MeshStandardMaterial({
    color: 0xdddddd,
    metalness: 0.9,
    roughness: 0.2,
  });
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.25, 8), chrome);
  arm.rotation.z = Math.PI / 2;
  arm.position.set(x1 - 0.12, 1.95, sz);
  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.03, 0.05, 16), chrome);
  head.position.set(x1 - 0.25, 1.92, sz);
  g.add(arm, head);
  const curtain = new THREE.Mesh(
    new THREE.BoxGeometry(0.06, 1.7, 0.35),
    new THREE.MeshStandardMaterial({ color: 0x3d7fb8, roughness: 0.9 }),
  );
  curtain.position.set(x1 - 1.12, 1.1, z0 + 1.0);
  g.add(curtain);
  // the door, propped open into the bathroom against a rubber wedge
  const door = new THREE.Mesh(
    new THREE.BoxGeometry(0.96, 2.08, 0.04),
    new THREE.MeshStandardMaterial({ color: 0x8a6b4a, roughness: 0.6 }),
  );
  const hz = BATH.z0 + ROOM.bathDoor.at - ROOM.bathDoor.w / 2; // hinge side
  door.position.set(x0 + 0.48 * Math.sin(1.3), 1.04, hz + 0.48 * Math.cos(1.3));
  door.rotation.y = 1.3 + Math.PI / 2;
  door.castShadow = true;
  g.add(door);
}

/** Big round garbage can with a green-black bag folded over the rim. Hollow: balls drop in. */
function buildCan() {
  const g = levelGroup,
    { x, z, r, h } = CAN;
  const shell = new THREE.Mesh(
    new THREE.CylinderGeometry(r, r * 0.88, h, 32, 1, true),
    new THREE.MeshStandardMaterial({ color: 0x3a3f44, roughness: 0.7, side: THREE.DoubleSide }),
  );
  shell.position.set(x, h / 2, z);
  shell.castShadow = shell.receiveShadow = true;
  const bag = new THREE.Mesh(
    new THREE.CylinderGeometry(r * 1.03, r * 1.02, 0.14, 32, 1, true),
    new THREE.MeshStandardMaterial({
      color: 0x163a24,
      roughness: 0.35,
      metalness: 0.1,
      side: THREE.DoubleSide,
    }),
  );
  bag.position.set(x, h - 0.05, z);
  const inside = new THREE.Mesh(
    new THREE.CircleGeometry(r * 0.86, 32),
    new THREE.MeshStandardMaterial({ color: 0x0e1f15, roughness: 0.4 }),
  );
  inside.rotation.x = -Math.PI / 2;
  inside.position.set(x, 0.06, z);
  g.add(shell, bag, inside);
  // collider: a ring of boxes (open in the middle) and a floor
  const body = new CANNON.Body({ mass: 0 }),
    N = 16,
    seg = (r * Math.PI) / N + 0.01;
  for (let k = 0; k < N; k++) {
    const a = (k / N) * Math.PI * 2,
      q = new CANNON.Quaternion().setFromEuler(0, -a, 0);
    body.addShape(
      new CANNON.Box(new CANNON.Vec3(0.015, h / 2, seg)),
      new CANNON.Vec3(Math.cos(a) * r, h / 2, Math.sin(a) * r),
      q,
    );
  }
  body.position.set(x, 0, z);
  roomBody(body);
}

/** Rectangular blue recycling bin, open at the top. */
function buildBin() {
  const g = levelGroup,
    { x, z, w, d, h } = BIN,
    t = 0.02;
  const blue = new THREE.MeshStandardMaterial({
    color: 0x1f5fbf,
    roughness: 0.55,
    side: THREE.DoubleSide,
  });
  const body = new CANNON.Body({ mass: 0 });
  const panel = (pw: number, ph: number, pd: number, px: number, py: number, pz: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(pw, ph, pd), blue);
    m.position.set(x + px, py, z + pz);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
    body.addShape(
      new CANNON.Box(new CANNON.Vec3(pw / 2, ph / 2, pd / 2)),
      new CANNON.Vec3(px, py, pz),
    );
  };
  panel(w, h, t, 0, h / 2, -d / 2);
  panel(w, h, t, 0, h / 2, d / 2);
  panel(t, h, d, -w / 2, h / 2, 0);
  panel(t, h, d, w / 2, h / 2, 0);
  panel(w, t, d, 0, 0.04, 0);
  body.position.set(x, 0, z); // the panels' offsets are from the bin's centre
  roomBody(body);
}

/** Has the tape ball ended up in the can, the bin or the bathroom? Called every physics step. */
/** This throw has been above the can's / bin's opening (only a ball dropping in through the top scores). */
export const overTop = { shot: 0, can: false, bin: false };
export function lockerScore() {
  if (L.id !== 'locker' || state.phase !== 'flying' || state.scored || !proj) return;
  const rb = proj.radius;
  // the ball in the room's own frame (mini sticks turns the whole room about the net)
  let p: { x: number; y: number; z: number } = proj.position;
  if (builtMini) {
    const f = miniFrame(),
      c = Math.cos(f.ang),
      s = Math.sin(f.ang),
      x = p.x - f.x,
      z = p.z - f.z;
    p = { x: x * c - z * s, y: p.y, z: x * s + z * c };
    // mini sticks: the net scores the usual way; the bathroom still counts
    if (p.x > BATH.x0 + 0.15) {
      state.scored = state.crossed = true;
      state.scoreX = p.x;
      state.scoreY = p.y;
      state.scoredIn = 'bath';
      resolve();
    }
    return;
  }
  if (state.shotAt !== overTop.shot)
    Object.assign(overTop, { shot: state.shotAt, can: false, bin: false });
  const inCan = Math.hypot(p.x - CAN.x, p.z - CAN.z) < CAN.r * 0.88 - rb,
    inBin = Math.abs(p.x - BIN.x) < BIN.w / 2 - rb && Math.abs(p.z - BIN.z) < BIN.d / 2 - rb;
  // a bin only counts a ball that came in over its rim: seen above the opening first, then down in it
  if (inCan && p.y > CAN.h) overTop.can = true;
  if (inBin && p.y > BIN.h) overTop.bin = true;
  let where: 'can' | 'bin' | 'bath' | null = null;
  if (inCan && overTop.can && p.y < CAN.h - rb) where = 'can';
  else if (inBin && overTop.bin && p.y < BIN.h - rb) where = 'bin';
  else if (p.x > BATH.x0 + 0.15) where = 'bath';
  if (!where) return;
  state.scored = state.crossed = true;
  state.scoreX = p.x;
  state.scoreY = p.y;
  state.scoredIn = where;
  resolve();
}

/** A random stall that isn't the current one: ball on the floor in front, camera where you sit. */
export function lockerSeat(cur: { x: number; z: number }) {
  if (SHOWCASE) {
    // the seat farthest from the showcase corner, looking straight at it
    const [cx, cz] = ROOM.pts[LOCKER_SHOWCASE.corner],
      d = (s: Seat) => Math.hypot(s.x - cx, s.z - cz),
      s = seats.reduce((a, b) => (d(b) > d(a) ? b : a));
    return { ex: s.x, ez: s.z, h: Math.atan2(cx - s.x, cz - s.z), back: SEAT_REACH };
  }
  const opts = seats.filter((s) => Math.hypot(s.x - cur.x, s.z - cur.z) > 1.5);
  const s = opts[(Math.random() * opts.length) | 0] ?? seats[0];
  // you face out from the wall behind you, turned partway toward the bins so they're tossable but
  // seldom dead ahead: somewhere up to SEAT_TURN off to the side of centre
  const hn = Math.atan2(s.nx, s.nz),
    toBins = Math.atan2(CAN.x - s.x, CAN.z - s.z),
    diff = Math.atan2(Math.sin(toBins - hn), Math.cos(toBins - hn)),
    off =
      Math.abs(diff) < 0.1
        ? (Math.random() - 0.5) * 2 * SEAT_TURN
        : THREE.MathUtils.clamp(diff * (0.25 + 0.55 * Math.random()), -SEAT_TURN, SEAT_TURN);
  return { ex: s.x, ez: s.z, h: toBins - off, back: SEAT_REACH };
}

/** One of each water bottle, stood on the floor in front of random stalls (a seat's width from the
 *  bench, nudged sideways), clear of the bins and of each other. */
/** One of each bottle stood on a bench, on stalls well apart round the room. Built in the room's
 *  frame; for mini sticks moved by the same turn as the room (miniFrame). */
export function placeLockerBottles() {
  const f = builtMini ? miniFrame() : null,
    c = f ? Math.cos(f.ang) : 1,
    s = f ? Math.sin(f.ang) : 0;
  const used: { x: number; z: number }[] = [];
  for (const kind of BOTTLE_KINDS) {
    for (let tries = 0; tries < 40; tries++) {
      const st = seats[(Math.random() * seats.length) | 0],
        along = (Math.random() - 0.5) * 0.45,
        // the seat's middle: back from where you'd sit, a little either side
        x = st.x - st.nx * 0.25 - st.nz * along,
        z = st.z - st.nz * 0.25 + st.nx * along;
      if (used.some((u) => Math.hypot(u.x - x, u.z - z) < 1.5)) continue;
      used.push({ x, z });
      if (f) placeBottle(kind, x * c + z * s + f.x, -x * s + z * c + f.z, BENCH.h + 0.025);
      else placeBottle(kind, x, z, BENCH.h + 0.025); // on the seat slab
      break;
    }
  }
}
/** What you can toss, each the same size, weight and model as in the other scenes: radius (m), mass
 *  (kg), physics material, air drag (per second, what slows it in flight), spin damping (a puck
 *  stops rolling) and its mesh. A future throwable (the dino) adds an entry here; one that isn't
 *  round would also need its own collision shape in place of the sphere set in dressToss. */
export const TOSS: Record<
  TossId,
  {
    r: number;
    mass: number;
    mat: MaterialName;
    drag: number;
    spinDamp: number;
    mesh: () => THREE.Mesh;
  }
> = {
  tape: {
    r: 0.032,
    mass: TAPE_MASS,
    mat: 'tape',
    drag: 0.35,
    spinDamp: 0.3,
    mesh: () => tapeMesh(0.032),
  },
  // the rink and driveway puck: 3" across, 1" thick, 6 oz of matte black rubber
  puck: {
    r: 0.038,
    mass: 0.17,
    mat: 'puck',
    drag: 0.03,
    spinDamp: 0.95,
    mesh: () =>
      new THREE.Mesh(
        new THREE.CylinderGeometry(0.038, 0.038, 0.025, 40),
        new THREE.MeshStandardMaterial({ color: 0x0b0b0b, roughness: 0.92 }),
      ),
  },
  // the basement's orange mini-stick ball
  ball: {
    r: 0.032,
    mass: 0.035,
    mat: 'ball',
    drag: 0.08,
    spinDamp: 0.3,
    mesh: () =>
      new THREE.Mesh(
        new THREE.SphereGeometry(0.032, 32, 20),
        new THREE.MeshStandardMaterial({ color: 0xff7a00, roughness: 0.55 }),
      ),
  },
};
/** The toss chosen in the scene options (a stale saved value falls back to the tape ball). */
export const tossId = (): TossId => (S.toss.value in TOSS ? S.toss.value : 'tape');
/** Air drag on the ball as dressed (per second); applied in flight by the step below. */
let drag = 0;
/** The level's own ball, undressed: no extra drag. */
export const noDrag = () => void (drag = 0);
/** Turn the level's ball into a TOSS entry (default: the chosen toss): its size, weight, material,
 *  drag and model. The mini stick's tape ball uses it too. */
export function dressToss(id: TossId = tossId()) {
  const t = TOSS[id];
  drag = t.drag;
  proj.material = M[t.mat];
  proj.mass = t.mass;
  proj.angularDamping = t.spinDamp;
  proj.radius = t.r;
  proj.restY = t.r;
  const sh = proj.shapes[0] as CANNON.Sphere;
  sh.radius = t.r;
  sh.updateBoundingSphereRadius();
  proj.updateBoundingRadius();
  proj.updateMassProperties();
  const m = t.mesh();
  m.castShadow = true;
  levelGroup.remove(projMesh);
  levelGroup.add(m);
  setProjMesh(m as typeof projMesh);
}
/** A crumpled tape ball: lumpy, off-white and a little see-through. */
function tapeMesh(r: number) {
  const geo = new THREE.IcosahedronGeometry(r, 2),
    pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(pos, i),
      k = 0.82 + Math.random() * 0.3;
    v.multiplyScalar(k);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({
      color: 0xf2efe4,
      roughness: 0.45,
      transparent: true,
      opacity: 0.88,
      flatShading: true,
    }),
  );
}
world.addEventListener('postStep', () => {
  // held: it floats where your hand is until it's thrown
  if (L.throw && proj && state.phase === 'ready') {
    proj.velocity.setZero();
    proj.angularVelocity.setZero();
    proj.position.y = HOLD_Y;
  }
  if ((L.throw || drag) && proj && state.phase === 'flying')
    proj.velocity.scale(1 - drag * STEP, proj.velocity);
  lockerScore();
});

// ---------- The throwing hand ----------
// A simple hand built from capsules, seen from behind as in a real toss: the back of the hand toward
// you, the ball pinched between the thumb underneath and the fingers curled over its top. It
// squeezes as the gauge charges, then on the throw flicks forward and up, fingers straightening out
// toward the target; it's back holding the next ball after.
/** Release time (s), travel forward/up (m), hand pitch held/let go (rad, - tips the fingers
 *  forward), and finger curl per joint held, fully charged and let go. */
export const HAND = {
  release: 0.2,
  reach: 0.24,
  lift: 0.06,
  pitch: [-0.35, -0.9],
  /** held, the hand leans so the fingers reach over the ball from below and to the side */
  roll: 0.55,
  curl: 0.85,
  squeeze: 0.14,
  open: 0.06,
};
type Hand = { g: THREE.Group; pose: THREE.Group; fingers: THREE.Group[][]; thumb: THREE.Group[] };
export let hand: Hand | null = null;
/** A jointed digit pointing along -z: each joint a group, curled toward +y about its x axis. */
function digit(mat: THREE.Material, lens: number[], r: number) {
  const joints: THREE.Group[] = [];
  let parent: THREE.Group | null = null;
  for (const len of lens) {
    const j = new THREE.Group();
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 4, 10), mat);
    m.rotation.x = Math.PI / 2;
    m.position.z = -len / 2;
    m.castShadow = true;
    j.add(m);
    if (parent) {
      j.position.z = -(parent.userData.len as number);
      parent.add(j);
    }
    j.userData.len = len;
    joints.push(j);
    parent = j;
    r *= 0.92;
  }
  return joints;
}
export function buildHand(right: boolean) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xe2b496, roughness: 0.7 }),
    g = new THREE.Group(),
    pose = new THREE.Group(),
    // the hand built palm up, fingers along -z, thumb at +x (a right hand) ...
    h = new THREE.Group();
  // ... then turned so the palm faces forward, fingers point up and the thumb is on the left
  h.rotation.set(-Math.PI / 2, Math.PI, 0);
  const palm = new THREE.Mesh(new THREE.CapsuleGeometry(0.03, 0.035, 4, 12), mat);
  palm.rotation.z = Math.PI / 2;
  palm.scale.set(0.55, 1.35, 1.5);
  palm.position.z = 0.012;
  palm.castShadow = true;
  h.add(palm);
  const fingers: THREE.Group[][] = [];
  [-0.03, -0.01, 0.01, 0.03].forEach((x, i) => {
    const k = i === 0 ? 0.85 : i === 2 ? 1.05 : 1,
      f = digit(mat, [0.04 * k, 0.026 * k, 0.022 * k], 0.0085);
    f[0].position.set(x, 0.004, -0.03);
    h.add(f[0]);
    fingers.push(f);
  });
  const thumb = digit(mat, [0.035, 0.028], 0.0105);
  thumb[0].rotation.order = 'YXZ';
  thumb[0].position.set(0.04, 0.004, 0.01);
  thumb[0].rotation.y = -1.0; // out from the side of the palm
  h.add(thumb[0]);
  pose.add(h);
  // wrist and forearm: down and back toward you, into a navy fleece sleeve
  const wrist = new THREE.Vector3(0.01, -0.06, 0.01),
    elbow = new THREE.Vector3(0.14, -0.42, 0.36);
  const limb = (a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material) => {
    const len = a.distanceTo(b),
      mesh = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 4, 12), m);
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    pose.add(mesh);
  };
  limb(wrist, elbow, 0.028, mat);
  const cuff = wrist.clone().lerp(elbow, 0.35);
  limb(
    cuff,
    elbow.clone().add(elbow.clone().sub(cuff).multiplyScalar(0.3)),
    0.042,
    new THREE.MeshStandardMaterial({ color: 0x141c33, roughness: 0.95 }),
  );
  g.add(pose);
  g.scale.x = right ? 1 : -1; // a lefty's left hand
  levelGroup.add(g);
  hand = { g, pose, fingers, thumb };
}
/** Pose the hand each frame: holding (squeezing with the charge) or letting go after a throw. */
export function updateHand(holdX: number, holdZ: number, yaw: number, charging: number) {
  if (!hand) return;
  const k =
    state.phase === 'ready'
      ? 0
      : THREE.MathUtils.smootherstep(
          (performance.now() - state.shotAt) / 1000 / HAND.release,
          0,
          1,
        );
  const { g, pose } = hand,
    br = proj.radius;
  g.rotation.set(0, yaw, 0);
  g.position.set(holdX, HOLD_Y, holdZ);
  // the hand below and to the side of the ball, its fingertips over the top; forward and up as it lets go
  pose.position.set(0.045, -0.05 + HAND.lift * k, br + 0.006 - HAND.reach * k);
  pose.rotation.set(
    THREE.MathUtils.lerp(HAND.pitch[0], HAND.pitch[1], k),
    0,
    THREE.MathUtils.lerp(HAND.roll, 0.15, k),
  );
  const curl = THREE.MathUtils.lerp(HAND.curl + HAND.squeeze * charging, HAND.open, k);
  for (const f of hand.fingers) for (const j of f) j.rotation.x = curl;
  hand.thumb[0].rotation.x = THREE.MathUtils.lerp(0.5, 0.1, k);
  hand.thumb[1].rotation.x = THREE.MathUtils.lerp(0.7, 0.1, k);
}

// ---------- Textures ----------
let blockTex: THREE.CanvasTexture | null = null;
/** Painted cinder block: 40 × 20 cm blocks in running bond, 1.6 m per texture. */
export function blockTexture(paint: string, mortar: string) {
  if (blockTex) return blockTex;
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = ctx2d(c);
  g.fillStyle = paint;
  g.fillRect(0, 0, 512, 512);
  const bw = 128,
    bh = 64;
  g.strokeStyle = mortar;
  g.lineWidth = 5;
  for (let row = 0; row < 8; row++) {
    const y = row * bh;
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(512, y);
    g.stroke();
    for (let col = 0; col < 5; col++) {
      const xx = col * bw + (row % 2 ? bw / 2 : 0);
      g.beginPath();
      g.moveTo(xx, y);
      g.lineTo(xx, y + bh);
      g.stroke();
    }
  }
  for (let i = 0; i < 2500; i++) {
    g.fillStyle = `rgba(0,0,0,${Math.random() * 0.05})`;
    g.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
  }
  blockTex = new THREE.CanvasTexture(c);
  blockTex.colorSpace = THREE.SRGBColorSpace;
  blockTex.wrapS = blockTex.wrapT = THREE.RepeatWrapping;
  return blockTex;
}
let tileTex: THREE.CanvasTexture | null = null;
/** Square tile with grout, 15 cm tiles, 0.9 m per texture. */
export function tileTexture(face: string, grout: string, _size: number) {
  if (tileTex) return tileTex;
  const c = document.createElement('canvas');
  c.width = c.height = 384;
  const g = ctx2d(c);
  g.fillStyle = face;
  g.fillRect(0, 0, 384, 384);
  g.strokeStyle = grout;
  g.lineWidth = 3;
  for (let i = 0; i <= 6; i++) {
    g.beginPath();
    g.moveTo(i * 64, 0);
    g.lineTo(i * 64, 384);
    g.moveTo(0, i * 64);
    g.lineTo(384, i * 64);
    g.stroke();
  }
  tileTex = new THREE.CanvasTexture(c);
  tileTex.colorSpace = THREE.SRGBColorSpace;
  tileTex.wrapS = tileTex.wrapT = THREE.RepeatWrapping;
  return tileTex;
}
let rubberTex: THREE.CanvasTexture | null = null;
/** Black rubber floor tiles flecked with colour, 1 m per tile. */
export function rubberTexture() {
  if (rubberTex) return rubberTex;
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = ctx2d(c);
  g.fillStyle = '#202224';
  g.fillRect(0, 0, 512, 512);
  const flecks = ['#4a4f55', '#2f5a8a', '#7a7f85', '#5a3c2c'];
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = flecks[(Math.random() * flecks.length) | 0];
    g.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
  }
  g.strokeStyle = '#151617';
  g.lineWidth = 3;
  g.strokeRect(0, 0, 512, 512);
  rubberTex = new THREE.CanvasTexture(c);
  rubberTex.colorSpace = THREE.SRGBColorSpace;
  rubberTex.wrapS = rubberTex.wrapT = THREE.RepeatWrapping;
  rubberTex.repeat.set(1, 1);
  return rubberTex;
}
