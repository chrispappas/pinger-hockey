// Unlocks, one after another (STAGES): the driveway, the shooter tutor, the rink, the locker room. A hit is
// a target busted or the glowing post rung. Kept across visits (S.progress); the UI shows goalsLeft().
import * as THREE from 'three';
import { S, type Progress, type SceneId, type Unlock } from '../store';
import { G } from './shared';
import { L, levelGroup, proj, state } from './level';
import { ironPipes, type Pipe } from './shot';

type Count = Exclude<keyof Progress, 'all'>;
interface Task {
  key: Count;
  label: string;
  need: number;
  /** Where it's done, if ringing the glowing post counts towards it. */
  glowIn?: SceneId;
}
/** In order: each needs the ones before it. Counts build up from the first shot, whatever's next. */
export const STAGES: { opens: Unlock; title: string; tasks: Task[] }[] = [
  {
    opens: 'driveway',
    title: 'Unlock the driveway',
    tasks: [
      { key: 'goals', label: 'Goals', need: 5 },
      { key: 'pure', label: 'In the gold', need: 3 },
      { key: 'post', label: 'Glowing post', need: 1, glowIn: 'basement' },
    ],
  },
  {
    opens: 'tutor',
    title: 'Unlock the tutor: hit targets, glowing posts',
    tasks: [
      { key: 'basementHits', label: 'Basement', need: 10, glowIn: 'basement' },
      { key: 'drivewayHits', label: 'Driveway', need: 15, glowIn: 'driveway' },
    ],
  },
  {
    opens: 'rink',
    title: 'Unlock the rink, in the driveway',
    tasks: [
      { key: 'tutorGoals', label: 'Beat the tutor', need: 5 },
      { key: 'drivewayPosts', label: 'Glowing posts', need: 3, glowIn: 'driveway' },
    ],
  },
  {
    opens: 'locker',
    title: 'Unlock the locker room, on the rink',
    tasks: [
      { key: 'rinkGoals', label: 'Goals', need: 10 },
      { key: 'rinkPosts', label: 'Glowing posts', need: 3, glowIn: 'rink' },
    ],
  },
];
/** Where a locked scene is earned. */
export const EARNED_IN: Partial<Record<SceneId, SceneId>> = {
  driveway: 'basement',
  rink: 'driveway',
  locker: 'rink',
};
/** The glowing piece of iron: its colour, and how much fatter than the pipe the glow is. */
export const MARK = { colour: 0xffd400, fat: 1.3 };

/** The first stage still to finish; undefined once it's all open. */
const stageOf = (p: Progress) =>
  p.all ? undefined : STAGES.find((g) => g.tasks.some((t) => p[t.key] < t.need));
export function isOpen(what: Unlock) {
  const now = stageOf(S.progress.value);
  return !now || STAGES.findIndex((g) => g.opens === what) < STAGES.indexOf(now);
}
/** The tutor is up: switched on, and earned. */
export const tutorUp = () => S.tutorOn.value && isOpen('tutor');

/** The next thing to unlock and what's left of it: [label, done, needed]. Null once it's all open. */
export function goalsLeft(): { title: string; rows: [string, number, number][] } | null {
  const p = S.progress.value,
    g = stageOf(p);
  return g
    ? { title: g.title, rows: g.tasks.map((t) => [t.label, Math.min(p[t.key], t.need), t.need]) }
    : null;
}

/** A shot was called (hud.ts resolve): count what it did, and announce anything it opened. */
export function countShot() {
  const p = S.progress.value;
  if (p.all || L.id === 'locker') return;
  const scored = state.scored ? 1 : 0,
    rung = state.hitMark ? 1 : 0,
    now = { ...p };
  if (L.id === 'basement') {
    now.goals += scored;
    now.pure += state.pure ? 1 : 0;
    now.post += rung;
    now.basementHits += state.hitTargets + rung;
  } else if (L.id === 'driveway') {
    now.drivewayHits += state.hitTargets + rung;
    now.drivewayPosts += rung;
    if (G.tutor) now.tutorGoals += scored;
  } else {
    now.rinkGoals += scored;
    now.rinkPosts += rung;
  }
  S.progress.value = now;
  const was = stageOf(p),
    next = stageOf(now);
  // the furthest thing opened: counts made early can finish two stages at once
  if (was !== next)
    S.unlocked.value = STAGES[(next ? STAGES.indexOf(next) : STAGES.length) - 1].opens;
}

// ---------- The glowing post ----------
type Piece = 'left' | 'right' | 'bar';
const PIECES: Piece[] = ['left', 'right', 'bar'];
let marked: Piece | null = null,
  glow: THREE.Group | null = null;
const _m = new THREE.Vector3(),
  _q = new THREE.Vector3();
function pieceOf(w: Pipe): Piece {
  _m.copy(w.a).addScaledVector(w.ab, 0.5);
  if (_m.y > L.goalH * 0.8 && Math.abs(_m.x) < L.goalW / 2 - 0.04) return 'bar';
  return _m.x < 0 ? 'left' : 'right';
}
/** Is a hit here still worth something? Not in a run: those score their own way. */
function markWanted() {
  const p = S.progress.value;
  if (p.all || S.run.value) return false;
  return STAGES.some((g) => g.tasks.some((t) => t.glowIn === L.id && p[t.key] < t.need));
}
/** Light a post or the crossbar: the same one until it's hit, then another. */
export function refreshMark() {
  glow?.removeFromParent();
  glow?.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
  glow = null;
  if (!markWanted()) return void (marked = null);
  if (!marked || state.hitMark) {
    const others = PIECES.filter((k) => k !== marked);
    marked = others[Math.floor(Math.random() * others.length)];
  }
  glow = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color: MARK.colour });
  for (const w of ironPipes()) {
    if (pieceOf(w) !== marked) continue;
    const m = new THREE.Mesh(
      new THREE.CylinderGeometry(w.r * MARK.fat, w.r * MARK.fat, w.ab.length(), 14),
      mat,
    );
    m.position.copy(w.a).addScaledVector(w.ab, 0.5);
    // a puck's bar collides a touch higher than it looks (nets.ts puckIron)
    if (proj.kind === 'puck' && marked === 'bar') m.position.y -= 0.0175;
    m.quaternion.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, _q.copy(w.ab).normalize());
    glow.add(m);
  }
  levelGroup.add(glow);
}
/** The last shot rang it, or finished what it was for: light the next one, or none. */
export const glowDue = () => !!marked && (state.hitMark || !markWanted());
/** The shot met iron here: was it the glowing piece? */
export function touchMark() {
  if (!marked) return;
  let near: Pipe | null = null,
    best = Infinity;
  for (const w of ironPipes()) {
    _q.set(proj.position.x, proj.position.y, proj.position.z).sub(w.a);
    const f = THREE.MathUtils.clamp(_q.dot(w.ab) / w.ab.lengthSq(), 0, 1),
      d = _q.addScaledVector(w.ab, -f).length();
    if (d < best) [near, best] = [w, d];
  }
  if (near && pieceOf(near) === marked) state.hitMark = true;
}
