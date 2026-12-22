import { SHOTS_PER_SPOT } from './levels';
// Hint, result card, stats and shot resolution.
import { CARDS, pick, softPost } from './cards';
import { S, saveStats } from '../store';
import { horn, missReaction, playClip, whistleAt } from './audio';
import { L, proj, state } from './level';
import { missCue } from './mark';
import { cutCamera } from './loop';
import { moveSpot, resetProj } from './spot';
import { CRISP } from './sweet';
import { dinoBeaten } from './eggs';
import { G } from './shared';
import { tireCount } from './tires';
import { countShot, glowDue, refreshMark, tutorUp } from './progress';
import { recordGoal } from './records';
import { RUN_NEXT, runCalled, runNext } from './run';

// ---------- Shot tag ----------
// After a shot, a small label under the puck: what kind of shot and how full the gauge was.
export const ROCKETS = ['LASER BEAM', 'ABSOLUTE ROCKET', 'OMG'];
export function shotName(g: {
  wrist: boolean;
  snap: boolean;
  slap: boolean;
  charge: number;
  saucer?: boolean;
  lob?: boolean;
  pure: boolean;
}) {
  if (L.throw) return g.charge < 0.35 ? 'SOFT TOSS' : g.charge < 0.85 ? 'TOSS' : 'FASTBALL';
  if (g.saucer) return 'SAUCER';
  if (g.lob) return 'LOB';
  if (!g.slap) return g.snap ? 'SNAP SHOT' : 'WRIST SHOT';
  if (g.pure) return ROCKETS[Math.floor(Math.random() * ROCKETS.length)];
  return g.charge <= 0.8 ? 'SLAP SHOT' : 'CLAPPER';
}
let tagEl: HTMLDivElement | null = null,
  tagT: ReturnType<typeof setTimeout> | undefined;
export function showShotTag(
  g: {
    wrist: boolean;
    snap: boolean;
    slap: boolean;
    charge: number;
    saucer?: boolean;
    lob?: boolean;
    pure: boolean;
    crisp: number;
  },
  x: number,
  y: number,
) {
  if (!tagEl) {
    tagEl = document.createElement('div');
    tagEl.id = 'shot-tag';
    document.body.appendChild(tagEl);
  }
  const crisp = !L.throw && !g.saucer && !g.lob && g.crisp >= CRISP.label;
  tagEl.innerHTML = `<b>${g.pure ? 'PURE ' : ''}${shotName(g)}</b> <span>${Math.round(g.charge * 100)}%${crisp ? ' · CRISP' : ''}</span>`;
  tagEl.className = g.pure ? 'pure' : '';
  tagEl.style.left = `${x}px`;
  tagEl.style.top = `${Math.min(y, innerHeight - 70)}px`;
  tagEl.classList.remove('on');
  tagEl.getBoundingClientRect(); // reflow, to restart the pop-in
  tagEl.classList.add('on');
  clearTimeout(tagT);
  tagT = setTimeout(() => tagEl?.classList.remove('on'), 1800);
}

export let hintT: ReturnType<typeof setTimeout> | undefined;
const hintEl = () => document.getElementById('hint')!;
export function hideHint(ms: number) {
  clearTimeout(hintT);
  hintT = setTimeout(() => {
    const h = hintEl();
    h.style.opacity = '0';
    setTimeout(() => (h.style.display = 'none'), 400);
  }, ms);
}
// the hint stays up until the HINT_SHOTS-th shot of a visit, then fades for good
export const HINT_SHOTS = 3;
export let hintShots = 0;
export function hintShot() {
  if (++hintShots >= HINT_SHOTS) hideHint(0);
}
export function nudgeHint() {
  const h = hintEl();
  h.style.display = '';
  h.style.opacity = '1';
  if (hintShots >= HINT_SHOTS) hideHint(1000);
  h.animate(
    [{ transform: 'translateX(-8px)' }, { transform: 'translateX(8px)' }, { transform: 'none' }],
    { duration: 250 },
  );
}

