import { signal, effect, type Signal } from '@preact/signals';

/** ?ad (captures, the wpghockey.ca banner): settings start at their defaults, then the URL's
 *  options, and nothing is saved, so the player's own settings neither leak in nor get overwritten. */
const AD_MODE = new URLSearchParams(location.search).has('ad');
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
    try {
      localStorage.setItem(
        key,
        typeof s.value === 'boolean' ? (s.value ? '1' : '0') : String(s.value),
      );
    } catch {
      /* storage blocked */
    }
  });
  return s;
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
export type SceneId = 'basement' | 'driveway' | 'rink' | 'locker';
export type MenuTab = 'welcome' | 'settings' | 'scene';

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
