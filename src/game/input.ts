// Input: gesture tracking and the swipe trail.
import * as THREE from 'three';
import { G } from './shared';
import { ctx2d } from './textures';
import { audio } from './audio';
import { S } from '../store';
import { nudgeHint, showShotTag, skipToNext } from './hud';
import { L, proj, state } from './level';
import { wake } from './loop';
import { setViewYaw } from './spot';
import { camera, renderer, stage } from './renderer';
import { FOLLOW, OVER, SAUCER, shoot } from './shot';
import { HS, finger, releaseFlex } from './stick';
import { KINDS, crispness, inSweet, swayAt, type ShotKind } from './sweet';
import { drawBounds } from './tune';

// ---------- Input: gesture tracking ----------
// Samples every pointer position (incl. coalesced events), then reads the gesture on release:
//  • wrister  – touch down on the puck and hold: power is the charge (see Hold to charge)
//  • contact  – otherwise an upward stroke must pass through the puck's hit zone
//  • power    – peak finger speed around contact (slappers and swept wristers)
//  • aim      – stroke direction sets left/right; follow-through length past contact sets height
//  • spin     – how much the path bows sideways (curved swipe = sidespin)
//  • slap     – a checkmark: quick down-stroke, sharp turn, fast up-stroke through the puck
/** A pointer sample in screen px; t in ms. */
export interface Pt {
  x: number;
  y: number;
  t: number;
}
/** What sample() reads off a pointer event (the ?ad auto-swipe passes plain objects). */
export type PointerSample = Pick<PointerEvent, 'clientX' | 'clientY' | 'timeStamp'> & {
  getCoalescedEvents?: () => PointerEvent[];
};
export const pts: Pt[] = [];
G.activeId = null;
export const cvs = renderer.domElement;
cvs.style.touchAction = 'none';
export const trail = document.createElement('canvas');
trail.id = 'trail'; // styles.css lifts it above the help overlay's dimming
// sized in CSS: the backing store is devicePixelRatio times bigger (sizeTrail), and without an
// explicit CSS size it displayed at that size, so on phones the swipe path came out 2-3x too big
// and offset from the finger
trail.style.cssText =
  'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;opacity:0.8';
stage.appendChild(trail);
export const tg = ctx2d(trail);
G.trailPts = [];
G.trailColor = '#fff';
export function sizeTrail() {
  const d = Math.min(devicePixelRatio, 2);
  trail.width = innerWidth * d;
  trail.height = innerHeight * d;
  tg.setTransform(d, 0, 0, d, 0, 0);
}
sizeTrail();
addEventListener('resize', sizeTrail);

export function puckScreen() {
  const c = proj.position,
    v = new THREE.Vector3(c.x, c.y, c.z).project(camera);
  const e = new THREE.Vector3(c.x + proj.radius, c.y, c.z).project(camera);
  const x = ((v.x + 1) / 2) * innerWidth,
    y = ((1 - v.y) / 2) * innerHeight;
  return { x, y, r: Math.max(44, Math.abs(((e.x - v.x) / 2) * innerWidth) * 3) };
}
export const toScreen = (x: number, y: number, z: number) => {
  const v = new THREE.Vector3(x, y, z).project(camera);
  return { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight };
};
export function segDist(
  a: { x: number; y: number },
  b: { x: number; y: number },
  p: { x: number; y: number },
) {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    l = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l));
  return Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y);
}

// ---------- Hold to charge (wrist shots) ----------
// Touching down on the puck starts a wrister: power builds while the finger holds still, shown
// as the ring filling clockwise from the bottom. Moving off the touch point locks the charge in
// and the rest of the stroke is the flick (its direction aims, its length sets height).
export const CHARGE_MS = 900; // hold this long for a full-power wrister
/** The locker room's toss charges slower, so there's room to pick a gentle lob. */
export const TOSS_CHARGE_MS = 1800;
export const chargeMs = () =>
  L.throw ? TOSS_CHARGE_MS : CHARGE_MS / KINDS[charge.snap ? 'snap' : 'wrist'].rate;
