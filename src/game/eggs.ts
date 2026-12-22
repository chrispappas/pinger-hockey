// Easter eggs: things that react to being hit too often. Nothing on screen explains them.
//  - the basement dino: pelted enough, it comes back big, red and in the net as a goalie
//  - the driveway's garage: banged enough, the lights come on (and off again)
//  - the speed clock: whacked enough, it reads nonsense until the next shot
import { neighbourhood, noise, osc } from './audio';
import { AD } from './engine';
import { state } from './level';
import { drawClock } from './rink';
import { G } from './shared';

/** hits to anger the dino, goals past it to calm it down; its size against the toy's; how far it slides
 *  either side of the middle (m), how long there and back takes (s), and how far out it stands. */
export const MAD_DINO = { hits: 5, beat: 3, scale: 1.9, reach: 0.34, period: 2.6, z: 0.28 };
export const EGG_HITS = { garage: 3, clock: 3 };

// kept while the page is open, so leaving the basement doesn't get you out of it
const dino = { hits: 0, beaten: 0, mad: false };
const count = { garage: 0, clock: 0 };

export const dinoMad = () => dino.mad && !AD;
export function growl() {
  osc(
    'sawtooth',
    130,
    [
      [0.25, 190],
      [1, 55],
    ],
    1.2,
    0.5,
    [[420, 1.2]],
  );
  noise(0.9, 240, 0.5);
}
/** The toy took a ball: once a shot. */
export function dinoStruck() {
  if (dino.mad || ++dino.hits < MAD_DINO.hits) return;
  dino.mad = true;
  dino.beaten = 0;
  state.egg = 'Uh oh. You made it mad';
  growl();
}
/** A goal went in with the dino minding the net. */
export function dinoBeaten() {
  if (!dinoMad() || !G.dino?.mad) return;
  const left = MAD_DINO.beat - ++dino.beaten;
  if (left > 0) state.egg = `Past the dino! ${left} more to tame it`;
  else {
    dino.mad = false;
    dino.hits = 0;
    state.egg = 'Dino tamed. It’s sorry';
  }
}
/** The door took a good one: once a shot. */
export function garageBanged() {
  if (++count.garage % EGG_HITS.garage || !G.garage) return;
  const on = (G.garage.lights.visible = !G.garage.lights.visible);
  state.egg = on ? 'You woke somebody up' : 'They went back to bed';
  if (on) setTimeout(() => neighbourhood.scream(), 500);
}
/** The speed clock took one: once a shot. */
export function clockWhacked() {
  if (!G.speedClock || ++count.clock % EGG_HITS.clock) return;
  G.speedClock.broken = true;
  state.egg = 'You broke the speed clock';
  drawClock();
}
