// Rink: NHL dimensions, boards, speed clock.
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import logoUrl from '../assets/wpg-logo.svg?url';
import hawksUrl from '../assets/winterhawks-logo.jpg?url';
import { S } from '../store';
import { G, type ClockBody, type CollideEvent } from './shared';
import { ctx2d } from './textures';

/** A dasher-board ad: a nameplate image with the url under it, or a logo beside a title. */
export type BoardAd =
  | {
      plate: string;
      /** the plate itself within the png (sx, sy, sw, sh), without its transparent margin */
      plateCrop: [number, number, number, number];
      plateAspect: number;
      url: string;
      titleColor: string;
    }
  | {
      logo: string;
      logoAspect: number;
      /** logo on the right (the board left of the net), text on the left */
      logoRight?: boolean;
      title: string;
      titleColor: string;
      sub?: string;
      url?: string;
    };
import { noise } from './audio';
import { camHome, camTarget } from './basement';
import { clockWhacked } from './eggs';
import { AD } from './engine';
import { L, levelGroup, proj, state } from './level';
import { wake } from './loop';
import { M, world } from './physics';
import { propBox } from './props';
import { camera } from './renderer';
import { markImpact, spot } from './spot';

// ---------- Rink: NHL dimensions, goal line at z = 0 ----------
// End boards 11 ft behind the goal line, 85 ft wide, 28 ft corner radius. Boards are 42 in high
// with a yellow kick plate along the bottom and plexiglass above.
export const RINK = {
  halfW: 12.954,
  end: -3.353,
  cornerR: 8.534,
  far: 26,
  boardH: 1.067,
  kickH: 0.25,
  glassH: 1.8,
};
/** How far back the ice is built: a full-length shot needs the neutral zone and beyond. */
export const RINK_FAR = { usual: 26, long: 46 };
export function buildRink() {
  RINK.far = S.distance.value === 'long' ? RINK_FAR.long : RINK_FAR.usual;
  const { halfW, end, cornerR, far, boardH, kickH, glassH } = RINK,
    cx = halfW - cornerR,
    cz = end + cornerR;
  // outline of the ice: far side straight, near end rounded
  const pts: [number, number][] = [];
  const N = 16;
  pts.push([-halfW, far]);
  for (let k = 0; k <= N; k++) {
    const a = Math.PI - (k / N) * (Math.PI / 2); // 180° -> 90°: left side round to the end boards
    pts.push([-cx + Math.cos(a) * cornerR, cz - Math.sin(a) * cornerR]);
  }
  for (let k = 0; k <= N; k++) {
    const a = Math.PI / 2 - (k / N) * (Math.PI / 2); // 90° -> 0°: end boards round to the right side
    pts.push([cx + Math.cos(a) * cornerR, cz - Math.sin(a) * cornerR]);
  }
  pts.push([halfW, far]);
  // ice sheet (shape in x / -z, laid flat)
  const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
  const geo = new THREE.ShapeGeometry(shape, 24),
    uv = geo.attributes.uv,
    pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++)
    uv.setXY(i, (pos.getX(i) + halfW) / (2 * halfW), 1 - (-pos.getY(i) - end) / (far - end));
  const ice = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({ map: rinkTexture(), roughness: 0.25, metalness: 0.05 }),
  );
  ice.rotation.x = -Math.PI / 2;
  ice.receiveShadow = true;
  levelGroup.add(ice);
  buildRinkMarkings();
  // boards, kick plate and glass: one panel per outline segment, each with its own collider
  const white = new THREE.MeshStandardMaterial({ color: 0xf4f5f2, roughness: 0.45 }),
    yellow = new THREE.MeshStandardMaterial({ color: 0xf2c200, roughness: 0.5 }),
    cap = new THREE.MeshStandardMaterial({ color: 0x2a2f36, roughness: 0.6 }),
    stanchion = new THREE.MeshStandardMaterial({
      color: 0x9aa3ad,
      roughness: 0.35,
      metalness: 0.7,
    }),
    glass = new THREE.MeshPhysicalMaterial({
      color: 0xe8f4ff,
      roughness: 0.05,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    T = 0.12;
  const panel = (ax: number, az: number, bx: number, bz: number) => {
    const len = Math.hypot(bx - ax, bz - az) + 0.02,
      mx = (ax + bx) / 2,
      mz = (az + bz) / 2,
      yaw = Math.atan2(-(bz - az), bx - ax),
      // (nx, nz) is the outward normal; push each panel out by half its thickness so the inner
      // face (the group's local +z) sits on the outline
      nx = (bz - az) / (len - 0.02),
      nz = -(bx - ax) / (len - 0.02),
      ox = mx + (nx * T) / 2,
      oz = mz + (nz * T) / 2;
    const g = new THREE.Group();
    g.position.set(ox, 0, oz);
    g.rotation.y = yaw;
    const part = (h: number, y0: number, mat: THREE.Material) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(len, h, T), mat);
      m.position.y = y0 + h / 2;
      m.receiveShadow = true;
      g.add(m);
    };
    part(kickH, 0, yellow);
    part(boardH - kickH, kickH, white);
    const c = new THREE.Mesh(new THREE.BoxGeometry(len, 0.05, T + 0.06), cap);
    c.position.y = boardH + 0.025;
    g.add(c);
    const gl = new THREE.Mesh(new THREE.BoxGeometry(len, glassH, 0.015), glass);
    gl.position.y = boardH + 0.05 + glassH / 2;
    g.add(gl);
    // stanchions: slim metal posts holding the glass, at each end of the run and every ~1.8 m
    const nPosts = Math.max(1, Math.round(len / 1.8));
    for (let k = 0; k <= nPosts; k++) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.045, glassH, 0.06), stanchion);
      post.position.set(-len / 2 + (k / nPosts) * len, boardH + 0.05 + glassH / 2, 0);
      post.castShadow = true;
      g.add(post);
    }
    levelGroup.add(g);
    // colliders, deep behind the face so nothing pushes through
    const deep = 0.4;
    propBox(g, len / 2, kickH / 2, deep, 0, kickH / 2, -deep + T / 2, 'kick', 'boards');
    propBox(
      g,
      len / 2,
      (boardH - kickH) / 2 + 0.03,
      deep,
      0,
      kickH + (boardH - kickH) / 2 + 0.03,
      -deep + T / 2,
      'boards',
      'boards',
    );
    propBox(
      g,
      len / 2,
      glassH / 2,
      deep,
      0,
      boardH + 0.05 + glassH / 2,
      -deep + T / 2,
      'glass',
      'glass',
    );
  };
  for (let i = 0; i < pts.length - 1; i++) panel(...pts[i], ...pts[i + 1]);
  // dasher-board ads either side of the net. Left: Pinger's own (pingerhockey.app). Right: WPG HKY
  // and the Winterhawks take turns, swapping every BOARD_ROTATE shots. The menu pictures and the
  // ad (?ad mode) always show Pinger and WPG HKY.
  const adH = boardH - kickH - 0.12,
    board = (x: number, w: number, ad: BoardAd) => {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(w, adH),
        new THREE.MeshStandardMaterial({ map: adTexture(w / adH, ad), roughness: 0.5 }),
      );
      m.position.set(x, kickH + 0.05 + adH / 2, end + 0.003);
      levelGroup.add(m);
      return m;
    };
  board(-2.6, 3.2, BOARD_ADS.pinger);
  // a touch narrower and pushed out to where the straight boards end, so the net doesn't hide the
  // logo from straight on (0 degrees)
  const rw = 3.0,
    right = board(4.43 - 1.5, rw, BOARD_ADS.wpg);
  G.rotatingBoard = {
    mesh: right,
    maps: [right.material.map!, adTexture(rw / adH, BOARD_ADS.hawks)],
    i: 0,
  };
  showRotatingAd();
}
export const BOARD_ROTATE = 15,
  BOARD_ADS: Record<'pinger' | 'wpg' | 'hawks', BoardAd> = {
    // the full Pinger nameplate, centred, with the address under it
    pinger: {
      plate: '/logo/pinger-nameplate.png',
      plateCrop: [49, 75, 1502, 303], // the plate itself, without the png's transparent margin
      plateAspect: 1502 / 303,
      url: 'pingerhockey.app',
      titleColor: '#10233f',
    },
    wpg: {
      logo: logoUrl,
      logoAspect: 100 / 77.333,
      title: 'WPG HKY',
      titleColor: '#191970',
      sub: 'Winnipeg hockey standings',
      url: 'wpghockey.ca',
    },
    hawks: { logo: hawksUrl, logoAspect: 803 / 1024, title: 'WINTERHAWKS', titleColor: '#d71920' },
  };
