// Basement: drywall corner and clutter.
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ctx2d } from './textures';
import { G, SHOWCASE, type CollideEvent, type DinoBody, type SpareStick } from './shared';
import { noise, whistle } from './audio';
import { MAD_DINO, dinoMad, dinoStruck } from './eggs';
import { L, addStatic, levelGroup, proj, state } from './level';
import { wake } from './loop';
import { M, STEP, world } from './physics';
import { propBox } from './props';
import { renderer } from './renderer';
import { syncClock } from './rink';
import { markImpact } from './spot';
import { miniStickGeo, stickGeo, stickSkin } from './stick';

// ---------- Basement corner: beige drywall behind the net and down the left side, white baseboards ----------
// The side wall stops 0.6 m out, short of where the 30°-left lane gets near it.
export const BASEMENT_SIDE = -1.5, // left wall
  BASEMENT_RIGHT = 3, // right wall: twice as far from the net as the left
  BASEMENT_FRONT = 7.6, // how far back past the camera the right wall and ceiling run (furthest camera: z = 6.2)
  BASEMENT_NOOK = 0.6, // where the short left wall ends and the wall across to the left begins
  BASEMENT_OPEN = -7, // how far that wall runs left, into the rest of the basement
  BASEMENT_H = 2.59; // 8.5 ft ceiling
