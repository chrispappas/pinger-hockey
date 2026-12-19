// Stick that follows the finger, and stick skins.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { TessellateModifier } from 'three/addons/modifiers/TessellateModifier.js';
import stickUrl from '../assets/hockey_stick.glb?url';
import { S } from '../store';
import { buildSpareStick } from './basement';
import { AD } from './engine';
import { floorAt } from './driveway';
import { L, levelGroup, proj, state } from './level';
import { wake } from './loop';
import { camera } from './renderer';
import { WINDUP_FULL, charge, chargeNow } from './input';
import { _sp2, spot, spotPt, spotRight } from './spot';
import { ctx2d } from './textures';
import type { Level } from './levels';

// ---------- Stick: follows the finger, pivoting from the hands like a (left-handed) shooter ----------
/** The stick in hand: g is placed each frame; cur/hands are the blade and hand points it eases toward. */
export interface Stick {
  g: THREE.Group;
  shaftPivot: THREE.Group | null;
  s: number;
  shaft?: number;
  bl: number;
  cur: THREE.Vector3;
  hands: THREE.Vector3;
  /** Bend uniform of the in-hand stick's material (see withBend). */
  flexU: { value: number };
  /** Points along the blade's bottom edge, in bladeObj's local space: the lowest is kept on the floor. */
  bladePts: THREE.Vector3[];
  bladeObj: THREE.Object3D;
}
export type Skin = 'wood' | 'carbon' | 'composite';
export let stick: Stick | null = null;
let woodTex: THREE.CanvasTexture | null = null;
export const HS = () => (S.hand.value === 'L' ? -1 : 1); // lefty = mirrored stick, hands on the other side
export const finger = { x: 0, y: 0, on: false };
export function woodTexture() {
  return (woodTex ||= makeWoodTexture());
}
export function makeWoodTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 512;
  const g = ctx2d(c);
  g.fillStyle = '#c8955a';
  g.fillRect(0, 0, 64, 512);
  for (let i = 0; i < 40; i++) {
    g.strokeStyle = `rgba(${(90 + Math.random() * 40) | 0},${(50 + Math.random() * 25) | 0},20,${0.15 + Math.random() * 0.25})`;
    g.lineWidth = 1 + Math.random() * 2;
    g.beginPath();
    let x = Math.random() * 64;
    g.moveTo(x, 0);
    for (let y = 0; y <= 512; y += 32) {
      x += (Math.random() - 0.5) * 3;
      g.lineTo(x, y);
    }
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
// Sketchfab "Hockey Stick" (grimren13, CC BY-NC 4.0): normalised to heel at origin, shaft up +Y,
// blade along +X (mirrored), 1 unit tall; we reskin it per level.
export let stickGeo: THREE.BufferGeometry | null = null,
  stickLoaded: () => void;
export const stickReady = new Promise<void>((r) => (stickLoaded = r));
new GLTFLoader().load(
  stickUrl,
  (gl) => {
    let mesh: THREE.Mesh | null = null;
    gl.scene.updateMatrixWorld(true);
    gl.scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && !mesh) mesh = o as THREE.Mesh;
    });
    const m = mesh as THREE.Mesh | null;
    if (!m) return;
    const geo = m.geometry.clone();
    geo.applyMatrix4(m.matrixWorld);
    geo.computeBoundingBox();
    const bb = geo.boundingBox!,
      H = bb.max.y - bb.min.y,
      pos = geo.attributes.position;
    // blade is at the model's +Y end: sample everything but the blade (the shaft is one long box,
    // vertices only at its ends) for the shaft's centre line, then turn it over
    // origin = middle of the blade (bottom edge), so the puck sits mid-blade
    let x0 = 1e9,
      x1 = -1e9,
      z0 = 1e9,
      z1 = -1e9;
    for (let i = 0; i < pos.count; i++) {
      if (pos.getY(i) > bb.max.y - H * 0.1) {
        const x = pos.getX(i),
          z = pos.getZ(i);
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        z0 = Math.min(z0, z);
        z1 = Math.max(z1, z);
      }
    }
    geo.translate(-(x0 + x1) / 2, -bb.max.y, -(z0 + z1) / 2);
    geo.scale(-1 / H, -1 / H, 1 / H); // 180° about Z: blade down, toe along +X
    // planar UVs so a wood grain runs along the shaft
    const uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      uv[i * 2] = (pos.getX(i) + pos.getZ(i)) * 12;
      uv[i * 2 + 1] = pos.getY(i) * 3;
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    // the shaft has vertices only at its ends: cut it into short pieces so it can bend (withBend)
    stickGeo = new TessellateModifier(0.04, 8).modify(geo);
    stickGeo.computeBoundingBox();
    stickLoaded();
    if (L && levelGroup) {
      if (stick) levelGroup.remove(stick.g);
      buildStick();
      if (L.id === 'basement' && (S.propsOn.value || AD)) buildSpareStick();
    }
  },
  () => {},
);
export function buildStick() {
  wake();
  if (stickGeo) return buildModelStick();
  const s = L.id === 'basement' ? 0.45 : 1,
    wood = L.id !== 'basement';
  const mat = wood
    ? new THREE.MeshStandardMaterial({ map: woodTexture(), roughness: 0.7 })
    : new THREE.MeshStandardMaterial({ color: 0x161616, roughness: 0.95, metalness: 0 });
  const tape = new THREE.MeshStandardMaterial({
    color: wood ? 0xf2f2f2 : 0x161616,
    roughness: 0.9,
  });
  const g = new THREE.Group(); // origin = blade heel; +Y up the shaft (unit length, scaled), blade along +X
  const flexU = { value: 0 };
  withBend(mat, flexU, -0.5, 0.5);
  const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.032 * s, 1, 0.022 * s, 1, 24, 1), mat);
  shaft.position.y = 0.5;
  shaft.castShadow = true;
  const shaftPivot = new THREE.Group();
  shaftPivot.add(shaft);
  g.add(shaftPivot);
  const knob = new THREE.Mesh(
    new THREE.BoxGeometry(0.036 * s, 0.08, 0.026 * s),
    new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 1 }),
  );
  knob.position.y = 0.96;
  shaftPivot.add(knob);
  // blade: heel + toe sections, toe curved toward the goal
  const bl = 0.3 * s,
    bh = 0.075 * s,
    bt = 0.012 * s;
  const heel = new THREE.Mesh(new THREE.BoxGeometry(bl * 0.6, bh, bt), tape);
  heel.position.set(bl * 0.3, bh / 2, 0);
  heel.castShadow = true;
  const toe = new THREE.Mesh(new THREE.BoxGeometry(bl * 0.45, bh, bt), tape);
  toe.position.set(bl * 0.6 + bl * 0.2, bh / 2, -bl * 0.04);
  toe.rotation.y = 0.25;
  toe.castShadow = true;
  const hosel = new THREE.Mesh(new THREE.BoxGeometry(0.03 * s, bh * 1.2, 0.02 * s), mat);
  hosel.position.set(0, bh * 0.6, 0);
  g.add(heel, toe, hosel);
  g.visible = !L.throw; // the locker room: you throw, no stick
  levelGroup.add(g);
  stick = {
    g,
    shaftPivot,
    s,
    bl,
    cur: new THREE.Vector3(),
    hands: new THREE.Vector3(),
    flexU,
    bladePts: [0, 0.3, 0.6, 0.85, 1].map((f) => new THREE.Vector3(bl * f, 0, -bl * 0.04 * f)),
    bladeObj: g,
  };
  stickRest(true);
}
export const _sx = new THREE.Vector3(),
  _sy = new THREE.Vector3(),
  _sz = new THREE.Vector3(),
  _sm = new THREE.Matrix4(),
  _gp = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0),
  _sr = new THREE.Raycaster(),
  _st = new THREE.Vector3();
