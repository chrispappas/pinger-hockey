import { signal, effect, type Signal } from '@preact/signals';

/** ?ad (captures, the wpghockey.ca banner): settings start at their defaults, then the URL's
 *  options, and nothing is saved, so the player's own settings neither leak in nor get overwritten. */
const AD_MODE = new URLSearchParams(location.search).has('ad');
/** Settings a run (run.ts) is holding at its own values: not saved until it lets go. */
export const held = new Set<Signal<unknown>>();
/** A boolean or string setting persisted in localStorage under `key`. */
function persisted<T extends string | boolean>(key: string, initial: T): Signal<T> {
  let v = initial;
  if (AD_MODE) return signal<T>(v);
  try {
    const raw = localStorage.getItem(key);
    if (raw !== null) v = (typeof initial === 'boolean' ? raw === '1' : raw) as T;
  } catch {
    /* storage blocked */
  }
  const s = signal<T>(v);
  effect(() => {
    const v = s.value;
    if (held.has(s as Signal<unknown>)) return;
    try {
      localStorage.setItem(key, typeof v === 'boolean' ? (v ? '1' : '0') : String(v));
    } catch {
      /* storage blocked */
    }
  });
  return s;
}

/** The same for a plain object or list. */
function persistedJson<T>(key: string, initial: T): Signal<T> {
  let v = initial;
  if (AD_MODE) return signal<T>(v);
  try {
    v = (JSON.parse(localStorage.getItem(key) ?? 'null') as T | null) ?? initial;
  } catch {
    /* none saved, or storage blocked */
  }
  const s = signal<T>(v);
  effect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(s.value));
    } catch {
      /* storage blocked */
    }
  });
  return s;
}

/** A scene's bests (records.ts): goals in a row, mph, metres, and the 60-second run's score. */
export interface SceneRecord {
  streak?: number;
  hardest?: number;
  longest?: number;
  sprint?: number;
  /** the most swinging tires cleared with one shot */
  tires?: number;
}
/** The last daily challenge played: `row` days in a row, `best` score on any day. */
export interface DailyResult {
  day: string;
  score: number;
  marks: string[];
  row: number;
  best: number;
}
/** Towards the unlocks (progress.ts). `all`: everything's open, for anyone who played before there were
 *  unlocks, and for ?ad. */
export interface Progress {
  goals: number;
  pure: number;
  post: number;
  basementHits: number;
  drivewayHits: number;
  /** glowing posts in the driveway, and goals there with the tutor up */
  drivewayPosts: number;
  tutorGoals: number;
  rinkGoals: number;
  rinkPosts: number;
  all?: boolean;
}
const NO_PROGRESS: Progress = {
  goals: 0,
  pure: 0,
  post: 0,
  basementHits: 0,
  drivewayHits: 0,
  drivewayPosts: 0,
  tutorGoals: 0,
  rinkGoals: 0,
  rinkPosts: 0,
};
/** What the stages open. */
export type Unlock = 'driveway' | 'tutor' | 'rink' | 'locker';
export type RunMode = 'sprint' | 'daily' | 'lesson' | 'tires';
/** A run in progress, as the UI shows it (run.ts). */
export interface RunView {
  mode: RunMode;
  scene: SceneId;
  over: boolean;
  /** sprint: ms left */
  left: number;
  score: number;
  hits: number;
  shots: number;
  mult: number;
  marks: string[];
  best: number;
  newBest: boolean;
  /** daily: this try is the one that counts */
  counts: boolean;
  day: number;
  /** lesson: which step; tires: how many are up, and the tries left at them */
  step: number;
  tries: number;
  steps: number;
  title: string;
  text: string;
  tip: string;
}

export type Hand = 'L' | 'R';
/** Things you can toss in the locker room (locker.ts TOSS has how each one is built). */
export const TOSSES = ['tape', 'puck', 'ball'] as const;
export type TossId = (typeof TOSSES)[number];
/** The locker room's two games: toss things into the bins, or shoot a mini stick into a mini net. */
export const LOCKER_MODES = ['toss', 'mini'] as const;
export type LockerMode = (typeof LOCKER_MODES)[number];
/** What a mini stick can shoot: the orange foam ball, or a tape ball. */
export const STICK_BALLS = ['ball', 'tape'] as const;
export type StickBall = (typeof STICK_BALLS)[number];
/** How far out you shoot from (spot.ts SPOT_RANGE has each scene's metres). */
export const DISTANCES = ['close', 'mid', 'far', 'long'] as const;
export type Distance = (typeof DISTANCES)[number];
export type SceneId = 'basement' | 'driveway' | 'rink' | 'locker';
export type MenuTab = 'welcome' | 'play' | 'settings' | 'scene';