G.rotatingBoard = null;
// Shot-speed clock: a radar sign with red seven-segment digits. Shows the last shot as "80 km/h",
// then the same shot in mph, swapping every CLOCK_SWAP ms. Rink and driveway: on a little tripod on
// the ground behind the net, off the left post. (Basement: none for now.)
export const CLOCK_SWAP = 2200;
G.speedClock = null; // { tex, g, c, ms, mph }
// segments a..g (a top, b top-right, c bottom-right, d bottom, e bottom-left, f top-left, g middle)
export const SEGS: Record<string, string> = {
  0: 'abcdef',
  1: 'bc',
  2: 'abdeg',
  3: 'abcdg',
  4: 'bcfg',
  5: 'acdfg',
  6: 'acdefg',
  7: 'abc',
  8: 'abcdefg',
  9: 'abcdfg',
  '-': 'g',
};
export function drawDigit(
  g: CanvasRenderingContext2D,
  ch: string | null,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  const t = w * 0.2, // segment thickness
    hh = h / 2,
    on = (ch !== null && SEGS[ch]) || '',
    seg = (k: string, x0: number, y0: number, horiz: boolean, len: number) => {
      g.fillStyle = on.includes(k) ? '#ff2a1a' : 'rgba(255,40,26,0.07)';
      g.shadowColor = on.includes(k) ? '#ff3020' : 'transparent';
      g.shadowBlur = on.includes(k) ? t * 0.9 : 0;
      const e = t / 2;
      g.beginPath();
      if (horiz) {
        g.moveTo(x0, y0);
        g.lineTo(x0 + e, y0 - e);
        g.lineTo(x0 + len - e, y0 - e);
        g.lineTo(x0 + len, y0);
        g.lineTo(x0 + len - e, y0 + e);
        g.lineTo(x0 + e, y0 + e);
      } else {
        g.moveTo(x0, y0);
        g.lineTo(x0 + e, y0 + e);
        g.lineTo(x0 + e, y0 + len - e);
        g.lineTo(x0, y0 + len);
        g.lineTo(x0 - e, y0 + len - e);
        g.lineTo(x0 - e, y0 + e);
      }
      g.closePath();
      g.fill();
    };
  const gap = t * 0.12,
    l = x + t / 2,
    r = x + w - t / 2;
  seg('a', l + gap, y + t / 2, true, r - l - 2 * gap);
  seg('g', l + gap, y + hh, true, r - l - 2 * gap);
  seg('d', l + gap, y + h - t / 2, true, r - l - 2 * gap);
  seg('f', l, y + t / 2 + gap, false, hh - t / 2 - 2 * gap);
  seg('b', r, y + t / 2 + gap, false, hh - t / 2 - 2 * gap);
  seg('e', l, y + hh + gap, false, hh - t / 2 - 2 * gap);
  seg('c', r, y + hh + gap, false, hh - t / 2 - 2 * gap);
  g.shadowBlur = 0;
}
export function drawClock() {
  const k = G.speedClock;
  if (!k) return;
  const { g, c } = k,
    W = c.width,
    H = c.height;
  g.fillStyle = '#060606';
  g.fillRect(0, 0, W, H);
  const mph = k.mph,
    v = k.ms == null ? null : Math.round(k.ms * (mph ? 2.23694 : 3.6)),
    s = k.broken ? '999' : v == null ? '---' : String(Math.min(v, 999)).padStart(3, ' ');
  // three big digits on the left, the unit beside them
  const dw = H * 0.4,
    dh = H * 0.72,
    y = (H - dh) / 2;
  for (let i = 0; i < 3; i++)
    drawDigit(g, s[i] === ' ' ? null : s[i], H * 0.08 + i * dw * 1.22, y, dw, dh);
  // both units stacked on the right, km/h over mph: the one showing is lit, the other dim, so the
  // light ping-pongs up and down as the reading swaps
  const ux = H * 0.08 + 3 * dw * 1.22 + H * 0.04,
    uw = W - ux - H * 0.05;
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  (
    [
      ['km/h', !mph, H * 0.3],
      ['mph', mph, H * 0.72],
    ] as [string, boolean, number][]
  ).forEach(([label, lit, cy]) => {
    let fs = H * 0.38;
    g.font = `800 ${fs}px Archivo, system-ui, sans-serif`;
    const tw = g.measureText(label).width;
    if (tw > uw) {
      fs *= uw / tw;
      g.font = `800 ${fs}px Archivo, system-ui, sans-serif`;
    }
    g.fillStyle = lit ? '#ff2a1a' : 'rgba(255,40,26,0.12)';
    g.shadowColor = lit ? '#ff3020' : 'transparent';
    g.shadowBlur = lit ? H * 0.05 : 0;
    g.fillText(label, ux, cy);
  });
  g.shadowBlur = 0;
  k.tex.needsUpdate = true;
}
export function buildSpeedClock() {
  G.speedClock = null;
  if (L.id !== 'rink' && L.id !== 'driveway') return;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 200;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const rink = L.id === 'rink',
    w = rink ? 0.75 : 0.6, // screen width (m)
    h = (w * c.height) / c.width,
    bezel = w * 0.06,
    grp = new THREE.Group(),
    plastic = new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.55, metalness: 0.2 });
  const box = new THREE.Mesh(
    new THREE.BoxGeometry(w + 2 * bezel, h + 2 * bezel, w * 0.12),
    plastic,
  );
  box.castShadow = true;
  grp.add(box);
  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }),
  );
  screen.position.z = w * 0.06 + 0.001;
  grp.add(screen);
  // on a tripod on the ground behind the net, off the left post so the net doesn't hide it,
  // turned a little to face the shooter. It can be knocked over; it's stood back up for the next shot
  const legH = rink ? 0.12 : 0.3,
    // rink: out to the left and up past the goal line, so it sits below the Pinger board, not over it
    x = rink ? -(L.goalW / 2 + 0.7) : -(L.goalW / 2 + 0.5),
    rot = -Math.atan2(x, L.dist) * 0.8,
    z = rink ? 0.5 : -L.goalD - 1.1,
    cy = legH + 0.05 + h / 2 + bezel;
  const metal = new THREE.MeshStandardMaterial({
    color: 0x1a1a1a,
    roughness: 0.4,
    metalness: 0.5,
  });
  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.07, 12), metal);
  head.position.y = -h / 2 - bezel - 0.035;
  grp.add(head);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 2,
      spread = 0.2,
      top = new THREE.Vector3(0, -h / 2 - bezel - 0.06, 0),
      foot = new THREE.Vector3(Math.cos(a) * spread, -cy, Math.sin(a) * spread),
      len = top.distanceTo(foot);
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.03, len, 0.025), metal);
    leg.position.copy(top).add(foot).multiplyScalar(0.5);
    leg.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      top.clone().sub(foot).normalize(),
    );
    leg.castShadow = true;
    grp.add(leg);
  }
  // the body: the display box up top and a wide thin pad where the feet are, so it stands but tips
  const body = <ClockBody>new CANNON.Body({
    mass: 1.2,
    material: M.plastic,
    angularDamping: 0.2,
    linearDamping: 0.05,
  });
  body.addShape(new CANNON.Box(new CANNON.Vec3(w / 2 + bezel, h / 2 + bezel, w * 0.06)));
  body.addShape(
    new CANNON.Box(new CANNON.Vec3(0.17, 0.01, 0.17)),
    new CANNON.Vec3(0, -cy + 0.01, 0),
  );
  body.home = new CANNON.Vec3(x, cy + 0.001, z);
  body.homeRot = rot;
  body.halfW = w / 2 + bezel;
  world.addBody(body);
  body.addEventListener('collide', (e: CollideEvent) => {
    if (e.body !== proj) return;
    const v = Math.abs(e.contact.getImpactVelocityAlongNormal());
    if (v > 0.3) {
      noise(0.06, 700, Math.min(0.7, v * 0.05), 'bandpass');
      if (!state.hitClock) {
        state.hitClock = true;
        clockWhacked();
      }
    }
    markImpact();
  });
  levelGroup.add(grp);
  G.speedClock = {
    tex,
    g: ctx2d(c),
    c,
    mesh: grp,
    body,
    ms: AD ? 80 / 3.6 : null,
    mph: false,
  };
  resetClock();
  drawClock();
  void document.fonts?.load(`800 40px Archivo`).then(() => drawClock());
}
// stood back up where it was (the reading stays: it still shows the last shot)
export const _clkV = new THREE.Vector3(),
  _clkCam = new THREE.PerspectiveCamera();
