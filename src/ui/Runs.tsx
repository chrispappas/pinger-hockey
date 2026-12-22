// Runs on screen: the bar while one is on, its result, and the menu's Play tab with the records.
import { useState } from 'preact/hooks';
import { LEVELS } from '../game/levels';
import {
  DAILY_SHOTS,
  dailyFor,
  dailyPlan,
  dayNumber,
  endRun,
  runShare,
  startRun,
  today,
} from '../game/run';
import { TIRES } from '../game/tires';
import { S, type RunMode, type RunView } from '../store';
import { currentScene, goScene, isLocked } from '../router';
import { shareText } from './share';

const sceneName = (id: string) => LEVELS.find((l) => l.id === id)!.name.replace('THE ', '');
const x = (m: number) => `×${m.toFixed(2).replace(/\.?0+$/, '')}`;

/** Takes the header's place while a run is on. */
export function RunBar() {
  const r = S.run.value!;
  const secs = Math.ceil(r.left / 1000);
  return (
    <div id="run-bar" class={r.mode}>
      {r.mode === 'lesson' ? (
        <div class="lesson" aria-live="polite">
          <small>
            Lesson {Math.min(r.step + 1, r.steps)} of {r.steps}
          </small>
          <b>{r.title}</b>
          <p>{r.text}</p>
          <p class={'tip' + (r.tip.startsWith('✓') ? ' good' : '')}>{r.tip}</p>
        </div>
      ) : r.mode === 'tires' ? (
        <>
          <div class="run-stats">
            <div>
              <b>{r.step}</b>
              <span>Tires</span>
            </div>
            <div>
              <b class={r.tries <= 1 ? 'late' : ''}>{r.tries}</b>
              <span>Tries left</span>
            </div>
            <div>
              <b>{r.best || '–'}</b>
              <span>Best</span>
            </div>
          </div>
          <p class="run-note">
            One shot through every tire. Wait for them to line up in the middle.
          </p>
        </>
      ) : (
        <>
          <div class="run-stats">
            <div>
              {r.mode === 'sprint' ? (
                <b class={secs <= 10 ? 'late' : ''}>{secs}</b>
              ) : (
                <b>
                  {Math.min(r.shots + 1, DAILY_SHOTS)}/{DAILY_SHOTS}
                </b>
              )}
              <span>{r.mode === 'sprint' ? 'Seconds' : 'Shot'}</span>
            </div>
            <div>
              <b>{r.score}</b>
              <span>Score</span>
            </div>
            <div>
              <b>{x(r.mult)}</b>
              <span>Streak</span>
            </div>
          </div>
          <p class="run-note">
            {r.shots === 0
              ? r.mode === 'sprint'
                ? 'Bust targets. The clock starts with your first shot.'
                : r.counts
                  ? `Daily #${r.day}: ten shots, one try that counts`
                  : `Daily #${r.day}: practice, your score today is ${r.best}`
              : r.mode === 'daily'
                ? r.marks.join('')
                : r.best
                  ? `Best ${r.best}`
                  : ''}
          </p>
        </>
      )}
      <button onClick={() => endRun()}>{r.mode === 'lesson' ? 'Skip' : 'Quit'}</button>
    </div>
  );
}

