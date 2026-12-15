import { signal, effect, type Signal } from '@preact/signals';

/** A boolean or string setting persisted in localStorage under `key`. */
function persisted<T extends string | boolean>(key: string, initial: T): Signal<T> {
  let v = initial;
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

// Shared state between the 3D engine and the Preact UI.
export const S = {
  level: signal(0),
  stats: signal({ goals: 0, shots: 0, streak: 0 }),
  spot: signal({ deg: 0, r: 0 }),
  card: signal<{ big: string; who: string; id: number } | null>(null),
  muted: persisted<boolean>('fs-muted', false),
  // stored inverted ('fs-horn' = 1 means horn on) for compatibility with earlier saves
  hornOn: persisted<boolean>('fs-horn', true),
  tutorOn: persisted<boolean>('fs-tutor', false),
  nhlOn: persisted<boolean>('fs-nhl', false),
  hand: persisted<Hand>('fs-hand', 'R'),
};
