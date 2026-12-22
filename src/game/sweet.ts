// What sets the shots apart: each kind's gold band on the gauge, how fast it loads, its top speed and how
// forgiving its aim is. Plus the sway that comes with going past the band, and how crisp the flick was.
import { L } from './level';

export type ShotKind = 'wrist' | 'snap' | 'slap';
/** `lo`..`hi`: the gold band on the gauge. Let a wrister go (or turn a slapper's wind-up round) inside it
 *  and the shot is PURE: it leaves at full-power speed and flies exactly where it was aimed.
 *  `top`: speed, against the same gauge on a wrister (a slapper's own speeds are in shot.ts). `help`:
 *  against the usual aim help (ASSIST, shot.ts). `rate`: how fast a hold fills the gauge. */
export const KINDS: Record<
  ShotKind,
  { lo: number; hi: number; top: number; help: number; rate: number }
> = {
  // the accurate one
  wrist: { lo: 0.78, hi: 0.92, top: 1, help: 1.25, rate: 1 },
  // loads in half the time, but never as hard
  snap: { lo: 0.74, hi: 0.94, top: 0.72, help: 1, rate: 2 },
  // the hardest, and the least forgiving
  slap: { lo: 0.81, hi: 0.91, top: 1, help: 0.7, rate: 1 },
};
/** Past the band the aim sways side to side, shown by the needle over the puck (drawNeedle, input.ts):
 *  `full` of the way by the time the gauge fills, the rest over `ms` more of holding it there. `reach`
 *  is the widest swing (fraction of the net's width), `period` one swing there and back, ms. */
export const SWAY = { full: 0.35, ms: 1200, reach: 0.4, period: 900 };
/** A crisp flick is fast (screen heights a second: none at `slow`, all of it at `fast`) and straight (all
 *  of it up to a bow of `straight`, none at `bent`). At its best it makes the aim help `help` × wider and
 *  takes `sway` of a swaying aim out; from `label` up the shot's tag says so. */
export const CRISP = {
  slow: 1.2,
  fast: 2.4,
  straight: 0.05,
  bent: 0.15,
  help: 1.5,
  sway: 0.4,
  label: 0.8,
};

export const inSweet = (level: number, kind: ShotKind) =>
  !L.throw && level >= KINDS[kind].lo && level <= KINDS[kind].hi;
/** Which way the aim is swaying now, -1 (left) .. 1 (right): 0 up to the end of the band. `fullMs` is
 *  how long the gauge has been full. The shot takes the needle's place when it's let go: no dice. */
export function swayAt(level: number, fullMs: number, kind: ShotKind) {
  const { hi } = KINDS[kind];
  if (L.throw || level <= hi) return 0;
  const over =
    (SWAY.full * (level - hi)) / (1 - hi) +
    (1 - SWAY.full) * Math.min(1, Math.max(0, fullMs) / SWAY.ms);
  return over * Math.sin((performance.now() / SWAY.period) * Math.PI * 2);
}
/** How well the gauge was timed, 0..1: rising to the band, best in it, falling off past it. */
export function timing(level: number, kind: ShotKind) {
  const { lo, hi } = KINDS[kind];
  if (level < lo) return (0.7 * level) / lo;
  return level <= hi ? 1 : 0.7 - (0.4 * (level - hi)) / (1 - hi);
}
const ramp = (v: number, a: number, b: number) => Math.max(0, Math.min(1, (v - a) / (b - a)));
/** `speed` in screen heights a second, `bow` as bowOf (input.ts). */
export const crispness = (speed: number, bow: number) =>
  ramp(speed, CRISP.slow, CRISP.fast) * (1 - ramp(Math.abs(bow), CRISP.straight, CRISP.bent));
