// The player's bests in each scene, kept across visits (S.records).
import { S, type SceneRecord } from '../store';
import { L, state } from './level';
import { spot } from './spot';

/** The locker room's two games keep their own. */
export const sceneKey = () => (L.id !== 'locker' ? L.id : L.throw ? 'toss' : 'mini');
/** Streaks shorter than this aren't worth announcing. */
export const STREAK_NEWS = 3;
/** After a goal: note any new bests, and return the one to shout about (only ones that beat an earlier
 *  best: a first goal isn't news). */
export function recordGoal(): string | null {
  const key = sceneKey(),
    was: SceneRecord = S.records.value[key] ?? {},
    mph = Math.round(state.shotSpeed * 2.23694),
    // tossing, neither speed nor distance is the point
    m = Math.round(spot.r * 10) / 10,
    now: SceneRecord = { ...was };
  let news: string | null = null;
  if (!L.throw) {
    if (m > (was.longest ?? 0)) {
      now.longest = m;
      if (was.longest) news = `Longest goal yet: ${m.toFixed(1)} m`;
    }
    if (mph > (was.hardest ?? 0)) {
      now.hardest = mph;
      if (was.hardest) news = `Hardest goal yet: ${mph} mph`;
    }
  }
  if (state.streak > (was.streak ?? 0)) {
    now.streak = state.streak;
    if (was.streak && state.streak >= STREAK_NEWS)
      news = `Best streak yet: ${state.streak} straight`;
  }
  S.records.value = { ...S.records.value, [key]: now };
  return news;
}
