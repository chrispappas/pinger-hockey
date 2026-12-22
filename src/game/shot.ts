// Shot flight: prediction, shoot, Magnus, tutor board, net containment, puck.
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { S } from '../store';
import { G, type GameBody } from './shared';
import { drumThump, noise, sfx, warmClips } from './audio';
import { MAT, floorAt, onMat } from './driveway';
import { flash, hintShot, resolve, updateStats } from './hud';
import { goalPlane, ray, toScreen } from './input';
import { L, proj, state } from './level';
import { STEP, puckAsphalt, world } from './physics';
import { camera } from './renderer';
import { camHome, camTarget } from './basement';
import { setClockSpeed, showRotatingAd } from './rink';
import { markShot } from './mark';
import { hitIron, markImpact, rattle, spot } from './spot';
import { BIN, CAN } from './locker';
import { HS } from './stick';
import { BUZZ, FREEZE, KICK, buzz, freeze, kick } from './punch';
import { CRISP, KINDS, SWAY, timing } from './sweet';
import { targets } from './targets';
import { tireCount } from './tires';
import type { Gesture } from './input';

type Vec3 = { x: number; y: number; z: number };

// flick follow-through past contact, as a fraction of screen height: this short or less keeps it
// along the ice, this long aims at HIGH_Y × net height (just under the bar)
// (mutable: the dev tuning slider in tune.ts drags them)
export const FOLLOW = { low: 0.22, high: 0.44 },
  HIGH_Y = 0.96,
  // past HIGH the shot keeps rising: a mis-swipe that carries on sails over the net, up to
  // WILD_Y × net height at HIGH + OVER, where the flick fires on its own (input.ts)
  OVER = 0.12,
  WILD_Y = 3;
// a tapped (uncharged) wrister still leaves at this fraction of the level's max speed
export const WRIST_MIN = 0.35;
// a plain sweep through the puck (no hold, no wind-up) tops out at this fraction of the level's max: the
// top speeds are for a well-timed gauge
export const SWEEP_MAX = 0.8;
// a sway (sweet.ts) that moved the shot this far, as a fraction of the net's width, is a duff
export const DUFF = 0.07;
/** Aim help, the same every time: a shot aimed up to this far outside a post or over the bar (fraction of
 *  the net's width) goes just inside, and one further out misses by that much less. So better aim is never
 *  worse off, and the iron is there to be hit. `rookie` on a player's first shot, easing to `base` over
 *  `rookieShots`; a streak takes it away, down to `least` of it at `streak` straight. */
export const ASSIST = { rookie: 0.14, base: 0.06, rookieShots: 15, streak: 10, least: 0.25 };
export const assistNow = () =>
  // the same for everyone in a run that keeps score
  S.run.value && S.run.value.mode !== 'lesson'
    ? L.goalW * ASSIST.base
    : L.goalW *
      THREE.MathUtils.lerp(
        ASSIST.rookie,
        ASSIST.base,
        Math.min(1, state.shots / ASSIST.rookieShots),
      ) *
      Math.max(ASSIST.least, 1 - state.streak / ASSIST.streak);
/** `v` (distance out from the net's middle, or up) after the help: `edge` is the last clean spot inside. */
export const assisted = (v: number, edge: number, help: number) =>
  v <= edge ? v : Math.max(edge, v - help);
// a pull-back slapper's speed: this fraction of max with no wind-up, up to 1.35× at a full one
export const PULL_MIN = 0.33;
// saucer, the J (saucerJ, input.ts): a wrister held at least `hold` of the gauge, slid `out` × screen
// height out sideways (right for a righty; forward no more than `flat` × the slide), then driven `stem`
// × screen height forward, which aims it like a wrister. It floats up flat and spinning: the release
// point sets the apex (metres, from the bottom of the shot guides to HIGH), the gauge where it comes
// down (`dist`: a fraction of the way to the goal line, from no charge to full)
export const SAUCER = {
  hold: 0.15,
  out: 0.035,
  flat: 0.6,
  stem: 0.03,
  apex: [0.15, 0.9],
  dist: [0.35, 1.45],
  spin: 70,
};
/** The lob: the saucer's J the other way (out to the left for a righty). High and long: it drops out of the
 *  sky down the ice, over anything in the way. Read like SAUCER's. */
