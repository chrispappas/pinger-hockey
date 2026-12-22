// Game loop, scheduling, physics stepping, camera.
import * as THREE from 'three';
import type * as CANNON from 'cannon-es';
import { S } from '../store';
import { G } from './shared';
import { camHome, camTarget, syncProps } from './basement';
import { MAT, clampToGarage, floorAt, onMat } from './driveway';
import { AD } from './engine';
import { resolve } from './hud';
import {
  charge,
  chargeNow,
  drawTrail,
  kindNow,
  puckScreen,
  saucerArmed,
  toScreen,
  windup,
} from './input';
import { L, gauge, proj, projMesh, ring, state, sweetBand } from './level';
import { ROLL, STEP, world } from './physics';
import { camera } from './renderer';
import { orbit, shotSettled, spot, viewHome } from './spot';
import { SAUCER } from './shot';
import { updateHand } from './locker';
import { syncBottles } from './bottles';
import {
  HS,
  BACKSWING,
  finger,
  restBlade,
  stick,
  stickFlexing,
  stickSwinging,
  swing,
  updateStick,
} from './stick';
import { bits, updateBits } from './targets';
import { BUZZ, buzz, draw, frozen } from './punch';
import { KINDS, inSweet } from './sweet';
import { updateMark } from './mark';
import { swingTires, tireCount } from './tires';
import { updateTrail } from './trail';

// ---------- Loop ----------
export let camT = 0;
export const _cb = new THREE.Vector3(),
  _cl = new THREE.Vector3(),
  _cp = new THREE.Vector3(),
  _ct = new THREE.Vector3(),
  chase: { w: number; c?: { x: number; y: number; z: number } } = { w: 0 };
export const clock = new THREE.Clock();
export let prevZ = 0;
// ---------- Loop scheduling: sleep when nothing moves (battery) ----------
// The loop stops once the puck is set, the stick is at rest, the camera has settled and the
// trails have faded. Input, level changes, resets and resizes wake it.
export let running = false,
  quietFrames = 0;
export function wake() {
  quietFrames = 0;
  if (running) return;
  running = true;
  clock.getDelta(); // don't count the sleep as one huge frame
  requestAnimationFrame(tick);
}
/** Straight back to the set-up view: the next shot is starting now (skipToNext, hud.ts). */
export function cutCamera() {
  chase.w = sideCam.w = lobLook = 0;
  camera.position.copy(viewHome());
  camera.lookAt(orbit(_cl.copy(camTarget), G.viewYaw));
  camera.updateMatrixWorld();
}
export const _camErr = new THREE.Vector3();
// a resting body jitters ~0.01 m/s in contact; below these it counts as settled
export const moving = (b: CANNON.Body) =>
  b.velocity.lengthSquared() > 0.0025 || b.angularVelocity.lengthSquared() > 0.04;
export const dinoMoving = () =>
  (!!G.dino && moving(G.dino)) ||
  (!!G.spareStick?.loose && moving(G.spareStick.body)) ||
  (!!G.speedClock?.body && moving(G.speedClock.body)) ||
  G.bottles?.some(moving);
export function isQuiet() {
  if (
    state.phase !== 'ready' ||
    finger.on ||
    charge.on ||
    S.help.value ||
    stickFlexing() ||
    stickSwinging() ||
    G.trailPts.length ||
    G.trPts.length ||
    chase.w > 0.001 ||
    sideCam.w > 0.001
  )
    return false;
  if (stick && stick.cur.distanceToSquared(restBlade()) > 1e-8) return false;
  if (_camErr.copy(camera.position).sub(viewHome()).lengthSq() > 1e-8) return false;
  if (dinoMoving() || G.dino?.mad || tireCount()) return false;
  if (bits.length) return false;
  return true;
}
export function next() {
  quietFrames = isQuiet() ? quietFrames + 1 : 0;
  if (quietFrames > 20) {
    running = false;
    ring.material.opacity = 0.6; // freeze the pulse at a visible level
    draw();
    return;
  }
  requestAnimationFrame(tick);
}
// ?perf: a small readout of frame rate, physics cost per frame and the last shot's flight time
// against what its speed says it should be (is a shot that looks slow the game, or the device?)
export const PERF = new URLSearchParams(location.search).has('perf');
export let perfEl: HTMLDivElement | null = null,
  perfTxt: HTMLDivElement | null = null,
  perfN = 0,
  perfDt = 0,
  perfPh = 0;
export let perfShot: {
    at: number;
    sim: number;
    frames: number;
    worst: number;
    done: boolean;
  } | null = null,
  perfHead = '';