// px of drift that counts as starting the flick (or a pull-back): a resting fingertip wobbles
// more than a mouse, and too small a value turned a phone hold into a tiny slapper wind-up
export const CHARGE_MOVE = { mouse: 12, touch: 26 };
export let moveTol = CHARGE_MOVE.mouse;
// px a held wrister may be pulled back (a snapshot's load) before it turns into a slapper wind-up
export const PULL_MARGIN = { mouse: 30, touch: 48 };
export let pullMargin = PULL_MARGIN.mouse;
export const charge = {
  on: false,
  wrist: false,
  /** Touched the puck, then pulled back: a slapper whose wind-up is the pull distance. */
  pull: false,
  /** A held wrister given a short pull-back (within the margin): a snapshot. */
  snap: false,
  /** The furthest down a snapshot was pulled, px. */
  low: 0,
  start: 0,
  level: 0,
  /** The aim's sway (swayAt) when the flick began. */
  sway: 0,
  at: { x: 0, y: 0, t: 0 },
};
// slappers: the gauge shows the wind-up (down-stroke depth), latched once the stroke turns upward
// (`fullAt`: when it filled, `sway`: the aim's sway as the stroke turned)
export const windup = { level: 0, top: 0, done: false, fullAt: 0, sway: 0 };
export const WINDUP_FULL = 0.198; // down-stroke, as a fraction of screen height, for a full wind-up
export const chargeNow = () =>
  charge.on ? Math.min(1, (performance.now() - charge.start) / chargeMs()) : charge.level;
/** Which shot the finger is loading. */
export const kindNow = (): ShotKind => (charge.wrist ? (charge.snap ? 'snap' : 'wrist') : 'slap');
/** The aim's sway now, or as it was when the flick or the forward swing began. */
export const swayNow = () => {
  const t = performance.now(),
    kind = kindNow();
  if (charge.wrist)
    return charge.on ? swayAt(chargeNow(), t - charge.start - chargeMs(), kind) : charge.sway;
  return windup.done ? windup.sway : swayAt(windup.level, windup.fullAt && t - windup.fullAt, kind);
};
export function beginCharge(p: Pt, start = performance.now()) {
  Object.assign(charge, { on: true, wrist: true, snap: false, start, level: 0, sway: 0, at: p });
}

/** The flick has begun: the gauge and the sway stay as they are. */
function lockCharge() {
  charge.sway = swayNow();
  charge.level = chargeNow();
  charge.on = false;
}

/** Look-around: drags starting in the top `band` of the screen orbit the view; a full-width drag
 *  turns it `rate` radians. */