// ---------- Result card ----------
export function showCard(big: string, who: string) {
  S.card.value = { big, who, id: (S.card.value?.id ?? 0) + 1 };
}
export function flash() {
  document
    .getElementById('bg')!
    .animate([{ filter: 'brightness(1.6)' }, { filter: 'brightness(1)' }], { duration: 250 });
}
export function updateStats() {
  S.stats.value = { goals: state.goals, shots: state.shots, streak: state.streak };
  saveStats(S.stats.value);
}
export const MISS = CARDS.miss;
export function resolve() {
  if (state.phase !== 'flying') return;
  state.phase = 'done';
  state.doneAt = performance.now();
  countShot();
  if (state.scored) {
    if (state.scoredIn === 'bath')
      playClip('fog', 0.9); // into the bathroom: the gross foghorn
    else {
      const w = performance.now() - whistleAt;
      w < 800 ? setTimeout(horn, 800 - w) : horn();
    }
    flash();
    state.goals++;
    state.streak++;
    const news = recordGoal();
    dinoBeaten();
    const bar = state.hitPost && state.scoreY > L.goalH * 0.75;
    const ty = state.shotType,
      hole =
        tutorUp() && L.id !== 'basement'
          ? state.scoreY > L.goalH * 0.6
            ? pick(CARDS.top)
            : Math.abs(state.scoreX) < 0.2
              ? pick(CARDS.five)
              : pick(CARDS.picked)
          : state.scoreY > L.goalH * 0.7 && Math.random() < 0.6
            ? pick(CARDS.top)
            : null;
    const locker = state.scoredIn ? pick(CARDS[state.scoredIn]) : null;
    showCard(
      tireCount()
        ? pick(CARDS.tires)
        : locker
          ? locker
          : bar
            ? pick(CARDS.bar)
            : state.hitPost
              ? pick(CARDS.post)
              : state.dinoDown
                ? pick(CARDS.dinoGoal)
                : ty === 'lob'
                  ? pick(CARDS.lob)
                  : hole
                    ? hole
                    : ty === 'slap'
                      ? pick(CARDS.slap)
                      : ty === 'curve'
                        ? pick(proj.kind === 'ball' ? CARDS.banana : CARDS.snipe)
                        : state.streak >= 3
                          ? pick(CARDS.fire)
                          : pick(CARDS.goal),
      state.egg ??
        (tireCount() ? `Through all ${tireCount()}` : null) ??
        news ??
        `${state.pure ? 'Pure' : L.who} · ${state.streak} straight`,
    );
  } else {
    const cue = missCue();
    if (!state.hitMark) state.streak = 0; // the glowing post was the point: no harm done
    if (L.id === 'driveway' && !state.hitTutor && !state.netInside) setTimeout(missReaction, 350);
    showCard(
      tireCount()
        ? pick(CARDS.tireMiss)
        : state.hitMark
          ? pick(CARDS.mark)
          : state.hitBottle
            ? pick(CARDS.bottle)
            : state.hitPost
              ? state.ironY > L.goalH * 0.85
                ? pick(CARDS.barOut)
                : state.postSoft
                  ? softPost()
                  : pick(CARDS.ping)
              : state.noTarget
                ? pick(CARDS.noTarget)
                : state.hitTv
                  ? pick(CARDS.tv)
                  : state.dinoDown
                    ? pick(CARDS.dinoDown)
                    : state.hitDino
                      ? pick(CARDS.dinoHit)
                      : state.hitTutor
                        ? pick(CARDS.tutor)
                        : state.duffed
                          ? pick(CARDS.duff)
                          : pick(
                              cue?.way === 'high'
                                ? CARDS.high
                                : cue?.way === 'side'
                                  ? CARDS.wide
                                  : cue?.way === 'short' || cue?.way === 'soft'
                                    ? CARDS.short
                                    : MISS,
                            ),
      state.egg
        ? state.egg
        : tireCount()
          ? `Through ${state.through} of ${tireCount()}`
          : state.hitMark
            ? 'You hit the glowing post'
            : state.hitPost
              ? cue
                ? `Off the iron · ${cue.text}`
                : 'Off the iron'
              : state.noTarget
                ? (cue?.text ?? 'Bust a target to score')
                : state.hitTv
                  ? 'Right off the TV'
                  : state.dinoDown
                    ? 'T-Rex knocked out'
                    : G.dino?.mad && state.hitDino
                      ? 'The dino says no'
                      : state.hitTutor
                        ? 'The tutor says no'
                        : (cue?.text ?? L.who),
    );
  }
  updateStats();
  runCalled();
  const quick = S.run.value && S.run.value.mode !== 'lesson';
  clearTimeout(nextT);
  nextT = setTimeout(
    nextShot,
    state.scored ? (quick ? RUN_NEXT.goal : 2200) : quick ? RUN_NEXT.miss : 1300,
  );
}
let nextT: ReturnType<typeof setTimeout> | undefined;
function nextShot() {
  clearTimeout(nextT);
  if (state.phase !== 'done') return; // already set up again (R, or a new scene)
  if (runNext()) return;
  if (glowDue()) refreshMark(); // before the shot's state is cleared
  // a new spot every few shots (the level's shotsPerSpot)
  const every = L.shotsPerSpot ?? SHOTS_PER_SPOT;
  if (every > 0 && state.shots % every === 0) moveSpot();
  resetProj();
}
/** ms after the call before a touch can skip ahead: a finger still bouncing off the last flick can't. */
export const SKIP_AFTER = 120;
/** A touch while the last shot plays out: set the next one up now, so the same touch can start it. Only
 *  once the shot is decided: called already, or past the net or stopped by a target, with no iron in it
 *  that could still send it in. */
export function skipToNext() {
  if (S.run.value?.over) return;
  if (
    state.phase === 'flying' &&
    !state.hitPost &&
    !L.throw &&
    (state.planeAt || state.noTarget || state.softTarget)
  )
    resolve();
  else if (state.phase !== 'done' || performance.now() - state.doneAt < SKIP_AFTER) return;
  nextShot();
  cutCamera();
}
