// Water bottles: four generic hockey-bench bottles, built from lathed profiles so any scene can use
// them. Each stands on the floor as a light, knock-over-able prop (a near-empty bottle), its mesh
// following its cannon body (syncBottles, every frame). Plain colours only: no brands or logos.
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { G, type GameBody } from './shared';
import { levelGroup, state } from './level';
import { M, world } from './physics';
import { noise } from './audio';

export type BottleKind = 'sport' | 'skinny' | 'squat' | 'straw';
export const BOTTLE_KINDS: BottleKind[] = ['sport', 'skinny', 'squat', 'straw'];
/** Body radius and height (m) for each kind: the collision cylinder, and the mesh's size. */
export const BOTTLE: Record<BottleKind, { r: number; h: number }> = {
  sport: { r: 0.04, h: 0.29 }, // tall squeeze bottle, waisted grip, orange cap
  skinny: { r: 0.034, h: 0.28 }, // slim blue bottle, long black spout
  squat: { r: 0.052, h: 0.215 }, // short wide translucent bottle, short black cap
  straw: { r: 0.046, h: 0.2 }, // white wide-mouth bottle, long curved straw
};
/** A near-empty bottle, kg: light enough that a tape ball can tip one. */
export const BOTTLE_MASS = 0.15;

type BottleBody = GameBody & { mesh: THREE.Object3D; home: CANNON.Vec3 };

const plastic = (color: number, o: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.4, ...o });
/** A solid of revolution from (radius, height) pairs, bottom up. */
function lathe(pts: [number, number][], mat: THREE.Material) {
  const m = new THREE.Mesh(
    new THREE.LatheGeometry(
      pts.map(([r, y]) => new THREE.Vector2(r, y)),
      40,
    ),
    mat,
  );
  m.castShadow = true;
  return m;
}
/** A bottle model, its base at y = 0. */
export function bottleMesh(kind: BottleKind) {
  const g = new THREE.Group(),
    { r, h } = BOTTLE[kind];
  if (kind === 'sport') {
    // green squeeze bottle with a pinched grip, ribbed orange cap and push-pull nozzle
    const b = h - 0.04;
    g.add(
      lathe(
        [
          [0, 0],
          [r * 0.9, 0.002],
          [r, 0.015],
          [r, b * 0.3],
          [r * 0.86, b * 0.5],
          [r, b * 0.7],
          // a hard-edged chamfer up to the cap: the shoulder's a flat-sided wedge, not a curve
          [r, b * 0.8],
          [r * 0.94, b * 0.8 + 0.004],
          [r * 0.86, b],
          [0, b],
        ],
        plastic(0x1f9a4a, { metalness: 0.25, roughness: 0.3 }),
      ),
    );
    const orange = plastic(0xff6a1a);
    g.add(
      lathe(
        [
          [0, b],
          [r * 0.88, b],
          [r * 0.88, b + 0.022],
          [r * 0.5, b + 0.03],
          [0, b + 0.03],
        ],
        orange,
      ),
    );
    g.add(
      lathe(
        [
          [0, b + 0.03],
          [0.011, b + 0.03],
          [0.009, h],
          [0, h],
        ],
        orange,
      ),
    );
  } else if (kind === 'skinny') {
    // slim blue bottle, clear collar, long tapered black spout
    const b = h - 0.045;
    g.add(
      lathe(
        [
          [0, 0],
          [r, 0.004],
          [r, b * 0.93],
          [r * 0.8, b],
          [0, b],
        ],
        plastic(0x2f8fd8, { roughness: 0.35 }),
      ),
    );
    g.add(
      lathe(
        [
          [0, b],
          [r * 0.82, b],
          [r * 0.82, b + 0.012],
          [0, b + 0.012],
        ],
        plastic(0xdde8f0, { transparent: true, opacity: 0.7 }),
      ),
    );
    g.add(
      lathe(
        [
          [0, b + 0.012],
          [0.016, b + 0.012],
          [0.007, h],
          [0, h],
        ],
        plastic(0x111111, { roughness: 0.7 }),
      ),
    );
  } else if (kind === 'squat') {
    // short, wide, frosted-translucent body; short black cap with a pull spout
    const b = h - 0.03;
    g.add(
      lathe(
        [
          [0, 0],
          [r * 0.94, 0.002],
          [r, 0.012],
          [r, b * 0.72],
          [r * 0.82, b * 0.9],
          [r * 0.62, b],
          [0, b],
        ],
        plastic(0xf2f4f2, { transparent: true, opacity: 0.72, roughness: 0.55 }),
      ),
    );
    const black = plastic(0x111111, { roughness: 0.7 });
    g.add(
      lathe(
        [
          [0, b],
          [r * 0.66, b],
          [r * 0.66, b + 0.02],
          [0.012, b + 0.022],
          [0, b + 0.022],
        ],
        black,
      ),
    );
    g.add(
      lathe(
        [
          [0, b + 0.02],
          [0.009, b + 0.02],
          [0.007, h],
          [0, h],
        ],
        black,
      ),
    );
  } else {
    // white wide-mouth bottle, black cap, a clear straw rising and curling over
    const b = h - 0.025;
    g.add(
      lathe(
        [
          [0, 0],
          [r * 0.95, 0.002],
          [r, 0.012],
          [r, b * 0.85],
          [r * 0.78, b * 0.97],
          [r * 0.7, b],
          [0, b],
        ],
        plastic(0xf4f4ef, { roughness: 0.6 }),
      ),
    );
    g.add(
      lathe(
        [
          [0, b],
          [r * 0.74, b],
          [r * 0.74, h],
          [0, h],
        ],
        plastic(0x161616, { roughness: 0.7 }),
      ),
    );
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, h, 0),
      new THREE.Vector3(0, h + 0.04, 0),
      new THREE.Vector3(0.008, h + 0.075, 0),
      new THREE.Vector3(0.03, h + 0.095, 0),
      new THREE.Vector3(0.05, h + 0.09, 0),
    ]);
    const straw = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 32, 0.005, 8),
      plastic(0xe8eef0, { transparent: true, opacity: 0.75 }),
    );
    straw.castShadow = true;
    g.add(straw);
    const tip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.006, 0.006, 0.014, 10),
      plastic(0x111111),
    );
    tip.position.copy(curve.getPoint(1));
    tip.rotation.z = Math.PI / 2 - 0.3;
    g.add(tip);
  }
  return g;
}

