// Bullseye targets.
import * as THREE from 'three';
import { S } from '../store';
import { noise, sfx } from './audio';
import { ctx2d } from './textures';
import { L, levelGroup, proj, state } from './level';
import { wake } from './loop';
import { world } from './physics';
import { markShot } from './mark';
import { markImpact } from './spot';

// the garage wall's extent, for the face clamp in tick (null off the driveway)
// ---------- Bullseye targets ----------
// Round foam targets hung in the net's corners, facing the shooter: yellow bullseye, then red, blue,
// black and white rings. Top two corners on the basement's mini net, all four on the others; small,
// medium or large (TARGET_SIZES, the player's pick). A shot through one pops it in
// a burst of foam and carries on; any other it meets on that shot is solid. Popped ones stay gone
// until all are, then a fresh set goes up on the next setup.
export const TARGET_SIZES = { S: 0.25, M: 0.4, L: 0.55 }, // diameters, m
  TARGET_RINGS = ['#ffffff', '#111111', '#1f5fd1', '#d71920', '#ffd400'], // outside in
  TARGET_T = 0.025; // foam thickness
export interface Target {
  mesh: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshStandardMaterial[]>;
  r: number;
  popped: boolean;
}
/** A foam chunk from a popped target: velocity, spin and age. */
export interface Bit {
  m: THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>;
  v: THREE.Vector3;
  w: THREE.Vector3;
  t: number;
}
export let targets: Target[] = [],
  targetTex: THREE.CanvasTexture | null = null,
  bits: Bit[] = []; // foam chunks from popped targets