export const PAN = { band: 0.22, rate: 2.2 };
let pan: { id: number; x: number; yaw: number } | null = null;
/** This touch began while the last shot was playing out. */
let skipped = false;
export let holdTimer: ReturnType<typeof setTimeout> | undefined;
export function sample(e: PointerSample) {
  finger.x = e.clientX;
  finger.y = e.clientY;
  finger.on = true;
  const list = e.getCoalescedEvents?.() || [];
  const evs = list.length ? list : [e];
  for (const c of evs) {
    const p = { x: c.clientX, y: c.clientY, t: c.timeStamp || performance.now() };
    const q = pts[pts.length - 1];
    if (q && p.t <= q.t) p.t = q.t + 0.5;
    pts.push(p);
    G.trailPts.push({ x: p.x, y: p.y, t: performance.now() });
    if (!charge.wrist && !windup.done) {
      windup.top = Math.min(windup.top, p.y);
      const lv = Math.min(1, (p.y - windup.top) / (innerHeight * WINDUP_FULL));
      if (lv > windup.level) {
        windup.level = lv;
        if (lv >= 1) windup.fullAt = performance.now();
      } else if (
        windup.level > 0.1 &&
        q &&
        p.y < q.y &&
        (windup.level - lv) * WINDUP_FULL * innerHeight > 24
      ) {
        windup.sway = swayNow();
        windup.done = true;
      }
    }
    if (charge.on && Math.hypot(p.x - charge.at.x, p.y - charge.at.y) > moveTol) {
      const back = p.y - charge.at.y;
      if (back > Math.abs(p.x - charge.at.x) && back <= pullMargin) {
        // a short pull-back is a snapshot's little load: the wrist charge keeps building
        if (!charge.snap) {
          // from here it fills at a snapshot's rate, carrying on from where the hold had got to
          const lv = chargeNow();
          charge.snap = true;
          charge.low = p.y;
          charge.start = performance.now() - lv * chargeMs();
        }
        charge.low = Math.max(charge.low, p.y);
        // turned forward: that's the flick, don't keep charging back past the puck
        if (!L.throw && charge.low - p.y > moveTol / 2) lockCharge();
      } else if (back > Math.abs(p.x - charge.at.x)) {
        // pulled well back off the puck: a slapper. The hold doesn't count; the pull distance will
        Object.assign(charge, { on: false, wrist: false, pull: true, level: 0 });
        Object.assign(windup, { level: 0, top: charge.at.y, done: false, fullAt: 0 });
        G.trailColor = '#ffd400';
      } else {
        lockCharge();
      }
    }
  }
  if (pts.length > 400) pts.splice(0, pts.length - 400);
}
cvs.addEventListener('pointerdown', (e) => {
  wake();
  if (S.run.value?.over) return;
  skipped = state.phase !== 'ready';
  if (skipped) skipToNext();
  if (state.phase !== 'ready' || G.activeId !== null) return;
  // a drag along the top of the scene (under the header) orbits the view round the ball
  if (e.clientY < innerHeight * PAN.band) {
    pan = { id: e.pointerId, x: e.clientX, yaw: G.viewYaw };
    try {
      cvs.setPointerCapture(e.pointerId);
    } catch {}
    return;
  }
  audio();
  G.activeId = e.pointerId;
  pts.length = 0;
  G.trailPts = [];
  G.trailColor = '#fff';
  const mouse = e.pointerType === 'mouse';
  moveTol = mouse ? CHARGE_MOVE.mouse : CHARGE_MOVE.touch;
  pullMargin = mouse ? PULL_MARGIN.mouse : PULL_MARGIN.touch;
  charge.wrist = charge.on = charge.pull = false;
  charge.level = 0;
  Object.assign(windup, { level: 0, top: e.clientY, done: false, fullAt: 0 });
  const ps = puckScreen();
  if (Math.hypot(e.clientX - ps.x, e.clientY - ps.y) < ps.r)
    beginCharge({ x: e.clientX, y: e.clientY, t: e.timeStamp });
  else if (L.throw) {
    // a toss starts by holding the ball: a swipe elsewhere does nothing
    G.activeId = null;
    if (!skipped) nudgeHint();
    return;
  }
  sample(e);
  try {
    cvs.setPointerCapture(e.pointerId);
  } catch {}
  clearTimeout(holdTimer);
  holdTimer = setTimeout(() => finish(), charge.wrist ? chargeMs() + 4000 : 1500); // never get stuck
});
cvs.addEventListener('pointermove', (e) => {
  if (pan && e.pointerId === pan.id) {
    setViewYaw(pan.yaw - ((e.clientX - pan.x) / innerWidth) * PAN.rate);
    wake();
    return;
  }
  if (e.pointerId !== G.activeId) return;
  wake();
  sample(e);
  if (!charge.wrist && G.trailColor === '#fff' && readGesture(true)?.slap) G.trailColor = '#ffd400';
  // well past the HIGH mark (HIGH + OVER: already sailing it over the net) shoot now, finger still down
  if (!charge.on) {
    const g = readGesture(false);
    if (
      g?.contact &&
      g.release &&
      Math.hypot(g.release.x - g.contact.x, g.release.y - g.contact.y) >=
        (FOLLOW.high + OVER) * innerHeight
    )
      finish();
  }
});
cvs.addEventListener('pointerup', (e) => {
  if (pan && e.pointerId === pan.id) return void (pan = null);
  if (e.pointerId !== G.activeId) return;
  sample(e);
  finish();
});
cvs.addEventListener('pointercancel', (e) => {
  if (pan && e.pointerId === pan.id) pan = null;
  if (e.pointerId === G.activeId) finish();
});
cvs.addEventListener('lostpointercapture', (e) => {
  if (e.pointerId === G.activeId) finish();
});

