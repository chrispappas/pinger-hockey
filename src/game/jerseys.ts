// Hockey jerseys hung on the wall on hangers, back out. The outline is traced from a flat jersey
// template (back view): broad sloping shoulders, long sleeves angling slightly out to square cuffs,
// a straight-sided body. One mesh cut to that outline carries a canvas drawn in the same traced
// coordinates: the Pinger nameplate's navy (lightened), a wide white / red / white band straight
// across each forearm and round the hem, a yoke seam, a namebar and the number, lettered in the
// logo's College Block face (blockFont.ts) and edged in red.
import * as THREE from 'three';
import { ctx2d } from './textures';
import { levelGroup } from './level';
import { BLOCK } from './blockFont';

/** The nameplate's colours, lightened 10% toward white (the logo's navy reads near-black on a wall). */
export const JERSEY_COL = {
  navy: '#2c3a50',
  bar: '#344662',
  seam: '#1e2a3c',
  red: '#e23c3f',
  white: '#ffffff',
};
/** Collar-to-hem height, m (the outline scales to it). */
export const JERSEY_H = 0.9;
/** The jersey's thickness (m, a folded-over shirt with a hanger in it, edges rounded) and how far its
 *  back stands off the wall at the collar, where the hanger holds it out; from there it leans back
 *  so its hem rests on the wall. */
export const JERSEY_DEPTH = { body: 0.026, round: 0.007, off: 0.008 };
/** The hanger's wire hook: ring radius, and its centre against a coat hook at hookY: down by its
 *  radius less the shaft's (so the ring's top rests on the top of the shaft) and out from the wall
 *  only a touch, so its top meets the wall at the top of the coat hook. */
export const HANGER = { r: 0.022, top: 0.011, out: 0.012 };

// ---------- The traced outline, in the template's pixels (back view, x right, y down) ----------
// Centre line x = 760; collar top y = 52; hem y = 522. Right half, collar to hem; mirrored for the left.
const CX = 760,
  TOP = 52,
  HEM = 522;
const RIGHT: [number, number][] = [
  [818, 52], // collar corner
  [905, 86], // shoulder point
  [928, 128], // top of the sleeve
  [989, 470], // cuff, outer corner
  [984, 486],
  [932, 494], // cuff, inner corner
  [897, 350], // armpit: the sleeve's inner edge meets the body
  [899, 522], // hem corner
];
/** The sleeve: its shoulder seam and the axis it hangs along (template px), for bands across it. */
const SLEEVE: Record<'seamTop' | 'seamArm' | 'cuffMid', [number, number]> = {
  seamTop: [905, 92],
  seamArm: [897, 350],
  cuffMid: [960, 488],
};
const S = JERSEY_H / (HEM - TOP); // metres per template px
/** Canvas: the template's bounding box, at this many canvas px per template px. */
const BOX = { x0: 520, y0: 40, x1: 1000, y1: 530, k: 2 };
const outlinePx = (): [number, number][] => [
  ...RIGHT.map(([x, y]) => [2 * CX - x, y] as [number, number]).reverse(),
  ...RIGHT,
];

/** A sleeve's panel (template px): from the shoulder seam out round the cuff to the armpit; side
 *  1 = right, -1 = left. */
const sleevePx = (side: number): [number, number][] =>
  (
    [
      [SLEEVE.seamTop[0], SLEEVE.seamTop[1] - 8],
      [905, 86],
      [928, 128],
      [989, 470],
      [984, 486],
      [932, 494],
      SLEEVE.seamArm,
    ] as [number, number][]
  ).map(([x, y]) => [CX + side * (x - CX), y]);
/** The body's panel: collar to hem between the two sleeve seams. */
const bodyPx = (): [number, number][] => {
  const r: [number, number][] = [[818, 52], SLEEVE.seamTop, SLEEVE.seamArm, [899, 522]];
  return [...r.map(([x, y]) => [2 * CX - x, y] as [number, number]).reverse(), ...r];
};
function clipTo(x: CanvasRenderingContext2D, pts: [number, number][]) {
  x.beginPath();
  pts.forEach(([px, py], i) => (i ? x.lineTo(px, py) : x.moveTo(px, py)));
  x.closePath();
  x.clip();
}
/** The jerseys hung in the locker room: edit freely. Names use A-Z, space, . - ' (lower case is
 *  raised); numbers are up to two digits. Long names shrink to fit the namebar. Each hangs on a
 *  different stall, spread round the room; extras beyond the stall count are left off. */
export const JERSEYS: { name: string; num: string }[] = [
  { name: 'PINGER', num: '16' },
  { name: 'PAPPAS', num: '3' },
  { name: 'SNIPES', num: '91' },
  { name: 'CELLY', num: '19' },
  { name: 'BARDOWN', num: '7' },
  { name: 'MCDANGLES', num: '88' },
  { name: 'SHORE', num: '69' },
  { name: 'BUFF', num: '33' },
  { name: 'DUCKY', num: '10' },
];

/** Write text in the logo's block face, centred on (cx, baseline), capitals cap px tall (smaller if
 *  needed to fit maxW): stroked (the border) then filled. */