export function buildBasementCorner() {
  // the corner behind the net on the left, the right wall twice as far from the net and running back
  // past the camera, the room opening out to the left past a short left wall, and a white drywall
  // ceiling at 8.5 ft. Every surface is solid (balls bounce off them all).
  const back = -L.goalD - 0.65,
    side = BASEMENT_SIDE,
    right = BASEMENT_RIGHT,
    front = BASEMENT_FRONT,
    h = BASEMENT_H;
  const paint = new THREE.MeshStandardMaterial({ color: 0xd8c8a6, roughness: 0.95 }),
    trim = new THREE.MeshStandardMaterial({ color: 0xf7f6f1, roughness: 0.5 });
  // in: which way the wall's room side faces (+1 toward +x / +z, -1 the other way)
  const wall = (cx: number, cz: number, len: number, alongX: boolean, inn: number) => {
    const m = new THREE.Mesh(
      alongX ? new THREE.BoxGeometry(len, h, 0.12) : new THREE.BoxGeometry(0.12, h, len),
      paint,
    );
    m.position.set(cx, h / 2, cz);
    m.receiveShadow = true;
    levelGroup.add(m);
    // baseboard: a tall flat board with a rounded cap on top
    const off = 0.07 * inn,
      bb = new THREE.Mesh(
        alongX ? new THREE.BoxGeometry(len, 0.11, 0.02) : new THREE.BoxGeometry(0.02, 0.11, len),
        trim,
      ),
      cap = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, len, 8), trim);
    if (alongX) {
      bb.position.set(cx, 0.055, cz + off);
      cap.rotation.z = Math.PI / 2;
      cap.position.set(cx, 0.112, cz + off - 0.002 * inn);
    } else {
      bb.position.set(cx + off, 0.055, cz);
      cap.rotation.x = Math.PI / 2;
      cap.position.set(cx + off - 0.002 * inn, 0.112, cz);
    }
    bb.receiveShadow = true;
    levelGroup.add(bb, cap);
    const b = addStatic(
      new CANNON.Box(
        alongX ? new CANNON.Vec3(len / 2, h / 2, 0.08) : new CANNON.Vec3(0.08, h / 2, len / 2),
      ),
      new CANNON.Vec3(cx, h / 2, cz),
      'tutor',
    );
    b.prop = 'wood';
  };
  // plan view: the net's corner is a short alcove; past the short left wall the room opens out to
  // the left (a wall runs across from its end), while the right wall runs back past the camera
  const nook = BASEMENT_NOOK,
    open = BASEMENT_OPEN;
  wall((side + right) / 2, back - 0.06, right - side, true, 1); // behind the net
  wall(side - 0.06, (back + nook) / 2, nook - back, false, 1); // the short left wall
  wall((open + side) / 2 - 0.06, nook + 0.06, side - open + 0.12, true, 1); // across to the left
  wall(right + 0.06, (back + front) / 2, front - back, false, -1); // down the right
  wall(open - 0.06, (nook + front) / 2, front - nook, false, 1); // far end of the open side, rarely seen
  // ceiling: white painted drywall, faint sheet seams every 4 ft across the room
  const W = right - open,
    D = front - back,
    c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const g = ctx2d(c);
  g.fillStyle = '#f3f2ee';
  g.fillRect(0, 0, 256, 512);
  g.strokeStyle = 'rgba(0,0,0,.05)';
  g.lineWidth = 2;
  const seams = Math.round(D / 1.22);
  for (let i = 1; i < seams; i++) {
    g.beginPath();
    g.moveTo(0, (i / seams) * 512);
    g.lineTo(256, (i / seams) * 512);
    g.stroke();
  }
  const ct = new THREE.CanvasTexture(c);
  ct.colorSpace = THREE.SRGBColorSpace;
  const ceil = new THREE.Mesh(
    new THREE.PlaneGeometry(W, D),
    // unlit: the scene's lights sit above it, so a lit material came out dark brown underneath;
    // a touch below white reads as a white ceiling in a room lit from it
    new THREE.MeshBasicMaterial({ map: ct, color: 0xd6d5d0 }),
  );
  ceil.rotation.x = Math.PI / 2; // facing down
  ceil.position.set((open + right) / 2, h, (back + front) / 2);
  levelGroup.add(ceil);
  const cb = addStatic(
    new CANNON.Box(new CANNON.Vec3(W / 2, 0.08, D / 2)),
    new CANNON.Vec3((open + right) / 2, h + 0.08, (back + front) / 2),
    'tutor',
  );
  cb.prop = 'wood';
  buildTv(back, (side + right) / 2, h);
}
export let screenEnvTex: THREE.Texture | null = null;
export function screenEnv() {
  if (!screenEnvTex) {
    const pm = new THREE.PMREMGenerator(renderer);
    screenEnvTex = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    pm.dispose();
  }
  return screenEnvTex;
}
// A flat-screen on the back wall, centred in the alcove (right of the net), top ~35 cm under the
// ceiling, tilted down a little on its mount. Off: a glossy black panel. Balls bounce off it.
// Sized by its diagonal in inches (16:9), so a bigger set (say, as the player advances) is just a
// different TV_INCHES.
export const TV_INCHES = 70;
export function buildTv(wallZ: number, cx: number, ceilH: number, inches = TV_INCHES) {
  const diag = inches * 0.0254,
    bezel = 0.012,
    W = diag * (16 / Math.hypot(16, 9)) + 2 * bezel, // 70": 1.55 x 0.87 m picture
    H = diag * (9 / Math.hypot(16, 9)) + 2 * bezel,
    T = 0.045,
    tilt = 0.14, // ~8° down
    top = ceilH - 0.35,
    // bottom edge 6 cm off the wall on the mount, the top leaning out so the screen faces down
    cy = top - (H / 2) * Math.cos(tilt),
    cz = wallZ + 0.06 + T / 2 + (H / 2) * Math.sin(tilt);
  const g = new THREE.Group();
  g.position.set(cx, cy, cz);
  g.rotation.x = tilt; // top out from the wall, face looking down into the room
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(W, H, T),
    new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.5, metalness: 0.3 }),
  );
  body.castShadow = true;
  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(W - 0.02, H - 0.02),
    new THREE.MeshPhysicalMaterial({
      color: 0x050506,
      roughness: 0.08,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.04,
      reflectivity: 0.6,
      envMap: screenEnv(), // a soft generic room to reflect, so the gloss reads
      envMapIntensity: 0.35,
    }),
  );
  screen.position.z = T / 2 + 0.001;
  // wall mount: a short dark arm from the wall to the back of the set
  const arm = new THREE.Mesh(
    new THREE.BoxGeometry(0.3, 0.2, 0.06),
    new THREE.MeshStandardMaterial({ color: 0x222224, roughness: 0.6 }),
  );
  arm.position.set(cx, top - 0.2, wallZ + 0.03);
  g.add(body, screen);
  levelGroup.add(g, arm);
  const b = addStatic(
    new CANNON.Box(new CANNON.Vec3(W / 2, H / 2, T / 2)),
    new CANNON.Vec3(cx, cy, cz),
    'plastic',
    new CANNON.Quaternion().setFromEuler(tilt, 0, 0),
  );
  b.prop = 'tv'; // a hit gets its own card (CARDS.tv) and a hollow plastic thock
}
// ---------- Basement clutter: odds and ends behind and beside the net, clear of the shooting lane ----------
// Lanes run from spots within ±30° and 4 m to the goal mouth, so everything sits behind the net
// or well wide of the posts.
export function buildClutter() {
  const W = L.goalW / 2,
    D = L.goalD;
  // soccer ball behind the net, left: classic white ball with black pentagons. The pentagons sit on
  // the 12 vertices of an icosahedron; each face of a finely subdivided sphere is coloured by whether
  // it falls inside one (a pentagon with corners pointing at the neighbouring vertices).
  {
    const r = 0.11,
      pos = new THREE.Vector3(-W - 0.35, r, -D - 0.25);
    const ico = new THREE.IcosahedronGeometry(1, 0),
      ip = ico.attributes.position,
      verts: THREE.Vector3[] = [];
    for (let i = 0; i < ip.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(ip, i).normalize();
      if (!verts.some((u) => u.distanceToSquared(v) < 1e-6)) verts.push(v);
    }
    const geo = new THREE.IcosahedronGeometry(r, 5).toNonIndexed(),
      gp = geo.attributes.position,
      col = new Float32Array(gp.count * 3),
      c = new THREE.Vector3(),
      a = new THREE.Vector3(),
      b = new THREE.Vector3();
    const inPentagon = (d: THREE.Vector3) => {
      // nearest vertex, then a pentagon of ~0.36 rad circumradius in that vertex's tangent plane
      let best = verts[0],
        bd = -2;
      for (const v of verts) {
        const t = v.dot(d);
        if (t > bd) ((bd = t), (best = v));
      }
      const ang = Math.acos(Math.min(1, bd));
      if (ang > 0.37) return false;
      // reference direction: towards one neighbouring vertex (neighbours are 63.4° away)
      const nb = verts.find((v) => v !== best && Math.abs(v.dot(best) - 0.4472) < 0.01)!;
      a.copy(nb).addScaledVector(best, -nb.dot(best)).normalize();
      b.crossVectors(best, a);
      const x = d.dot(a),
        y = d.dot(b),
        phi = Math.atan2(y, x),
        sector = (2 * Math.PI) / 5,
        local = (((phi % sector) + sector) % sector) - sector / 2;
      // inside a regular pentagon: apothem / cos(angle from the edge normal)
      return ang < (0.36 * Math.cos(Math.PI / 5)) / Math.cos(local);
    };
    for (let i = 0; i < gp.count; i += 3) {
      c.set(0, 0, 0);
      for (let k = 0; k < 3; k++) c.add(a.fromBufferAttribute(gp, i + k));
      const dark = inPentagon(c.normalize().clone());
      for (let k = 0; k < 3; k++)
        col.set(dark ? [0.03, 0.03, 0.03] : [0.92, 0.92, 0.9], (i + k) * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.computeVertexNormals();
    const ball = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45 }),
    );
    ball.position.copy(pos);
    ball.rotation.set(0.4, 1.1, 0.2);
    ball.castShadow = true;
    levelGroup.add(ball);
    addStatic(new CANNON.Sphere(r), new CANNON.Vec3(pos.x, pos.y, pos.z), 'plastic').prop = 'soft';
  }
  // a stray striped sock, crumpled behind the net on the right
  {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 256;
    const g = ctx2d(c);
    g.fillStyle = '#2b5fb8';
    g.fillRect(0, 0, 64, 256);
    for (const [y, col] of [
      [8, '#d33a2c'],
      [26, '#f2f2f2'],
      [44, '#d33a2c'],
    ] as [number, string][]) {
      g.fillStyle = col;
      g.fillRect(0, y, 64, 9);
    }
    g.fillStyle = '#9a958c'; // grey heel & toe
    g.fillRect(0, 150, 64, 30);
    g.fillRect(0, 226, 64, 30);
    const tx = new THREE.CanvasTexture(c);
    tx.colorSpace = THREE.SRGBColorSpace;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.1, 0, 0.03),
      new THREE.Vector3(0.18, 0, 0.0),
      new THREE.Vector3(0.24, 0, -0.07),
      new THREE.Vector3(0.27, 0, -0.14),
    ]);
    const sock = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 40, 0.035, 12),
      new THREE.MeshStandardMaterial({ map: tx, roughness: 1 }),
    );
    sock.scale.set(1.3, 0.55, 1.3); // lying flat
    sock.position.set(W + 0.3, 0.014, -D * 0.4);
    sock.rotation.y = -0.5;
    sock.updateMatrixWorld(true);
    sock.castShadow = true;
    sock.receiveShadow = true;
    levelGroup.add(sock);
    propBox(sock, 0.19, 0.02, 0.1, 0.14, 0, -0.04, 'net', 'soft');
  }
  buildSpareStick();
}
// a spare mini-stick, the same model and finish as the one in hand, dropped past the left post
G.spareStick = null; // { mesh, body, loose }
export function buildSpareStick() {
  if (!stickGeo || L.id !== 'basement') return;
  if (G.spareStick) {
    levelGroup.remove(G.spareStick.mesh);
    world.removeBody(G.spareStick.body);
  }
  const len = 1.6 * 0.9,
    geo = miniStickGeo();
  const mesh = new THREE.Mesh(geo, stickSkin('composite'));
  mesh.scale.set(len, len, len);
  mesh.castShadow = true;
  // collider from the model's bounds: a thin shaft box plus the blade. The body's origin is its centre
  // of mass, so it sits halfway up the shaft (at the blade it would right itself like a weeble).
  const bb = geo.boundingBox!,
    top = bb.max.y * len,
    bl0 = bb.min.x * len,
    bl1 = bb.max.x * len,
    com = top / 2;
  mesh.position.y = -com;
  const holder = new THREE.Group();
  holder.add(mesh);
  levelGroup.add(holder);
  const body = <SpareStick['body']>new CANNON.Body({
    mass: 0,
    material: M.plastic,
    angularDamping: 0.05,
    linearDamping: 0.05,
  });
  body.addShape(
    new CANNON.Box(new CANNON.Vec3(0.014, (top - 0.08) / 2, 0.012)),
    new CANNON.Vec3(0, 0.08 + (top - 0.08) / 2 - com, 0),
  );
  body.addShape(
    new CANNON.Box(new CANNON.Vec3((bl1 - bl0) / 2, 0.035, 0.008)),
    new CANNON.Vec3((bl0 + bl1) / 2, 0.035 - com, 0),
  );
  body.prop = 'wood';
  // home: blade on the carpet a little out from the corner, shaft resting back into it
  const cx = BASEMENT_SIDE + 0.03,
    cz = -L.goalD - 0.65 + 0.03,
    out = 0.15,
    base = new THREE.Vector3(cx + out, 0.001, cz + out),
    tip = new THREE.Vector3(cx, top, cz),
    q = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      tip.clone().sub(base).normalize(),
    );
  // heel into the corner, toe pointing out into the room (the toe is the model's +X)
  q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 4));
  const c = new THREE.Vector3(0, com, 0).applyQuaternion(q).add(base);
  body.home = {
    p: new CANNON.Vec3(c.x, c.y, c.z),
    q: new CANNON.Quaternion(q.x, q.y, q.z, q.w),
  };
  world.addBody(body);
  G.spareStick = { mesh: holder, body, loose: false };
  restSpareStick();
  // first touch from the ball knocks it loose: from then on it's a real body and falls over
  body.addEventListener('collide', (e: CollideEvent) => {
    if (e.body !== proj || G.spareStick?.body !== body || G.spareStick.loose) return;
    G.spareStick.loose = true;
    body.type = CANNON.Body.DYNAMIC;
    body.mass = 0.2;
    body.updateMassProperties();
    body.velocity.copy(proj.velocity).scale(0.4, body.velocity);
    // topple: it tips forward along the side wall, out of the corner and clear of the net, with a
    // short push so the corner contacts don't just stand it back up (see the preStep below)
    const ss = G.spareStick!;
    ss.fall = new CANNON.Vec3(1, 0, 0); // top heads +z, toward the shooter
    ss.fallT = 0.35;
    body.angularVelocity.copy(ss.fall).scale(5, body.angularVelocity);
    body.wakeUp();
    wake();
  });
}
world.addEventListener('preStep', () => {
  const st = G.spareStick;
  if (!st?.loose || !st.fall || !(st.fallT! > 0)) return;
  st.fallT! -= STEP;
  st.body.torque.addScaledVector(0.35, st.fall, st.body.torque);
});
export function restSpareStick() {
  const st = G.spareStick;
  if (!st) return;
  const b = st.body;
  st.loose = false;
  b.type = CANNON.Body.STATIC;
  b.mass = 0;
  b.updateMassProperties();
  b.velocity.setZero();
  b.angularVelocity.setZero();
  b.position.copy(b.home.p);
  b.quaternion.copy(b.home.q);
  st.mesh.position.copy(b.position);
  st.mesh.quaternion.copy(b.quaternion);
}
/** Captures (SHOWCASE): the dino stands out front of the net, turned toward the camera. */
export const DINO_SHOWCASE = { x: -0.15, z: 1.9, yaw: -1.2 };
export function buildDino() {
  const mad = dinoMad(), // big, red and in net (eggs.ts)
    k = mad ? MAD_DINO.scale : 1,
    green = new THREE.MeshStandardMaterial({ color: mad ? 0xd63a22 : 0x3fbf4f, roughness: 0.45 }),
    dark = new THREE.MeshStandardMaterial({ color: 0x111111 });
  const belly = new THREE.MeshStandardMaterial({ color: 0xc9e86a, roughness: 0.5 });
  const COM = 0.17,
    grp = new THREE.Group(),
    add = (
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      x: number,
      y: number,
      z: number,
      rz = 0,
      sx = 1,
      sy = 1,
      sz = 1,
    ) => {
      const o = new THREE.Mesh(geo, mat);
      o.position.set(x, y - COM, z);
      o.rotation.z = rz;
      o.scale.set(sx, sy, sz);
      o.castShadow = true;
      grp.add(o);
      return o;
    };
  add(new THREE.SphereGeometry(0.1, 24, 16), green, 0, 0.2, 0, 0.5, 1.3, 0.95, 0.85); // body
  add(new THREE.SphereGeometry(0.07, 20, 12), belly, 0.05, 0.18, 0, 0.5, 1, 1.1, 0.85); // belly
  add(new THREE.BoxGeometry(0.15, 0.09, 0.085), green, 0.12, 0.33, 0, -0.1); // head
  add(new THREE.BoxGeometry(0.1, 0.03, 0.07), green, 0.14, 0.275, 0, 0.15); // jaw
  for (const z of [-0.03, 0.03])
    add(new THREE.SphereGeometry(0.011, 8, 8), dark, 0.15, 0.35, z * 1.45);
  add(new THREE.ConeGeometry(0.06, 0.3, 16), green, -0.2, 0.12, 0, Math.PI / 2 + 0.35); // tail
  for (const z of [-0.045, 0.045]) {
    add(new THREE.BoxGeometry(0.06, 0.13, 0.045), green, -0.01, 0.065, z); // legs
    add(new THREE.BoxGeometry(0.09, 0.02, 0.05), green, 0.01, 0.01, z);
    add(new THREE.BoxGeometry(0.045, 0.016, 0.016), green, 0.09, 0.22, z * 1.1, -0.6);
  } // tiny arms
  if (mad) {
    const white = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 });
    for (const s of [-1, 1]) {
      // eyes glaring forward under slanted brows, and a row of teeth
      add(new THREE.SphereGeometry(0.017, 12, 8), white, 0.193, 0.348, s * 0.024);
      add(new THREE.SphereGeometry(0.008, 8, 8), dark, 0.209, 0.346, s * 0.021);
      add(new THREE.BoxGeometry(0.02, 0.012, 0.045), dark, 0.2, 0.368, s * 0.024).rotation.x =
        s * -0.5;
    }
    for (let i = -2; i <= 2; i++)
      add(new THREE.ConeGeometry(0.007, 0.022, 6), white, 0.19, 0.288, i * 0.016).rotation.z =
        Math.PI;
    grp.scale.setScalar(k);
  }
  G.dinoMesh = grp;
  levelGroup.add(grp);
  G.dino = <DinoBody>new CANNON.Body({
    mass: mad ? 0 : 0.17, // in net it doesn't budge
    material: M.plastic,
    angularDamping: 0.15,
    linearDamping: 0.05,
  });
  const sh = (s: CANNON.Shape, x: number, y: number, z: number, q?: CANNON.Quaternion) =>
    G.dino!.addShape(s, new CANNON.Vec3(x * k, (y - COM) * k, z * k), q);
  const box = (x: number, y: number, z: number) =>
    new CANNON.Box(new CANNON.Vec3(x * k, y * k, z * k));
  G.dino.mad = mad;
  sh(new CANNON.Sphere(0.1 * k), 0, 0.2, 0);
  sh(box(0.075, 0.045, 0.043), 0.12, 0.33, 0);
  sh(box(0.13, 0.025, 0.03), -0.2, 0.08, 0, new CANNON.Quaternion().setFromEuler(0, 0, 0.35));
  sh(box(0.05, 0.07, 0.045), 0, 0.07, 0);
  G.dino.home = SHOWCASE
    ? new CANNON.Vec3(DINO_SHOWCASE.x, COM + 0.002, DINO_SHOWCASE.z)
    : mad
      ? new CANNON.Vec3(0, COM * k + 0.002, MAD_DINO.z)
      : new CANNON.Vec3(-L.goalW / 2 + 0.22, COM + 0.002, 0.5); // in front of the left half of the mouth
  world.addBody(G.dino);
  resetDino();
  G.dino.addEventListener('collide', (e: CollideEvent) => {
    if (e.body !== proj) return;
    const v = Math.abs(e.contact.getImpactVelocityAlongNormal());
    if (v > 0.3) {
      noise(0.05, 900, Math.min(0.6, v * 0.06), 'bandpass');
      if (!state.hitDino) dinoStruck();
      state.hitDino = true;
    }
    markImpact();
  });
}
/** Between shots: the toy grows into the goalie, or shrinks back, if it's due to. */
export function dinoTurn() {
  if (!G.dino || G.dino.mad === dinoMad()) return;
  world.removeBody(G.dino);
  G.dinoMesh!.removeFromParent();
  buildDino();
}
export function resetDino() {
  if (!G.dino) return;
  G.dino.position.copy(G.dino.home);
  G.dino.velocity.setZero();
  G.dino.angularVelocity.setZero();
  G.dino.quaternion.setFromEuler(
    0,
    G.dino.mad ? -Math.PI / 2 : SHOWCASE ? DINO_SHOWCASE.yaw : 0.5,
    0,
  );
  G.dino.down = false;
}
export const _up = new CANNON.Vec3();
export function syncProps() {
  syncClock();
  if (G.spareStick?.loose) {
    G.spareStick.mesh.position.copy(G.spareStick.body.position);
    G.spareStick.mesh.quaternion.copy(G.spareStick.body.quaternion);
  }
  if (!G.dino) return;
  if (G.dino.mad)
    G.dino.position.x =
      MAD_DINO.reach * Math.sin((performance.now() / 1000 / MAD_DINO.period) * 2 * Math.PI);
  G.dinoMesh!.position.copy(G.dino.position);
  G.dinoMesh!.quaternion.copy(G.dino.quaternion);
  G.dino.quaternion.vmult(new CANNON.Vec3(0, 1, 0), _up);
  if (_up.y < 0.5 && !G.dino.down) {
    G.dino.down = true;
    state.dinoDown = true;
    noise(0.15, 250, 0.6);
    whistle();
  }
}

export const camTarget = new THREE.Vector3(),
  camHome = new THREE.Vector3();
