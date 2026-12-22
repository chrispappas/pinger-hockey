// Runs: the 60-second target run, the daily challenge, the swinging tires and the basement lesson. Each plays under set
// conditions, laid over the player's own options (which aren't saved over, and come back after), and
// takes over what happens between shots. The UI draws S.run.
import type { Signal } from '@preact/signals';
import { S, held, type DailyResult, type RunMode, type RunView, type SceneId } from '../store';
import { rebuildLevel, setLevel } from './engine';
import { LEVELS } from './levels';
import { L, state } from './level';
import { wake } from './loop';
import { missCue } from './mark';
import { sceneKey } from './records';
import { G } from './shared';
import { resolve } from './hud';
import { TIRES, buildTires, whenThrough } from './tires';
import { moveSpot, resetProj, setSpot, SPOT_RANGE } from './spot';
import { KINDS } from './sweet';

export const SPRINT_MS = 60_000,
  /** Shots from one spot in a sprint. */
  SPRINT_SPOT = 3,
  DAILY_SHOTS = 10,
  /** ms to the next setup in a run, after a goal or a miss (a tap skips it, as ever). */
  RUN_NEXT = { goal: 700, miss: 450 };
/** A target is worth `hit` plus its speed in mph, plus `pure`; each straight one after the first adds
 *  `chain` to the multiplier, up to `chainMax` of them. */
export const POINTS = { hit: 100, pure: 50, chain: 0.25, chainMax: 4 };
/** Day 1 of the daily challenge. */
const FIRST_DAY = Date.UTC(2026, 11, 22);

/** The player's own calendar day, as YYYY-MM-DD: everyone's changes at their midnight. */
export const today = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const dayNumber = (day: string) =>
  Math.max(1, Math.round((Date.parse(`${day}T00:00:00Z`) - FIRST_DAY) / 86_400_000) + 1);
