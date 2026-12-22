// The swinging tires mini game (run.ts, mode 'tires'): tires on chains in front of the driveway net,
// swinging opposite ways, and one shot has to go through them all.
import * as THREE from 'three';
import { noise } from './audio';
import { L, levelGroup, proj, state } from './level';
import { wake } from './loop';
import { markImpact } from './spot';
import { world } from './physics';

export const TIRES = {
  first: 2, // tires in the first round...
  most: 5, // ...and the last
  tries: 5, // a round
  R: 0.34, // ring radius, and the rubber's: the hole is R - tube across each way
  tube: 0.1,
  z: 2.7, // the front one, and the gap between them
  gap: 0.6,
  reach: 0.4, // how far each swings either side
  pivot: 2.75, // height of the beam
  aim: 0.7, // they hang along the path of a shot this high at the net, at this speed (m/s)
  speed: 24,
  // Speeds are random, but each tire swings a whole number of times in `cycle` seconds, so twice a cycle
  // they all pass through the middle together: there's always a gap coming, however many there are.
  cycle: 12,
  swings: [2, 6],
};
/** The driveway clutter's tire, as a mesh in its own XY plane. */
export function tireMesh(R: number, tube: number) {
  const m = new THREE.Mesh(
    new THREE.TorusGeometry(R, tube, 16, 40),
    new THREE.MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.85 }),
  );
  m.castShadow = true;
  return m;
}
interface Tire {
  arm: THREE.Group; // turns about the beam
  z: number;
  len: number;
  swings: number;
  dir: 1 | -1;
  x: number;
  y: number;
}
let tires: Tire[] = [],
  rig: THREE.Group | null = null,
  t0 = 0,
  prevZ: number | null = null;
export const tireCount = () => tires.length;
/** A new level: the old ones went with the old scene. */
export function clearTires() {
  rig?.removeFromParent();
  rig = null;
  tires = [];
  prevZ = null;
}
export function buildTires(n: number) {
  clearTires();
  rig = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: 0x8b9097, roughness: 0.4, metalness: 0.7 }),
    bar = (a: THREE.Vector3, b: THREE.Vector3, r: number) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, a.distanceTo(b), 10), steel);
      m.position.copy(a).lerp(b, 0.5);
      m.quaternion.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, b.clone().sub(a).normalize());
      m.castShadow = true;
      return m;
    },
    V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z),
    { pivot, z: front, gap } = TIRES,
    ends = [front + 0.4, front - (TIRES.most - 1) * gap - 0.2];
  // a swing-set frame: a beam over the lane on splayed legs
  rig.add(bar(V(0, pivot, ends[0]), V(0, pivot, ends[1]), 0.035));
  for (const z of ends)
    for (const s of [-1, 1]) rig.add(bar(V(0, pivot, z), V(s * 1.45, 0, z), 0.03));
  const [lo, hi] = TIRES.swings;
  let last = 0;
  for (let i = 0; i < n; i++) {
    const z = front - i * gap,
      f = (L.dist - z) / L.dist,
      T = L.dist / TIRES.speed,
      y = TIRES.aim * f + 0.5 * 9.81 * T * T * f * (1 - f),
      len = pivot - y,
      arm = new THREE.Group(),
      tire = tireMesh(TIRES.R, TIRES.tube);
    // neighbours never share a speed
    let swings = last;
    while (swings === last) swings = lo + Math.floor(Math.random() * (hi - lo + 1));
    last = swings;
    tire.position.y = -len;
    arm.position.set(0, pivot, z);
    arm.add(tire);
    for (const s of [-1, 1]) arm.add(bar(V(0, 0, 0), V(s * 0.16, -len + TIRES.R + 0.02, 0), 0.008));
    rig.add(arm);
    tires.push({ arm, z, len, swings, dir: i % 2 ? -1 : 1, x: 0, y });
  }
  levelGroup.add(rig);
  t0 = performance.now();
  swingTires();
  wake();
}
/** Each frame: a pendulum that never runs down. */
export function swingTires() {
  const t = (performance.now() - t0) / 1000 / TIRES.cycle;
  for (const w of tires) {
    w.x = w.dir * TIRES.reach * Math.sin(2 * Math.PI * w.swings * t);
    const a = Math.asin(w.x / w.len);
    w.arm.rotation.z = a;
    w.y = TIRES.pivot - w.len * Math.cos(a);
  }
}
/** Called when the last tire is cleared: hud.ts resolve, passed in by run.ts so neither imports a cycle. */
let onThrough = () => {};
export const whenThrough = (fn: () => void) => (onThrough = fn);
// Swept against each tire's plane, so a hard shot can't skip one: through the hole, off the rubber, or
// past the outside of it.
world.addEventListener('postStep', () => {
  if (!tires.length || !proj || state.phase === 'ready') return void (prevZ = null);
  const p = proj.position,
    v = proj.velocity,
    r = proj.radius,
    was = prevZ;
  prevZ = p.z;
  if (was === null || v.z >= 0 || state.hitTire) return;
  for (const w of tires) {
    if (was <= w.z || p.z > w.z) continue;
    const dx = p.x - w.x,
      dy = p.y - w.y,
      d = Math.hypot(dx, dy);
    if (d < TIRES.R - TIRES.tube - r * 0.5) {
      state.through++;
      noise(0.05, 500, 0.15);
      if (state.through === tires.length && state.phase === 'flying') {
        state.scored = state.crossed = true;
        state.scoreX = p.x;
        state.scoreY = p.y;
        onThrough();
      }
    } else if (d < TIRES.R + TIRES.tube + r) {
      const hard = -v.z;
      state.hitTire = true;
      p.z = prevZ = w.z + TIRES.tube + r;
      v.z = hard * 0.3;
      v.x = v.x * 0.5 + (dx / d) * hard * 0.12;
      v.y = v.y * 0.5 + (dy / d) * hard * 0.12;
      noise(0.09, 260, Math.min(0.9, hard * 0.05));
      markImpact();
    }
    return;
  }
});
