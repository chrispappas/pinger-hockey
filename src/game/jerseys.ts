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

/** The logo's own colours (public/logo/pinger-nameplate.svg), so the crest matches the cloth. */
export const JERSEY_COL = {
  navy: '#14243c',
  bar: '#182a45',
  seam: '#0c1626', // seams and the neck opening: a shade under the navy
  red: '#df262a',
  white: '#ffffff',
};
/** A colourway. stripe/gap/red make up the bands (stripe outside, gap between, red in the middle);
 *  yoke, if set, colours the shoulders down to the yoke seam, with yokeLine (a stripe) under it. */
export type Kit = {
  body: string;
  knit: string;
  seam: string;
  stripe: string;
  gap: string;
  red: string;
  yoke?: string;
  yokeLine?: string;
  collar: string;
  inside: string;
  trim: string;
  lace: string;
  bar?: string;
  letter: string;
  num: string;
  numEdge: string;
};
export const KITS = {
  /** Navy, white and red stripes, white lettering on a navy namebar. */
  home: {
    body: JERSEY_COL.navy,
    knit: 'rgba(255,255,255,0.03)',
    seam: JERSEY_COL.seam,
    stripe: JERSEY_COL.white,
    gap: JERSEY_COL.navy,
    red: JERSEY_COL.red,
    collar: JERSEY_COL.seam,
    inside: JERSEY_COL.seam,
    trim: JERSEY_COL.white,
    lace: '#f4f1ea',
    bar: JERSEY_COL.bar,
    letter: JERSEY_COL.white,
    num: JERSEY_COL.white,
    numEdge: JERSEY_COL.red,
  },
  /** White, with navy shoulders over a red stripe, navy and red bands, red laces and neck trim, navy
   *  lettering straight on the cloth. */
  white: {
    body: '#f6f7f4',
    knit: 'rgba(0,0,0,0.035)',
    seam: 'rgba(12,22,38,0.25)',
    stripe: JERSEY_COL.navy,
    gap: '#f6f7f4',
    red: JERSEY_COL.red,
    yoke: JERSEY_COL.navy,
    yokeLine: JERSEY_COL.red,
    collar: JERSEY_COL.navy,
    inside: '#cfd5dd',
    trim: JERSEY_COL.red,
    lace: JERSEY_COL.red,
    letter: JERSEY_COL.navy,
    num: JERSEY_COL.navy,
    numEdge: JERSEY_COL.red,
  },
} satisfies Record<string, Kit>;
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
/** How far the front's neckline dips below the collar, m. */
const NECK_DROP = 0.1;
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
export const JERSEYS: { name: string; num: string; front?: boolean; kit?: keyof typeof KITS }[] = [
  { name: 'PINGER', num: '16' },
  { name: 'PAPPAS', num: '3', kit: 'white' },
  { name: 'SNIPES', num: '91' },
  { name: 'CELLY', num: '19' },
  { name: 'BARDOWN', num: '7' },
  { name: 'MCDANGLES', num: '88' },
  { name: 'SHORE', num: '69', kit: 'white' },
  { name: 'BUFF', num: '33', kit: 'white' },
  { name: 'DUCKY', num: '10' },
  // hung front out: the V-neck and the P crest
  { name: 'PINGER', num: '9', front: true },
  { name: 'PINGER', num: '27', front: true, kit: 'white' },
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
/** The band: stripe, gap, red, gap, stripe, as fractions of its width. */
const BAND = (k: Kit): [string, number][] => [
  [k.stripe, 0.24],
  [k.gap, 0.08],
  [k.red, 0.36],
  [k.gap, 0.08],
  [k.stripe, 0.24],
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
  kit: Kit,
) {
  let t = 0;
  for (const [col, f] of BAND(kit)) {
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

/** Spread a canvas's drawing outward into the empty space round it by up to px: the rounded edges
 *  bulge past the outline, and must still find the band colours there, not transparent black. */
function bleed(c: HTMLCanvasElement, px: number) {
  const x = ctx2d(c);
  x.save();
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.globalCompositeOperation = 'destination-over';
  for (let r = 2; r <= px; r += 2)
    for (let a = 0; a < 8; a++)
      x.drawImage(
        c,
        Math.round(Math.cos((a * Math.PI) / 4) * r),
        Math.round(Math.sin((a * Math.PI) / 4) * r),
      );
  x.restore();
}
function texture(c: HTMLCanvasElement) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
/** The front's own parts, in template px. That face is seen from the wall side, so the canvas comes
 *  out mirrored: draw it flipped about the centre line so the P reads the right way round. */
function drawFront(x: CanvasRenderingContext2D, kit: Kit) {
  x.save();
  x.translate(2 * CX, 0);
  x.scale(-1, 1);
  // the neckline scoops NECK_DROP below the back's collar: the opening shows the jersey's inside
  const vTop = TOP + NECK_DROP / S,
    vTip = vTop + 66,
    vHalf = 34;
  x.fillStyle = kit.inside;
  x.beginPath();
  x.moveTo(702, TOP);
  x.lineTo(818, TOP);
  x.bezierCurveTo(816, vTop - 20, CX + vHalf + 10, vTop, CX + vHalf, vTop);
  x.lineTo(CX, vTip); // and on down into the V
  x.lineTo(CX - vHalf, vTop);
  x.bezierCurveTo(CX - vHalf - 10, vTop, 704, vTop - 20, 702, TOP);
  x.fill();
  // white trim round the scoop and down the V
  x.strokeStyle = kit.trim;
  x.lineWidth = 5;
  x.lineJoin = 'round';
  x.beginPath();
  x.moveTo(702, TOP);
  x.bezierCurveTo(704, vTop - 20, CX - vHalf - 10, vTop, CX - vHalf, vTop);
  x.lineTo(CX, vTip);
  x.lineTo(CX + vHalf, vTop);
  x.bezierCurveTo(CX + vHalf + 10, vTop, 816, vTop - 20, 818, TOP);
  x.stroke();
  // laces criss-crossing the V through eyelets, tied off with two loose ends
  const eyes: [number, number][] = [];
  for (let i = 0; i < 3; i++) {
    const y = vTop + 14 + i * 16,
      half = (vHalf - 4) * (1 - (y - vTop) / (vTip - vTop)) + 6;
    eyes.push([CX - half, y], [CX + half, y]);
  }
  x.fillStyle = kit.trim;
  for (const [ex, ey] of eyes) {
    x.beginPath();
    x.arc(ex, ey, 2.6, 0, Math.PI * 2);
    x.fill();
  }
  x.strokeStyle = kit.lace;
  x.lineWidth = 2.6;
  x.lineCap = 'round';
  x.beginPath();
  for (let i = 0; i + 3 < eyes.length; i += 2) {
    x.moveTo(...eyes[i]);
    x.lineTo(...eyes[i + 3]);
    x.moveTo(...eyes[i + 1]);
    x.lineTo(...eyes[i + 2]);
  }
  const [lx, ly] = eyes[eyes.length - 2],
    [rx, ry] = eyes[eyes.length - 1];
  x.moveTo(lx, ly);
  x.quadraticCurveTo(CX - 10, ly + 20, CX - 10, ly + 42);
  x.moveTo(rx, ry);
  x.quadraticCurveTo(CX + 10, ry + 20, CX + 12, ry + 38);
  x.stroke();
  x.restore();
}
/** The crest on the front: the app's P icon itself, square in its red box, centred at (cx, cy) in
 *  template px, size px wide. */
// top edge at y 192, level with the laces' loose ends
export const CREST = { src: '/icon-512.png', cx: 760, cy: 279, size: 173 };
let crestImg: HTMLImageElement | null = null;
/** Draw the crest onto a front canvas once the icon has loaded, then refresh its texture. */
function drawCrest(c: HTMLCanvasElement, t: THREE.CanvasTexture) {
  const img = (crestImg ??= Object.assign(new Image(), { src: CREST.src }));
  const paint = () => {
    const x = ctx2d(c),
      { k, x0, y0 } = BOX,
      s = CREST.size;
    x.save();
    x.setTransform(k, 0, 0, k, -x0 * k, -y0 * k);
    // the front is seen from behind its canvas: flip so the P reads the right way round
    x.translate(2 * CREST.cx, 0);
    x.scale(-1, 1);
    x.drawImage(img, CREST.cx - s / 2, CREST.cy - s / 2, s, s);
    x.restore();
    t.needsUpdate = true;
  };
  if (img.complete && img.naturalWidth) paint();
  else img.addEventListener('load', paint, { once: true });
}
/** One face of a jersey: its back (namebar and number); its front (the template's lace-up V-neck and
 *  the app's P icon as the crest); or its edge: just the bands, so they wrap round the rounded sides. */
function jerseyTexture(
  name: string,
  num: string,
  kit: Kit,
  face: 'back' | 'front' | 'edge' = 'back',
) {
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
  x.fillStyle = kit.body;
  x.fillRect(x0, y0, x1 - x0, y1 - y0);
  // coloured shoulders down to the yoke seam, a stripe along it
  if (kit.yoke) {
    const yoke = (dy: number) => {
      x.beginPath();
      x.moveTo(x0, y0);
      x.lineTo(x1, y0);
      x.lineTo(x1, 118 + dy);
      x.lineTo(920, 118 + dy);
      x.quadraticCurveTo(CX, 112 + dy, 600, 118 + dy);
      x.lineTo(x0, 118 + dy);
      x.closePath();
      x.fill();
    };
    if (kit.yokeLine) {
      x.fillStyle = kit.yokeLine;
      yoke(7);
    }
    x.fillStyle = kit.yoke;
    yoke(0);
  }
  // a faint knit so it isn't flat plastic
  x.fillStyle = kit.knit;
  for (let yy = y0; yy < y1; yy += 3)
    for (let xx = x0 + ((yy / 3) % 2) * 1.5; xx < x1; xx += 3) x.fillRect(xx, yy, 0.8, 0.8);
  // hem band, straight across the body (kept off the sleeves hanging beside it)
  x.save();
  clipTo(x, bodyPx());
  band(x, 600, 428, 920, 428, 0, 1, 40, kit);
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
    band(x, sx(mx - px * 60), my - py * 60, sx(mx + px * 60), my + py * 60, side * ux, uy, 36, kit);
    x.restore();
  }
  // seams: the yoke across the shoulders, and each sleeve's seam from shoulder to armpit
  x.strokeStyle = kit.seam;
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
  x.fillStyle = kit.collar;
  x.beginPath();
  x.moveTo(702, 52);
  x.lineTo(818, 52);
  x.quadraticCurveTo(CX, 70, 702, 52);
  x.fill();
  if (face !== 'back') {
    if (face === 'front') drawFront(x, kit);
    x.restore();
    if (face === 'edge') bleed(c, 12);
    const t = texture(c);
    if (face === 'front') drawCrest(c, t);
    return t;
  }
  // namebar, name and number
  if (kit.bar) {
    x.fillStyle = kit.bar;
    x.fillRect(CX - 92, 140, 184, 52);
  }
  blockText(x, name, CX, 184, 36, kit.letter, undefined, 0.1, 172);
  blockText(x, num, CX, 372, 150, kit.num, { col: kit.numEdge, w: 5 }, 0.12, 250);
  x.restore();
  // a soft dark edge round the outline, like the template's line
  x.strokeStyle = 'rgba(0,0,0,0.45)';
  x.lineWidth = 2.5;
  x.beginPath();
  out.forEach(([px, py], i) => (i ? x.lineTo(px, py) : x.moveTo(px, py)));
  x.closePath();
  x.stroke();
  return texture(c);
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
  showFront = false,
  kit: Kit = KITS.home,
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
  // the caps group holds the wall-side face (the jersey's front) then the outward one (its back):
  // give the front its own material
  const caps = geo.groups[0],
    half = caps.count / 2;
  geo.groups.splice(
    0,
    1,
    { start: caps.start, count: half, materialIndex: 2 },
    { start: caps.start + half, count: half, materialIndex: 0 },
  );
  // back, edges (extrude group 1: the bands carry on round them) and front
  const body = new THREE.Mesh(geo, [
    new THREE.MeshStandardMaterial({ map: jerseyTexture(name, num, kit), roughness: 0.85 }),
    new THREE.MeshStandardMaterial({ map: jerseyTexture(name, num, kit, 'edge'), roughness: 0.9 }),
    new THREE.MeshStandardMaterial({
      map: jerseyTexture(name, num, kit, 'front'),
      roughness: 0.85,
    }),
  ]);
  // its wall-side face (bevel included) stands D.off off the wall; turned round to show its front
  if (showFront) {
    body.rotation.y = Math.PI;
    body.position.z = D.off + D.round + D.body;
  } else body.position.z = D.off + D.round;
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