// Shared state between the 3D engine and the Preact UI.
export const S = {
  level: signal(0),
  /** the scene last played, shown behind the menu on a bare / visit */
  lastScene: persisted<SceneId>('fs-scene', 'basement'),
  /** the hamburger menu: closed, or open on one of its tabs */
  menu: signal<MenuTab | null>(null),
  stats: signal({ goals: 0, shots: 0, streak: 0 }),
  spot: signal({ deg: 0, r: 0 }),
  card: signal<{ big: string; who: string; id: number } | null>(null),
  muted: persisted<boolean>('fs-muted', false),
  // stored inverted ('fs-horn' = 1 means horn on) for compatibility with earlier saves
  hornOn: persisted<boolean>('fs-horn', true),
  /** each scene's background music (music.ts) */
  musicOn: persisted<boolean>('fs-music', true),
  distance: persisted<Distance>('fs-distance', 'mid'),
  /** buzz on pure shots and the iron, where the device can (punch.ts) */
  buzzOn: persisted<boolean>('fs-buzz', true),
  tutorOn: persisted<boolean>('fs-tutor', false),
  nhlOn: persisted<boolean>('fs-nhl', false),
  dinoOn: persisted<boolean>('fs-dino', true),
  /** loose clutter props (buildClutter, buildDrivewayClutter): whatever those build */
  propsOn: persisted<boolean>('fs-props', true),
  /** the driveway's plastic shooting mat under the shooting spot */
  matOn: persisted<boolean>('fs-mat', true),
  /** driveway and rink: a low net barrier across the front of the goal, to saucer over */
  barrierOn: persisted<boolean>('fs-barrier', false),
  /** what you toss in the locker room */
  toss: persisted<TossId>('fs-toss', 'tape'),
  /** the locker room's game: tossing into the bins, or mini sticks into a mini net in the corner */
  lockerMode: persisted<LockerMode>('fs-locker-mode', 'toss'),
  /** what the mini stick shoots (basement, locker room mini sticks): the foam ball or a tape ball */
  stickBall: persisted<StickBall>('fs-stick-ball', 'ball'),
  /** bullseye foam targets in the net's corners */
  targetsOn: persisted<boolean>('fs-targets', true),
  targetSize: persisted<TargetSize>('fs-target-size', 'M'),
  hand: persisted<Hand>('fs-hand', 'R'),
  /** shot guides: the LOW/HIGH follow-through arcs around the puck and their slider */
  guidesOn: persisted<boolean>('fs-guides', false),
  /** camera follows the shot (the subtle pan and the slapper chase cam); off = it never moves */
  followOn: persisted<boolean>('fs-follow', true),
  /** the how-to-shoot overlay (HelpOverlay): guides and a demo gauge show under it */
  help: signal(false),
  run: signal<RunView | null>(null),
  records: persistedJson<Record<string, SceneRecord>>('fs-records', {}),
  daily: persistedJson<DailyResult | null>('fs-daily', null),
  progress: persistedJson<Progress>('fs-progress', {
    ...NO_PROGRESS,
    all: AD_MODE || loadStats().shots > 0,
  }),
  /** just opened: announced until the player answers it */
  unlocked: signal<Unlock | null>(null),
  /** the basement lesson has been finished or skipped */
  lessonDone: persisted<boolean>('fs-lesson', false),
};

export type TargetSize = 'S' | 'M' | 'L';

type Stats = { goals: number; shots: number; streak: number };
/** Goals, shots and streak carried across visits. */
export function loadStats(): Stats {
  try {
    const v = JSON.parse(localStorage.getItem('fs-stats') ?? '');
    if (v && typeof v.goals === 'number')
      return { goals: v.goals | 0, shots: v.shots | 0, streak: v.streak | 0 };
  } catch {
    /* none saved, or storage blocked */
  }
  return { goals: 0, shots: 0, streak: 0 };
}
export function saveStats(s: Stats) {
  try {
    localStorage.setItem('fs-stats', JSON.stringify(s));
  } catch {
    /* storage blocked */
  }
}