export function RunResult() {
  const r = S.run.value!;
  if (r.mode === 'lesson')
    return (
      <Panel title="You’ve got the shots">
        <p>
          Play as long as you like, or see how many targets you can bust in 60 seconds. The ? button
          has all of this again.
        </p>
        <button class="play" onClick={() => startRun('sprint')}>
          Try the 60-second run
        </button>
        <button class="quiet" onClick={() => endRun()}>
          Just play
        </button>
      </Panel>
    );
  if (r.mode === 'tires')
    return (
      <Panel title={r.score >= TIRES.most ? 'Cleared them all!' : 'Out of tries'}>
        <div class="big-score">{r.score}</div>
        <p>
          {r.score ? 'tires with one shot' : 'No tires cleared this time'}
          {r.newBest ? ' · New best!' : r.best ? ` · Best: ${r.best}` : ''}
        </p>
        {r.score > 0 && <ShareRun run={r} />}
        <button class="quiet" onClick={() => startRun('tires')}>
          Go again
        </button>
        <button class="quiet" onClick={() => endRun()}>
          Done
        </button>
      </Panel>
    );
  const practice = r.mode === 'daily' && !r.counts;
  return (
    <Panel
      title={r.mode === 'sprint' ? 'Time!' : practice ? 'Practice done' : `Daily #${r.day} done`}
    >
      <div class="big-score">{r.score}</div>
      <p>
        {r.hits} of {r.shots} on target
        {r.mode === 'sprint' &&
          (r.newBest
            ? ' · New best!'
            : ` · Best in the ${sceneName(r.scene).toLowerCase()}: ${r.best}`)}
        {practice && ` · Today’s score stays ${r.best}`}
        {r.mode === 'daily' &&
          r.counts &&
          (S.daily.value?.row ?? 0) > 1 &&
          ` · ${S.daily.value!.row} days in a row`}
      </p>
      {r.mode === 'daily' && <div class="marks">{r.marks.join('')}</div>}
      {!practice && <ShareRun run={r} />}
      <button class="quiet" onClick={() => startRun(r.mode)}>
        {r.mode === 'sprint' ? 'Go again' : 'Practise it again'}
      </button>
      <button class="quiet" onClick={() => endRun()}>
        Done
      </button>
    </Panel>
  );
}
function Panel({ title, children }: { title: string; children: preact.ComponentChildren }) {
  return (
    <div id="run-result" role="dialog" aria-label={title}>
      <div class="panel">
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}
function ShareRun({ run }: { run: Parameters<typeof runShare>[0] & Partial<RunView> }) {
  const [copied, setCopied] = useState(false);
  const { text, url } = runShare(run);
  return (
    <button
      class="play"
      onClick={() =>
        void shareText(text, url).then((c) => {
          if (!c) return;
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        })
      }
    >
      {copied ? 'Copied' : 'Share your score'}
    </button>
  );
}

const RECORD_ROWS: [string, string][] = [
  ['basement', 'Basement'],
  ['driveway', 'Driveway'],
  ['rink', 'Rink'],
  ['mini', 'Locker mini sticks'],
  ['toss', 'Locker toss'],
];
/** The menu's Play tab. */
export function PlayTab() {
  const day = today(),
    done = dailyFor(day),
    n = dayNumber(day),
    { scene } = dailyPlan(day);
  // a run plays over a scene: from the bare / page, go to the last one first
  const go = (mode: RunMode) => {
    if (location.pathname === '/') goScene(S.lastScene.value);
    startRun(mode);
  };
  const recs = S.records.value;
  return (
    <>
      <p class="lbl">Daily challenge #{n}</p>
      <p class="cred">
        {done
          ? `Today: ${done.score}${done.row > 1 ? ` · ${done.row} days in a row` : ''}. A new one at midnight.`
          : `Ten shots in the ${sceneName(scene).toLowerCase()}, from the same spots for everyone. Your first try counts.`}
      </p>
      {done && <div class="marks">{done.marks.join('')}</div>}
      {done && (
        <ShareRun
          run={{ mode: 'daily', scene, day: n, score: done.score, marks: done.marks, hits: 0 }}
        />
      )}
      <button class={done ? 'quiet' : 'play'} onClick={() => go('daily')}>
        {done ? 'Practise it' : 'Play today’s'}
      </button>
      <p class="lbl">60-second run</p>
      <p class="cred">Bust as many targets as you can. Speed, pure shots and streaks score more.</p>
      <button class="play" onClick={() => go('sprint')}>
        Start in the {sceneName(currentScene()).toLowerCase()}
      </button>
      <p class="lbl">Swinging tires</p>
      <p class="cred">
        One shot through every tire. Start with two, work up to five.
        {recs.driveway?.tires ? ` Your best: ${recs.driveway.tires}.` : ''}
      </p>
      <button class="play" disabled={isLocked('driveway')} onClick={() => go('tires')}>
        {isLocked('driveway') ? '🔒 Unlock the driveway first' : 'Play tires'}
      </button>
      <p class="lbl">Your bests</p>
      <table class="records">
        <thead>
          <tr>
            <th />
            <th>Streak</th>
            <th>Hardest</th>
            <th>Longest</th>
            <th>60 s</th>
          </tr>
        </thead>
        <tbody>
          {RECORD_ROWS.map(([k, label]) => {
            const v = recs[k] ?? {};
            return (
              <tr key={k}>
                <th>{label}</th>
                <td>{v.streak ?? '–'}</td>
                <td>{v.hardest ? `${v.hardest} mph` : '–'}</td>
                <td>{v.longest ? `${v.longest.toFixed(1)} m` : '–'}</td>
                <td>{v.sprint ?? '–'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p class="lbl">New here?</p>
      <button class="quiet" onClick={() => go('lesson')}>
        {S.lessonDone.value ? 'Replay the lesson' : 'Learn to shoot'}
      </button>
    </>
  );
}