function blockText(
  x: CanvasRenderingContext2D,
  text: string,
  cx: number,
  baseline: number,
  cap: number,
  fill: string,
  stroke?: { col: string; w: number },
  track = 0.08,
  maxW = Infinity,
) {
  const gap = BLOCK.capH * track,
    glyphs = text
      .toUpperCase()
      .split('')
      .map((c) => (c === ' ' ? { adv: BLOCK.space, d: '' } : BLOCK.glyphs[c]))
      .filter(Boolean),
    w = glyphs.reduce((a, g) => a + g.adv, 0) + gap * (glyphs.length - 1),
    k = Math.min(cap / BLOCK.capH, maxW / w);
  x.save();
  x.translate(cx - (w * k) / 2, baseline);
  x.scale(k, k);
  const paths = glyphs.map((g) => new Path2D(g.d));
  const pass = (stroked: boolean) => {
    x.save();
    paths.forEach((p, i) => {
      if (stroked) x.stroke(p);
      else x.fill(p);
      x.translate(glyphs[i].adv + gap, 0);
    });
    x.restore();
  };
  if (stroke) {
    x.strokeStyle = stroke.col;
    x.lineWidth = (stroke.w * 2) / k; // half of it hides under the fill
    x.lineJoin = 'miter';
    pass(true);
  }
  x.fillStyle = fill;
  pass(false);
  x.restore();
}
/** The band: white, navy gap, red, navy gap, white, as fractions of its width. */
const BAND: [string, number][] = [
  [JERSEY_COL.white, 0.24],
  [JERSEY_COL.navy, 0.08],
  [JERSEY_COL.red, 0.36],
  [JERSEY_COL.navy, 0.08],
  [JERSEY_COL.white, 0.24],
];
/** Draw a band of width w (px) along a line, from (ax, ay) across to (bx, by), stacked toward (nx, ny). */
function band(
  x: CanvasRenderingContext2D,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  nx: number,
  ny: number,
  w: number,
) {
  let t = 0;
  for (const [col, f] of BAND) {
    const a = t * w,
      b = (t + f) * w;
    x.fillStyle = col;
    x.beginPath();
    x.moveTo(ax + nx * a, ay + ny * a);
    x.lineTo(bx + nx * a, by + ny * a);
    x.lineTo(bx + nx * b, by + ny * b);
    x.lineTo(ax + nx * b, ay + ny * b);
    x.closePath();
    x.fill();
    t += f;
  }
}