export const perfShots: string[] = [];
export function perfFrame(raw: number, ms: number, dt: number) {
  if (!perfEl) {
    perfEl = document.createElement('div');
    perfEl.style.cssText =
      'position:fixed;left:50%;transform:translateX(-50%);top:64px;z-index:99;font:12px/1.3 monospace;color:#0f0;background:#000c;padding:4px 6px;border-radius:4px;white-space:pre;max-width:96vw;overflow:hidden';
    const txt = document.createElement('div'),
      btn = document.createElement('button');
    btn.textContent = 'Copy';
    btn.style.cssText =
      'margin-top:4px;font:12px monospace;color:#000;background:#0f0;border:0;border-radius:3px;padding:3px 10px';
    btn.onclick = () => {
      const t = txt.textContent + '\n' + navigator.userAgent;
      (navigator.clipboard?.writeText(t) ?? Promise.reject()).then(
        () => (btn.textContent = 'Copied'),
        () => (btn.textContent = 'Copy failed'),
      );
      setTimeout(() => (btn.textContent = 'Copy'), 1500);
    };
    perfEl.append(txt, btn);
    perfTxt = txt;
    document.body.appendChild(perfEl);
  }
  // per shot, until it reaches the goal line: game time vs wall time, frames, the worst frame
  if (state.phase === 'flying') {
    if (!perfShot || perfShot.at !== state.shotAt)
      perfShot = { at: state.shotAt, sim: 0, frames: 0, worst: 0, done: false };
    if (perfShot && !perfShot.done) {
      perfShot.sim += dt;
      perfShot.frames++;
      perfShot.worst = Math.max(perfShot.worst, raw);
      if (state.planeAt) {
        perfShot.done = true;
        const P = proj.position;
        perfShots.unshift(
          `${(state.shotSpeed * 3.6).toFixed(0)} km/h ${state.shotType}: ${(state.planeAt - state.shotAt).toFixed(0)} ms wall, ` +
            `${(perfShot.sim * 1000).toFixed(0)} ms game, ${((spot.r / state.shotSpeed) * 1000).toFixed(0)} ideal; ` +
            `${perfShot.frames} frames, worst ${(perfShot.worst * 1000).toFixed(0)} ms; ` +
            `now ${proj.velocity.length().toFixed(1)} m/s at (${P.x.toFixed(1)},${P.y.toFixed(1)})`,
        );
        perfShots.length = Math.min(perfShots.length, 8);
      }
    }
  }
  perfN++;
  perfDt += raw;
  perfPh += ms;
  if (perfN >= 20) {
    perfHead = `${L.id} · ${(perfN / perfDt).toFixed(0)} fps · physics ${(perfPh / perfN).toFixed(1)} ms/frame`;
    perfN = perfDt = perfPh = 0;
  }
  perfTxt!.textContent = [perfHead, ...perfShots].join('\n');
}
// fixed steps, run until the game has caught up with the clock. (cannon's own catch-up mode,
// world.step(STEP, dt, max), bails out once a frame's stepping takes longer than one STEP of wall
// time: ~1 ms at 960 Hz, so it dropped most of every frame and shots crawled at a fraction of their
// real speed, worst on phones.) Capped at 0.1 s of game time per frame.
export let physAcc = 0;
// A freeze (punch.ts) stops it short and drops the time it lasts, so the shot carries on from there.
export function stepWorld(dt: number) {
  if (frozen()) return void (physAcc = 0);
  physAcc += dt;
  let n = 0;
  while (physAcc >= STEP && n < 104) {
    world.step(STEP);
    physAcc -= STEP;
    n++;
    if (frozen()) physAcc = 0; // rang the iron
  }
  if (n >= 104) physAcc = 0;
}
export function tick() {
  const raw = clock.getDelta(),
    dt = Math.min(raw, 0.1);
  prevZ = proj.position.z;
  // physics only runs while a shot is live or a prop is still settling; a set puck needs none
  if (state.phase !== 'ready' || dinoMoving()) {
    const t0 = PERF ? performance.now() : 0;
    stepWorld(dt);
    if (PERF) perfFrame(raw, performance.now() - t0, dt);
    clampToGarage();
  }
  // rolling / sliding resistance when on the floor
  const p = proj.position,
    v = proj.velocity;
  if (p.y < floorAt(p) + proj.restY + 0.006) {
    const k = proj.kind === 'puck' && onMat(p) ? MAT.roll : ROLL[proj.kind][L.floor],
      hs = Math.hypot(v.x, v.z);
    if (hs > 0) {
      const ns = Math.max(0, hs - k * dt);
      v.x *= ns / hs;
      v.z *= ns / hs;
    }
    if (proj.kind === 'ball') {
      proj.angularVelocity.scale(1 - Math.min(1, k * dt * 0.5), proj.angularVelocity);
    }
  }
  // goal detection: crossed the goal line inside the frame

  if (state.phase === 'flying') {
    state.shotT += dt;
    const sp = v.length();
    // the call (card + horn) lands with the camera stop (see shotSettled)
    if (!state.planeAt && p.z < 0) {
      state.planeAt = performance.now();
      state.planeX = p.x;
      state.planeY = p.y;
    }
    // off the iron / tutor and heading back out (or 0.3s after a post still not in), or stopped dead: call it now
    if (state.hitTutor && !state.scored && !state.hitPost && v.z > 0.3) resolve();
    else if (state.hitPost && !state.scored && (v.z > 0.5 || state.shotT - state.postT > 0.3))
      resolve();
    else if (!state.scored && state.shotT > 0.6 && sp < 0.15) resolve();
    // a run doesn't wait for a clear miss to play out
    else if (
      S.run.value &&
      !state.hitPost &&
      (state.softTarget ||
        state.hitTire ||
        (state.planeAt && performance.now() - state.planeAt > 60))
    )
      resolve();
    else if (shotSettled()) resolve();
  }
  drawTrail();
  updateTrail();
  updateMark();
  updateBits(dt);
  syncProps();
  swingTires();
  syncBottles();
  updateStick();
  if (L.throw) updateHand(spot.x, spot.z, spot.a, charge.wrist ? chargeNow() : 0);
  projMesh.position.copy(p);
  projMesh.quaternion.copy(proj.quaternion);
  ring.visible = state.phase === 'ready' && !AD?.bare;
  // sit on the visible floor under the puck (the driveway mat is raised), plus a hair
  // round the ball at its middle when it's held up in front of you (locker room), else on the floor
  ring.position.set(p.x, L.throw && state.phase === 'ready' ? p.y : floorAt(p) + 0.003, p.z);
  ring.material.opacity = 0.35 + 0.3 * Math.sin(performance.now() / 250);
  updateGauge();
  // camera holds still 1.5 s after the shot's first impact
  // (iron, net, tutor, dino), or after crossing the goal-mouth plane untouched; resumes on the next setup
  if (state.phase === 'ready') camT = 0;
  else camT += dt;
  if ((state.phase === 'done' && !state.scored) || (state.phase !== 'ready' && shotSettled())) {
    draw();
    next();
    return;
  }
  // subtle camera follow
  const followOn = S.followOn.value,
    follow = state.phase === 'flying' && followOn ? 0.12 : 0;
  const base = orbit(_cb.set(camHome.x + (p.x - spot.x) * follow, camHome.y, camHome.z), G.viewYaw),
    look = orbit(
      _cl.set(camTarget.x + (p.x - spot.x) * (followOn ? 0.15 : 0), camTarget.y, camTarget.z),
      G.viewYaw,
    );
  // slapper wind-up: ease the camera back and up with the backswing so the stick stays in shot
  const ws = swing / BACKSWING.max;
  if (ws > 0) {
    _cw.copy(camHome).sub(camTarget).setY(0).normalize();
    base.addScaledVector(_cw, WINDUP_CAM.back * ws);
    base.y += WINDUP_CAM.up * ws;
  }
  // saucer cam: step out to the blade's heel side and up, so the arc shows side-on instead of
  // flattening into a straight line from behind
  const wantSide =
    followOn &&
    state.shotType === 'saucer' &&
    (state.phase === 'flying' || performance.now() - (state.doneAt || 0) < 900);
  sideCam.w += ((wantSide ? 1 : 0) - sideCam.w) * (wantSide ? 0.06 : 0.04);
  if (sideCam.w > 0.001) {
    base.x += -HS() * SAUCER_CAM.side * sideCam.w;
    base.y += SAUCER_CAM.up * sideCam.w;
    look.y += SAUCER_CAM.lookUp * sideCam.w;
    look.x += -HS() * SAUCER_CAM.side * SAUCER_CAM.lookSide * sideCam.w; // keep the net in frame
  }
  // slapper chase cam: swoop in behind the puck and ride it to the net, then ease back
  // chase only slappers predicted to score; once it's past the line, hold on the spot it crossed
  const pr = state.predict,
    crossed = pr && p.z < 0.05;
  const wantChase =
    followOn &&
    pr &&
    state.shotType === 'slap' &&
    state.shotSpeed > 25 &&
    (state.phase === 'flying' || performance.now() - (state.doneAt || 0) < 900);
  chase.w += ((wantChase ? 1 : 0) - chase.w) * (wantChase ? 0.12 : 0.06);
  if (chase.w > 0.001) {
    if (pr) chase.c = pr;
    if (crossed || !pr) {
      const c = chase.c || pr || p;
      _cp.set(c.x * 0.6, c.y + 0.35, 1.5);
      _ct.set(c.x * 0.8, c.y, -0.2);
    } else {
      const ahead = Math.max(0.6, Math.min(1.1, p.z + 0.6));
      _cp.set(p.x * 0.8, p.y + 0.18 + 0.2 * ahead, p.z + ahead);
      _ct.set(p.x + (pr.x - p.x) * 0.5, p.y + (pr.y - p.y) * 0.5 + 0.02, Math.min(p.z - 1, -0.2));
    }
    base.lerp(_cp, chase.w);
    look.lerp(_ct, chase.w);
  }
  // a lob leaves the top of the screen: tip the view up after it, and back down with it to the net
  const up =
    followOn && state.shotType === 'lob' && state.phase === 'flying' && !state.planeAt
      ? Math.max(0, p.y - LOB_CAM.from)
      : 0;
  lobLook += (up - lobLook) * 0.12;
  if (lobLook > 0.01) look.y += lobLook * LOB_CAM.tip;
  camera.position.lerp(base, chase.w > 0.001 ? 0.35 : 0.08);
  camera.lookAt(look);
  if (AD?.tilt) camera.rotateX(AD.tilt); // ?tilt=: pitch the ad camera (negative looks down)
  draw();
  next();
}

