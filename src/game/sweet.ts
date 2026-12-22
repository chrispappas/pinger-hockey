// The gauge's sweet spot, and the sway that comes with going past it.
import { L } from './level';

/** The gold band on the gauge: let a wrister go (or turn a slapper's wind-up round) inside it and the
 *  shot is PURE: it leaves at full-power speed and flies exactly where it was aimed. */
export const SWEET = { lo: 0.78, hi: 0.92 };
/** Past the band the aim sways side to side, shown by the needle over the puck (drawNeedle, input.ts):
 *  `full` of the way by the time the gauge fills, the rest over `ms` more of holding it there. `reach`
 *  is the widest swing (fraction of the net's width), `period` one swing there and back, ms. */
export const SWAY = { full: 0.35, ms: 1200, reach: 0.4, period: 900 };

export const inSweet = (level: number) => !L.throw && level >= SWEET.lo && level <= SWEET.hi;
/** Which way the aim is swaying now, -1 (left) .. 1 (right): 0 up to the end of the band. `fullMs` is
 *  how long the gauge has been full. The shot takes the needle's place when it's let go: no dice. */
export function swayAt(level: number, fullMs: number) {
  if (L.throw || level <= SWEET.hi) return 0;
  const over =
    (SWAY.full * (level - SWEET.hi)) / (1 - SWEET.hi) +
    (1 - SWAY.full) * Math.min(1, Math.max(0, fullMs) / SWAY.ms);
  return over * Math.sin((performance.now() / SWAY.period) * Math.PI * 2);
}
