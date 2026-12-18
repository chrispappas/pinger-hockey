// cannon-es world, fixed step, broadphase and materials.
import * as CANNON from 'cannon-es';

// ---------- Physics ----------
export const STEP = 1 / 960; // small step so a 34 m/s puck can't skip past a post
export const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.81, 0) });
world.allowSleep = false;
// Broadphase: almost everything is static (the rink alone has ~190 colliders) and only the puck and
// a few props move, so test just the moving bodies against the rest by bounding box. The default
// tests every pair every substep (~18k pairs x 16 substeps a frame): most of the rink's frame time.
export class MovingBroadphase extends CANNON.Broadphase {
  collisionPairs(w: CANNON.World, p1: CANNON.Body[], p2: CANNON.Body[]) {
    const bodies = w.bodies,
      n = bodies.length;
    for (let i = 0; i < n; i++) {
      const a = bodies[i];
      if (a.type !== CANNON.Body.DYNAMIC) continue;
      if (a.aabbNeedsUpdate) a.updateAABB();
      for (let j = 0; j < n; j++) {
        const b = bodies[j];
        // each dynamic pair once (lower index first); dynamic vs static always
        if (b === a || (b.type === CANNON.Body.DYNAMIC && j < i)) continue;
        if (!this.needBroadphaseCollision(a, b)) continue;
        if (b.aabbNeedsUpdate) b.updateAABB();
        if (a.aabb.overlaps(b.aabb)) {
          p1.push(a);
          p2.push(b);
        }
      }
    }
  }
}
world.broadphase = new MovingBroadphase();
world.broadphase.setWorld(world);
world.defaultContactMaterial.contactEquationStiffness = 1e8;
export type MaterialName =
  | 'ball'
  | 'puck'
  | 'carpet'
  | 'asphalt'
  | 'ice'
  | 'metal'
  | 'net'
  | 'tutor'
  | 'plastic'
  | 'boards'
  | 'kick'
  | 'glass'
  | 'tape';
export const M = {} as Record<MaterialName, CANNON.Material>;
for (const n of <MaterialName[]>[
  'ball',
  'puck',
  'carpet',
  'asphalt',
  'ice',
  'metal',
  'net',
  'tutor',
  'plastic',
  'boards',
  'kick',
  'glass',
  'tape',
])
  M[n] = new CANNON.Material(n);
export const cm = (a: MaterialName, b: MaterialName, friction: number, restitution: number) => {
  const c = new CANNON.ContactMaterial(M[a], M[b], {
    friction,
    restitution,
    contactEquationStiffness: 1e8,
    contactEquationRelaxation: 3,
  });
  world.addContactMaterial(c);
  return c;
};
cm('ball', 'carpet', 0.6, 0.42);
cm('ball', 'asphalt', 0.5, 0.72);
cm('puck', 'carpet', 0.55, 0.08);
export const puckAsphalt = cm('puck', 'asphalt', 0.5, 0.22); // friction drops on the shooting mat (onMat)
cm('puck', 'ice', 0.02, 0.15);
cm('ball', 'ice', 0.05, 0.6);
cm('plastic', 'ice', 0.05, 0.1);
// rink: each surface keeps a share of the puck's speed (see RINK_KEEP: the bounce is also capped
// there, since a hard hit pushed out of these deep colliders could leave faster than it came in)
export const RINK_KEEP = { kick: 0.85, glass: 0.8, boards: 0.65 };
cm('puck', 'boards', 0.2, RINK_KEEP.boards);
cm('puck', 'kick', 0.15, RINK_KEEP.kick);
cm('puck', 'glass', 0.1, RINK_KEEP.glass);
cm('ball', 'boards', 0.3, 0.6);
cm('ball', 'kick', 0.3, 0.7);
cm('ball', 'glass', 0.2, 0.75);
cm('ball', 'metal', 0.1, 0.78);
cm('puck', 'metal', 0.12, 0.55);
cm('ball', 'tutor', 0.4, 0.45);
cm('puck', 'tutor', 0.3, 0.3);
cm('ball', 'plastic', 0.4, 0.5);
cm('plastic', 'carpet', 0.7, 0.1);
cm('ball', 'net', 0.9, 0.04);
// tape balls: crumpled sock tape, barely bounce
cm('tape', 'carpet', 0.9, 0.12);
cm('tape', 'plastic', 0.6, 0.18);
cm('puck', 'net', 0.9, 0.02);
// rolling/sliding resistance per surface (cannon has no rolling friction)
export const ROLL = {
  ball: { carpet: 2.2, asphalt: 0.35, ice: 0.1 },
  puck: { carpet: 3.5, asphalt: 1.5, ice: 0.04 },
};