export function targetTexture() {
  if (targetTex) return targetTex;
  const N = 256,
    c = document.createElement('canvas');
  c.width = c.height = N;
  const g = ctx2d(c);
  TARGET_RINGS.forEach((col, i) => {
    g.fillStyle = col;
    g.beginPath();
    g.arc(N / 2, N / 2, (N / 2) * (1 - i / TARGET_RINGS.length), 0, Math.PI * 2);
    g.fill();
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return (targetTex = t);
}
export function targetSpots() {
  const D = TARGET_SIZES[S.targetSize.value] || TARGET_SIZES.M,
    r = D / 2,
    pipe = L.net === 'nhl' ? 0.03 : L.net === 'street' ? 0.019 : 0.015,
    x = L.goalW / 2 - pipe - r - 0.005,
    yTop = L.goalH - pipe - r - 0.005,
    yLow = r + 0.02,
    // back to front, clockwise from the bottom left: overlapping targets stack in that order (each a
    // foam thickness in front of the last) instead of z-fighting
    spots = [
      [-x, yTop, 1],
      [x, yTop, 2],
    ];
  if (L.id !== 'basement') {
    // a short net with big targets: tuck the bottom pair in toward the middle so none overlap
    const dy = yTop - yLow,
      need = D + 0.01,
      xl = dy >= need ? x : x - Math.sqrt(need * need - dy * dy);
    spots.push([-xl, yLow, 0], [xl, yLow, 3]);
  }
  return { r, spots };
}
export function buildTargets() {
  targets = [];
  bits = [];
  if (!S.targetsOn.value) return;
  const { r, spots } = targetSpots(),
    face = new THREE.MeshStandardMaterial({ map: targetTexture(), roughness: 0.8 }),
    foam = new THREE.MeshStandardMaterial({ color: 0xf2f0ea, roughness: 0.95 });
  for (const [x, y, k] of spots) {
    const z = -0.03 + k * TARGET_T * 1.1;
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, TARGET_T, 40), [foam, face, foam]);
    m.rotation.x = Math.PI / 2; // cap (the rings) toward the shooter
    m.position.set(x, y, z); // at the goal line, hung off the frame
    m.castShadow = true;
    levelGroup.add(m);
    targets.push({ mesh: m, r, popped: false });
  }
}
export function popTarget(t: Target) {
  t.popped = true;
  state.hitTargets = 1;
  levelGroup.remove(t.mesh);
  // foam burst: chunks in the ring colours, flung out and forward, falling and fading
  const p = t.mesh.position,
    n = 26 + Math.round(t.r * 60);
  for (let i = 0; i < n; i++) {
    const col = TARGET_RINGS[(Math.random() * TARGET_RINGS.length) | 0],
      sz = t.r * (0.12 + Math.random() * 0.22),
      m = new THREE.Mesh(
        new THREE.BoxGeometry(sz, sz, TARGET_T * 0.8),
        new THREE.MeshStandardMaterial({ color: col, roughness: 0.9, transparent: true }),
      ),
      a = Math.random() * Math.PI * 2,
      rr = Math.random() * t.r;
    m.position.set(p.x + Math.cos(a) * rr, p.y + Math.sin(a) * rr, p.z);
    m.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    levelGroup.add(m);
    const sp = 1.5 + Math.random() * 3;
    bits.push({
      m,
      v: new THREE.Vector3(Math.cos(a) * sp, Math.sin(a) * sp + 1.5, (Math.random() - 0.3) * 2.5),
      w: new THREE.Vector3(
        Math.random() * 20 - 10,
        Math.random() * 20 - 10,
        Math.random() * 20 - 10,
      ),
      t: 0,
    });
  }
  sfx.pop(t.r);
  wake();
}
export function updateBits(dt: number) {
  if (!bits.length) return;
  bits = bits.filter((b) => {
    b.t += dt;
    b.v.y -= 9.81 * dt;
    b.v.multiplyScalar(1 - 1.5 * dt); // foam is light: air drag
    b.m.position.addScaledVector(b.v, dt);
    if (b.m.position.y < 0.01) {
      b.m.position.y = 0.01;
      b.v.y = Math.abs(b.v.y) * 0.3;
      b.v.x *= 0.6;
      b.v.z *= 0.6;
      b.w.multiplyScalar(0.6);
    }
    b.m.rotation.x += b.w.x * dt;
    b.m.rotation.y += b.w.y * dt;
    b.m.rotation.z += b.w.z * dt;
    if (b.t > 1.6) b.m.material.opacity = Math.max(0, 1 - (b.t - 1.6) / 0.6);
    if (b.t > 2.2) {
      levelGroup.remove(b.m);
      b.m.geometry.dispose();
      b.m.material.dispose();
      return false;
    }
    return true;
  });
}
// Strength: a target only breaks if the shot meets it at TARGET_BREAK or more (m/s, along its
// face): about a third of the scene's hardest shot, so a soft shot just thuds off. Only the first
// target a shot hits can break; any other it meets on the same shot is solid foam.
export const TARGET_BREAK = { basement: 5, driveway: 12, rink: 16 };
export let tgPrevZ: number | null = null;
world.addEventListener('postStep', () => {
  if (!targets.length || !proj || state.phase === 'ready') return void (tgPrevZ = null);
  const p = proj.position,
    v = proj.velocity,
    r = proj.radius,
    prev = tgPrevZ;
  tgPrevZ = p.z;
  if (prev === null || v.z >= 0) return;
  for (const t of targets) {
    if (t.popped) continue;
    const q = t.mesh.position,
      front = q.z + TARGET_T / 2 + r;
    if (prev < front || p.z >= front) continue; // didn't reach its face
    if ((p.x - q.x) ** 2 + (p.y - q.y) ** 2 > (t.r + r * 0.5) ** 2) continue;
    const speed = -v.z;
    markShot(p, !state.impactAt);
    if (!state.hitTargets && speed >= (TARGET_BREAK[L.id as keyof typeof TARGET_BREAK] || 12)) {
      popTarget(t);
      v.scale(0.85, v); // punching through foam costs a little
    } else {
      if (!state.hitTargets) state.softTarget = true;
      p.z = front;
      v.z = speed * 0.3; // foam: a dead bounce
      v.x *= 0.7;
      v.y *= 0.7;
      tgPrevZ = p.z;
      if (speed > 0.3) noise(0.05, 600, Math.min(0.4, speed * 0.03)); // foam thud
      markImpact();
    }
    return;
  }
});
/** Once every target is down, hang a fresh set for the next shot. */
export function restockTargets() {
  if (targets.length && targets.every((t) => t.popped)) {
    buildTargets();
  }
}