export const FLIP = { apex: [1.4, 6], dist: [0.4, 1.3], spin: 30, wobble: 0.35 };
export const MAGNUS = { ball: 2.4e-4, puck: 0 }; // lateral force per (rad/s · m/s)
// Fly the shot forward (gravity + floor bounces, ignoring spin/iron) to see where it meets the
// goal mouth. Returns the crossing point if it should go in (through a tutor hole if one is up).
export function predictShot() {
  const r = proj.radius,
    ry = proj.kind === 'puck' ? 0.0125 : r,
    p = { x: proj.position.x, y: proj.position.y, z: proj.position.z },
    rest = floorAt(p) + proj.restY,
    v = { x: proj.velocity.x, y: proj.velocity.y, z: proj.velocity.z };
  const h = 1 / 960,
    gl = goalLine(),
    tz = G.tutor ? G.tutor.Z + G.tutor.T + r : null;
  let tutorOk = !G.tutor;
  for (let i = 0; i < 960; i++) {
    const pz = p.z;
    p.x += v.x * h;
    p.y += v.y * h;
    p.z += v.z * h;
    v.y -= 9.81 * h;
    if (p.y < rest) {
      p.y = rest;
      v.y = v.y < -0.6 ? -v.y * 0.22 : 0;
    }
    if (tz !== null && pz >= tz && p.z < tz) {
      if (Math.abs(p.x) < L.goalW / 2 && p.y < L.goalH)
        tutorOk = G.tutor!.holes.some(
          (h) =>
            (h.oL || p.x >= h.x - h.w / 2 + r) &&
            (h.oR || p.x <= h.x + h.w / 2 - r) &&
            (h.y === 0 || p.y >= h.y + ry) &&
            (h.oT || p.y <= h.y + h.h - ry),
        );
    }
    if (pz >= gl && p.z < gl) {
      const inMouth = Math.abs(p.x) < L.goalW / 2 - r - 0.01 && p.y < L.goalH - ry - 0.01;
      return inMouth && tutorOk ? { x: p.x, y: p.y, z: 0 } : null;
    }
    if (v.z >= 0) return null;
  }
  return null;
}
export function shoot(g: Gesture) {
  warmClips();
  if (L.throw) return lob(g);
  const isBall = proj.kind === 'ball';
  // the same swipe comes off the blade faster on levels with a speedScale (fresh ice is quick)
  // off the slick shooting mat the puck leaves the blade quicker than off grippy asphalt
  const slick = !isBall && onMat(proj.position) ? MAT.speed : 1,
    top = L.maxSpeed * slick;
  // a pure shot gets a full gauge's speed
  const power = g.pure ? 1 : g.charge,
    kind = g.slap ? 'slap' : g.snap ? 'snap' : 'wrist';
  let speed = g.wrist
    ? top * KINDS[kind].top * (WRIST_MIN + (1 - WRIST_MIN) * power)
    : THREE.MathUtils.clamp(
        (g.pxs / innerHeight) * 4.5 * (L.speedScale ?? 1) * slick,
        top * 0.45,
        top * (g.slap ? 1 : SWEEP_MAX),
      );
  if (g.pull) speed = top * (PULL_MIN + (1.35 - PULL_MIN) * power);
  else if (g.slap) speed = Math.min(top * 1.35, speed * (1.2 + 0.4 * power) + 2);
  // human limits, not superheroes: the NHL's hardest slapper is ~108 mph and its best wristers
  // ~90. Speed is as swiped up to a knee (80 mph slap, 70 wrist), then tapers toward a hard ceiling
  // (110 / 90 mph) that only a perfect full-power shot on the rink gets near
  const knee = (g.slap ? 80 : 70) / 2.23694,
    cap = (g.slap ? 110 : 90) / 2.23694;
  if (speed > knee) speed = knee + (cap - knee) * Math.tanh((speed - knee) / (cap - knee));
  state.gauge = g.charge;
  state.kind = null;
  if (g.saucer || g.lob) return saucer(g);
  // aim: left/right is the stroke's direction, extended from the puck (wherever on it the
  // finger was, and wherever the camera had got to) up to the net's mid-height on screen and projected onto the goal plane. Height is how far the finger carried on
  // past contact: a short flick stays low, a long follow-through lifts it
  const unturn = straightOnCamera(),
    c = g.contact,
    o = toScreen(proj.position.x, proj.position.y, proj.position.z),
    mid = toScreen(0, L.goalH / 2, 0).y,
    rise = Math.max(1, c.y - g.release.y),
    k = Math.max(0, o.y - mid) / rise,
    ax = o.x + (g.release.x - c.x) * k;
  ray.setFromCamera(
    new THREE.Vector2((ax / innerWidth) * 2 - 1, -(mid / innerHeight) * 2 + 1),
    camera,
  );
  const hit = new THREE.Vector3();
  if (!ray.ray.intersectPlane(goalPlane, hit)) hit.set(0, 0, 0);
  unturn();
  const follow = Math.hypot(g.release.x - c.x, g.release.y - c.y) / innerHeight;
  hit.y =
    follow > FOLLOW.high
      ? L.goalH * THREE.MathUtils.lerp(HIGH_Y, WILD_Y, Math.min(1, (follow - FOLLOW.high) / OVER))
      : L.goalH *
        HIGH_Y *
        THREE.MathUtils.clamp((follow - FOLLOW.low) / (FOLLOW.high - FOLLOW.low || 1e-3), 0, 1);
  hit.x = THREE.MathUtils.clamp(hit.x, -L.goalW * 2, L.goalW * 2);
  const p = proj.position;
  // the viewer may have orbited round the puck: turn the aim round it by the same angle, then follow it
  // on to the goal line (unless it's turned so far that it runs along it)
  const ahead = turned(hit.x - p.x, hit.z - p.z),
    k2 = ahead.z < 0 ? p.z / -ahead.z : Infinity,
    onLine = k2 < 3;
  hit.x = p.x + ahead.x * (onLine ? k2 : 1);
  hit.z = p.z + ahead.z * (onLine ? k2 : 1);
  const ry = isBall ? proj.radius : 0.0125;
  if (onLine) {
    const help =
      assistNow() *
      KINDS[kind].help *
      THREE.MathUtils.lerp(1, CRISP.help, g.crisp) *
      Math.max(1, spot.r / 7) ** 0.5; // further out, a little more
    hit.x = Math.sign(hit.x) * assisted(Math.abs(hit.x), L.goalW / 2 - proj.radius - 0.01, help);
    hit.y = assisted(hit.y, L.goalH - ry - 0.01, help);
  }
  // held past the gold band: the shot goes the way the needle was pointing. After the help, which is for
  // aim, not for timing
  const off = g.sway * (1 - CRISP.sway * g.crisp) * SWAY.reach * L.goalW;
  hit.x += off;
  state.duffed = Math.abs(off) > DUFF * L.goalW;
  state.pure = g.pure;
  state.kind = kind;
  hit.y = Math.max(proj.restY, hit.y);
  const d0 = Math.hypot(hit.x - p.x, hit.z - p.z),
    tt = d0 / speed;
  // spin: curved swipe -> sidespin. Ball bends (Magnus), puck just stays flat & stable.
  const wy = THREE.MathUtils.clamp(g.bow * 420, -90, 90);
  // pre-compensate the Magnus bend so the ball finishes where the finger did
  const bend = isBall
    ? 0.5 * ((MAGNUS.ball * Math.abs(wy) * speed) / proj.mass) * tt * tt * Math.sign(-wy)
    : 0;
  const tx = hit.x - bend,
    dx = tx - p.x,
    dz = hit.z - p.z,
    d = Math.hypot(dx, dz);
  let vy = (hit.y - p.y + 0.5 * 9.81 * tt * tt) / tt;
  vy = Math.min(vy, speed * 0.7);
  proj.velocity.set((dx / d) * speed, vy, (dz / d) * speed);
  if (isBall) proj.angularVelocity.set(0, wy, 0);
  else {
    // pucks always leave the blade spinning; harder shots spin faster and wobble less
    const sign = wy ? Math.sign(wy) : -HS(),
      pf = speed / L.maxSpeed;
    puck.spin = sign * (25 + 45 * pf + Math.abs(wy) * 0.6);
    puck.yaw = 0;
    puck.phase = Math.random() * 6.28;
    // slappers go past maxSpeed (pf > 1): a negative base to a fractional power is NaN, which used to
    // poison the puck's orientation and bounding box so it passed through everything
    puck.wobble = THREE.MathUtils.clamp(0.22 * Math.max(0, 1 - pf) ** 1.5, 0.015, 0.22);
  }
  state.shotSpeed = speed;
  state.predict = predictShot();
  state.shotType = g.slap ? 'slap' : Math.abs(g.bow) > 0.15 ? 'curve' : 'wrist';
  sfx.shot(proj.kind, speed, g.slap, timing(g.charge, kind) * (0.75 + 0.25 * g.crisp));
  if (g.pure) {
    sfx.pure();
    flash();
    freeze(FREEZE.pure);
    kick(KICK.pure * (g.slap ? KICK.slap : 1));
    buzz(BUZZ.pure);
  }
  state.phase = 'flying';
  state.shotT = 0;
  state.shotAt = performance.now();
  state.shots++;
  if (L.id === 'rink') showRotatingAd();
  setClockSpeed(proj.velocity.length());
  G.trPts = [];
  hintShot();
  updateStats();
}
/** The viewer may have orbited the camera round the puck (spot.ts setViewYaw). Shots are aimed as
 *  if from straight on (this puts the camera there for the screen-to-net maths and returns a function
 *  that puts it back), then turned round the puck by the same angle, so the middle of your aim
 *  follows the view. */
