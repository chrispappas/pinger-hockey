// Props: shooter tutor and toy T-Rex.
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import logoUrl from '../assets/wpg-logo.svg?url';
import { G, type TutorHole } from './shared';
import type { MaterialName } from './physics';
import { ctx2d } from './textures';
import { L, addStatic, levelGroup } from './level';

// ---------- Props: shooter tutor (driveway) & toy T-Rex (basement) ----------
G.tutor = null;
G.dino = null;
G.dinoMesh = null;
// tutor holes in goal coords (x centre, y bottom, w, h); the board blocks everything else
export function tutorHoles(W: number, H: number): TutorHole[] {
  const s = 0.3,
    m = 0.035;
  // top corners are notched right out of the board: open to the crossbar above and the post beside
  const bw = W / 2 - 0.03,
    bh = H - 0.03,
    tw = bw - (W / 2 - m - s);
  return [
    { x: -bw + tw / 2, y: H - m - s, w: tw, h: bh - (H - m - s), k: 'top', oT: 1, oL: 1 },
    { x: bw - tw / 2, y: H - m - s, w: tw, h: bh - (H - m - s), k: 'top', oT: 1, oR: 1 },
    { x: -bw + tw / 2, y: 0, w: tw, h: 0.26, k: 'low', oL: 1 },
    { x: bw - tw / 2, y: 0, w: tw, h: 0.26, k: 'low', oR: 1 },
    { x: 0, y: 0, w: 0.28, h: 0.2, k: 'five' },
  ];
}
export function buildTutor() {
  // board hangs just behind the posts & crossbar, inside the frame, so the iron stays exposed
  const W = L.goalW - 0.06,
    H = L.goalH - 0.03,
    Z = -0.045,
    T = 0.012,
    holes = tutorHoles(L.goalW, L.goalH);
  // texture: midnight-blue tarp with the WPG HKY puck logo (wpghockey.ca) between the holes
  const c = document.createElement('canvas'),
    S = 400;
  c.width = Math.round(S * W);
  c.height = Math.round(S * H);
  const g = ctx2d(c);
  const X = (x: number) => (x + W / 2) * S,
    Y = (y: number) => (H - y) * S;
  g.fillStyle = '#191970';
  g.fillRect(0, 0, c.width, c.height);
  const logo = new Image(),
    lw = Math.min(0.62, W * 0.45) * S,
    lh = (lw * 77.333) / 100,
    lx = X(0) - lw / 2,
    ly = Y(H * 0.52) - lh / 2;
  logo.onload = () => {
    g.save();
    g.shadowColor = 'rgba(255,255,255,.55)';
    g.shadowBlur = S * 0.06;
    g.drawImage(logo, lx, ly, lw, lh);
    g.restore();
    tx.needsUpdate = true;
  };
  logo.src = logoUrl;
  for (const h of holes) {
    g.clearRect(X(h.x - h.w / 2), Y(h.y + h.h), h.w * S, h.h * S);
    g.strokeStyle = '#fff';
    g.lineWidth = 6;
    // trim each hole; floor-level holes are cut right out of the bottom edge (no lip under them)
    const x0 = X(h.x - h.w / 2),
      x1 = X(h.x + h.w / 2),
      y0 = Y(h.y),
      y1 = Y(h.y + h.h);
    const seg = (ax: number, ay: number, bx: number, by: number) => {
      g.beginPath();
      g.moveTo(ax, ay);
      g.lineTo(bx, by);
      g.stroke();
    };
    if (!h.oL) seg(x0, y0, x0, y1);
    if (!h.oR) seg(x1, y0, x1, y1);
    if (!h.oT) seg(x0, y1, x1, y1);
    if (h.y > 0) seg(x0, y0, x1, y0);
    if (h.y === 0) g.clearRect(x0 - 3, y0 - 4, x1 - x0 + 6, 8);
  }
  if (L.net === 'nhl') {
    // round the top corners to sit inside the curved pipe frame
    const R = 0.14 * S;
    g.globalCompositeOperation = 'destination-out';
    for (const [cx, dir] of [
      [R, -1],
      [c.width - R, 1],
    ]) {
      g.beginPath();
      g.moveTo(cx + dir * R, 0);
      g.lineTo(cx + dir * R, R);
      g.arc(cx, R, R, dir < 0 ? Math.PI : 0, -Math.PI / 2, dir < 0 ? false : true);
      g.closePath();
      g.fill();
    }
    g.globalCompositeOperation = 'source-over';
  }
  const tx = new THREE.CanvasTexture(c);
  tx.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(W, H),
    new THREE.MeshStandardMaterial({
      map: tx,
      alphaTest: 0.5,
      side: THREE.DoubleSide,
      roughness: 0.8,
    }),
  );
  m.position.set(0, H / 2, Z);
  m.castShadow = true;
  levelGroup.add(m);
  G.tutor = { Z, T, holes };
}
// Static box collider matching a box laid out in `obj`'s local frame (obj must already be placed)
export function propBox(
  obj: THREE.Object3D,
  hx: number,
  hy: number,
  hz: number,
  cx: number,
  cy: number,
  cz: number,
  mat: MaterialName,
  prop: string,
) {
  obj.updateMatrixWorld(true);
  const c = new THREE.Vector3(cx, cy, cz).applyMatrix4(obj.matrixWorld),
    q = obj.getWorldQuaternion(new THREE.Quaternion());
  const b = addStatic(
    new CANNON.Box(new CANNON.Vec3(hx, hy, hz)),
    new CANNON.Vec3(c.x, c.y, c.z),
    mat,
    new CANNON.Quaternion(q.x, q.y, q.z, q.w),
  );
  b.prop = prop;
  return b;
}
