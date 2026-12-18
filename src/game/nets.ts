// NHL pipe net and driveway street-hockey goal.
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { G } from './shared';
import { L, addStatic, levelGroup } from './level';
import { netTexture } from './textures';

type V = THREE.Vector3;
type Curve = THREE.Curve<V>;
/** A net edge: t in 0..1 along it -> point. */
type Edge = (t: number) => V;
/** Collider tags read by onCollide (see GameBody). */
type BodyFlag = 'isFrame' | 'isBase' | 'isNet' | 'isSpine' | 'isTutor';

// NHL net (kept for a later level), built to regulation proportions (metres): 72"×48" interior mouth, 2⅜" red front
// pipe; white rear frame: base flares to an 88" rear span 40" deep with 18" corner radii, a D-shaped top
// shelf 18.5" back, and a padded centre spine; off-white 1⅝" mesh with a 6" skirt along the base.
export const NHL = {
  W: 1.8288,
  H: 1.2192,
  D: 1.016,
  rearW: 2.2352,
  cornerR: 0.4572,
  shelf: 0.4699,
  pipe: 0.0603 / 2,
  mesh: 0.0413,
  skirt: 0.1524,
};
G.netBack = null; // (x,y) -> z of the back mesh, for the in-net containment
export function buildPipeNet() {
  const P = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z),
    r = NHL.pipe,
    rr = 0.02;
  const X = NHL.W / 2 + r,
    Y = NHL.H + r,
    D = NHL.D,
    RX = NHL.rearW / 2,
    CR = NHL.cornerR,
    rc = 0.16; // pipe centre lines
  const red = new THREE.MeshStandardMaterial({ color: 0xc8102e, metalness: 0.2, roughness: 0.3 });
  const white = new THREE.MeshStandardMaterial({ color: 0xf5f5f5, metalness: 0.1, roughness: 0.4 });
  const canvas = new THREE.MeshStandardMaterial({
    color: 0xeaeaea,
    roughness: 0.85,
    side: THREE.DoubleSide,
  });
  const mouth = new THREE.CurvePath<V>();
  mouth.add(new THREE.LineCurve3(P(-X, 0, 0), P(-X, Y - rc, 0)));
  mouth.add(new THREE.QuadraticBezierCurve3(P(-X, Y - rc, 0), P(-X, Y, 0), P(-X + rc, Y, 0)));
  mouth.add(new THREE.LineCurve3(P(-X + rc, Y, 0), P(X - rc, Y, 0)));
  mouth.add(new THREE.QuadraticBezierCurve3(P(X - rc, Y, 0), P(X, Y, 0), P(X, Y - rc, 0)));
  mouth.add(new THREE.LineCurve3(P(X, Y - rc, 0), P(X, 0, 0)));
  // base: flare back and out from each post to the rear span, 18" corners, straight rear rail
  const by = rr,
    base = new THREE.CurvePath<V>();
  base.add(new THREE.LineCurve3(P(-X, by, 0), P(-RX, by, -(D - CR))));
  base.add(
    new THREE.QuadraticBezierCurve3(P(-RX, by, -(D - CR)), P(-RX, by, -D), P(-RX + CR, by, -D)),
  );
  base.add(new THREE.LineCurve3(P(-RX + CR, by, -D), P(RX - CR, by, -D)));
  base.add(
    new THREE.QuadraticBezierCurve3(P(RX - CR, by, -D), P(RX, by, -D), P(RX, by, -(D - CR))),
  );
  base.add(new THREE.LineCurve3(P(RX, by, -(D - CR)), P(X, by, 0)));
  const wt = X - rc,
    kt = NHL.shelf / 0.75;
  const top = new THREE.CubicBezierCurve3(
    P(-wt, Y, 0),
    P(-wt * 0.8, Y, -kt),
    P(wt * 0.8, Y, -kt),
    P(wt, Y, 0),
  );
  const spine = new THREE.QuadraticBezierCurve3(
    top.getPoint(0.5),
    P(0, Y * 0.35, -D * 0.98),
    P(0, by, -D),
  );
  const pipe = (c: Curve, seg: number, rad: number, mat: THREE.Material) => {
    const m = new THREE.Mesh(new THREE.TubeGeometry(c, seg, rad, 16, false), mat);
    m.castShadow = true;
    levelGroup.add(m);
  };
  pipe(mouth, 160, r, red);
  pipe(base, 140, rr, white);
  pipe(top, 60, rr, white);
  pipe(spine, 24, rr, white);
  pipe(spine, 24, 0.045, canvas); // padded spine
  for (let i = 0; i < 6; i++)
    pipeCyl(spine.getPoint(i / 6), spine.getPoint((i + 1) / 6), 0.045, 'isSpine');
  // physics: red posts + crossbar ring; white base thunks
  const cyl = (a: V, b: V, rad: number, flag: BodyFlag) => {
    const len = a.distanceTo(b),
      mid = a.clone().add(b).multiplyScalar(0.5);
    const q = new THREE.Quaternion().setFromUnitVectors(P(0, 1, 0), b.clone().sub(a).normalize());
    addStatic(
      new CANNON.Cylinder(rad, rad, len, 12),
      new CANNON.Vec3(mid.x, mid.y, mid.z),
      'metal',
      new CANNON.Quaternion(q.x, q.y, q.z, q.w),
    )[flag] = true;
  };
  for (let i = 0; i < 24; i++) {
    const [a, b] = puckIron(mouth.getPoint(i / 24), mouth.getPoint((i + 1) / 24));
    cyl(a, b, r, 'isFrame');
  }
  for (let i = 0; i < 20; i++)
    cyl(base.getPoint(i / 20), base.getPoint((i + 1) / 20), rr + 0.01, 'isBase');
  // mesh between hoops (+ roof), and a 6" opaque skirt standing on the base rail
  const surface = (
    A: Edge,
    B: Edge,
    nu: number,
    nv: number,
    mat: THREE.Material,
    repU: number,
    phys = true,
  ) => {
    const pos = [],
      uv = [],
      idx = [];
    for (let i = 0; i <= nu; i++) {
      const t = i / nu,
        a = A(t),
        b = B(t),
        span = a.distanceTo(b);
      for (let j = 0; j <= nv; j++) {
        const s = j / nv,
          p = a.clone().lerp(b, s);
        pos.push(p.x, p.y, p.z);
        uv.push(t * repU, (s * span) / NHL.mesh);
      }
    }
    for (let i = 0; i < nu; i++)
      for (let j = 0; j < nv; j++) {
        const a = i * (nv + 1) + j,
          b = a + nv + 1;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat);
    m.castShadow = true;
    levelGroup.add(m);
    if (!phys) return;
    const C = P(0, Y / 2, -D / 3),
      ex = new THREE.Vector3(),
      ey = new THREE.Vector3(),
      ez = new THREE.Vector3(),
      M4 = new THREE.Matrix4();
    for (let i = 0; i < nu; i += 2) {
      const t0 = i / nu,
        t1 = Math.min(1, (i + 2) / nu),
        p0 = A(t0),
        p1 = A(t1),
        p2 = B(t0),
        p3 = B(t1);
      const c = p0.clone().add(p1).add(p2).add(p3).multiplyScalar(0.25);
      if ([p0, p1, p2, p3].some((q) => q.z > -0.02 && q.y < Y - 0.05)) continue; // keep the goal mouth clear of net colliders
      ex.copy(p1).add(p3).sub(p0).sub(p2).multiplyScalar(0.5);
      const w = ex.length();
      if (w < 1e-4) continue;
      ex.normalize();
      ey.copy(p2).add(p3).sub(p0).sub(p1).multiplyScalar(0.5);
      const h = ey.length();
      ez.crossVectors(ex, ey).normalize();
      ey.crossVectors(ez, ex);
      if (ez.dot(c.clone().sub(C)) < 0) {
        ez.negate();
        ex.negate();
      }
      M4.makeBasis(ex, ey, ez);
      const q = new THREE.Quaternion().setFromRotationMatrix(M4);
      c.addScaledVector(ez, 0.03);
      addStatic(
        new CANNON.Box(new CANNON.Vec3(w / 2 + 0.01, h / 2, 0.03)),
        new CANNON.Vec3(c.x, c.y, c.z),
        'net',
        new CANNON.Quaternion(q.x, q.y, q.z, q.w),
      ).isNet = true;
    }
  };
  const nt = netTexture();
  nt.wrapS = nt.wrapT = THREE.RepeatWrapping;
  const netMat = new THREE.MeshStandardMaterial({
    color: 0xeaeaea,
    alphaMap: nt,
    transparent: true,
    side: THREE.DoubleSide,
    roughness: 0.85,
    depthWrite: false,
  });
  const baseLen = base.getLength();
  surface(
    (t: number) => top.getPoint(t),
    (t: number) => base.getPoint(t),
    48,
    8,
    netMat,
    baseLen / NHL.mesh,
  );
  surface(
    (t: number) => P(-wt + 2 * wt * t, Y, 0),
    (t: number) => top.getPoint(t),
    24,
    4,
    netMat,
    (2 * wt) / NHL.mesh,
  );
  surface(
    (t: number) => base.getPoint(t).setY(NHL.skirt),
    (t: number) => base.getPoint(t).setY(0.002),
    64,
    1,
    canvas,
    1,
    false,
  );
  // back-mesh depth lookup (inside the mouth): rear rail + corners at the floor, shelf at the top
  const tab = (c: Curve, n: number, keep: (p: V) => boolean) => {
    const a: [number, number][] = [];
    for (let i = 0; i <= n; i++) {
      const p = c.getPoint(i / n);
      if (keep(p)) a.push([p.x, p.z]);
    }
    return a.sort((u, v) => u[0] - v[0]);
  };
  const tb = tab(base, 200, (p) => p.z < -(D - CR) - 1e-3),
    tt = tab(top, 64, () => true);
  const zAt = (T: [number, number][], x: number) => {
    if (x <= T[0][0]) return T[0][1];
    if (x >= T[T.length - 1][0]) return T[T.length - 1][1];
    for (let i = 1; i < T.length; i++)
      if (T[i][0] >= x) {
        const [x0, z0] = T[i - 1],
          [x1, z1] = T[i];
        return z0 + ((z1 - z0) * (x - x0)) / (x1 - x0 || 1);
      }
    return 0;
  };
  G.netBack = (x, y) => {
    const f = Math.min(1, Math.max(0, y / Y));
    return zAt(tb, x) * (1 - f) + (Math.abs(x) >= wt ? 0 : zAt(tt, x)) * f;
  };
}
// Driveway street-hockey goal (metres): 54"×44" interior mouth, 1.5" red tube throughout,
// 24" deep rectangular base with 5" rear corners, 10" flat top shelf, diagonal side braces,
// white 1.5" mesh, no skirt or spine.
export const STREET = {
  W: 1.3716,
  H: 1.1176,
  D: 0.6096,
  pipe: 0.0381 / 2,
  cornerR: 0.1524,
  shelf: 0.3048,
  shelfR: 0.127,
  mesh: 0.0381,
};
export function netSurface(
  A: Edge,
  B: Edge,
  nu: number,
  nv: number,
  mat: THREE.Material,
  repU: number,
  cellV: number,
  C: V,
) {
  const P = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z),
    pos = [],
    uv = [],
    idx = [];
  for (let i = 0; i <= nu; i++) {
    const t = i / nu,
      a = A(t),
      b = B(t),
      span = a.distanceTo(b);
    for (let j = 0; j <= nv; j++) {
      const s = j / nv,
        p = a.clone().lerp(b, s);
      pos.push(p.x, p.y, p.z);
      uv.push(t * repU, (s * span) / cellV);
    }
  }
  for (let i = 0; i < nu; i++)
    for (let j = 0; j < nv; j++) {
      const a = i * (nv + 1) + j,
        b = a + nv + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat);
  m.castShadow = true;
  levelGroup.add(m);
  const ex = new THREE.Vector3(),
    ey = new THREE.Vector3(),
    ez = new THREE.Vector3(),
    M4 = new THREE.Matrix4();
  for (let i = 0; i < nu; i++) {
    const t0 = i / nu,
      t1 = (i + 1) / nu,
      p0 = A(t0),
      p1 = A(t1),
      p2 = B(t0),
      p3 = B(t1);
    const c = p0.clone().add(p1).add(p2).add(p3).multiplyScalar(0.25);
    if ([p0, p1, p2, p3].some((q) => q.z > -0.02 && q.y < 2 * C.y - 0.05)) continue; // keep the goal mouth clear of net colliders
    ex.copy(p1).add(p3).sub(p0).sub(p2).multiplyScalar(0.5);
    const w = ex.length();
    if (w < 1e-4) continue;
    ex.normalize();
    ey.copy(p2).add(p3).sub(p0).sub(p1).multiplyScalar(0.5);
    const h = ey.length();
    ez.crossVectors(ex, ey).normalize();
    ey.crossVectors(ez, ex);
    if (ez.dot(c.clone().sub(C)) < 0) {
      ez.negate();
      ex.negate();
    }
    M4.makeBasis(ex, ey, ez);
    const q = new THREE.Quaternion().setFromRotationMatrix(M4);
    c.addScaledVector(ez, 0.03);
    addStatic(
      new CANNON.Box(new CANNON.Vec3(w / 2 + 0.01, h / 2, 0.03)),
      new CANNON.Vec3(c.x, c.y, c.z),
      'net',
      new CANNON.Quaternion(q.x, q.y, q.z, q.w),
    ).isNet = true;
  }
}
// the puck collides as a 3 cm sphere but is only 1.25 cm half-thick: lift the bar's collider by the
// difference so a puck that visibly clears the crossbar doesn't clip it (posts are unaffected)
export function puckIron(a: V, b: V): [V, V] {
  if (L.proj !== 'puck') return [a, b];
  const d = b.clone().sub(a),
    hf = Math.abs(d.x) / (d.length() || 1),
    lift = 0.0175 * hf;
  return [a.clone().setY(a.y + lift), b.clone().setY(b.y + lift)];
}
export function pipeCyl(a: V, b: V, rad: number, flag: BodyFlag) {
  const len = a.distanceTo(b),
    mid = a.clone().add(b).multiplyScalar(0.5);
  const q = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    b.clone().sub(a).normalize(),
  );
  addStatic(
    new CANNON.Cylinder(rad, rad, len, 12),
    new CANNON.Vec3(mid.x, mid.y, mid.z),
    'metal',
    new CANNON.Quaternion(q.x, q.y, q.z, q.w),
  )[flag] = true;
}
export function buildStreetNet() {
  const P = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z),
    S = STREET,
    r = S.pipe,
    X = S.W / 2 + r,
    Y = S.H + r,
    D = S.D,
    cR = S.cornerR,
    sh = S.shelf,
    bend = 0.06;
  const red = new THREE.MeshStandardMaterial({ color: 0xd91e2a, metalness: 0.15, roughness: 0.35 });
  const L3 = (a: V, b: V) => new THREE.LineCurve3(a, b),
    Q3 = (a: V, c: V, b: V) => new THREE.QuadraticBezierCurve3(a, c, b);
  const path = (...segs: Curve[]) => {
    const c = new THREE.CurvePath<V>();
    segs.forEach((s) => c.add(s));
    return c;
  };
  const mouth = path(
    L3(P(-X, 0, 0), P(-X, Y - bend, 0)),
    Q3(P(-X, Y - bend, 0), P(-X, Y, 0), P(-X + bend, Y, 0)),
    L3(P(-X + bend, Y, 0), P(X - bend, Y, 0)),
    Q3(P(X - bend, Y, 0), P(X, Y, 0), P(X, Y - bend, 0)),
    L3(P(X, Y - bend, 0), P(X, 0, 0)),
  );
  const base = path(
    L3(P(-X, r, 0), P(-X, r, -(D - cR))),
    Q3(P(-X, r, -(D - cR)), P(-X, r, -D), P(-X + cR, r, -D)),
    L3(P(-X + cR, r, -D), P(X - cR, r, -D)),
    Q3(P(X - cR, r, -D), P(X, r, -D), P(X, r, -(D - cR))),
    L3(P(X, r, -(D - cR)), P(X, r, 0)),
  );
  const sR = S.shelfR,
    shelf = path(
      L3(P(-X, Y, 0), P(-X, Y, -(sh - sR))),
      Q3(P(-X, Y, -(sh - sR)), P(-X, Y, -sh), P(-X + sR, Y, -sh)),
      L3(P(-X + sR, Y, -sh), P(X - sR, Y, -sh)),
      Q3(P(X - sR, Y, -sh), P(X, Y, -sh), P(X, Y, -(sh - sR))),
      L3(P(X, Y, -(sh - sR)), P(X, Y, 0)),
    );
  const spine = Q3(P(0, Y, -sh), P(0, Y * 0.3, -D * 0.95), P(0, r, -D));
  const pipe = (c: Curve, seg: number) => {
    const m = new THREE.Mesh(new THREE.TubeGeometry(c, seg, r, 10, false), red);
    m.castShadow = true;
    levelGroup.add(m);
  };
  pipe(mouth, 60);
  pipe(base, 50);
  pipe(shelf, 40);
  pipe(spine, 16); // U shelf + single centre bar
  for (let i = 0; i < 6; i++)
    pipeCyl(spine.getPoint(i / 6), spine.getPoint((i + 1) / 6), r, 'isSpine');
  for (let i = 0; i < 16; i++) {
    const [a, b] = puckIron(mouth.getPoint(i / 16), mouth.getPoint((i + 1) / 16));
    pipeCyl(a, b, r, 'isFrame');
  }
  for (let i = 0; i < 12; i++)
    pipeCyl(base.getPoint(i / 12), base.getPoint((i + 1) / 12), r + 0.01, 'isBase');
  const nt = netTexture();
  nt.wrapS = nt.wrapT = THREE.RepeatWrapping;
  const mat = new THREE.MeshStandardMaterial({
    color: 0xf2f2f2,
    alphaMap: nt,
    transparent: true,
    side: THREE.DoubleSide,
    roughness: 0.9,
    depthWrite: false,
  });
  const C = P(0, Y / 2, -D / 2),
    lerp = (a: V, b: V) => (t: number) => a.clone().lerp(b, t);
  netSurface(
    (t: number) => shelf.getPoint(t),
    (t: number) => base.getPoint(t).setY(0),
    20,
    4,
    mat,
    shelf.getLength() / S.mesh,
    S.mesh,
    C,
  ); // sides+back draped shelf→base
  netSurface(
    lerp(P(-X, Y, 0), P(X, Y, 0)),
    lerp(P(-X, Y, -sh), P(X, Y, -sh)),
    4,
    1,
    mat,
    (2 * X) / S.mesh,
    S.mesh,
    C,
  ); // roof
  G.netBack = (x, y) => -(sh + (D - sh) * (1 - Math.min(1, Math.max(0, y / Y))));
}
