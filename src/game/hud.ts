// Hint, result card, stats and shot resolution.
import { CARDS, pick, softPost } from './cards';
import { S, saveStats } from '../store';
import { horn, missReaction, whistleAt } from './audio';
import { L, proj, state } from './level';
import { moveSpot, resetProj } from './spot';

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
export function nudgeHint() {
  const h = hintEl();
  h.style.display = '';
  h.style.opacity = '1';
  hideHint(1000);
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
  if (state.scored) {
    {
      const w = performance.now() - whistleAt;
      w < 800 ? setTimeout(horn, 800 - w) : horn();
    }
    flash();
    state.goals++;
    state.streak++;
    const bar = state.hitPost && state.scoreY > L.goalH * 0.75;
    const ty = state.shotType,
      hole =
        S.tutorOn.value && L.id !== 'basement'
          ? state.scoreY > L.goalH * 0.6
            ? pick(CARDS.top)
            : Math.abs(state.scoreX) < 0.2
              ? pick(CARDS.five)
              : pick(CARDS.picked)
          : state.scoreY > L.goalH * 0.7 && Math.random() < 0.6
            ? pick(CARDS.top)
            : null;
    showCard(
      bar
        ? pick(CARDS.bar)
        : state.hitPost
          ? pick(CARDS.post)
          : state.dinoDown
            ? pick(CARDS.dinoGoal)
            : hole
              ? hole
              : ty === 'slap'
                ? pick(CARDS.slap)
                : ty === 'curve'
                  ? pick(proj.kind === 'ball' ? CARDS.banana : CARDS.snipe)
                  : state.streak >= 3
                    ? pick(CARDS.fire)
                    : pick(CARDS.goal),
      `${L.who} · ${state.streak} straight`,
    );
  } else {
    state.streak = 0;
    if (L.id === 'driveway' && !state.hitTutor && !state.netInside) setTimeout(missReaction, 350);
    showCard(
      state.hitPost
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
                  : pick(MISS),
      state.hitPost
        ? 'Off the iron'
        : state.noTarget
          ? 'Bust a target to score'
          : state.hitTv
            ? 'Right off the TV'
            : state.dinoDown
              ? 'T-Rex knocked out'
              : state.hitTutor
                ? 'The tutor says no'
                : L.who,
    );
  }
  updateStats();
  setTimeout(
    () => {
      if (state.shots % 5 === 0) moveSpot();
      resetProj();
    },
    state.scored ? 2200 : 1300,
  );
}
