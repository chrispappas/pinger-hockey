// 3D shot trail ribbon.
import * as THREE from 'three';
import { G } from './shared';
import { proj, state } from './level';
import { world } from './physics';
import { camera, scene } from './renderer';

// ---------- Shot trail (3D ribbon, holds 1s then fades) ----------
export const TR_N = 600,
  trGeo = new THREE.BufferGeometry();
trGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TR_N * 2 * 3), 3));
trGeo.setAttribute('a', new THREE.BufferAttribute(new Float32Array(TR_N * 2), 1));
{
  const idx = [];
  for (let i = 0; i < TR_N - 1; i++) {
    const k = i * 2;
    idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
  }
  trGeo.setIndex(idx);
}
export const trMesh = new THREE.Mesh(
  trGeo,
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { c: { value: new THREE.Color(0xffffff) } },
    vertexShader:
      'attribute float a;varying float va;void main(){va=a;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'uniform vec3 c;varying float va;void main(){gl_FragColor=vec4(c,va);}',
  }),
);
trMesh.frustumCulled = false;
trMesh.renderOrder = 10;
scene.add(trMesh);
// sample every physics substep (not every render frame) so even a 40 m/s puck leaves a continuous ribbon
world.addEventListener('postStep', () => {
  if (!proj) return;
  const now = performance.now();
  if (!(state.phase === 'flying' || (state.phase === 'done' && now - (state.doneAt ?? 0) < 400)))
    return;
  const p = proj.position,
    last = G.trPts[G.trPts.length - 1];
  if (!last || Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z) > 0.02) {
    G.trPts.push({ x: p.x, y: p.y + 0.004, z: p.z, t: now });
    if (G.trPts.length > TR_N) G.trPts.shift();
  }
});
G.trPts = [];
export const _t = new THREE.Vector3(),
  _s = new THREE.Vector3(),
  _cd = new THREE.Vector3();
export function updateTrail() {
  trMesh.material.uniforms.c.value.set(state.pure ? 0xffd400 : 0xffffff);
  const now = performance.now();
  G.trPts = G.trPts.filter((q) => now - q.t < 1500);
  const pos = trGeo.attributes.position.array,
    al = trGeo.attributes.a.array,
    n = G.trPts.length,
    w = proj.radius * 0.8;
  camera.getWorldDirection(_cd);
  for (let i = 0; i < TR_N; i++) {
    const q = G.trPts[Math.min(i, n - 1)];
    if (!q || i >= n) {
      al[i * 2] = al[i * 2 + 1] = 0;
      if (q) {
        for (const k of [0, 1]) pos.set([q.x, q.y, q.z], (i * 2 + k) * 3);
      }
      continue;
    }
    const a = G.trPts[Math.max(0, i - 1)],
      b = G.trPts[Math.min(n - 1, i + 1)];
    _t.set(b.x - a.x, b.y - a.y, b.z - a.z);
    _s.crossVectors(_t, _cd)
      .normalize()
      .multiplyScalar(w * (0.3 + (0.7 * i) / Math.max(1, n - 1)));
    pos.set([q.x + _s.x, q.y + _s.y, q.z + _s.z], i * 6);
    pos.set([q.x - _s.x, q.y - _s.y, q.z - _s.z], i * 6 + 3);
    const age = now - q.t,
      f = age < 1000 ? 1 : 1 - (age - 1000) / 500;
    al[i * 2] = al[i * 2 + 1] = 0.7 * f;
  }
  trGeo.attributes.position.needsUpdate = true;
  trGeo.attributes.a.needsUpdate = true;
}