/** The same numbers for the same seed, everywhere (mulberry32). */
function seeded(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** The day's scene and its ten spots: angle steps (spot.ts setSpot) and metres, working outward. */
export function dailyPlan(day: string) {
  const rnd = seeded(dayNumber(day) * 7919),
    scene = (['basement', 'driveway', 'rink'] as const)[Math.floor(rnd() * 3)],
    [lo, hi] = SPOT_RANGE[scene].mid!,
    spots: [number, number][] = [];
  for (let i = 0; i < DAILY_SHOTS; i++) {
    // the basement's right wall leaves no room past +2 (moveSpot)
    const k = Math.floor(rnd() * (scene === 'basement' ? 6 : 7)) - 3,
      f = (i + rnd()) / DAILY_SHOTS;
    spots.push([k, Math.round((lo + (hi - lo) * f) * 10) / 10]);
  }
  return { scene, spots };
}

interface Step {
  title: string;
  text: string;
  /** Did this shot do it? */
  ok: () => boolean;
  /** What to try instead, where the miss card's reason isn't enough. */
  tip?: () => string | null;
  targets?: boolean;
}
export const LESSON: Step[] = [
  {
    title: 'Wrist shot',
    text: 'Press and hold the ball for a moment, then flick up toward the net.',
    ok: () => state.scored,
  },
  {
    title: 'Hit the gold',
    text: 'Hold until the ring turns gold, then flick. That’s a pure shot: full speed, dead straight.',
    ok: () => state.pure && state.kind === 'wrist',
    tip: () =>
      state.kind !== 'wrist'
        ? 'Just hold and flick for this one'
        : state.gauge < KINDS.wrist.lo
          ? 'Too soon: hold a little longer'
          : 'Too late: flick as soon as it turns gold',
  },
  {
    title: 'Keep it low',
    text: 'How far you flick sets the height. Stop by the LOW line to keep it on the floor.',
    ok: () => state.scored && state.scoreY < L.goalH * 0.3,
    tip: () => (state.scored ? 'That one lifted: make the flick shorter' : null),
  },
  {
    title: 'Go top shelf',
    text: 'Now flick further, up to the HIGH line.',
    ok: () => state.scored && state.scoreY > L.goalH * 0.6,
    tip: () => (state.scored ? 'Higher: carry the flick up to HIGH' : null),
  },
  {
    title: 'Snap shot',
    text: 'Hold, pull back just a little, then flick. It loads twice as fast, but not as hard.',
    ok: () => state.scored && state.kind === 'snap',
    tip: () =>
      state.kind === 'slap'
        ? 'You pulled too far: that’s a slapshot'
        : state.kind === 'wrist'
          ? 'Pull back a touch before you flick'
          : null,
  },
  {
    title: 'Slapshot',
    text: 'Pull well back to wind up, turn round in the gold, and swing through the ball.',
    ok: () => state.scored && state.kind === 'slap',
    tip: () => (state.kind !== 'slap' && state.kind ? 'Pull further back to wind up' : null),
  },
  {
    title: 'Pick a corner',
    text: 'The way you flick is the way it goes. Bust a target with any shot you like.',
    targets: true,
    ok: () => state.scored && state.hitTargets > 0,
  },
];

let before: { signals: [Signal<unknown>, unknown][]; level: number } | null = null,
  timer: ReturnType<typeof setInterval> | undefined,
  startShots = 0,
  startedAt = 0,
  chain = 0,
  passed = false,
  day = '',
  lastDaily: DailyResult | null = null,
  plan: ReturnType<typeof dailyPlan> | null = null;

const patch = (v: Partial<RunView>) => {
  if (S.run.value) S.run.value = { ...S.run.value, ...v };
};
/** Set an option for the run only. */
function lay<T>(sig: Signal<T>, v: T) {
  held.add(sig as Signal<unknown>);
  if (!before!.signals.some(([s]) => s === sig))
    before!.signals.push([sig as Signal<unknown>, sig.value]);
  sig.value = v;
}

export function startRun(mode: RunMode) {
  endRun(false);
  S.menu.value = null;
  S.help.value = false;
  before = { signals: [], level: S.level.value };
  day = today();
  lastDaily = S.daily.value;
  plan = mode === 'daily' ? dailyPlan(day) : null;
  lay(S.targetsOn, mode === 'sprint' || mode === 'daily');
  lay(S.targetSize, 'M');
  lay(S.tutorOn, false);
  lay(S.barrierOn, false);
  lay(S.dinoOn, false);
  lay(S.nhlOn, false);
  lay(S.propsOn, mode !== 'tires');
  lay(S.matOn, true);
  lay(S.stickBall, 'ball');
  lay(S.lockerMode, 'mini');
  lay(S.distance, 'mid');
  if (mode === 'lesson') lay(S.guidesOn, true);
  const scene: SceneId =
    mode === 'lesson'
      ? 'basement'
      : mode === 'tires'
        ? 'driveway'
        : (plan?.scene ?? (LEVELS[S.level.value].id as SceneId));
  startShots = state.shots;
  startedAt = chain = 0;
  passed = false;
  S.run.value = {
    mode,
    scene,
    over: false,
    left: SPRINT_MS,
    score: 0,
    hits: 0,
    shots: 0,
    mult: 1,
    marks: [],
    best: mode === 'sprint' ? 0 : (dailyFor(day)?.score ?? 0),
    newBest: false,
    counts: mode === 'daily' && !dailyFor(day),
    day: dayNumber(day),
    step: mode === 'tires' ? TIRES.first : 0,
    tries: TIRES.tries,
    steps: LESSON.length,
    title: LESSON[0].title,
    text: LESSON[0].text,
    tip: '',
  };
  setLevel(LEVELS.findIndex((l) => l.id === scene));
  if (mode === 'sprint') patch({ best: S.records.value[sceneKey()]?.sprint ?? 0 });
  if (mode === 'tires') {
    whenThrough(resolve);
    patch({ best: S.records.value.driveway?.tires ?? 0 });
    setSpot(0, L.dist);
  }
  if (plan) setSpot(...plan.spots[0]);
  if (mode === 'sprint') timer = setInterval(tickSprint, 100);
  wake();
}
export const dailyFor = (d: string): DailyResult | null =>
  S.daily.value?.day === d ? S.daily.value : null;

/** Leave the run: the player's own options and scene come back. `rebuild` false: the caller is about to
 *  build a level itself. */
export function endRun(rebuild = true) {
  clearInterval(timer);
  const mode = S.run.value?.mode;
  S.run.value = null;
  if (!before) return;
  if (mode === 'lesson') S.lessonDone.value = true; // skipped or finished: don't open on it again
  const b = before;
  before = null;
  for (const [sig, v] of b.signals) sig.value = v;
  held.clear();
  if (rebuild) setLevel(b.level);
}
function tickSprint() {
  if (!startedAt) {
    // the clock starts with the first shot
    if (state.shots > startShots) startedAt = performance.now();
    return;
  }
  const left = Math.max(0, SPRINT_MS - (performance.now() - startedAt));
  patch({ left });
  // a shot in the air at the buzzer still counts
  if (!left && state.phase !== 'flying') finishRun();
}
function finishRun() {
  clearInterval(timer);
  const r = S.run.value;
  if (!r || r.over) return;
  G.activeId = null; // whatever's being loaded stays in the hand
  if (r.mode === 'sprint') {
    const key = sceneKey(),
      rec = S.records.value[key],
      newBest = r.score > (rec?.sprint ?? 0);
    if (newBest) S.records.value = { ...S.records.value, [key]: { ...rec, sprint: r.score } };
    patch({ over: true, newBest, best: Math.max(r.best, r.score) });
  } else if (r.mode === 'tires') {
    const rec = S.records.value.driveway,
      newBest = r.score > (rec?.tires ?? 0);
    if (newBest) S.records.value = { ...S.records.value, driveway: { ...rec, tires: r.score } };
    patch({ over: true, newBest, best: Math.max(r.best, r.score) });
  } else if (r.mode === 'daily') {
    patch({ over: true, best: dailyFor(day)?.score ?? r.score });
  } else patch({ over: true });
}

/** The try that counts is kept as it goes, so leaving part-way doesn't buy another. */
function saveDaily(r: RunView) {
  const last = lastDaily,
    yesterday = last && dayNumber(last.day) === r.day - 1;
  S.daily.value = {
    day,
    score: r.score,
    marks: r.marks,
    row: yesterday ? last.row + 1 : 1,
    best: Math.max(last?.best ?? 0, r.score),
  };
}

/** A shot was called (hud.ts resolve). */
export function runCalled() {
  const r = S.run.value;
  if (!r || r.over) return;
  if (r.mode === 'lesson') {
    const s = LESSON[r.step];
    passed = s.ok();
    patch({ tip: passed ? '✓ Got it' : (s.tip?.() ?? missCue()?.text ?? 'Try again') });
    return;
  }
  if (r.mode === 'tires') {
    patch({
      shots: r.shots + 1,
      tries: state.scored ? r.tries : r.tries - 1,
      score: state.scored ? r.step : r.score,
    });
    return;
  }
  const hit = state.scored;
  let gain = 0;
  if (hit) {
    const mult = 1 + POINTS.chain * Math.min(POINTS.chainMax, chain);
    gain = Math.round(
      (POINTS.hit + state.shotSpeed * 2.23694 + (state.pure ? POINTS.pure : 0)) * mult,
    );
    chain++;
  } else chain = 0;
  patch({
    score: r.score + gain,
    hits: r.hits + (hit ? 1 : 0),
    shots: r.shots + 1,
    mult: 1 + POINTS.chain * Math.min(POINTS.chainMax, chain),
    marks: [...r.marks, hit ? (state.pure ? '🎯' : '🟢') : '🔴'],
  });
  if (r.mode === 'daily' && r.counts) saveDaily(S.run.value!);
}
/** Between shots: set the run's next one up. False when there's no run on. */
export function runNext() {
  const r = S.run.value;
  if (!r) return false;
  if (r.over) resetProj();
  else if (r.mode === 'sprint') {
    if (r.shots % SPRINT_SPOT === 0) moveSpot();
    else resetProj();
  } else if (r.mode === 'tires') {
    const up = r.score === r.step; // this many cleared
    resetProj();
    if (up ? r.step >= TIRES.most : r.tries <= 0) finishRun();
    else if (up) {
      patch({ step: r.step + 1, tries: TIRES.tries });
      buildTires(r.step + 1);
    }
  } else if (r.mode === 'daily') {
    if (r.shots >= DAILY_SHOTS) {
      resetProj();
      finishRun();
    } else setSpot(...plan!.spots[r.shots]);
  } else if (!passed) resetProj();
  else {
    passed = false;
    const step = r.step + 1,
      s = LESSON[step];
    if (!s) {
      resetProj();
      finishRun();
      return true;
    }
    patch({ step, title: s.title, text: s.text, tip: '' });
    if (s.targets) {
      lay(S.targetsOn, true);
      rebuildLevel();
    } else resetProj();
  }
  return true;
}
/** How a finished run reads when shared. */
export function runShare(r: Pick<RunView, 'mode' | 'scene' | 'day' | 'score' | 'marks' | 'hits'>) {
  const scene = LEVELS.find((l) => l.id === r.scene)!
    .name.replace('THE ', '')
    .toLowerCase();
  return r.mode === 'daily'
    ? {
        text: `Pinger Daily #${r.day} · ${r.score}\n${r.marks.join('')}`,
        url: 'https://pingerhockey.app/daily',
      }
    : r.mode === 'tires'
      ? {
          text: `One shot through ${r.score} swinging tires in Pinger. Beat that.`,
          url: 'https://pingerhockey.app/',
        }
      : {
          text: `${r.score} points in 60 seconds in Pinger (${scene}, ${r.hits} targets). Beat that.`,
          url: 'https://pingerhockey.app/',
        };
}
