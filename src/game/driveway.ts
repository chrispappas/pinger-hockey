// Driveway: clutter, shooting mat, garage; and the sauce barrier (driveway and rink).
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { tireMesh } from './tires';
import { ctx2d } from './textures';
import { G, type GameBody } from './shared';
import { L, addStatic, levelGroup, proj } from './level';
import { M, world } from './physics';
import { propBox } from './props';
import { GARAGE_DOOR_W } from './rink';
import { spot } from './spot';

// ---------- Driveway clutter: a blue bin, a short fence with a tire leaning on it ----------
// Behind and wide of the net, outside every lane from the ±30° spots.
export function buildDrivewayClutter() {
  const W = L.goalW / 2,
    D = L.goalD;
  // blue recycling bin, behind the net to the right
  {
    const blue = new THREE.MeshStandardMaterial({ color: 0x1f5fbf, roughness: 0.55 }),
      dark = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.9 }),
      g = new THREE.Group(),
      w = 0.58,
      d = 0.72,
      h = 1.0;
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), blue);
    body.position.y = h / 2 + 0.03;
    const lid = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, 0.05, d + 0.04), blue);
    lid.position.y = h + 0.055;
    const label = new THREE.Mesh(
      new THREE.PlaneGeometry(0.38, 0.38),
      new THREE.MeshStandardMaterial({ map: recycleTexture(), transparent: true }),
    );
    label.position.set(0, h * 0.62, d / 2 + 0.002);
    g.add(body, lid, label);
    for (const x of [-w / 2 + 0.06, w / 2 - 0.06]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.05, 20), dark);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(x, 0.08, -d / 2 + 0.06);
      g.add(wheel);
    }
    g.traverse(
      (m) => (m as THREE.Mesh).isMesh && ((m.castShadow = true), (m.receiveShadow = true)),
    );
    g.position.set(W + 1.0, 0, -D - 0.5);
    g.rotation.y = -0.35;
    levelGroup.add(g);
    propBox(g, w / 2, (h + 0.08) / 2, d / 2, 0, (h + 0.08) / 2, 0, 'plastic', 'bin');
  }
  // an old tire leaning on the garage wall, left of the door
  {
    const gz = -D - 2.6;
    // tire: torus leaning back against the siding
    const R0 = 0.3,
      tube = 0.1;
    const tire = tireMesh(R0, tube);
    const lean = 0.28,
      t = new THREE.Group();
    t.add(tire);
    tire.rotation.x = -lean; // top tipped back onto the wall
    tire.position.set(0, (R0 + tube) * Math.cos(lean), 0.2);
    t.position.set(-GARAGE_DOOR_W / 2 - 0.6, 0, gz);
    levelGroup.add(t);
    // collider: the tire as a ring (a hollow cylinder) of 16 boxes, open in the middle
    tire.updateMatrixWorld(true);
    const tp = new THREE.Vector3(),
      tq = new THREE.Quaternion();
    tire.getWorldPosition(tp);
    tire.getWorldQuaternion(tq);
    const body: GameBody = new CANNON.Body({ mass: 0, material: M.plastic }),
      N = 16,
      seg = (R0 * 2 * Math.PI) / N / 2 + 0.01;
    for (let k = 0; k < N; k++) {
      const a = (k / N) * Math.PI * 2;
      const q = new CANNON.Quaternion();
      q.setFromAxisAngle(new CANNON.Vec3(0, 0, 1), a);
      // torus lies in its local XY plane: tread band tangent to the ring, tube-thick, tire-wide
      body.addShape(
        new CANNON.Box(new CANNON.Vec3(tube, seg, tube)),
        new CANNON.Vec3(Math.cos(a) * R0, Math.sin(a) * R0, 0),
        q,
      );
    }
    body.position.set(tp.x, tp.y, tp.z);
    body.quaternion.set(tq.x, tq.y, tq.z, tq.w);
    body.prop = 'rubber';
    world.addBody(body);
  }
}
// ---------- Sauce barrier (driveway and rink option) ----------
// A low net barrier across the front of the goal, a little wider than it: a long, skinny D lying on its
// flat side, framed in the net's pipe with thick white netting. A puck along the ground dies in the
// mesh, so you have to saucer over it.
/** Peak height, how far it runs past each post, its distance in front of the goal line (metres), and
 *  how squared-off the D's curve is (2 = an ellipse, higher = flatter top and tighter ends). */
