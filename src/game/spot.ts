// Shooting spot around the goal mouth.
import * as THREE from 'three';
import { BUZZ, FREEZE, KICK, buzz, freeze, kick } from './punch';
import { clearMark, markShot, showGhost } from './mark';
import { garageBanged } from './eggs';
import { touchMark } from './progress';
import { S, type Distance } from '../store';
import type { Level } from './levels';
import { G, type CollideEvent } from './shared';
import { drumThump, dullPing, neighbourhood, noise, ping, sfx } from './audio';
import {
  BASEMENT_FRONT,
  BASEMENT_NOOK,
  BASEMENT_OPEN,
  BASEMENT_RIGHT,
  BASEMENT_SIDE,
  camHome,
  camTarget,
  dinoTurn,
  resetDino,
} from './basement';
import { floorAt, placeMat } from './driveway';
import { BIN, CAN, HOLD_Y, lockerSeat } from './locker';
import { resetBottles } from './bottles';
import { flash } from './hud';
import { L, groundBody, proj, raw, state } from './level';
import { wake } from './loop';
import { RINK_KEEP } from './physics';
import { camera } from './renderer';
import { RINK, resetClock } from './rink';
import { netState, resetSweep, puck, tutorKill } from './shot';
import { stickRest } from './stick';
import { restockTargets } from './targets';

// ---------- Shooting spot: on an arc around the bottom-middle of the goal mouth (origin) ----------
// a = angle off straight-on (+ = shooter's right of centre), r = distance; moves every shotsPerSpot shots (levels.ts)
// distance range per scene, m: no point-blank slappers (they could outrun the net's catch), and
// room to back right out where the scene allows it
export const SPOT_RANGE: Record<Level['id'], Partial<Record<Distance, [number, number]>>> = {
    basement: { close: [2.2, 3], mid: [2.2, 4.5], far: [3.7, 4.5] },
    driveway: { close: [3.8, 5.5], mid: [4, 10], far: [10, 15] },
    // long: from around the far blue line, right down the ice
    rink: { close: [4.2, 6.5], mid: [4.5, 12], far: [12, 19], long: [27, 38] },
    locker: { close: [2.2, 2.9], mid: [2.2, 4.2], far: [3.4, 4.2] }, // mini sticks; tossing, you sit at a stall instead (lockerSeat)
  },
  /** The player's distance, or the furthest this scene has. */
  spotRange = () => SPOT_RANGE[L.id][S.distance.value] ?? SPOT_RANGE[L.id].far!,
  spotMin = () => spotRange()[0],
  SPOT_ANG = Math.PI / 6,
  SPOT_STEP = Math.PI / 18,
  spotMax = () => spotRange()[1],
  spot: Spot = { a: 0, r: 5, x: 0, z: 5, cy: 1.45, back: 2.2 };
/** Where the puck sits: angle a and distance r round the goal mouth; bag deals out angles. */
export interface Spot {
  a: number;
  r: number;
  x: number;
  z: number;
  cy: number;
  back: number;
  bag?: number[] | null;
  bag0?: boolean;
  /** locker room: your eyes' x/z and the heading you face (0 = +z), set by lockerSeat */
  ex?: number;
  ez?: number;
  h?: number;
}
export const _sp2 = new THREE.Vector3(),
  _sR = new THREE.Vector3();