/** Stand a bottle of this kind on the floor at (x, z), facing a random way: a knockable prop. */
/** A bottle standing at (x, z) on a surface y0 high (0: the floor). */
export function placeBottle(kind: BottleKind, x: number, z: number, y0 = 0) {
  const { r, h } = BOTTLE[kind];
  const mesh = new THREE.Group(),
    model = bottleMesh(kind);
  model.position.y = -h / 2; // the body's centre is mid-height
  mesh.add(model);
  levelGroup.add(mesh);
  const body = new CANNON.Body({
    mass: BOTTLE_MASS,
    material: M.plastic,
    linearDamping: 0.1,
    angularDamping: 0.3,
  }) as BottleBody;
  body.addShape(new CANNON.Cylinder(r, r, h, 14));
  body.position.set(x, y0 + h / 2 + 0.001, z);
  body.quaternion.setFromEuler(0, Math.random() * Math.PI * 2, 0);
  body.prop = 'bottle';
  body.mesh = mesh;
  body.home = body.position.clone();
  body.addEventListener('collide', (e: { body: GameBody }) => {
    if (e.body.prop === undefined && !e.body.isNet && e.body.mass > 0 && e.body.mass < 1) {
      // hit by the thrown thing: a hollow plastic thock
      if (!state.hitBottle) noise(0.08, 900, 0.35, 'bandpass');
      state.hitBottle = true;
    }
  });
  world.addBody(body);
  G.bottles.push(body);
  syncBottle(body);
  return body;
}
function syncBottle(b: BottleBody) {
  b.mesh.position.copy(b.position);
  b.mesh.quaternion.copy(b.quaternion);
}
/** Meshes follow their bodies. */
export function syncBottles() {
  for (const b of G.bottles as BottleBody[]) syncBottle(b);
}
/** Any bottle still rolling or falling (physics keeps running until they settle). */
export const bottlesMoving = () =>
  G.bottles.some(
    (b) => b.velocity.lengthSquared() > 0.0025 || b.angularVelocity.lengthSquared() > 0.04,
  );
/** Stand every bottle back up where it started. */
export function resetBottles() {
  for (const b of G.bottles as BottleBody[]) {
    b.position.copy(b.home);
    b.quaternion.setFromEuler(0, Math.random() * Math.PI * 2, 0);
    b.velocity.setZero();
    b.angularVelocity.setZero();
    syncBottle(b);
  }
}