export function resetClock() {
  const b = G.speedClock?.body;
  if (!b) return;
  // home is in the shooter's frame: turned with the shooting spot, it stays in the same place on
  // screen (left of the net) from every angle
  // and on narrow (phone) screens it's slid in toward the net until it's back on screen
  const c = Math.cos(spot.a),
    sn = Math.sin(spot.a),
    h = b.home,
    at = (x: number) => _clkV.set(x * c + h.z * sn, h.y, -x * sn + h.z * c);
  _clkCam.copy(camera);
  _clkCam.position.copy(camHome);
  _clkCam.lookAt(camTarget);
  _clkCam.updateMatrixWorld();
  const edge = (x: number) => at(x - b.halfW).project(_clkCam).x, // the clock's left edge on screen
    xIn = -(L.goalW / 2 + b.halfW + 0.1); // nearest it can come: beside the left post
  let x = h.x;
  if (edge(x) < -0.96) {
    let lo = x,
      hi = xIn;
    for (let i = 0; i < 20; i++) {
      const m = (lo + hi) / 2;
      if (edge(m) < -0.96) lo = m;
      else hi = m;
    }
    x = hi;
  }
  const p = at(x);
  b.position.set(p.x, p.y, p.z);
  b.velocity.setZero();
  b.angularVelocity.setZero();
  b.quaternion.setFromEuler(0, b.homeRot + spot.a, 0);
  syncClock();
}
export function syncClock() {
  const k = G.speedClock;
  if (!k?.body) return;
  k.mesh.position.copy(k.body.position);
  k.mesh.quaternion.copy(k.body.quaternion);
}
export function setClockSpeed(ms: number) {
  if (!G.speedClock) return;
  G.speedClock.ms = ms;
  G.speedClock.broken = false;
  G.speedClock.mph = false;
  G.speedClock.swapAt = performance.now();
  drawClock();
  wake();
}
setInterval(() => {
  const k = G.speedClock;
  if (!k || k.ms == null || AD) return;
  k.mph = !k.mph;
  drawClock();
  wake();
}, CLOCK_SWAP);
export function showRotatingAd() {
  const rb = G.rotatingBoard;
  if (!rb) return;
  const i = AD ? 0 : Math.floor(state.shots / BOARD_ROTATE) % rb.maps.length;
  if (i === rb.i && rb.mesh.material.map === rb.maps[i]) return;
  rb.i = i;
  rb.mesh.material.map = rb.maps[i];
  rb.mesh.material.needsUpdate = true;
  wake();
}
// A dasher-board ad: logo on the left, a big title and a line of copy beside it, on white
export function adTexture(aspect: number, ad: BoardAd) {
  const H = 256,
    W = Math.round(H * aspect),
    c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = ctx2d(c);
  // logo on the side nearest the net (ad.logoRight for the board left of it), text on the other
  const lh = H * 0.86,
    logoAd = 'logo' in ad ? ad : null,
    lw = logoAd ? lh * logoAd.logoAspect : 0,
    lx = logoAd?.logoRight ? W - H * 0.12 - lw : H * 0.12,
    tx = logoAd?.logoRight ? H * 0.14 : lx + lw + H * 0.14,
    tw = W - lw - H * 0.48;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  const logo = new Image();
  // drawn now, then again once the logo and the webfonts arrive: a canvas uses whatever font is
  // loaded at draw time, so before Anton loads the title came out in a thin fallback
  const draw = () => {
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, W, H);
    if ('plate' in ad) {
      const pw = Math.min(W * 0.94, H * 0.64 * ad.plateAspect),
        ph = pw / ad.plateAspect,
        top = H * 0.05;
      if (logo.complete && logo.naturalWidth)
        g.drawImage(logo, ...ad.plateCrop, (W - pw) / 2, top, pw, ph);
      g.fillStyle = ad.titleColor;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = `800 ${H * 0.22}px Archivo, system-ui, sans-serif`;
      g.fillText(ad.url, W / 2, top + ph + (H - top - ph) / 2, W * 0.9);
      g.textAlign = 'left';
      t.needsUpdate = true;
      wake();
      return;
    }
    g.fillStyle = ad.titleColor;
    g.textBaseline = 'middle';
    // title; then a line of copy; then the web address on its own line, a little bigger
    const [titleY, titleSize] = ad.url ? [0.33, 0.5] : ad.sub ? [0.43, 0.56] : [0.52, 0.56];
    g.font = `${H * titleSize}px Anton, Impact, sans-serif`;
    g.fillText(ad.title, tx, H * titleY, tw);
    g.fillStyle = '#111111'; // near-black on white: readable from the far end of the ice
    g.font = `800 ${H * (ad.url ? 0.115 : 0.13)}px Archivo, system-ui, sans-serif`;
    if (ad.sub) g.fillText(ad.sub, tx, H * (ad.url ? 0.65 : 0.72), tw);
    if (ad.url) {
      g.fillStyle = ad.titleColor;
      g.font = `800 ${H * 0.16}px Archivo, system-ui, sans-serif`;
      g.fillText(ad.url, tx, H * 0.84, tw);
    }
    if (logo.complete && logo.naturalWidth) g.drawImage(logo, lx, (H - lh) / 2, lw, lh);
    t.needsUpdate = true;
    wake();
  };
  logo.onload = draw;
  logo.src = 'plate' in ad ? ad.plate : ad.logo;
  draw();
  Promise.all([
    document.fonts.load(`${H * 0.56}px Anton`),
    document.fonts.load(`800 ${H * 0.16}px Archivo`),
  ]).then(draw, () => {});
  return t;
}
// Painted markings as flat geometry just above the ice: crisp at any distance (antialiased edges)
// where a texture smears into jaggies.
export function buildRinkMarkings() {
  const { halfW, end, cornerR } = RINK,
    Y = 0.0015,
    LW = 0.051, // 2 in lines
    mk = (color: number) =>
      new THREE.MeshStandardMaterial({
        color,
        roughness: 0.3,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    red = mk(0xc8102e),
    blue = mk(0x0b3d91),
    creaseFill = mk(0x6fb6e8);
  const flat = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, z = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, Y, z);
    m.receiveShadow = true;
    levelGroup.add(m);
    return m;
  };
  const seg = (x0: number, z0: number, x1: number, z1: number, w = LW, mat = red) => {
    const len = Math.hypot(x1 - x0, z1 - z0),
      m = flat(new THREE.PlaneGeometry(len, w), mat, (x0 + x1) / 2, (z0 + z1) / 2);
    m.rotation.z = Math.atan2(-(z1 - z0), x1 - x0);
  };
  // goal line, board to board where it meets the corner curves
  const gx = halfW - cornerR + Math.sqrt(cornerR ** 2 - (end + cornerR) ** 2);
  seg(-gx, 0, gx, 0);
  // trapezoid behind the net
  seg(-2.743, 0, -4.267, end);
  seg(2.743, 0, 4.267, end);
  // goal crease: fill, then a red outline (sides out 4.5 ft, closed by a 6 ft arc)
  const cr = 1.829,
    cw = 1.219,
    a0 = Math.asin(cw / cr); // angle off straight-out where the arc meets the sides
  const crease = new THREE.Shape();
  crease.moveTo(-cw, 0);
  crease.lineTo(-cw, -Math.sqrt(cr * cr - cw * cw));
  crease.absarc(0, 0, cr, -Math.PI / 2 - a0, -Math.PI / 2 + a0, false);
  crease.lineTo(cw, 0);
  crease.closePath();
  const cf = flat(new THREE.ShapeGeometry(crease, 48), creaseFill);
  cf.position.y = Y * 0.5;
  const sideZ = Math.sqrt(cr * cr - cw * cw);
  seg(-cw, 0, -cw, sideZ);
  seg(cw, 0, cw, sideZ);
  flat(new THREE.RingGeometry(cr - LW / 2, cr + LW / 2, 96, 1, -Math.PI / 2 - a0, 2 * a0), red);
  // end-zone faceoff circles, dots, hash marks and L-shapes
  for (const sx of [-1, 1]) {
    const fx = sx * 6.706,
      fz = 6.096,
      R = 4.572;
    flat(new THREE.RingGeometry(R - LW / 2, R + LW / 2, 192), red, fx, fz);
    flat(new THREE.CircleGeometry(0.305, 48), red, fx, fz);
    for (const hx of [-1, 1])
      for (const dz of [-0.851, 0.851]) {
        const x0 = fx + hx * Math.sqrt(R * R - dz * dz);
        seg(x0, fz + dz, x0 + hx * 0.61, fz + dz);
      }
    for (const lx of [-1, 1])
      for (const lz of [-1, 1]) {
        const x0 = fx + lx * 0.305,
          z0 = fz + lz * 0.457;
        seg(x0, z0, x0 + lx * 1.219, z0);
        seg(x0, z0, x0, z0 + lz * 0.914);
      }
  }
  // blue line, 64 ft out (1 ft wide)
  seg(-halfW, 19.507, halfW, 19.507, 0.305, blue);
  if (RINK.far > 40) {
    // centre ice (89 ft out) with its circle, and the other blue line
    seg(-halfW, 27.127, halfW, 27.127, 0.305);
    flat(new THREE.RingGeometry(4.572 - LW / 2, 4.572 + LW / 2, 192), blue, 0, 27.127);
    seg(-halfW, 34.747, halfW, 34.747, 0.305, blue);
  }
}
export function rinkTexture() {
  const { halfW, end, far } = RINK,
    S = 48, // px per metre
    w = Math.round(2 * halfW * S),
    h = Math.round((far - end) * S),
    c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = ctx2d(c);
  // light ice blue, with faint skate scratches
  g.fillStyle = '#c4e6f8';
  g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(255,255,255,.35)';
  g.lineWidth = 1;
  for (let k = 0; k < (900 * (far - end)) / 29; k++) {
    const x = Math.random() * w,
      y = Math.random() * h,
      a = Math.random() * Math.PI,
      l = 10 + Math.random() * 60;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(
      x + Math.cos(a) * l * 0.5 + 4,
      y + Math.sin(a) * l * 0.5,
      x + Math.cos(a) * l,
      y + Math.sin(a) * l,
    );
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
// ---------- Garage: the house front behind the driveway, door centred behind the net ----------
export const GARAGE_DOOR_W = 4.9;