export function spotPt(v: THREE.Vector3, x: number, y: number, z: number) {
  const c = Math.cos(spot.a),
    s = Math.sin(spot.a);
  return v.set(x * c + z * s, y, -x * s + z * c);
} // shooter frame -> world
export function spotRight() {
  return _sR.set(Math.cos(spot.a), 0, -Math.sin(spot.a));
}
export function placeSpot() {
  if (L.throw && spot.h !== undefined) {
    // the locker room: sat at a stall facing heading h, the ball held out in front of you
    spot.h = keepBinInView(spot.ex!, spot.ez!, spot.h);
    spot.x = spot.ex! + Math.sin(spot.h) * spot.back;
    spot.z = spot.ez! + Math.cos(spot.h) * spot.back;
    spot.a = Math.atan2(spot.x, spot.z);
    spot.r = Math.hypot(spot.x, spot.z);
    camHome.set(spot.ex!, spot.cy, spot.ez!);
  } else {
    spot.x = spot.r * Math.sin(spot.a);
    spot.z = spot.r * Math.cos(spot.a);
    spotPt(camHome, 0, spot.cy, spot.r + spot.back);
  }
  placeMat();
  frameCamera();
  G.viewYaw = 0; // a new spot starts from the straight-on view again (the bins in sight)
  camera.position.copy(viewHome());
  resetProj();
  clearMark();
  stickRest(true);
  const deg = Math.round((spot.a * 180) / Math.PI);
  S.spot.value = { deg, r: spot.r };
}
export function moveSpot() {
  if (L.throw) {
    // the locker room: up and over to another stall
    Object.assign(spot, lockerSeat(spot));
    resetBottles(); // the bottles you knocked over are stood back up while you move
    placeSpot();
    return;
  }
  // angles (-30°..+30° in 10° steps; fewer in the basement) come from a shuffled bag: each visited once per cycle
  // the basement's right wall runs past the camera: only up to +20° keeps the camera inside it
  const n = Math.round(spot.a / SPOT_STEP),
    m = Math.round(SPOT_ANG / SPOT_STEP),
    [kLo, kHi] = L.id === 'basement' ? [-m, 2] : [-m, m];
  if (!spot.bag?.length) {
    const first = spot.bag0;
    spot.bag0 = false;
    spot.bag = [];
    for (let k = kLo; k <= kHi; k++) if (!(first && k === n)) spot.bag.push(k); // the first cycle counts the starting angle
    for (let i = spot.bag.length - 1; i > 0; i--) {
      const j = (Math.random() * (i + 1)) | 0;
      [spot.bag[i], spot.bag[j]] = [spot.bag[j], spot.bag[i]];
    }
    if (spot.bag[0] === n) {
      const j = 1 + ((Math.random() * (spot.bag.length - 1)) | 0);
      [spot.bag[0], spot.bag[j]] = [spot.bag[j], spot.bag[0]];
    }
  } // never stay put
  const k = spot.bag.shift()!;
  const hi = spotMax();
  let r;
  do {
    r = spotMin() + Math.random() * (hi - spotMin());
  } while (Math.abs(r - spot.r) < Math.min(0.4, (hi - spotMin()) / 4));
  setSpot(k, r);
}
/** Shoot from k steps of SPOT_STEP off straight-on (+ right), r metres out. */
export function setSpot(k: number, r: number) {
  // from way out, a wide angle would be through the boards
  const lim = L.id === 'rink' ? Math.asin(Math.min(1, (RINK.halfW - 2.5) / r)) : SPOT_ANG;
  spot.a = THREE.MathUtils.clamp(k * SPOT_STEP, -lim, lim);
  spot.r = r;
  placeSpot();
}

/** Where the held ball sits on screen in the locker room (-1 bottom edge, 1 top): well up from the
 *  bottom, leaving room below it to pull back and wind up a toss. */
export const LOCKER_BALL_Y = -0.42;
/** The camera's vertical field of view, degrees, for this aspect ratio: wider on a portrait screen. */
export function vfov(asp: number) {
  const fov = L.throw ? 72 : 42; // seated in a small room: a wider view
  return asp < 1 ? Math.min(80, fov / Math.max(0.55, asp) ** 0.6) : fov;
}
/** Locker room: turn heading h (from eyes at ex, ez) just enough that at least most of the nearer-
 *  to-centre bin is on screen, given this screen's horizontal field of view. */
