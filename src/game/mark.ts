// Where the last shot went: a ring where it reached the net, its path as a faint ghost to compare the
// next one with, and the miss card's one-line reason.
import * as THREE from 'three';
import { AD } from './engine';
import { L, proj, state } from './level';
import { world } from './physics';
import { scene } from './renderer';
import { targets } from './targets';

export const MARK = { in: 0x22dd66, out: 0xff7a1a, r0: 0.045, r1: 0.062, tube: 0.008, ghost: 0.35 };
let path: THREE.Vector3[] = [], // this shot, up to the first thing it met
  ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial> | null = null,
  ghost: THREE.Mesh<THREE.TubeGeometry, THREE.MeshBasicMaterial> | null = null,
  prev: THREE.Vector3 | null = null;

function drop(m: THREE.Mesh<THREE.BufferGeometry, THREE.Material> | null) {
  if (!m) return null;
  scene.remove(m);
  m.geometry.dispose();
  m.material.dispose();
  return null;
}
/** Forget the last shot (a new spot or scene: its path starts somewhere else). */
export function clearMark() {
  ring = drop(ring);
  ghost = drop(ghost);
  path = [];
  prev = null;
}
/** The shot got to the net's plane, the iron, a target or the tutor: the first of them counts. `clean`:
 *  nothing had knocked it off line on the way. */
export function markShot(p: { x: number; y: number; z: number }, clean: boolean) {
  if (L.throw || state.phase === 'ready' || state.mark) return;
  state.mark = { x: p.x, y: p.y, z: Math.max(0.02, p.z), clean };
  path.push(new THREE.Vector3(p.x, p.y, p.z));
}
world.addEventListener('postStep', () => {
  if (!proj || L.throw || state.phase === 'ready' || state.mark) return void (prev = null);
  const p = proj.position;
  if (prev && prev.z > 0 && p.z <= 0) {
    const f = prev.z / (prev.z - p.z);
    markShot(
      { x: prev.x + (p.x - prev.x) * f, y: prev.y + (p.y - prev.y) * f, z: 0 },
      !state.impactAt,
    );
    return;
  }
  (prev ??= new THREE.Vector3()).set(p.x, p.y, p.z);
  const last = path[path.length - 1];
  if (!last || last.distanceTo(prev) > 0.1) path.push(prev.clone());
});
/** Every frame: put the ring up as soon as the shot arrives, and turn it green if it goes in. */
export function updateMark() {
  if (AD || !state.mark) return;
  if (!ring) {
    ring = new THREE.Mesh(
      new THREE.RingGeometry(MARK.r0, MARK.r1, 32),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.95, depthTest: false }),
    );
    ring.renderOrder = 11;
    scene.add(ring);
  }
  ring.position.set(state.mark.x, state.mark.y, state.mark.z);
  ring.material.color.set(state.scored ? MARK.in : MARK.out);
}
/** On the next setup, swap the last ghost for the shot just taken. */
export function showGhost() {
  prev = null;
  if (AD || path.length < 2) return void (path = []);
  ghost = drop(ghost);
  if (!state.mark) ring = drop(ring); // it never got there: don't leave the shot before's ring up
  ghost = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path), 60, MARK.tube, 5),
    new THREE.MeshBasicMaterial({
      color: state.scored ? MARK.in : MARK.out,
      transparent: true,
      opacity: MARK.ghost,
      depthWrite: false,
    }),
  );
  scene.add(ghost);
  path = [];
}

export interface MissCue {
  text: string;
  way: 'high' | 'low' | 'side' | 'short' | 'soft';
}
/** Why the shot missed, in one line: how far off (cm) and which way, from the
 *  net's opening, or if it was in the net from the nearest target still up. Null when something on the way knocked it off line. */
export function missCue(): MissCue | null {
  if (L.throw) return null;
  if (state.softTarget) return { text: 'Too soft to break it', way: 'soft' };
  const m = state.mark;
  if (!m) return state.impactAt ? null : { text: 'Came up short', way: 'short' };
  if (!m.clean) return null;
  const r = proj.radius,
    up = targets.filter((t) => !t.popped);
  // how far outside the net's opening
  let ex = Math.sign(m.x) * Math.max(0, Math.abs(m.x) - (L.goalW / 2 - r)),
    ey = Math.max(0, m.y - (L.goalH - (proj.kind === 'puck' ? 0.0125 : r)));
  if (up.length && !state.hitPost && !ex && !ey) {
    // in the net but past the targets: from the edge of the nearest, straight out from its centre
    let best = Infinity;
    for (const t of up) {
      const dx = m.x - t.mesh.position.x,
        dy = m.y - t.mesh.position.y,
        d = Math.hypot(dx, dy) || 1,
        off = Math.max(0, d - t.r - r * 0.5);
      if (off >= best) continue;
      best = off;
      ex = (dx / d) * off;
      ey = (dy / d) * off;
    }
  }
  const side = Math.abs(ex) >= Math.abs(ey),
    cm = Math.max(1, Math.round(Math.abs(side ? ex : ey) * 100)),
    where = side ? (ex > 0 ? 'right' : 'left') : ey > 0 ? 'high' : 'low',
    why = state.duffed
      ? state.shotType === 'slap'
        ? 'Wound up too far · '
        : 'Held too long · '
      : '';
  return { text: `${why}${cm} cm ${where}`, way: side ? 'side' : ey > 0 ? 'high' : 'low' };
}