export function finish() {
  finger.on = false;
  clearTimeout(holdTimer);
  if (G.activeId === null) return;
  G.activeId = null;
  if (charge.on) lockCharge();
  const g = readGesture(false);
  charge.wrist = charge.pull = false;
  charge.level = windup.level = 0;
  if (g) {
    const full = g as Gesture; // readGesture(false) always returns the full gesture
    releaseFlex(full.slap, full.charge);
    const ps = puckScreen();
    shoot(full);
    showShotTag(full, ps.x, ps.y + ps.r * 0.6);
  } else if (!skipped) nudgeHint(); // a tap that only skipped ahead isn't a failed shot
}

/** A finished swipe as shoot() reads it. */
export interface Gesture {
  /** Where the stroke met the puck, px: height comes from the distance on to release. */
  contact: Pt;
  /** Release point, px. */
  release: Pt;
  /** Started on the puck: a held, charged wrister (power = charge, not swipe speed). */
  wrist: boolean;
  /** Peak finger speed around contact, px/s. */
  pxs: number;
  /** Sideways bow of the path (curve), clamped to ±0.45. */
  bow: number;
  slap: boolean;
  /** A pull-back slapper: power is the wind-up distance (charge), not swipe speed. */
  pull: boolean;
  /** A wrister loaded with a short pull-back. */
  snap: boolean;
  /** A held puck slid out sideways then driven forward (a J): a lofted saucer. */
  saucer?: boolean;
  /** The same J out the other way: a high, long lob. */
  lob?: boolean;
  /** Where the saucer's forward drive began: it (or a lob) aims from here to release. */
  stem?: Pt;
  /** Slapper wind-up, or wrister hold, 0..1. */
  charge: number;
  /** Let go in the gauge's gold band (SWEET). */
  pure: boolean;
  /** How far the aim had swayed, -1..1 (swayAt). */
  sway: number;
  /** How fast and straight the flick was, 0..1 (crispness). */
  crisp: number;
}
/** The saucer's J. After the hold the finger slides out sideways, to the right on screen for a righty
 *  (mirrored for a lefty), rolling the puck onto the heel, then hooks back and drives forward. `out`:
 *  the slide happened (index of its outermost point), `stem`: where the forward drive starts (it aims
 *  the saucer), or -1. */