export function keepBinInView(ex: number, ez: number, h: number) {
  const asp = innerWidth / innerHeight,
    half = Math.atan(Math.tan(THREE.MathUtils.degToRad(vfov(asp)) / 2) * asp);
  let best = 0,
    bestOff = Infinity;
  for (const b of [
    { x: CAN.x, z: CAN.z, w: CAN.r },
    { x: BIN.x, z: BIN.z, w: BIN.w / 2 },
  ]) {
    const to = Math.atan2(b.x - ex, b.z - ez),
      off = Math.atan2(Math.sin(to - h), Math.cos(to - h)),
      // its centre may sit no further out than the screen edge, less a third of its width and a margin
      lim = half - Math.atan(b.w / Math.hypot(b.x - ex, b.z - ez)) * 0.35 - 0.06;
    const excess = Math.abs(off) - lim;
    if (excess < bestOff) {
      bestOff = excess;
      best = Math.sign(off) * Math.max(0, excess);
    }
  }
  return h + best;
}
// ---------- Looking around: drag along the top of the scene to orbit the camera round the ball ----------
G.viewYaw = 0;
/** The locker room's look-around limit either way, radians; elsewhere the walls set the limit. */
export const VIEW_YAW_LOCKER = Math.PI / 4,
  /** elsewhere: never round past the side of the puck to its front, whatever the walls allow */
  VIEW_YAW_MAX = (75 * Math.PI) / 180;
/** Rotate a point round the ball (spot) by yaw, in place. A positive yaw turns your heading right. */
export function orbit(v: THREE.Vector3, yaw: number) {
  const c = Math.cos(yaw),
    s = Math.sin(yaw),
    x = v.x - spot.x,
    z = v.z - spot.z;
  return v.set(spot.x + x * c + z * s, v.y, spot.z - x * s + z * c);
}
const _vh = new THREE.Vector3();
/** Where the camera rests after the viewer's orbit. */
export const viewHome = (out = _vh) => orbit(out.copy(camHome), G.viewYaw);
/** Whether the camera, orbited by yaw, stays inside the scene: the basement's walls, the width of
 *  the driveway's garage wall, the rink as far back as it's built; ±VIEW_YAW_LOCKER in the locker
 *  room. */
export function viewOk(yaw: number) {
  if (L.throw) return Math.abs(yaw) <= VIEW_YAW_LOCKER;
  // the shooting scenes: up to VIEW_YAW_MAX, and the camera kept inside the walls
  if (Math.abs(yaw) > VIEW_YAW_MAX) return false;
  const p = orbit(_vh.copy(camHome), yaw);
  if (L.id === 'basement')
    return (
      p.x < BASEMENT_RIGHT - 0.25 &&
      p.z < BASEMENT_FRONT - 0.25 &&
      p.x > (p.z < BASEMENT_NOOK ? BASEMENT_SIDE + 0.25 : BASEMENT_OPEN + 0.3)
    );
  if (L.id === 'driveway') return !G.garage || Math.abs(p.x) < G.garage.wallW / 2;
  if (L.id === 'locker') return true; // mini sticks: shot from out in the room, walls well behind
  return Math.abs(p.x) < RINK.halfW - 0.5 && p.z < RINK.far - 0.5 && p.z > RINK.end + 0.5;
}
/** Orbit the view toward yaw, as far as the scene allows. */
export function setViewYaw(yaw: number) {
  if (viewOk(yaw)) return void (G.viewYaw = yaw);
  let ok = viewOk(G.viewYaw) ? G.viewYaw : 0,
    bad = yaw;
  for (let i = 0; i < 20; i++) {
    const m = (ok + bad) / 2;
    if (viewOk(m)) ok = m;
    else bad = m;
  }
  G.viewYaw = ok;
}