export const _bh = new THREE.Vector3(),
  _fwd = new THREE.Vector3(),
  _sb = new THREE.Vector3();
// ---------- Stick flex ----------
// While a wrister charges the shaft bows forward (bottom hand pressing down and ahead, blade held
// on the ice). On release it's a damped spring: it snaps through straight to an overshoot and
// settles. Slappers load it in the instant of impact. flex 1 = a full-charge bow.
export const FLEX = { hz: 7, damp: 0.22, overshoot: 1 };
export const flex = { x: 0, v: 0, t: 0 };
export function updateFlex() {
  const now = performance.now(),
    dt = Math.min(0.05, flex.t ? (now - flex.t) / 1000 : 0);
  flex.t = now;
  if (charge.wrist && finger.on) {
    flex.x = chargeNow();
    flex.v = 0;
  } else if (dt > 0) {
    // semi-implicit spring, substepped so a 7 Hz snap stays stable at 30 fps
    const w = 2 * Math.PI * FLEX.hz,
      n = Math.ceil(dt / 0.004),
      h = dt / n;
    for (let i = 0; i < n; i++) {
      flex.v += (-w * w * flex.x - 2 * FLEX.damp * w * flex.v) * h;
      flex.x += flex.v * h;
    }
    if (Math.abs(flex.x) < 1e-3 && Math.abs(flex.v) < 1e-2) flex.x = flex.v = 0;
  }
  return flex.x;
}
/** The shot's away: a slapper loads the shaft at impact; either way the spring snaps it from here. */
export function releaseFlex(slap: boolean, amount: number) {
  if (slap) flex.x = 0.8 * amount;
  flex.v = 0;
  flex.t = performance.now();
}
export const stickFlexing = () => flex.x !== 0 || flex.v !== 0;
// Bend in the shader: object-space points between y0 and y1 (the shaft, heel end to knob) move
// toward the net (-z) by a sin-shaped bow, most at mid-shaft, scaled by flexU.
export const BEND_AMP = 0.03; // bow at full flex, in the stick's own units (1 = stick length)
export function withBend(mat: THREE.Material, flexU: { value: number }, y0: number, y1: number) {
  const prev = mat.onBeforeCompile.bind(mat);
  mat.onBeforeCompile = (sh, r) => {
    prev(sh, r);
    sh.uniforms.flex = flexU;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float flex;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float bendT = clamp((position.y - (${y0.toFixed(4)})) / ${(y1 - y0).toFixed(4)}, 0.0, 1.0);
        transformed.z -= flex * ${BEND_AMP.toFixed(3)} * sin(3.14159265 * bendT);`,
      );
  };
  const key = mat.customProgramCacheKey.bind(mat);
  mat.customProgramCacheKey = () => key() + '|bend' + y0.toFixed(3) + y1.toFixed(3);
}
/** Every vertex along the bottom of the model's blade (model units: blade at y≈0), toe tip included. */
export function bladeBottom(geo: THREE.BufferGeometry) {
  const p = geo.attributes.position,
    out: THREE.Vector3[] = [];
  for (let i = 0; i < p.count; i++)
    if (p.getY(i) < 0.02) out.push(new THREE.Vector3().fromBufferAttribute(p, i));
  return out;
}
// the visible floor under the puck when it was last at rest (the driveway mat is raised a few mm)
export let floorY = 0;
export const _bp = new THREE.Vector3();
export function restBlade() {
  // a touch behind the puck: blade face just off its back edge
  return spotPt(_st, -HS() * stick!.bl * 0.55, 0, spot.r + proj.radius + 0.006);
} // just behind the puck's spot
export function stickRest(snap?: boolean) {
  if (stick && snap) stick.cur.copy(restBlade());
}
export function updateStick() {
  if (!stick) return;
  const s = stick.s,
    rest = restBlade().clone();
  let target = rest,
    k = 0.1;
  if (finger.on && !(charge.pull && state.phase === 'ready')) {
    _sr.setFromCamera(
      new THREE.Vector2((finger.x / innerWidth) * 2 - 1, -(finger.y / innerHeight) * 2 + 1),
      camera,
    );
    const hit = new THREE.Vector3();
    if (_sr.ray.intersectPlane(_gp, hit)) {
      hit.addScaledVector(spotRight(), -HS() * stick!.bl * 0.55); // finger drives the middle of the blade
      // free sweep near the puck; further away the blade lifts (wind-up behind, follow-through ahead)
      const off = hit.sub(rest),
        R = 0.35 * s,
        dist = Math.hypot(off.x, off.z);
      if (dist > R) {
        // past the free zone the blade follows at 60%, out to an arm's reach and no further: a long
        // swipe to the top of the screen would otherwise drag it to the far wall (and through it, in
        // the basement), then let it drift back after the shot
        const ex = Math.min(dist - R, 0.7 * s);
        off.multiplyScalar((R + ex * 0.6) / dist);
        off.y = Math.min(0.5 * s, ex * 0.9);
      }
      // the puck is still sitting there: the blade can't pass through it (holding on the puck
      // to charge would otherwise drag the blade into it). Sideways and back still follow
      if (state.phase === 'ready') {
        const f = _fwd.copy(spotPt(_sp2, 0, 0, spot.r - 1)).sub(spotPt(_sb, 0, 0, spot.r));
        f.y = 0;
        f.normalize();
        const d = off.x * f.x + off.z * f.z;
        if (d > 0) off.addScaledVector(f, -d);
      }
      target = rest.clone().add(off);
      k = 0.55;
    }
  }
  stick.cur.lerp(target, k);
  // two hands: the bottom one about mid-shaft follows the blade partway and is the pivot, so the
  // top of the stick swings the other way (a lever, not a pendulum hung from the knob)
  const sh = stick.shaft || 1,
    top = spotPt(stick.hands, -HS() * 0.5 * s * sh, 0.95 * s * sh, spot.r + 0.42 * s * sh)
      .sub(spotPt(_sp2, 0, 0, spot.r))
      .add(rest),
    restLen = top.distanceTo(rest),
    bottom = _bh.copy(rest).lerp(top, 0.5).addScaledVector(_st.copy(stick.cur).sub(rest), 0.35);
  // loaded: the top hand pushes out toward the net; as the stick snaps it's pulled back past rest
  const fx = updateFlex();
  bottom.addScaledVector(
    _fwd
      .copy(spotPt(_sp2, 0, 0, spot.r - 1))
      .sub(spotPt(_sb, 0, 0, spot.r))
      .setY(0)
      .normalize(),
    0.06 * s * fx,
  );
  // ...and drops, flattening the lie so the toe presses into the floor
  bottom.y -= 0.12 * s * Math.max(0, fx);
  const h = top
    .copy(stick.cur)
    .addScaledVector(_sy.copy(bottom).sub(stick.cur).normalize(), restLen);
  h.y = Math.max(h.y, stick.cur.y + 0.5 * s * sh);
  stick.flexU.value = fx;
  const heel = stick.cur,
    len = h.distanceTo(heel);
  _sy.copy(h).sub(heel).normalize(); // shaft axis
  _sx.copy(spotRight());
  _sx.addScaledVector(_sy, -_sx.dot(_sy)).normalize(); // blade stays as level as the lie allows
  _sz.crossVectors(_sx, _sy);
  _sm.makeBasis(_sx, _sy, _sz);
  stick.g.quaternion.setFromRotationMatrix(_sm);
  stick.g.position.copy(heel);
  if (stick.shaftPivot) stick.shaftPivot.scale.y = len;
  // sit the blade's lowest point right on the floor (pressed on, never through it), plus any lift
  if (state.phase === 'ready') floorY = floorAt(proj.position);
  stick.g.updateMatrixWorld(true);
  let minY = Infinity;
  for (const q of stick.bladePts)
    minY = Math.min(minY, _bp.copy(q).applyMatrix4(stick.bladeObj.matrixWorld).y);
  if (minY < Infinity) stick.g.position.y += floorY + 0.001 + Math.max(0, heel.y - rest.y) - minY;
  // slapper backswing: pulling back swings the whole stick up and back about the top hand (which itself draws back, handsBack), on a
  // log curve (the first bit of pull lifts most), up to BACKSWING.max at a full wind-up. It follows
  // the live pull, so coming forward through the puck brings it down
  let want = 0;
  if (charge.pull && finger.on && state.phase === 'ready') {
    const w = Math.max(0, Math.min(1, (finger.y - charge.at.y) / (innerHeight * WINDUP_FULL)));
    want = BACKSWING.max * (Math.log1p(BACKSWING.k * w) / Math.log1p(BACKSWING.k));
  }
  swing += (want - swing) * (want > swing ? 0.45 : 0.3);
  if (swing > 1e-3) {
    const pivot = _pv.copy(h); // the top hand
    // about a tilted axis: up and back, and out to the shooter's forehand side, so the blade stays
    // in view instead of swinging back into the camera
    _ax3
      .copy(spotRight())
      .multiplyScalar(Math.cos(BACKSWING.tilt))
      .addScaledVector(_up3, -HS() * Math.sin(BACKSWING.tilt))
      .normalize();
    _q.setFromAxisAngle(_ax3, -swing);
    stick.g.position.sub(pivot).applyQuaternion(_q).add(pivot);
    stick.g.quaternion.premultiply(_q);
    // both hands draw back with the wind-up, the top one too
    _fwd
      .copy(spotPt(_sp2, 0, 0, spot.r - 1))
      .sub(spotPt(_sb, 0, 0, spot.r))
      .setY(0)
      .normalize();
    stick.g.position.addScaledVector(_fwd, -BACKSWING.handsBack * s * (swing / BACKSWING.max));
    // the blade starts ahead of the top hand, so the first of the arc dips it: lift the whole stick
    // so its blade never goes through the floor
    stick.g.updateMatrixWorld(true);
    let lo = Infinity;
    for (const q of stick.bladePts)
      lo = Math.min(lo, _bp.copy(q).applyMatrix4(stick.bladeObj.matrixWorld).y);
    if (lo < floorY + 0.001) stick.g.position.y += floorY + 0.001 - lo;
  } else swing = 0;
}
export const BACKSWING = { max: (130 * Math.PI) / 180, k: 9, tilt: 0.25, handsBack: 0.25 };
export const _ax3 = new THREE.Vector3(),
  _up3 = new THREE.Vector3(0, 1, 0);
export let swing = 0;
export const _pv = new THREE.Vector3(),
  _q = new THREE.Quaternion();
export const stickSwinging = () => swing > 0;

export let miniGeo: THREE.BufferGeometry | null = null;
export function miniStickGeo() {
  if (miniGeo) return miniGeo;
  miniGeo = stickGeo!.clone();
  const p = miniGeo.attributes.position,
    top = 0.13,
    k = 0.6;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    if (y > top) p.setY(i, top + (y - top) * k);
  }
  p.needsUpdate = true;
  miniGeo.computeVertexNormals();
  miniGeo.computeBoundingBox();
  return miniGeo;
}
// ---------- Stick skins ----------
// Each scene's stick finish, plus white tape from the toe back to about a fifth of the way from the heel. Everything that draws
// the model stick (in hand, the basement's spare, the menu icon) goes through stickSkin, so a new
// skin or tape colour shows up everywhere by changing it here.
export const SCENE_SKIN: Record<Level['id'], Skin> = {
  basement: 'composite',
  driveway: 'wood',
  locker: 'carbon', // hidden: you throw here
  rink: 'carbon',
};
export const TAPE = { color: 0xf4f4f0, from: 0.2, to: 0.925 }; // along the blade, heel 0 -> toe 1: bare heel, a sliver of toe
// the blade in the model's own coordinates (see the GLB loader: 1 unit tall, toe along +X): it curves
// from the heel, where it leaves the shaft, down to the toe; tape position is measured along that chord
export const BLADE = { heel: [-0.056, 0.105], toe: [0.052, 0.006], top: 0.125 };
export let carbonTex: THREE.CanvasTexture | null = null;
export function carbonTexture() {
  if (carbonTex) return carbonTex;
  // 2x2 twill: tows alternate horizontal / vertical in a checkerboard, each with a soft sheen
  const N = 8,
    C = 32,
    c = document.createElement('canvas');
  c.width = c.height = N * C;
  const g = ctx2d(c);
  for (let i = 0; i < N; i++)
    for (let j = 0; j < N; j++) {
      const horiz = (i + j) % 2 === 0,
        x = i * C,
        y = j * C,
        grd = horiz
          ? g.createLinearGradient(x, y, x, y + C)
          : g.createLinearGradient(x, y, x + C, y);
      grd.addColorStop(0, '#111215');
      grd.addColorStop(0.5, horiz ? '#6a6f78' : '#4a4e56');
      grd.addColorStop(1, '#111215');
      g.fillStyle = grd;
      g.fillRect(x, y, C, C);
      g.strokeStyle = 'rgba(0,0,0,.55)';
      g.lineWidth = 1.5;
      g.strokeRect(x + 0.5, y + 0.5, C - 1, C - 1);
    }
  carbonTex = new THREE.CanvasTexture(c);
  carbonTex.colorSpace = THREE.SRGBColorSpace;
  carbonTex.wrapS = carbonTex.wrapT = THREE.RepeatWrapping;
  // the model's UVs run 12/unit across the shaft and 3/unit along it: chunky ~1.5 cm checks both
  // ways, so the weave still reads at play distance
  carbonTex.repeat.set(0.7, 2.8);
  carbonTex.anisotropy = 8;
  return carbonTex;
}
export function stickSkin(kind: Skin) {
  const common = { side: THREE.DoubleSide };
  const mat =
    kind === 'wood'
      ? new THREE.MeshStandardMaterial({ ...common, map: woodTexture(), roughness: 0.7 })
      : kind === 'carbon'
        ? new THREE.MeshPhysicalMaterial({
            ...common,
            map: carbonTexture(),
            roughness: 0.4,
            metalness: 0.25,
            clearcoat: 1,
            clearcoatRoughness: 0.15,
          })
        : new THREE.MeshStandardMaterial({ ...common, color: 0x161616, roughness: 0.95 });
  return withTape(mat);
}
// Tape, painted in the shader from the model-space position: no extra geometry or UVs needed.
export function withTape<M extends THREE.Material>(mat: M): M {
  const [hx, hy] = BLADE.heel,
    [tx, ty] = BLADE.toe,
    dx = tx - hx,
    dy = ty - hy,
    l2 = dx * dx + dy * dy;
  mat.onBeforeCompile = (sh: THREE.WebGLProgramParametersWithUniforms) => {
    sh.uniforms.tapeColor = { value: new THREE.Color(TAPE.color) };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObj;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vObj;\nuniform vec3 tapeColor;\nfloat tapeT; bool onTape;',
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        tapeT = dot(vObj.xy - vec2(${hx.toFixed(4)}, ${hy.toFixed(4)}), vec2(${dx.toFixed(4)}, ${dy.toFixed(4)})) / ${l2.toFixed(6)};
        onTape = vObj.y < ${BLADE.top.toFixed(3)} && tapeT > ${TAPE.from.toFixed(3)} && tapeT < ${TAPE.to.toFixed(3)};
        if (onTape) {
          // overlapping wraps: a faint darker seam every turn
          float seam = smoothstep(0.0, 0.08, abs(fract(tapeT * 22.0) - 0.5) - 0.42);
          diffuseColor.rgb = tapeColor * (0.93 - 0.12 * seam);
        }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nif (onTape) roughnessFactor = 0.9;',
      )
      .replace(
        '#include <metalnessmap_fragment>',
        '#include <metalnessmap_fragment>\nif (onTape) metalnessFactor = 0.0;',
      );
  };
  mat.customProgramCacheKey = () => 'tape';
  return mat;
}
export function buildModelStick() {
  const wood = L.id !== 'basement', // full-size stick (wood or carbon) vs the basement mini-stick
    len = 1.6 * (wood ? 1 : 0.9); // mini: near full-size blade, shaft cut short below
  const mat = stickSkin(SCENE_SKIN[L.id]),
    flexU = { value: 0 };
  withBend(mat, flexU, BLADE.top, wood ? 1 : 0.13 + 0.87 * 0.6);
  // mini-stick: same blade & shaft scaled down, then the shaft (above the blade) cut shorter still
  const geo = wood ? stickGeo! : miniStickGeo();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.scale.set(len * HS(), len, len);
  mesh.castShadow = true;
  mesh.visible = !AD?.bare && !L.throw; // the locker room: you throw, no stick
  const g = new THREE.Group();
  g.add(mesh);
  levelGroup.add(g);
  stick = {
    g,
    shaftPivot: null,
    s: wood ? 1 : 0.9,
    shaft: wood ? 1 : 0.6,
    bl: 0,
    cur: new THREE.Vector3(),
    hands: new THREE.Vector3(),
    flexU,
    bladePts: bladeBottom(geo),
    bladeObj: mesh,
  };
  stickRest(true);
}
/** A picture of the mini-stick in a skin (SCENE_SKIN) as a righty holds it (shaft leaning left, toe to the right),
 *  rendered once per page load on its own small canvas (a few ms, then the context is freed),
 *  with the same skin as the stick in hand. Resolves to a PNG data URL. */
export const iconUrls: Partial<Record<Skin, Promise<string>>> = {};
export function stickIcon(kind: Skin = 'wood') {
  return (iconUrls[kind] ||= stickReady.then(() => {
    const W = 160,
      r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    r.setSize(W, W);
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    const sc = new THREE.Scene();
    sc.add(new THREE.HemisphereLight(0xffffff, 0x886666, 1.6));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(1, 2, 3);
    sc.add(key);
    const mesh = new THREE.Mesh(miniStickGeo(), stickSkin(kind));
    mesh.rotation.set(0.25, 0, 0.6); // lean the shaft left, tip the blade face toward us a little
    const g = new THREE.Group();
    g.add(mesh);
    sc.add(g);
    const box = new THREE.Box3().setFromObject(g),
      c = box.getCenter(new THREE.Vector3()),
      sz = box.getSize(new THREE.Vector3()),
      h = Math.max(sz.x, sz.y) * 0.51;
    const cam = new THREE.OrthographicCamera(c.x - h, c.x + h, c.y + h, c.y - h, -10, 10);
    r.render(sc, cam);
    const url = r.domElement.toDataURL('image/png');
    r.dispose();
    r.forceContextLoss();
    return url;
  }));
}