export function straightOnCamera() {
  const pos = camera.position.clone(),
    q = camera.quaternion.clone();
  camera.position.copy(camHome);
  camera.lookAt(camTarget);
  camera.updateMatrixWorld();
  return () => {
    camera.position.copy(pos);
    camera.quaternion.copy(q);
    camera.updateMatrixWorld();
  };
}
/** Turn a velocity round the vertical by the view's orbit. */
export function turnByView(v: CANNON.Vec3) {
  const t = turned(v.x, v.z);
  v.x = t.x;
  v.z = t.z;
}
function turned(x: number, z: number) {
  const c = Math.cos(G.viewYaw),
    s = Math.sin(G.viewYaw);
  return { x: x * c + z * s, z: -x * s + z * c };
}
/** A saucer: aimed along the push with its heel-side lean taken off, lofted over the clutter on an
 *  arc whose apex grows with the push's length, landing low in the net. Slow, flat and spinning. */
export function saucer(g: Gesture) {
  const F = g.lob ? FLIP : SAUCER,
    p = proj.position,
    c = g.contact,
    s0 = g.stem ?? c,
    gl = goalLine();
  // aimed along the J's forward drive (from where it turned forward to release), out from the puck:
  // the sideways slide moves the finger, not the aim
  const lean = Math.atan2(g.release.x - s0.x, Math.max(1, s0.y - g.release.y));
  const unturn = straightOnCamera(),
    mid = toScreen(0, L.goalH / 2, 0).y,
    o = toScreen(p.x, p.y, p.z),
    ax = o.x + Math.tan(lean) * Math.max(1, o.y - mid);
  ray.setFromCamera(
    new THREE.Vector2((ax / innerWidth) * 2 - 1, -(mid / innerHeight) * 2 + 1),
    camera,
  );
  const hit = new THREE.Vector3();
  if (!ray.ray.intersectPlane(goalPlane, hit)) hit.set(0, 0, 0);
  unturn();
  hit.x = THREE.MathUtils.clamp(hit.x, -L.goalW * 2, L.goalW * 2);
  state.duffed = state.pure = false;
  // the arc: its apex from the release point (how far up the screen past the puck you let go, on
  // the shot guides' scale), where it lands from the gauge (a fraction of the way to the goal line).
  // Too little charge drops it short to slide in; too much carries it over
  const rel = (c.y - g.release.y) / innerHeight,
    apex = THREE.MathUtils.lerp(
      F.apex[0],
      F.apex[1],
      THREE.MathUtils.clamp(rel / FOLLOW.high, 0, 1),
    ),
    rest = floorAt(p) + proj.restY,
    vy = Math.sqrt(2 * 9.81 * Math.max(0.02, apex - p.y)),
    t = vy / 9.81 + Math.sqrt((2 * Math.max(0, apex - rest)) / 9.81);
  const dx = hit.x - p.x,
    dz = gl - p.z,
    d = Math.hypot(dx, dz),
    vh = (d * THREE.MathUtils.lerp(F.dist[0], F.dist[1], g.charge)) / t;
  proj.velocity.set((dx / d) * vh, vy, (dz / d) * vh);
  turnByView(proj.velocity);
  proj.angularVelocity.set(0, 0, 0);
  // flat and fast-spinning, the way a saucer holds its line
  puck.spin = -HS() * F.spin;
  puck.yaw = 0;
  puck.phase = Math.random() * 6.28;
  puck.wobble = g.lob ? FLIP.wobble : 0.015; // a lob tumbles
  const speed = Math.hypot(vh, vy);
  state.shotSpeed = speed;
  state.predict = predictShot();
  state.shotType = g.lob ? 'lob' : 'saucer';
  sfx.shot(proj.kind, speed, false, 0.6);
  state.phase = 'flying';
  state.shotT = 0;
  state.shotAt = performance.now();
  state.shots++;
  if (L.id === 'rink') showRotatingAd();
  setClockSpeed(speed);
  G.trPts = [];
  hintShot();
  updateStats();
}
/** LOB: the locker room's toss. Speed (m/s) from no charge to full: up to about what an average
 *  person throws a baseball (~50 mph), the gauge squared so the slow end has room for gentle lobs;
 *  launch angle from releasing at the low guide (aimed straight at the base of the bins) to the high
 *  one (`high`, degrees above level); and how far
 *  the flick's lean turns it. Air drag is per toss (locker.ts TOSS). */