// Wrist-shot charge gauge: an arc over the ring filling clockwise (seen from the shooter) from the
// bottom; blue → red, and from GAUGE_SHAKE on the ring trembles like it can barely hold it
export const GAUGE_SHAKE = 0.9,
  GAUGE_PX = 64;
// blue rising through purple to red (RGB blend), full = a hotter red
const _cold = new THREE.Color(0x1e78ff),
  _hot = new THREE.Color(0xff2020),
  _max = new THREE.Color(0xff0a00),
  _saucer = new THREE.Color(0x22dd66),
  _lob = new THREE.Color(0xb06cff),
  _sweet = new THREE.Color(0xffd400);
// the saucer cue: the gauge turns green and this label floats over the puck while one is armed
let sauceEl: HTMLDivElement | null = null,
  // ...and while a wrister is held, a faint arrow shows which way to slide out for one
  heelEl: HTMLDivElement | null = null,
  // ...and the other way for a lob
  lobEl: HTMLDivElement | null = null;
let wasGold = false;
export function updateGauge() {
  // the help overlay shows a demo: a fill that loops, holding full (and shaking) for a beat
  const lv = S.help.value
    ? Math.min(1, (performance.now() % 2600) / 2000)
    : charge.wrist
      ? chargeNow()
      : G.activeId !== null
        ? windup.level
        : 0;
  gauge.visible = ring.visible && lv > 0;
  // while it's in use the ring grows so its rim shows around a thumb (GAUGE_PX outer radius)
  let sc = 1;
  if (gauge.visible) {
    const r1 = (gauge.userData as { r1: number }).r1,
      a = toScreen(ring.position.x - r1, ring.position.y, ring.position.z),
      b = toScreen(ring.position.x + r1, ring.position.y, ring.position.z);
    sc = Math.max(1, GAUGE_PX / (Math.abs(b.x - a.x) / 2 || 1));
  }
  ring.scale.setScalar(sc);
  gauge.scale.setScalar(sc);
  sweetBand.scale.setScalar(sc);
  sweetBand.visible = gauge.visible && !L.throw;
  const kind = S.help.value ? 'wrist' : kindNow(),
    b = sweetBand.userData as { r0: number; r1: number; kind: string };
  if (b.kind !== kind) {
    b.kind = kind;
    const { lo, hi } = KINDS[kind];
    sweetBand.geometry.dispose();
    sweetBand.geometry = new THREE.RingGeometry(
      b.r0,
      b.r1,
      16,
      1,
      (1.5 - hi * 2) * Math.PI,
      (hi - lo) * 2 * Math.PI,
    );
  }
  sweetBand.position.copy(ring.position);
  sweetBand.position.y += 0.001;
  if (!gauge.visible) {
    sauceEl?.classList.remove('on');
    heelEl?.classList.remove('on');
    lobEl?.classList.remove('on');
    return;
  }
  const u = gauge.userData as { r0: number; r1: number; fill: number };
  const fill = Math.round(lv * 96) / 96;
  if (fill !== u.fill) {
    u.fill = fill;
    // local +y is world -z (away); local angle 3π/2 is the near (bottom) side, decreasing = clockwise
    const len = fill * Math.PI * 2;
    gauge.geometry.dispose();
    gauge.geometry = new THREE.RingGeometry(u.r0, u.r1, 64, 1, (3 * Math.PI) / 2 - len, len);
  }
  gauge.material.color.copy(_cold).lerp(_hot, Math.min(1, lv / GAUGE_SHAKE));
  if (lv >= 1) gauge.material.color.copy(_max);
  const gold = inSweet(lv, kind);
  if (gold) gauge.material.color.copy(_sweet);
  const armed = G.activeId !== null ? saucerArmed() : null;
  if (armed) {
    gauge.material.color.copy(armed === 'lob' ? _lob : _saucer);
    sweetBand.visible = false; // a saucer's gauge is its distance
  }
  // felt as well as seen: a thumb covers most of the ring
  if (gold && !wasGold && !armed && G.activeId !== null) buzz(BUZZ.band);
  wasGold = gold;
  if (armed || sauceEl) {
    if (!sauceEl) {
      sauceEl = document.createElement('div');
      sauceEl.id = 'saucer-cue';
      document.body.appendChild(sauceEl);
    }
    const ps = puckScreen();
    sauceEl.style.left = `${ps.x}px`;
    sauceEl.style.top = `${ps.y - GAUGE_PX - 30}px`;
    if (armed) {
      sauceEl.textContent = armed.toUpperCase();
      sauceEl.classList.toggle('lob', armed === 'lob');
    }
    sauceEl.classList.toggle('on', !!armed);
  }
  const holding = G.activeId !== null && charge.on && charge.wrist && lv >= SAUCER.hold;
  if (holding || heelEl) {
    if (!heelEl) {
      heelEl = document.createElement('div');
      heelEl.className = 'heel-arrow';
      heelEl.innerHTML = '<span>↑</span><small>saucer</small>';
      document.body.appendChild(heelEl);
      lobEl = document.createElement('div');
      lobEl.className = 'heel-arrow lob';
      lobEl.innerHTML = '<span>↑</span><small>lob</small>';
      document.body.appendChild(lobEl);
    }
    const ps = puckScreen(),
      a = HS() * (Math.PI / 2), // slide out this way, then hook forward (saucerJ)
      d = GAUGE_PX + 34;
    heelEl.style.left = `${ps.x + Math.sin(a) * d}px`;
    heelEl.style.top = `${ps.y - Math.cos(a) * d}px`;
    heelEl.style.setProperty('--rot', `${a}rad`);
    heelEl.classList.toggle('on', holding && !L.throw);
    lobEl!.style.left = `${ps.x - Math.sin(a) * d}px`;
    lobEl!.style.top = `${ps.y - Math.cos(a) * d}px`;
    lobEl!.style.setProperty('--rot', `${-a}rad`);
    lobEl!.classList.toggle('on', holding && proj.kind === 'puck' && !L.throw);
  }
  gauge.material.opacity = 0.95;
  gauge.position.copy(ring.position);
  gauge.position.y += 0.002;
  if (lv >= GAUGE_SHAKE) {
    const k = (0.25 + (0.75 * (lv - GAUGE_SHAKE)) / (1 - GAUGE_SHAKE)) * u.r0 * 0.18 * sc;
    const dx = (Math.random() - 0.5) * 2 * k,
      dz = (Math.random() - 0.5) * 2 * k;
    gauge.position.x += dx;
    gauge.position.z += dz;
    ring.position.x += dx;
    ring.position.z += dz;
  }
}

/** How far the camera eases back and up at a full slapper wind-up, metres. */
export const WINDUP_CAM = { back: 0.9, up: 0.45 };
/** How far the camera moves to the heel side and up for a saucer, metres; how far its gaze lifts
 *  (metres) and follows it sideways (fraction of `side`). */
export const SAUCER_CAM = { side: 1.4, up: 0.35, lookUp: 0.15, lookSide: 0.6 };
export const sideCam = { w: 0 };
/** Lob: above `from` metres the camera looks up by `tip` of the extra height. */
export const LOB_CAM = { from: 1, tip: 1.1 };
let lobLook = 0;
export const _cw = new THREE.Vector3();
