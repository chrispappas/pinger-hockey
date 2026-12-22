// Public API used by the UI, and ?ad auto-play.
import { S } from '../store';
import { G } from './shared';
import { LEVELS } from './levels';
import { skipToNext, updateStats } from './hud';
import { CHARGE_MS, beginCharge, charge, finish, pts, puckScreen, sample, toScreen } from './input';
import { FOLLOW, HIGH_Y } from './shot';
import { L, buildLevel, levelGroup, projMesh, state } from './level';
import { wake } from './loop';
import { renderer } from './renderer';
import { frameCamera, moveSpot, resetProj } from './spot';
import { buildStick, stick } from './stick';
import { mountTune } from './tune';
export { SCENE_SKIN, stickIcon } from './stick';

// ---------- Public API (used by the UI) ----------
export function setLevel(i: number) {
  buildLevel(i);
  state.streak = 0;
  updateStats();
}
/** The move button: go to a new spot (a new stall in the locker room) between shots. */
export function newSpot() {
  if (state.phase !== 'ready' || G.activeId !== null || S.run.value) return;
  moveSpot();
  wake();
}
export function rebuildLevel() {
  buildLevel(S.level.value);
}
export function rebuildStick() {
  if (stick) {
    levelGroup.remove(stick.g);
    buildStick();
  }
}
export function start() {
  addEventListener('keydown', (e) => {
    if (e.key !== ' ' && e.key !== 'r') return;
    if (state.phase !== 'ready') skipToNext();
    if (state.phase === 'ready' || (state.phase === 'flying' && !S.run.value)) resetProj();
  });
  addEventListener('resize', () => {
    renderer.setSize(innerWidth, innerHeight);
    wake();
    if (L) frameCamera();
  });
  if (!AD) mountTune();
  if (AD) {
    document.body.classList.add('ad');
    if (AD.hand === 'L' || AD.hand === 'R') S.hand.value = AD.hand;
    buildLevel(AD.level);
    if (AD.bare) {
      projMesh.visible = false;
      return;
    }
    wake();
    void adLoop();
    return;
  }
  buildLevel(S.level.value);
  updateStats();
  wake(); // the hint stays up until the third shot (shoot)
}

// ?ad=<level>: no UI, no sound, the game plays itself: a swipe every few seconds at a random
// corner, sometimes a slapper. Used by ad.html for the wpghockey.ca banner.
export const AD = (() => {
  const q = new URLSearchParams(location.search).get('ad');
  return q === null
    ? null
    : {
        level: Math.max(0, Math.min(LEVELS.length - 1, +q || 0)),
        tilt: +(new URLSearchParams(location.search).get('tilt') ?? 0) || 0,
        hand: new URLSearchParams(location.search).get('hand'), // ?hand=L|R: for scene captures
        bare: new URLSearchParams(location.search).has('bare'), // ?bare: no stick or puck (menu cards)
      };
})();
export const frame = () => new Promise((r) => requestAnimationFrame(r));
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export async function adSwipe() {
  const ps = puckScreen(),
    H = innerHeight,
    corner = [-1, 1][Math.floor(Math.random() * 2)],
    aimY = L.goalH * (0.35 + Math.random() * 0.45),
    aim = toScreen(corner * L.goalW * (0.3 + Math.random() * 0.12), L.goalH / 2, 0),
    slap = Math.random() < 0.3,
    // swipe speed for ~70% of the level's max (the engine maps px/s over screen height to m/s)
    pxs = (0.7 * L.maxSpeed * H) / 4.5 / (L.speedScale ?? 1),
    path = [];
  // slappers sweep up through the puck from below; wristers start on it, pre-charged
  const start = slap ? { x: ps.x - corner * 10, y: ps.y + H * 0.05 } : { x: ps.x, y: ps.y };
  if (slap)
    path.push({ x: start.x, y: start.y - H * 0.16, dt: 0 }, { x: start.x, y: start.y, dt: 120 });
  else path.push({ x: start.x, y: start.y, dt: 0 });
  // up through the puck toward the aim point; the follow-through's length picks the height
  const follow = (FOLLOW.low + (aimY / (L.goalH * HIGH_Y)) * (FOLLOW.high - FOLLOW.low)) * H,
    dl = Math.hypot(aim.x - ps.x, aim.y - ps.y) || 1,
    end = { x: ps.x + ((aim.x - ps.x) / dl) * follow, y: ps.y + ((aim.y - ps.y) / dl) * follow },
    len = Math.hypot(end.x - start.x, end.y - start.y),
    n = 8;
  for (let i = 1; i <= n; i++)
    path.push({
      x: start.x + ((end.x - start.x) * i) / n,
      y: start.y + ((end.y - start.y) * i) / n,
      dt: (len / pxs / n) * 1000,
    });
  let t = performance.now();
  const ev = (p: { x: number; y: number; dt: number }) => ({
    clientX: p.x,
    clientY: p.y,
    timeStamp: (t += p.dt),
    pointerId: 1,
  });
  G.activeId = 1;
  pts.length = 0;
  G.trailPts = [];
  G.trailColor = slap ? '#ffd400' : '#fff';
  charge.wrist = charge.on = false;
  if (!slap) beginCharge({ ...start, t }, performance.now() - CHARGE_MS * 0.75);
  for (const p of path) {
    sample(ev(p));
    wake();
    await frame();
  }
  finish();
}
export async function adLoop() {
  await sleep(900 + Math.random() * 900); // the three panels drift out of step
  for (;;) {
    while (state.phase !== 'ready') await sleep(100);
    await sleep(700);
    await adSwipe();
    await sleep(500);
  }
}