function jerseyTexture(name: string, num: string) {
  const { x0, y0, x1, y1, k } = BOX,
    c = document.createElement('canvas');
  c.width = (x1 - x0) * k;
  c.height = (y1 - y0) * k;
  const x = ctx2d(c);
  x.scale(k, k);
  x.translate(-x0, -y0); // draw in template px from here on
  // clip to the outline so bands stop at its edge
  const out = outlinePx();
  x.beginPath();
  out.forEach(([px, py], i) => (i ? x.lineTo(px, py) : x.moveTo(px, py)));
  x.closePath();
  x.save();
  x.clip();
  x.fillStyle = JERSEY_COL.navy;
  x.fillRect(x0, y0, x1 - x0, y1 - y0);
  // a faint knit so it isn't flat plastic
  x.fillStyle = 'rgba(255,255,255,0.03)';
  for (let yy = y0; yy < y1; yy += 3)
    for (let xx = x0 + ((yy / 3) % 2) * 1.5; xx < x1; xx += 3) x.fillRect(xx, yy, 0.8, 0.8);
  // hem band, straight across the body (kept off the sleeves hanging beside it)
  x.save();
  clipTo(x, bodyPx());
  band(x, 600, 428, 920, 428, 0, 1, 40);
  x.restore();
  // a band straight across each forearm: square to the sleeve's axis, as on the template
  for (const side of [-1, 1]) {
    const sx = (px: number) => CX + side * (px - CX);
    const [tx, ty] = SLEEVE.seamTop,
      [cx, cy] = SLEEVE.cuffMid,
      ax = cx - tx,
      ay = cy - ty,
      L = Math.hypot(ax, ay),
      ux = ax / L,
      uy = ay / L; // down the sleeve
    // the band's top edge 62% of the way down the sleeve, spanning it with room to spare
    const mx = tx + ax * 0.6,
      my = ty + ay * 0.6,
      px = -uy,
      py = ux; // across the sleeve
    // kept to the sleeve: it stops at the seam instead of running into the body
    x.save();
    clipTo(x, sleevePx(side));
    band(x, sx(mx - px * 60), my - py * 60, sx(mx + px * 60), my + py * 60, side * ux, uy, 36);
    x.restore();
  }
  // seams: the yoke across the shoulders, and each sleeve's seam from shoulder to armpit
  x.strokeStyle = JERSEY_COL.seam;
  x.lineWidth = 1.6;
  x.beginPath();
  x.moveTo(600, 118);
  x.quadraticCurveTo(CX, 112, 920, 118);
  for (const side of [-1, 1]) {
    const sx = (px: number) => CX + side * (px - CX);
    x.moveTo(sx(SLEEVE.seamTop[0]), SLEEVE.seamTop[1]);
    x.lineTo(sx(SLEEVE.seamArm[0]), SLEEVE.seamArm[1]);
  }
  x.stroke();
  // collar band
  x.fillStyle = JERSEY_COL.seam;
  x.beginPath();
  x.moveTo(702, 52);
  x.lineTo(818, 52);
  x.quadraticCurveTo(CX, 70, 702, 52);
  x.fill();
  // namebar, name and number
  x.fillStyle = JERSEY_COL.bar;
  x.fillRect(CX - 92, 140, 184, 52);
  blockText(x, name, CX, 184, 36, JERSEY_COL.white, undefined, 0.1, 172);
  blockText(x, num, CX, 372, 150, JERSEY_COL.white, { col: JERSEY_COL.red, w: 5 }, 0.12, 250);
  x.restore();
  // a soft dark edge round the outline, like the template's line
  x.strokeStyle = 'rgba(0,0,0,0.45)';
  x.lineWidth = 2.5;
  x.beginPath();
  out.forEach(([px, py], i) => (i ? x.lineTo(px, py) : x.moveTo(px, py)));
  x.closePath();
  x.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** A jersey on a hanger, hung from the coat hook on the wall at (x, z), height hookY, the wall facing
 *  out along (nx, nz). */
export function hangJersey(
  name: string,
  num: string,
  x: number,
  z: number,
  nx: number,
  nz: number,
  hookY: number,
) {
  const g = new THREE.Group();
  const shape = new THREE.Shape(
    outlinePx().map(([px, py]) => new THREE.Vector2((px - CX) * S, (HEM - py) * S)),
  );
  const D = JERSEY_DEPTH,
    geo = new THREE.ExtrudeGeometry(shape, {
      depth: D.body,
      bevelEnabled: true,
      bevelThickness: D.round,
      bevelSize: D.round,
      bevelSegments: 3,
      curveSegments: 4,
    }),
    pos = geo.attributes.position,
    uv = geo.attributes.uv;
  const { x0, y0, x1, y1 } = BOX;
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i) / S + CX,
      py = HEM - pos.getY(i) / S;
    uv.setXY(i, (px - x0) / (x1 - x0), 1 - (py - y0) / (y1 - y0)); // front, back and edges alike
  }
  geo.computeVertexNormals();
  // front and back carry the drawn jersey; the rounded edges (extrude group 1) are plain cloth
  const body = new THREE.Mesh(geo, [
    new THREE.MeshStandardMaterial({ map: jerseyTexture(name, num), roughness: 0.85 }),
    new THREE.MeshStandardMaterial({ color: JERSEY_COL.navy, roughness: 0.9 }),
  ]);
  body.position.z = D.off + D.round; // its back face (bevel included) stands D.off off the wall
  g.add(body);
  // the hanger, inside the jersey: its shoulder bars sit behind the cloth, following the shoulders,
  // so only the wire shows, rising from the collar to a hook round the coat hook
  const wire = new THREE.MeshStandardMaterial({ color: 0xb8bcc0, metalness: 0.8, roughness: 0.3 }),
    plastic = new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.5 }),
    H = JERSEY_H,
    mid = D.off + D.round + D.body / 2; // the hanger runs through the middle of the jersey
  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.02, 0.008), plastic);
    arm.position.set(side * 0.085, H - 0.04, mid);
    arm.rotation.z = -side * 0.55;
    g.add(arm);
  }
  // the hook ring's centre, in the jersey's frame (z out from the wall)
  const hy = H + 0.07,
    hz = HANGER.out;
  const a = new THREE.Vector3(0, H - 0.04, mid),
    b = new THREE.Vector3(0, hy - HANGER.r, hz),
    stem = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, a.distanceTo(b), 8), wire);
  stem.position.copy(a).add(b).multiplyScalar(0.5);
  stem.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  g.add(stem);
  // the hook: an open ring in the wall's plane, its top over the coat hook's shaft
  const hook = new THREE.Mesh(
    new THREE.TorusGeometry(HANGER.r, 0.003, 6, 20, Math.PI * 1.35),
    wire,
  );
  hook.position.set(0, hy, hz);
  hook.rotation.z = -Math.PI * 0.5; // the opening faces down-right, the closed side up and over
  g.add(hook);
  g.traverse((o) => (o.castShadow = true));
  // hung from the coat hook: pivot at the hook ring, tilted back about it until the hem's back face
  // touches the wall (the collar stays D.off out)
  const pivot = new THREE.Group();
  g.position.set(0, -hy, -hz);
  pivot.add(g);
  pivot.rotation.x = Math.asin(D.off / hy);
  const hang = new THREE.Group();
  hang.add(pivot);
  pivot.position.set(0, 0, hz);
  hang.position.set(x, hookY + HANGER.top - HANGER.r, z);
  hang.rotation.y = Math.atan2(nx, nz);
  levelGroup.add(hang);
  return hang;
}
