// @ts-nocheck -- the simulation core is not yet typed; see the sibling modules.
// Public API used by the UI, and ?ad auto-play.
import { S } from '../store';
import { G } from './shared';
import { hideHint, updateStats } from './hud';
import { finish, pts, puckScreen, sample, toScreen } from './input';
import { L, buildLevel, levelGroup, projMesh, state } from './level';
import { wake } from './loop';
import { renderer } from './renderer';
import { frameCamera, resetProj } from './spot';
import { buildStick, stick } from './stick';
export { SCENE_SKIN, stickIcon } from './stick';

// ---------- Public API (used by the UI) ----------
export function setLevel(i) {
  buildLevel(i);
  state.streak = 0;
  updateStats();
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
    if (e.key === ' ' || e.key === 'r') resetProj();
  });
  addEventListener('resize', () => {
    renderer.setSize(innerWidth, innerHeight);
    wake();
    if (L) frameCamera();
  });
  if (AD) {
    document.body.classList.add('ad');
    if (AD.hand === 'L' || AD.hand === 'R') S.hand.value = AD.hand;
    buildLevel(AD.level);
    if (AD.bare) {
      projMesh.visible = false;
      return;
    }
    wake();
    adLoop();
    return;
  }
  buildLevel(S.level.value);
  updateStats();
  wake();
  hideHint(1000);
}

// ?ad=<level>: no UI, no sound, the game plays itself: a swipe every few seconds at a random
// corner, sometimes a slapper. Used by ad.html for the wpghockey.ca banner.
export const AD = (() => {
  const q = new URLSearchParams(location.search).get('ad');
  return q === null
    ? null
    : {
        level: Math.max(0, Math.min(2, +q || 0)),
        tilt: +(new URLSearchParams(location.search).get('tilt') ?? 0) || 0,
        hand: new URLSearchParams(location.search).get('hand'), // ?hand=L|R: for scene captures
        bare: new URLSearchParams(location.search).has('bare'), // ?bare: no stick or puck (menu cards)
      };
})();
export const frame = () => new Promise((r) => requestAnimationFrame(r));
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function adSwipe() {
  const ps = puckScreen(),
    H = innerHeight,
    corner = [-1, 1][Math.floor(Math.random() * 2)],
    aim = toScreen(
      corner * L.goalW * (0.3 + Math.random() * 0.12),
      L.goalH * (0.35 + Math.random() * 0.45),
      0,
    ),
    slap = Math.random() < 0.3,
    // swipe speed for ~70% of the level's max (the engine maps px/s over screen height to m/s)
    pxs = (0.7 * L.maxSpeed * H) / 4.5 / (L.speedScale ?? 1),
    path = [];
  const start = { x: ps.x - corner * 10, y: ps.y + H * 0.05 };
  if (slap)
    path.push({ x: start.x, y: start.y - H * 0.16, dt: 0 }, { x: start.x, y: start.y, dt: 120 });
  else path.push({ x: start.x, y: start.y, dt: 0 });
  // up through the puck toward the aim point, cut off part way like a real flick
  const end = { x: ps.x + (aim.x - ps.x) * 0.45, y: ps.y + (aim.y - ps.y) * 0.45 },
    len = Math.hypot(end.x - start.x, end.y - start.y),
    n = 8;
  for (let i = 1; i <= n; i++)
    path.push({
      x: start.x + ((end.x - start.x) * i) / n,
      y: start.y + ((end.y - start.y) * i) / n,
      dt: (len / pxs / n) * 1000,
    });
  let t = performance.now();
  const ev = (p) => ({ clientX: p.x, clientY: p.y, timeStamp: (t += p.dt), pointerId: 1 });
  G.activeId = 1;
  pts.length = 0;
  G.trailPts = [];
  G.trailColor = slap ? '#ffd400' : '#fff';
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