export function saucerJ(): { out: number; stem: number; lob: boolean } {
  const none = { out: -1, stem: -1, lob: false, first: -1 };
  if (L.throw || !charge.wrist || chargeNow() < SAUCER.hold) return none; // no saucer toss
  // the same J out the other way is a lob, for a puck (whichever side it went out to first)
  const s = jPath(HS()),
    l = proj.kind === 'puck' ? jPath(-HS()) : none;
  if (l.out >= 0 && (s.out < 0 || l.first < s.first)) return { ...l, lob: true };
  return { ...s, lob: false };
}
function jPath(way: number) {
  const res = { out: -1, stem: -1, lob: false, first: -1 };
  const c = charge.at,
    H = innerHeight;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i],
      side = way * (p.x - c.x),
      fwd = c.y - p.y;
    if (res.out < 0) {
      // out to the side, mostly sideways (not a diagonal wrister)
      if (side >= SAUCER.out * H && fwd < side * SAUCER.flat) res.out = res.first = i;
    } else if (res.stem < 0) {
      const o = pts[res.out];
      if (side > way * (o.x - c.x) && o.y - p.y < SAUCER.stem * H)
        res.out = i; // still sliding out
      else if (o.y - p.y >= SAUCER.stem * H) res.stem = i;
    }
  }
  return res;
}
/** A held wrister slid out sideways: it will go as a saucer, or a lob (cue in loop.ts). */
export function saucerArmed(): 'saucer' | 'lob' | null {
  const j = saucerJ();
  return j.out < 0 ? null : j.lob ? 'lob' : 'saucer';
}
export function readGesture(live: boolean) {
  if (pts.length < 3) return null;
  if (charge.wrist) {
    const c = charge.at,
      end = pts[pts.length - 1];
    if (live) return { slap: false };
    if (c.y - end.y < 20) return null; // a flick forward, not just a hold
    const j = saucerJ();
    return {
      saucer: j.stem >= 0 && !j.lob,
      lob: j.stem >= 0 && j.lob,
      stem: j.stem >= 0 ? pts[j.stem] : undefined,
      contact: c,
      release: end,
      wrist: true,
      pxs: 0,
      bow: bowOf(0),
      slap: false,
      pull: false,
      snap: charge.snap,
      charge: charge.level,
      pure: j.stem < 0 && inSweet(charge.level, kindNow()),
      sway: charge.sway,
      crisp: crispOf(),
    };
  }
  const ps = puckScreen(),
    H = innerHeight;
  // contact: first segment moving upward that passes through the hit zone
  let ci = -1;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1],
      b = pts[i];
    if (b.y < a.y - 0.5 && segDist(a, b, ps) < ps.r) {
      ci = i;
      break;
    }
  }
  if (ci < 0) return null;
  // lowest point of the stroke leading into contact (start of the up-stroke)
  let lo = ci;
  for (let i = ci; i >= 0; i--) {
    if (pts[i].y >= pts[lo].y) lo = i;
    if (pts[lo].y - pts[i].y > 24) break;
  }
  // slap: a real down-stroke into that low point, quick, then a sharp turn upward
  let slap = false,
    wound = 0,
    top = lo;
  for (let i = lo; i >= 0; i--) {
    if (pts[i].y < pts[top].y) top = i;
    if (pts[lo].t - pts[i].t > 450) break;
  }
  const down = { x: pts[lo].x - pts[top].x, y: pts[lo].y - pts[top].y },
    downLen = Math.hypot(down.x, down.y);
  if (
    down.y > Math.max(28, H * 0.035) &&
    down.y > Math.abs(down.x) * 0.5 &&
    pts[ci].t - pts[lo].t < 260
  ) {
    const end = pts[pts.length - 1],
      up = { x: end.x - pts[lo].x, y: end.y - pts[lo].y },
      upLen = Math.hypot(up.x, up.y);
    const cos = (down.x * up.x + down.y * up.y) / (downLen * upLen || 1);
    if (upLen > downLen * 0.8 && cos < -0.25) {
      slap = true;
      // power follows what the gauge showed (live down-stroke depth), falling back to this stroke's
      wound = Math.max(windup.level, Math.min(1, downLen / (H * WINDUP_FULL)));
    }
  }
  if (charge.pull && windup.level > 0.05) {
    slap = true;
    wound = windup.level;
  }
  if (live) return { slap };
  // power: peak speed over ~40ms windows around contact
  const t0 = pts[ci].t - 90,
    t1 = pts[ci].t + 90;
  let peak = 0;
  for (let i = 0; i < pts.length; i++) {
    if (pts[i].t < t0 || pts[i].t > t1) continue;
    for (let j = i + 1; j < pts.length; j++) {
      const dt = pts[j].t - pts[i].t;
      if (dt < 35) continue;
      peak = Math.max(
        peak,
        pts[i].y - pts[j].y > 0
          ? (Math.hypot(pts[j].x - pts[i].x, pts[j].y - pts[i].y) / dt) * 1000
          : 0,
      );
      break;
    }
  }
  if (!peak) {
    const a = pts[Math.max(0, ci - 1)],
      b = pts[pts.length - 1];
    peak = (Math.hypot(b.x - a.x, b.y - a.y) / Math.max(16, b.t - a.t)) * 1000;
  }
  return {
    contact: pts[ci],
    release: pts[pts.length - 1],
    wrist: false,
    pxs: peak,
    bow: bowOf(lo),
    slap,
    pull: charge.pull,
    snap: false,
    charge: wound,
    pure: slap && inSweet(wound, 'slap'),
    sway: slap ? swayNow() : 0,
    crisp: crispOf(),
  };
}
/** How crisp the last forward stroke was: its speed over the middle of its rise (the start is the finger
 *  setting off, the end is it stopping to pick a height), and how straight it ran. */
