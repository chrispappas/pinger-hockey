// Driveway: clutter, shooting mat, garage.
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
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
    const tire = new THREE.Mesh(
      new THREE.TorusGeometry(R0, tube, 16, 40),
      new THREE.MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.85 }),
    );
    const lean = 0.28,
      t = new THREE.Group();
    tire.castShadow = true;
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
// ---------- Log (driveway option) ----------
// A log lying across the driveway in front of the net, a little wider than the net: a puck along the
// ground thunks off it, so you have to saucer over it.
/** Diameter (it stands 35 cm tall), how far it sticks out past each post and how far in front of
 *  the goal line, metres. */
export const LOG = { d: 0.35, over: 0.3, z: 2.0 };
export function buildLog() {
  const r = LOG.d / 2,
    len = L.goalW + 2 * LOG.over,
    bark = new THREE.MeshStandardMaterial({ map: barkTexture(), roughness: 0.9 }),
    end = new THREE.MeshStandardMaterial({ map: logEndTexture(), roughness: 0.8 });
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.94, len, 28, 1), [bark, end, end]);
  m.rotation.z = Math.PI / 2;
  m.rotation.x = 0.05; // not laid perfectly square
  m.position.set(0, r, LOG.z);
  m.castShadow = m.receiveShadow = true;
  levelGroup.add(m);
  const q = new CANNON.Quaternion().setFromEuler(0.05, 0, Math.PI / 2);
  addStatic(
    new CANNON.Cylinder(r, r * 0.94, len, 20),
    new CANNON.Vec3(0, r, LOG.z),
    'plastic',
    q,
  ).prop = 'wood';
}
let barkTex: THREE.CanvasTexture | null = null,
  endTex: THREE.CanvasTexture | null = null;
/** Bark: dark furrows running along the log over a grey-brown base. */
export function barkTexture() {
  if (barkTex) return barkTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const g = ctx2d(c);
  g.fillStyle = '#9a7a58';
  g.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 140; i++) {
    const x = Math.random() * 256,
      w = 2 + Math.random() * 6;
    g.fillStyle = `rgba(${45 + Math.random() * 30},${32 + Math.random() * 20},18,${0.3 + Math.random() * 0.35})`;
    g.fillRect(x, 0, w, 512);
  }
  for (let i = 0; i < 260; i++) {
    g.fillStyle = `rgba(190,165,130,${Math.random() * 0.3})`;
    g.fillRect(
      Math.random() * 256,
      Math.random() * 512,
      3 + Math.random() * 8,
      2 + Math.random() * 30,
    );
  }
  barkTex = new THREE.CanvasTexture(c);
  barkTex.colorSpace = THREE.SRGBColorSpace;
  barkTex.wrapS = barkTex.wrapT = THREE.RepeatWrapping;
  barkTex.repeat.set(3, 4);
  return barkTex;
}
/** The sawn end: pale wood with growth rings and a bark rim. */
export function logEndTexture() {
  if (endTex) return endTex;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = ctx2d(c);
  g.fillStyle = '#4a3523';
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = '#d8b582';
  g.beginPath();
  g.arc(128, 128, 112, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = 'rgba(140,95,50,0.55)';
  for (let rr = 8; rr < 110; rr += 6 + Math.random() * 6) {
    g.lineWidth = 1 + Math.random() * 1.5;
    g.beginPath();
    g.arc(128 + Math.random() * 3, 128 + Math.random() * 3, rr, 0, Math.PI * 2);
    g.stroke();
  }
  endTex = new THREE.CanvasTexture(c);
  endTex.colorSpace = THREE.SRGBColorSpace;
  return endTex;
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
  G.garage = { z, wallW, wallH, doorW, doorH };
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
