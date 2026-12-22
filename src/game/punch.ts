// Impact: a beat of stillness, a camera kick and a buzz when a pure shot leaves the blade or a puck rings
// the iron. None of it moves the shot.
import { S } from '../store';
import { AD } from './engine';
import { camera, renderer, scene } from './renderer';

/** How long the game holds still, ms. Kept short: shots otherwise run at real time. */
export const FREEZE = { pure: 45, post: 60 };
/** Camera kick: pitch, radians, for a pure shot (a slapper `slap` × as much) and for the hardest post; it
 *  dies away over `decay` ms, bouncing every `period`. */
export const KICK = { pure: 0.009, slap: 1.8, post: 0.014, decay: 70, period: 110 };
/** Android only (iOS has no vibration for web pages), ms on/off. */
export const BUZZ = { band: 8, pure: 22, post: [14, 30, 26] };

const calm = matchMedia('(prefers-reduced-motion: reduce)');
let until = 0,
  kickAt = -1e9,
  kickBy = 0;
export function freeze(ms: number) {
  if (!AD) until = performance.now() + ms;
}
export const frozen = () => performance.now() < until;
export function kick(by: number) {
  if (AD || calm.matches || !S.followOn.value) return; // "camera follows" off: it never moves
  kickAt = performance.now();
  kickBy = by;
}
export const canBuzz = 'vibrate' in navigator;
export function buzz(pattern: number | number[]) {
  if (canBuzz && !AD && S.buzzOn.value) navigator.vibrate(pattern);
}
/** Draw the scene with the kick on top, leaving the camera where the game put it. */
export function draw() {
  const t = performance.now() - kickAt,
    a =
      t < KICK.decay * 6
        ? kickBy * Math.exp(-t / KICK.decay) * Math.cos((t / KICK.period) * 6.28)
        : 0;
  if (a) camera.rotateX(a);
  renderer.render(scene, camera);
  if (a) {
    camera.rotateX(-a);
    camera.updateMatrixWorld();
  }
}