export const BARRIER = { h: 0.35, over: 0.3, z: 3.4, square: 4 };
/** The D's curve: height at x, out to its half-width a. */
export function barrierY(x: number, a: number) {
  const n = BARRIER.square;
  return BARRIER.h * Math.max(0, 1 - Math.abs(x / a) ** n) ** (1 / n);
}
export function buildBarrier() {
  const r = 0.03, // the driveway net's pipe
    a = L.goalW / 2 + BARRIER.over,
    z = BARRIER.z,
    pipe = new THREE.MeshStandardMaterial({ color: L.frame, metalness: 0.6, roughness: 0.25 });
  // frame: the flat side along the ground, and the curve over the top from end to end
  const N = 48,
    top: THREE.Vector3[] = [];
  for (let i = 0; i <= N; i++) {
    const x = -a + (2 * a * i) / N;
    top.push(new THREE.Vector3(x, Math.max(r, barrierY(x, a)), z));
  }
  const curve = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(top), 96, r, 12),
    pipe,
  );
  const base = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 2 * a, 16), pipe);
  base.rotation.z = Math.PI / 2;
  base.position.set(0, r, z);
  curve.castShadow = base.castShadow = true;
  levelGroup.add(curve, base);
  // netting: the D's outline filled with a coarse, thick mesh (UVs are metres: one cell per CELL)
  // (the curve's ends sit on the base: the outline closes itself, no repeated corner points)
  const shape = new THREE.Shape(top.map((p) => new THREE.Vector2(p.x, p.y)));
  const tex = barrierNetTexture();
  const net = new THREE.Mesh(
    new THREE.ShapeGeometry(shape, 1),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      alphaMap: tex,
      transparent: true,
      side: THREE.DoubleSide,
      roughness: 1,
      depthWrite: false,
    }),
  );
  net.position.z = z;
  net.castShadow = true;
  net.renderOrder = 2; // after the see-through asphalt, which would otherwise paint over it
  levelGroup.add(net);
  // collider: slabs following the curve, soft like the goal's net
  const cols = 18,
    w = a / cols,
    t = 0.03;
  for (let i = 0; i < cols; i++) {
    const x = -a + w * (2 * i + 1),
      h = Math.max(r * 2, barrierY(Math.abs(x) - w * 0.5, a)) + r;
    addStatic(new CANNON.Box(new CANNON.Vec3(w, h / 2, t)), new CANNON.Vec3(x, h / 2, z), 'net');
  }
}
let barrierTex: THREE.CanvasTexture | null = null;
/** Thick white diamond mesh, one 6 cm cell per texture repeat (the netting's UVs are in metres). */
export function barrierNetTexture() {
  if (barrierTex) return barrierTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = ctx2d(c);
  g.strokeStyle = '#fff';
  g.lineWidth = 7;
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(64, 64);
  g.moveTo(64, 0);
  g.lineTo(0, 64);
  g.stroke();
  barrierTex = new THREE.CanvasTexture(c);
  barrierTex.wrapS = barrierTex.wrapT = THREE.RepeatWrapping;
  barrierTex.repeat.set(1 / 0.06, 1 / 0.06);
  return barrierTex;
}
// ---------- Shooting mat (driveway) ----------
// A slick plastic shooting pad under the puck, like the ones you lay on the driveway: it moves with
// the shooting spot (you'd carry it over). On it the puck slides with far less friction than on
// asphalt, so the same swipe comes off the blade faster (MAT.speed).
export const MAT = { w: 1.8, d: 1.1, mu: 0.12, roll: 0.2, friction: 0.08, speed: 1.15 };
export let matTex: THREE.CanvasTexture | null = null;
G.mat = null;
export function matTexture() {
  if (matTex) return matTex;
  // interlocking white tiles (30 cm), faint seams, and grey scuffs where pucks have been fired
  const N = 512,
    c = document.createElement('canvas');
  c.width = c.height = N;
  const g = ctx2d(c);
  g.fillStyle = '#d9dcdf';
  g.fillRect(0, 0, N, N);
  const T = N / 6;
  g.strokeStyle = 'rgba(80,90,100,.35)';
  g.lineWidth = 2;
  for (let i = 1; i < 6; i++) {
    g.beginPath();
    g.moveTo(i * T, 0);
    g.lineTo(i * T, N);
    g.moveTo(0, i * T);
    g.lineTo(N, i * T);
    g.stroke();
  }
  for (let i = 0; i < 70; i++) {
    const x = N * (0.25 + Math.random() * 0.5),
      y = N * (0.3 + Math.random() * 0.4),
      l = 10 + Math.random() * 60,
      a = -Math.PI / 2 + (Math.random() - 0.5) * 0.8;
    g.strokeStyle = `rgba(40,40,45,${0.04 + Math.random() * 0.1})`;
    g.lineWidth = 1 + Math.random() * 3;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  matTex = t;
  return matTex;
}
export function buildMat() {
  const m = new THREE.Mesh(
    new THREE.BoxGeometry(MAT.w, MAT_H, MAT.d),
    new THREE.MeshStandardMaterial({ map: matTexture(), roughness: 0.35 }),
  );
  m.receiveShadow = true;
  levelGroup.add(m);
  G.mat = m;
  placeMat();
}
export function placeMat() {
  if (!G.mat) return;
  G.mat.position.set(spot.x, MAT_H / 2, spot.z);
  G.mat.rotation.y = spot.a;
}
/** Is a point on the shooting mat? (in the mat's own frame: it follows the spot's angle) */
export const MAT_H = 0.006; // the mat's thickness: its top surface height
/** Visible floor height at a point: the mat's top where it lies, else the ground. */
export const floorAt = (p: { x: number; z: number }) => (onMat(p) ? MAT_H : 0);
export function onMat(p: { x: number; z: number }) {
  if (!G.mat) return false;
  const dx = p.x - G.mat.position.x,
    dz = p.z - G.mat.position.z,
    c = Math.cos(spot.a),
    s = Math.sin(spot.a);
  return Math.abs(dx * c - dz * s) < MAT.w / 2 && Math.abs(dx * s + dz * c) < MAT.d / 2;
}
G.garage = null;
// A hard shot sinks up to half a metre into the wall before cannon pushes it back out, which looks
// like it went through: once a step has registered the hit (sound, call), put the puck back on the
// face and send it out again.
export function clampToGarage() {
  if (!G.garage || !proj) return;
  const p = proj.position,
    v = proj.velocity,
    r = proj.radius,
    inDoor = Math.abs(p.x) < G.garage.doorW / 2 && p.y < G.garage.doorH,
    face = G.garage.z + (inDoor ? -0.095 : 0);
  if (
    Math.abs(p.x) > G.garage.wallW / 2 ||
    p.y > G.garage.wallH ||
    p.z > face + r ||
    p.z < face - 1
  )
    return;
  p.z = face + r;
  if (v.z < 0) v.z = -v.z * 0.35;
}
export function buildGarage(z: number) {
  const g = new THREE.Group(),
    wallW = 18, // wide and tall enough that a miss can't sail past or over it
    wallH = 5.4,
    doorW = GARAGE_DOOR_W,
    doorH = 2.15;
  // siding: horizontal lap boards
  const sc = document.createElement('canvas');
  sc.width = 256;
  sc.height = 256;
  const sg = ctx2d(sc);
  sg.fillStyle = '#c9c1b2';
  sg.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 32) {
    const grd = sg.createLinearGradient(0, y, 0, y + 32);
    grd.addColorStop(0, '#ddd6c8');
    grd.addColorStop(0.85, '#c4bcad');
    grd.addColorStop(1, '#8f887c');
    sg.fillStyle = grd;
    sg.fillRect(0, y, 256, 32);
  }
  const sTex = new THREE.CanvasTexture(sc);
  sTex.colorSpace = THREE.SRGBColorSpace;
  sTex.wrapS = sTex.wrapT = THREE.RepeatWrapping;
  // one wall with the door opening cut out: an extruded shape's front-face UVs are its x/y in
  // metres, so the boards run on unbroken round the opening (no seams between separate panels)
  const wallShape = new THREE.Shape()
    .moveTo(-wallW / 2, 0)
    .lineTo(wallW / 2, 0)
    .lineTo(wallW / 2, wallH)
    .lineTo(-wallW / 2, wallH)
    .closePath();
  wallShape.holes.push(
    new THREE.Path()
      .moveTo(-doorW / 2, 0)
      .lineTo(-doorW / 2, doorH)
      .lineTo(doorW / 2, doorH)
      .lineTo(doorW / 2, 0)
      .closePath(),
  );
  sTex.repeat.set(1 / 1.2, 1 / 1.2);
  const wall = new THREE.Mesh(
    new THREE.ExtrudeGeometry(wallShape, { depth: 0.2, bevelEnabled: false }),
    new THREE.MeshStandardMaterial({ map: sTex, roughness: 0.85 }),
  );
  wall.position.z = -0.2; // front face flush with z = 0
  g.add(wall);
  const sideW = (wallW - doorW) / 2,
    headH = wallH - doorH;
  // door: four sectional rows of raised panels, a row of small windows up top
  const dc = document.createElement('canvas');
  dc.width = 1024;
  dc.height = 448;
  const dg = ctx2d(dc);
  dg.fillStyle = '#f1f0ec';
  dg.fillRect(0, 0, 1024, 448);
  const rows = 4,
    cols = 8,
    rh = 448 / rows,
    cw = 1024 / cols;
  for (let r = 0; r < rows; r++) {
    // section seam
    dg.fillStyle = '#b9b7b0';
    dg.fillRect(0, r * rh, 1024, 3);
    for (let c = 0; c < cols; c++) {
      const x = c * cw + 12,
        y = r * rh + 16,
        w = cw - 24,
        h = rh - 32;
      if (r === 0) {
        dg.fillStyle = '#2d3a46';
        dg.fillRect(x + 6, y + 8, w - 12, h - 16);
        dg.fillStyle = 'rgba(255,255,255,.18)';
        dg.fillRect(x + 6, y + 8, (w - 12) * 0.35, h - 16);
        continue;
      }
      // raised panel: light top/left bevel, shadow bottom/right
      dg.fillStyle = '#d8d6cf';
      dg.fillRect(x, y + h - 5, w, 5);
      dg.fillRect(x + w - 5, y, 5, h);
      dg.fillStyle = '#ffffff';
      dg.fillRect(x, y, w, 4);
      dg.fillRect(x, y, 4, h);
    }
  }
  const dTex = new THREE.CanvasTexture(dc);
  dTex.colorSpace = THREE.SRGBColorSpace;
  dTex.anisotropy = 4;
  const door = new THREE.Mesh(
    new THREE.BoxGeometry(doorW, doorH, 0.05),
    new THREE.MeshStandardMaterial({ map: dTex, roughness: 0.5, metalness: 0.15 }),
  );
  door.position.set(0, doorH / 2, -0.12);
  g.add(door);
  // white trim round the opening, and a dark eave along the top
  const trim = new THREE.MeshStandardMaterial({ color: 0xf6f6f2, roughness: 0.6 });
  for (const sx of [-1, 1]) {
    const t = new THREE.Mesh(new THREE.BoxGeometry(0.12, doorH + 0.12, 0.06), trim);
    t.position.set(sx * (doorW / 2 + 0.06), (doorH + 0.12) / 2, 0.02);
    g.add(t);
  }
  const top = new THREE.Mesh(new THREE.BoxGeometry(doorW + 0.24, 0.12, 0.06), trim);
  top.position.set(0, doorH + 0.06, 0.02);
  g.add(top);
  const eave = new THREE.Mesh(
    new THREE.BoxGeometry(wallW + 0.4, 0.22, 0.5),
    new THREE.MeshStandardMaterial({ color: 0x3b3f45, roughness: 0.8 }),
  );
  eave.position.set(0, wallH + 0.11, 0.05);
  g.add(eave);
  g.traverse((m) => (m as THREE.Mesh).isMesh && ((m.castShadow = true), (m.receiveShadow = true)));
  eave.castShadow = false; // its shadow falls past the shadow map's edge and shows as a clipped block
  g.position.set(0, 0, z);
  levelGroup.add(g);
  // the windows with somebody up (eggs.ts): warm panes just in front of the painted ones
  const lights = new THREE.Group(),
    lit = new THREE.MeshBasicMaterial({ color: 0xffd98a });
  for (let c = 0; c < cols; c++) {
    const pane = new THREE.Mesh(
      new THREE.PlaneGeometry(((cw - 36) / 1024) * doorW, ((rh - 48) / 448) * doorH),
      lit,
    );
    pane.position.set(((c + 0.5) / cols - 0.5) * doorW, doorH * (1 - 0.5 / rows), -0.094);
    lights.add(pane);
  }
  lights.visible = false;
  g.add(lights);
  G.garage = { z, wallW, wallH, doorW, doorH, lights };
  // colliders: the door (booms) and the wall either side and above it (thuds); each is a deep block
  // behind its visible face so a hard shot can't push through
  propBox(g, doorW / 2, doorH / 2, 0.5, 0, doorH / 2, -0.095 - 0.5, 'tutor', 'garage');
  for (const sx of [-1, 1])
    propBox(
      g,
      sideW / 2,
      wallH / 2,
      0.5,
      sx * (doorW / 2 + sideW / 2),
      wallH / 2,
      -0.5,
      'tutor',
      'wood',
    );
  propBox(g, doorW / 2, headH / 2, 0.5, 0, doorH + headH / 2, -0.5, 'tutor', 'wood');
}
export let recycleTex: THREE.CanvasTexture | null = null;
export function recycleTexture() {
  // the three chasing arrows: a rounded triangle split into three bands, each starting mid-side,
  // folding round a corner and ending in an arrowhead that points at the next band
  if (recycleTex) return recycleTex;
  const S = 256,
    c = document.createElement('canvas');
  c.width = c.height = S;
  const g = ctx2d(c);
  const R = S * 0.36,
    cx = S / 2,
    cy = S * 0.56,
    rc = S * 0.09; // corner rounding
  const corners = [0, 1, 2].map((k) => {
    const a = -Math.PI / 2 + (k * 2 * Math.PI) / 3;
    return [cx + Math.cos(a) * R, cy + Math.sin(a) * R];
  });
  // sample the rounded-triangle outline (clockwise) at even spacing
  const raw: [number, number][] = [];
  for (let k = 0; k < 3; k++) {
    const [ax, ay] = corners[k],
      [bx, by] = corners[(k + 1) % 3];
    // corner arc at b, between edges a->b and b->next
    const nx = corners[(k + 2) % 3];
    const u1 = Math.hypot(bx - ax, by - ay),
      dx1 = (bx - ax) / u1,
      dy1 = (by - ay) / u1,
      u2 = Math.hypot(nx[0] - bx, nx[1] - by),
      dx2 = (nx[0] - bx) / u2,
      dy2 = (nx[1] - by) / u2,
      cut = rc * Math.tan(Math.PI / 3); // tangent distance for a 120° turn
    for (let t = cut; t <= u1 - cut; t += 1) raw.push([ax + dx1 * t, ay + dy1 * t]);
    const sx = bx - dx1 * cut,
      sy = by - dy1 * cut,
      ex = bx + dx2 * cut,
      ey = by + dy2 * cut;
    for (let t = 0; t <= 1; t += 0.05) {
      // quadratic bezier through the corner gives a smooth fold
      const m = 1 - t;
      raw.push([
        m * m * sx + 2 * m * t * bx + t * t * ex,
        m * m * sy + 2 * m * t * by + t * t * ey,
      ]);
    }
  }
  const n = raw.length,
    band = S * 0.085,
    gap = Math.round(n * 0.035),
    head = Math.round(n * 0.06);
  g.lineCap = 'butt';
  g.lineJoin = 'round';
  g.strokeStyle = g.fillStyle = '#fff';
  g.lineWidth = band;
  const mid = Math.round(n / 6); // middle of the first side
  for (let k = 0; k < 3; k++) {
    const i0 = mid + Math.round((k * n) / 3) + gap,
      i1 = mid + Math.round(((k + 1) * n) / 3) - gap - head;
    const P = (i: number) => raw[((i % n) + n) % n];
    g.beginPath();
    g.moveTo(...P(i0));
    for (let i = i0 + 1; i <= i1; i++) g.lineTo(...P(i));
    g.stroke();
    // arrowhead from i1 to i1+head along the outline
    const [x0, y0] = P(i1),
      [x1, y1] = P(i1 + head),
      dir = Math.atan2(y1 - y0, x1 - x0),
      w = band * 1.15;
    g.beginPath();
    g.moveTo(x0 + Math.cos(dir + Math.PI / 2) * w, y0 + Math.sin(dir + Math.PI / 2) * w);
    g.lineTo(x1, y1);
    g.lineTo(x0 + Math.cos(dir - Math.PI / 2) * w, y0 + Math.sin(dir - Math.PI / 2) * w);
    g.closePath();
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  recycleTex = t;
  return recycleTex;
}