// Aim the camera so the puck sits ~28% above the bottom edge and the goal fits across.
export function frameCamera() {
  const asp = innerWidth / innerHeight;
  camera.aspect = asp;
  camera.fov = vfov(asp);
  camera.updateProjectionMatrix();
  if (L.throw && spot.h !== undefined) {
    // look along your heading, tilted down until the held ball sits low on screen
    const P = new THREE.Vector3(spot.x, HOLD_Y, spot.z),
      sx = Math.sin(spot.h),
      sz = Math.cos(spot.h);
    let lo = 0.3,
      hi = 30;
    for (let i = 0; i < 30; i++) {
      const d = (lo + hi) / 2;
      camTarget.set(spot.ex! + sx * d, 0, spot.ez! + sz * d);
      camera.position.copy(camHome);
      camera.lookAt(camTarget);
      camera.updateMatrixWorld();
      if (P.clone().project(camera).y < LOCKER_BALL_Y) hi = d;
      else lo = d;
    }
    return;
  }
  const P = spotPt(new THREE.Vector3(), 0, 0, spot.r);
  let lo = -L.goalD,
    hi = spot.r - 0.05;
  for (let i = 0; i < 30; i++) {
    // look-at z: nearer target tilts down, puck rises on screen
    const z = (lo + hi) / 2;
    spotPt(camTarget, 0, 0, z);
    camera.position.copy(camHome);
    camera.lookAt(camTarget);
    camera.updateMatrixWorld();
    const y = P.clone().project(camera).y;
    if (y < -0.45)
      lo = z; // locker room: ball low, the room's middle in view
    else hi = z;
  }
}
export function resetProj() {
  wake();
  showGhost();
  restockTargets();
  proj.velocity.setZero();
  proj.angularVelocity.setZero();
  proj.quaternion.set(0, 0, 0, 1);
  Object.assign(puck, { spin: 0, yaw: 0, wobble: 0, phase: 0 });
  netState.in = false;
  resetSweep();
  netState.z = proj.position.z;
  // the locker room's tape ball is held up in front of you; everywhere else it sits on the floor
  proj.position.set(spot.x, L.throw ? HOLD_Y : floorAt(spot) + proj.restY + 0.001, spot.z);
  dinoTurn();
  if (G.dino?.down) resetDino();
  resetClock();
  // a knocked-over spare stick stays down; it's stood back up when the level is rebuilt
  Object.assign(state, {
    impactAt: 0,
    planeAt: 0,
    planeX: 0,
    planeY: 0,
    predict: null,
    hitTutor: false,
    hitBottle: false,
    hitDino: false,
    hitClock: false,
    through: 0,
    hitTire: false,
    egg: null,
    hitGarage: false,
    hitTv: false,
    hitTargets: 0,
    noTarget: false,
    dinoDown: false,
    netInside: false,
    phase: 'ready',
    scored: false,
    hitPost: false,
    hitMark: false,
    crossed: false,
    lastNet: 0,
    mark: null,
    softTarget: false,
  });
}