export function crispOf() {
  const end = pts[pts.length - 1];
  let lo = pts.length - 1;
  for (let i = lo; i >= 0; i--) if (pts[i].y > pts[lo].y) lo = i;
  const rise = pts[lo].y - end.y;
  if (rise < 20) return 0;
  // the last sample still below each mark, so a resting finger's wobble before the flick doesn't count
  let a = lo,
    b = lo;
  for (let i = lo; i < pts.length; i++) {
    if (pts[i].y >= pts[lo].y - rise * 0.15) a = i;
    if (pts[i].y >= pts[lo].y - rise * 0.8) b = i;
  }
  if (b === a) b = Math.min(pts.length - 1, a + 1);
  const d = Math.hypot(pts[b].x - pts[a].x, pts[b].y - pts[a].y),
    ms = Math.max(8, pts[b].t - pts[a].t);
  return crispness(((d / ms) * 1000) / innerHeight, bowOf(a));
}
/** Sideways bow of the stroke from sample `lo` to release, relative to its chord (curve). */
export function bowOf(lo: number) {
  const A = pts[lo],
    B = pts[pts.length - 1],
    cx = B.x - A.x,
    cy = B.y - A.y,
    cl = Math.hypot(cx, cy) || 1;
  let bow = 0;
  for (let i = lo; i < pts.length; i++) {
    const d = (cx * (pts[i].y - A.y) - cy * (pts[i].x - A.x)) / cl;
    if (Math.abs(d) > Math.abs(bow)) bow = d;
  }
  bow = bow / cl;
  if (Math.abs(bow) < 0.05 || cl < 40) bow = 0;
  return THREE.MathUtils.clamp(bow, -0.45, 0.45);
}

export const ray = new THREE.Raycaster(),
  goalPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
/** Past the gold band: a needle over the puck, swinging the way the aim is swaying. */
export const NEEDLE = { from: 78, to: 132, swing: 0.7 };
function drawNeedle(x: number, y: number) {
  if (G.activeId === null || saucerArmed()) return;
  const lv = charge.wrist ? chargeNow() : windup.level;
  if (L.throw || lv <= KINDS[kindNow()].hi) return;
  const a = swayNow() * NEEDLE.swing,
    at = (d: number, b = a) => [x + Math.sin(b) * d, y - Math.cos(b) * d] as const;
  tg.lineCap = 'round';
  for (const [w, color] of [
    [9, '#000a'],
    [5, '#ff4a2a'],
  ] as const) {
    tg.lineWidth = w;
    tg.strokeStyle = color;
    tg.beginPath();
    tg.moveTo(...at(NEEDLE.from));
    tg.lineTo(...at(NEEDLE.to));
    // straight on: a tick to line it up with
    tg.moveTo(...at(NEEDLE.to + 10, 0));
    tg.lineTo(...at(NEEDLE.to + 16, 0));
    tg.stroke();
  }
}
export function drawTrail() {
  const now = performance.now();
  G.trailPts = G.trailPts.filter((p) => now - p.t < 450);
  tg.clearRect(0, 0, innerWidth, innerHeight);
  if (state.phase === 'ready') {
    const ps = puckScreen();
    drawBounds(tg, ps.x, ps.y, G.activeId !== null);
    drawNeedle(ps.x, ps.y);
  }
  if (G.trailPts.length < 2) return;
  // one solid colour, older segments thinner: drawn opaque and faded as a whole by the canvas's
  // CSS opacity. Per-segment alpha stacked up where round caps overlap, which beaded the line into
  // blobs on phones (they deliver many short coalesced segments)
  tg.lineCap = 'round';
  tg.lineJoin = 'round';
  tg.strokeStyle = G.trailColor;
  for (let i = 1; i < G.trailPts.length; i++) {
    const a = G.trailPts[i - 1],
      b = G.trailPts[i],
      f = 1 - (now - b.t) / 450;
    tg.lineWidth = 1 + f * 11;
    tg.beginPath();
    tg.moveTo(a.x, a.y);
    tg.lineTo(b.x, b.y);
    tg.stroke();
  }
}