export const LOB = { speed: [2.6, 22], high: 62, yaw: 0.9 };
/** A toss: hold on the ball to charge (input.ts TOSS_CHARGE_MS; no slapper, no saucer), then flick.
 *  The gauge sets how hard, where you let go between the shot guides how high (a flat toss at the
 *  low guide, a lob at the high one), and the flick's lean on screen turns it left or right. */
export function lob(g: Gesture) {
  const p = proj.position,
    c = g.contact,
    lean = Math.atan2(g.release.x - c.x, Math.max(1, c.y - g.release.y)),
    // straight ahead is where you're looking: your seat's heading turned by the look-around orbit
    yaw = (spot.h ?? Math.atan2(-p.x, -p.z)) + G.viewYaw - lean * LOB.yaw,
    rel = (c.y - g.release.y) / innerHeight,
    up = THREE.MathUtils.clamp((rel - FOLLOW.low) / (FOLLOW.high - FOLLOW.low), 0, 1),
    // the low guide aims down at the foot of the nearer bin, the high guide lobs
    low = Math.min(...[CAN, BIN].map((b) => Math.atan2(-p.y, Math.hypot(b.x - p.x, b.z - p.z)))),
    angle = THREE.MathUtils.lerp(low, THREE.MathUtils.degToRad(LOB.high), up),
    speed = THREE.MathUtils.lerp(LOB.speed[0], LOB.speed[1], g.charge ** 2),
    vh = speed * Math.cos(angle),
    vy = speed * Math.sin(angle);
  proj.velocity.set(Math.sin(yaw) * vh, vy, Math.cos(yaw) * vh);
  proj.angularVelocity.set((Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20, 0);
  state.duffed = state.pure = false;
  state.kind = null;
  state.scoredIn = null;
  state.shotSpeed = speed;
  state.predict = null;
  state.shotType = 'wrist';
  sfx.shot(proj.kind, speed * 0.5, false, 0.3);
  state.phase = 'flying';
  state.shotT = 0;
  state.shotAt = performance.now();
  state.shots++;
  G.trPts = [];
  hintShot();
  updateStats();
}
// Magnus force (ball) and gyroscopic flatness (spinning puck), applied every physics substep
world.addEventListener('preStep', () => {
  if (!proj || state.phase !== 'flying') return;
  const w = proj.angularVelocity,
    v = proj.velocity;
  if (proj.kind === 'ball') {
    const k = MAGNUS.ball;
    proj.force.x += k * (w.y * v.z);
    proj.force.z += k * (-w.y * v.x);
  }
});
// Tutor board, swept analytically every substep (no tunnelling, exact holes).
// Clean through a hole = goes on to the net. Overlapping a hole's edge or the board = bounce,
// keeping only 30% of the incoming speed (edges deflect a little sideways, like soft iron).
export let tutPrev: Vec3 | null = null;
// with the tutor up, a shot only counts once it's through the board
export const goalLine = () => (G.tutor ? G.tutor.Z + G.tutor.T : 0); // board face: anything bounced is clamped well in front of it
world.addEventListener('postStep', () => {
  if (!G.tutor || !proj || state.phase !== 'flying') {
    tutPrev = null;
    return;
  }
  const p = proj.position,
    v = proj.velocity,
    r = proj.radius,
    ry = proj.kind === 'puck' ? 0.0125 : r;
  const zc = G.tutor.Z + G.tutor.T + r;
  if (tutPrev && tutPrev.z >= zc && p.z < zc && v.z < 0) {
    const f = (tutPrev.z - zc) / (tutPrev.z - p.z || 1),
      x = tutPrev.x + (p.x - tutPrev.x) * f,
      y = tutPrev.y + (p.y - tutPrev.y) * f;
    const W = L.goalW / 2 - 0.03,
      Ht = L.goalH - 0.03;
    if (Math.abs(x) < L.goalW / 2 && y < L.goalH) {
      // anywhere in the mouth: the board plus the thin gap round its edge
      let clean = false,
        edge = null;
      for (const h of G.tutor.holes) {
        const x0 = h.x - h.w / 2,
          x1 = h.x + h.w / 2,
          y0 = h.y,
          y1 = h.y + h.h;
        const overlaps = x > x0 - r && x < x1 + r && y > y0 - ry && y < y1 + ry;
        if (!overlaps) continue;
        if (
          (h.oL || x >= x0 + r) &&
          (h.oR || x <= x1 - r) &&
          (y0 === 0 || y >= y0 + ry) &&
          (h.oT || y <= y1 - ry)
        ) {
          clean = true;
          break;
        }
        edge = h;
      }
      // a puck squeezing through the gap between board and iron gets by only ~5% of the time
      if (!clean && (Math.abs(x) >= W || y >= Ht) && Math.random() < 0.05) clean = true;
      if (!clean) {
        const pre = v.length();
        p.z = zc;
        v.z = Math.abs(v.z);
        if (edge) {
          const cx = edge.x,
            cy = edge.y + edge.h / 2;
          v.x += (x < cx ? -1 : 1) * Math.abs(v.z) * 0.4 * Math.random();
          v.y += (y < cy ? -1 : 1) * Math.abs(v.z) * 0.3 * Math.random();
        }
        const sp = v.length();
        if (sp > 0) v.scale((pre * 0.1) / sp, v); // board eats ~90%
        state.hitTutor = true;
        markShot({ x, y, z: zc }, !state.impactAt);
        markImpact();
        const vol = Math.min(1, 0.25 + pre * 0.03);
        if (edge) noise(0.05, 2600, vol * 0.5, 'bandpass');
        drumThump(edge ? vol * 0.6 : vol);
        if (proj.kind === 'puck') puck.wobble = Math.min(0.5, puck.wobble + 0.2);
      }
    }
  }
  tutPrev = { x: p.x, y: p.y, z: p.z };
});
// Tutor board soaks up ~70% of the shot: after the bounce resolves, keep only 30% of incoming speed
export const tutorKill = { pending: false, pre: 0, keep: 0.3, steps: 1 }; // also used by the net's base bars (keep 10%, 5% of the time a live 60%)
world.addEventListener('postStep', () => {
  if (!tutorKill.pending) return;
  // the cap holds for tutorKill.steps substeps (default 1): the rink's deep colliders can keep
  // pushing the puck out for a few substeps after the first contact
  if (--tutorKill.steps <= 0) ((tutorKill.pending = false), (tutorKill.steps = 1));
  const v = proj.velocity,
    sp = v.length(),
    want = tutorKill.pre * tutorKill.keep;
  if (sp > want) v.scale(want / sp, v);
});
// Iron, swept: a hard shot covers 4-5 cm a step, enough to land inside a post dead on, where cannon finds
// no way out and lets it through. So the path of every step is checked against the pipes themselves.
export type Pipe = { a: THREE.Vector3; ab: THREE.Vector3; r: number };
let iron: Pipe[] = [],
  ironPrev: THREE.Vector3 | null = null;
/** How much of its speed into the pipe a shot keeps coming off it. */
export const IRON_BOUNCE = { puck: 0.55, ball: 0.78 };
export const ironPipes = () => iron;
/** Collect the posts and crossbar once the net is up. */
export function findIron() {
  ironPrev = null;
  iron = world.bodies
    .filter((b: GameBody) => b.isFrame)
    .map((b) => {
      const c = b.shapes[0] as CANNON.Cylinder,
        up = b.quaternion.vmult(new CANNON.Vec3(0, c.height, 0)),
        ab = new THREE.Vector3(up.x, up.y, up.z);
      return {
        a: new THREE.Vector3(b.position.x, b.position.y, b.position.z).addScaledVector(ab, -0.5),
        ab,
        r: c.radiusTop,
      };
    });
}
const _ia = new THREE.Vector3(),
  _in = new THREE.Vector3();
world.addEventListener('postStep', () => {
  if (!proj || !iron.length || state.phase === 'ready') return void (ironPrev = null);
  const p = proj.position,
    v = proj.velocity,
    was = ironPrev;
  if (was && Math.min(Math.abs(p.z), Math.abs(was.z)) < 0.15) {
    // the puck collides as a 3 cm ball (see the projectile in level.ts)
    const rad = proj.kind === 'puck' ? 0.03 : proj.radius,
      N = 10;
    out: for (let i = 1; i <= N; i++) {
      const x = was.x + ((p.x - was.x) * i) / N,
        y = was.y + ((p.y - was.y) * i) / N,
        z = was.z + ((p.z - was.z) * i) / N;
      for (const w of iron) {
        _ia.set(x, y, z).sub(w.a);
        const f = THREE.MathUtils.clamp(_ia.dot(w.ab) / w.ab.lengthSq(), 0, 1);
        _in.copy(_ia).addScaledVector(w.ab, -f);
        const d = _in.length();
        if (d >= w.r + rad || d < 1e-6) continue;
        _in.divideScalar(d);
        const into = v.x * _in.x + v.y * _in.y + v.z * _in.z;
        if (into >= 0) continue; // already leaving
        const out = w.r + rad + 1e-3 - d,
          k = -(1 + IRON_BOUNCE[proj.kind]) * into;
        p.set(x + _in.x * out, y + _in.y * out, z + _in.z * out);
        v.set(v.x + _in.x * k, v.y + _in.y * k, v.z + _in.z * k);
        const clean = !state.impactAt;
        markImpact();
        markShot(p, clean);
        rattle(-into);
        hitIron(-into);
        break out;
      }
    }
  }
  (ironPrev ??= new THREE.Vector3()).set(p.x, p.y, p.z);
});
// Net containment: once the shot enters the mouth, keep it inside the cage (no tunnelling
// through the mesh on hard shots); the mesh soaks up nearly all the energy.
export const netState = { in: false, z: 0, e: 0.2, k: 0.85 };
export let outPrev: Vec3 | null = null; // last step's position, for the outside-of-the-net sweep
/** The puck was picked up and set down again: forget where it was. No physics runs between shots, so a
 *  last shot that ended behind the net would have the next one's first step pinned back there. */
export function resetSweep() {
  outPrev = tutPrev = null;
}
world.addEventListener('postStep', () => {
  if (!proj || state.phase === 'ready' || L.throw) return void (outPrev = null);
  const p = proj.position,
    v = proj.velocity,
    W = L.goalW,
    H = L.goalH,
    D = L.goalD,
    r = proj.radius;
  const gl = goalLine();
  if (!netState.in && netState.z >= gl && p.z < gl && Math.abs(p.x) < W / 2 && p.y < H) {
    netState.in = true;
    if (targets.length && !state.hitTargets)
      state.noTarget = true; // targets on: no bust, no goal
    else if (tireCount()) {
      if (!state.scored) state.noTarget = true; // the tires are the goal
    } else if (!state.scored) {
      state.scored = state.crossed = true;
      state.scoreY = p.y;
      state.scoreX = p.x;
      resolve();
    } // horn + card the instant it crosses
    // ~1 in 3 shots gets hung up dead in the mesh; the rest bounce off it and drop
    const hung = Math.random() < 0.2;
    netState.e = hung ? 0.06 : 0.2 + Math.random() * 0.2;
    netState.k = hung ? 0.5 : 0.85;
  }
  const backZ = (x: number, y: number) =>
    G.netBack ? G.netBack(x, y) : -D * (1 - Math.min(1, Math.max(0, y) / H)); // back mesh
  // from outside (a miss coming back off the house, the boards or a wall): the mesh's outer faces
  // are walls too. Swept from the last step, so a fast rebound can't slip through the thin boxes.
  if (!netState.in && outPrev && p.y < H + r) {
    let hit = 0;
    const zb = backZ(p.x, p.y) - r;
    if (outPrev.z <= backZ(outPrev.x, outPrev.y) - r && p.z > zb && Math.abs(p.x) < W / 2 + r) {
      p.z = zb;
      if (v.z > 0) ((hit = v.z), (v.z *= -0.25), (v.x *= 0.85));
    }
    const xo = W / 2 + r;
    if (
      Math.abs(outPrev.x) >= xo &&
      Math.abs(p.x) < xo &&
      p.z < 0 &&
      p.z > backZ((Math.sign(p.x) * W) / 2, p.y)
    ) {
      p.x = Math.sign(outPrev.x) * xo;
      if (v.x * p.x < 0) ((hit = Math.max(hit, Math.abs(v.x))), (v.x *= -0.25), (v.z *= 0.85));
    }
    if (hit > 0.3) sfx.net(hit);
  }
  outPrev = { x: p.x, y: p.y, z: p.z };
  netState.z = p.z;
  if (!netState.in) return;
  let hit = 0;
  const xm = W / 2 - r;
  if (Math.abs(p.x) > xm) {
    p.x = Math.sign(p.x) * xm;
    if (v.x * p.x > 0) {
      hit = Math.max(hit, Math.abs(v.x));
      v.x *= -netState.e;
      v.z *= netState.k;
    }
  }
  if (p.y > H - r) {
    p.y = H - r;
    if (v.y > 0) {
      hit = Math.max(hit, v.y);
      v.y *= -netState.e;
    }
  }
  const zb = backZ(p.x, p.y) + r;
  if (p.z < zb) {
    p.z = zb;
    if (v.z < 0) {
      hit = Math.max(hit, -v.z);
      v.z *= -netState.e;
      v.x *= netState.k;
      if (v.y > 0) v.y *= netState.k * 0.6;
    }
  }
  const front = Math.min(-r, gl - 0.005);
  if (p.z > front && v.z > 0) {
    p.z = front;
    v.z = 0;
  }
  if (hit > 0.3) {
    markImpact();
    state.netInside = true;
    if (p.y < 0.07) sfx.thunk(hit);
    else sfx.net(hit);
    if (proj.kind === 'puck') puck.wobble = Math.min(0.5, puck.wobble + 0.15);
  }
});
// Puck: owns its ground contact and attitude. Spin keeps it flat (gyroscopic); the
// tilt is a small precessing wobble that decays, bigger on soft shots and after hitting iron.
export const PUCK_MU = { asphalt: 0.6, carpet: 0.55, ice: 0.03 }; // rubber on asphalt grips: pucks die fast (ice will be its own surface)
export const puck = { spin: 0, yaw: 0, phase: 0, wobble: 0 };
export const _qy = new CANNON.Quaternion(),
  _qt = new CANNON.Quaternion(),
  _ax = new CANNON.Vec3(),
  _Y = new CANNON.Vec3(0, 1, 0);
world.addEventListener('postStep', () => {
  if (!proj || proj.kind !== 'puck') return;
  puckAsphalt.friction = onMat(proj.position) ? MAT.friction : 0.5; // slick plastic vs grippy asphalt
  const h = STEP,
    p = proj.position,
    v = proj.velocity;
  let onIce = false;
  // the floor under the puck: the mat's top where it lies (raised MAT_H), else the ground
  const rest = floorAt(p) + proj.restY;
  if (p.y <= rest + 1e-4) {
    onIce = true;
    p.y = rest;
    if (v.y < 0) {
      const iv = -v.y;
      sfx.surface('puck', L.floor, iv);
      v.y = iv > 0.6 ? iv * 0.22 : 0;
      if (iv > 0.6) puck.wobble = Math.min(0.35, puck.wobble + iv * 0.03);
    }
    const hs = Math.hypot(v.x, v.z);
    if (hs > 0) {
      const ns = Math.max(0, hs - (onMat(p) ? MAT.mu : PUCK_MU[L.floor]) * 9.81 * h);
      v.x *= ns / hs;
      v.z *= ns / hs;
    }
  }
  puck.spin *= onIce ? 0.999 : 0.99995;
  puck.yaw += puck.spin * h;
  puck.phase += h * Math.max(6, Math.abs(puck.spin) * 0.35);
  puck.wobble *= onIce ? 0.99 : 0.9993;
  _qy.setFromAxisAngle(_Y, puck.yaw);
  _ax.set(Math.cos(puck.phase), 0, Math.sin(puck.phase));
  _qt.setFromAxisAngle(_ax, puck.wobble * (onIce ? 0.25 : 1));
  _qt.mult(_qy, proj.quaternion);
  proj.angularVelocity.setZero();
});