// settled 1.5 s after the first impact, or 1.5 s after crossing the goal-mouth plane untouched;
// 4 s after the shot as a safety net (e.g. a dribbler that stops short)
export const shotSettled = () => {
  const now = performance.now(),
    t = state.impactAt || state.planeAt;
  return (t && now - t > 1500) || now - state.shotAt > (state.shotType === 'lob' ? 7000 : 4000);
};
export const markImpact = () => {
  if (state.phase !== 'ready' && !state.impactAt) state.impactAt = performance.now();
};
/** Iron or mesh knocks the puck's spin about and sets it wobbling. */
export function rattle(v: number) {
  if (proj.kind !== 'puck') return;
  puck.wobble = Math.min(0.5, puck.wobble + v * 0.04);
  puck.spin *= -0.6 + Math.random() * 0.4;
}
/** The puck met a post or the crossbar at v m/s: the ring, the flash, the kick. */
export function hitIron(v: number) {
  if (v > 0.3) {
    // soft foam ball only rings the iron on a hard hit; below that it just knocks
    const thr = proj.kind === 'ball' ? 4 : 0.8,
      top = proj.kind === 'ball' ? 14 : 30;
    if (v >= thr) ping(0.12 + 0.88 * Math.min(1, (v - thr) / (top - thr)) ** 0.7, L.net === 'nhl');
    else noise(0.05, proj.kind === 'ball' ? 600 : 1500, Math.min(0.5, v * 0.1)); // iron only counts for BAR DOWN / POST & IN (and the early miss) if it's touched before the net
    const first = !state.netInside && !(netState.in && proj.position.z < -0.12);
    if (first && !state.hitPost) {
      state.ironY = proj.position.y;
      state.postT = state.shotT;
      state.postSoft = v < (proj.kind === 'ball' ? 7 : 12);
      const hard = Math.min(1, v / top);
      freeze(FREEZE.post * hard ** 0.5);
      kick(KICK.post * hard);
      if (v >= thr) buzz(BUZZ.post);
    }
    if (first) {
      state.hitPost = true;
      touchMark();
    }
    flash();
  }
}
export function onCollide(e: CollideEvent) {
  const other = e.body,
    v = Math.abs(e.contact.getImpactVelocityAlongNormal());
  const clean = !state.impactAt;
  if (other !== groundBody) markImpact();
  if (other.isFrame || other.isTutor) markShot(proj.position, clean);
  if (other.isFrame || other.isNet) rattle(v);
  if (other.isFrame) hitIron(v);
  else if (other.prop === 'garage') {
    // the door booms on a real hit, just rattles on a dribbler
    if (v > 3) {
      if (!state.hitGarage) {
        neighbourhood.garage();
        garageBanged();
      }
      state.hitGarage = true;
    } else if (v > 0.3) noise(0.08, 500, Math.min(0.4, v * 0.1));
  } else if (other.prop === 'tv') {
    if (v > 0.3) {
      state.hitTv = true;
      const vol = Math.min(0.7, v * 0.06);
      drumThump(vol * 0.5); // hollow plastic back
      noise(0.05, 3200, vol, 'highpass'); // the glass panel's crack
    }
  } else if (other.prop === 'boards' || other.prop === 'glass') {
    // never leave faster than RINK_KEEP of the speed it came in with (kick plate, glass, boards)
    const keep = RINK_KEEP[raw.get(other) as keyof typeof RINK_KEEP] ?? RINK_KEEP.boards;
    if (!tutorKill.pending || keep < tutorKill.keep)
      ((tutorKill.pre = proj.velocity.length()),
        (tutorKill.keep = keep),
        (tutorKill.pending = true));
    // the end boards bang; the glass rattles with a higher crack on top
    if (v > 0.3) {
      const vol = Math.min(0.8, v * 0.04);
      drumThump(vol);
      if (other.prop === 'glass') noise(0.08, 2600, vol * 0.5, 'highpass');
      else noise(0.05, 700, vol * 0.6);
    }
  } else if (other.prop) {
    // clutter: plastic bin booms, wood and rubber knock dully, soft stuff barely makes a sound
    if (v > 0.3) {
      const vol = Math.min(0.6, v * 0.05);
      if (other.prop === 'bin') drumThump(vol);
      else if (other.prop === 'wood') noise(0.06, 900, vol);
      else if (other.prop === 'soft') noise(0.04, 300, vol * 0.3);
      else noise(0.07, 380, vol);
    }
  } else if (other.isNet) {
    sfx.net(v);
  } else if (other.isTutor) {
    if (!tutorKill.pending)
      ((tutorKill.pre = proj.velocity.length()),
        (tutorKill.keep = 0.3),
        (tutorKill.pending = true));
    if (v > 0.3) {
      state.hitTutor = true;
      noise(0.07, 1400, Math.min(0.7, v * 0.05), 'bandpass');
      noise(0.1, 160, Math.min(0.6, v * 0.04));
    }
  } else if (other.isSpine) {
    if (v > 0.5) dullPing(0.15 + 0.85 * Math.min(1, v / 25));
    else sfx.thunk(v);
    if (!tutorKill.pending) {
      tutorKill.pre = proj.velocity.length();
      tutorKill.keep = 0.25;
      tutorKill.pending = true;
    }
  } else if (other.isBase) {
    sfx.thunk(v);
    if (!tutorKill.pending) {
      tutorKill.pre = proj.velocity.length();
      tutorKill.keep = Math.random() < 0.05 ? 0.6 : 0.1;
      tutorKill.pending = true;
    }
  } else if (other === groundBody) {
    sfx.surface(proj.kind, L.floor, v);
  }
}
