import { useEffect, useRef, useState } from 'preact/hooks';
import { LEVELS } from '../game/levels';
import { rebuildLevel, rebuildStick, setLevel } from '../game/engine';
import { S, type Hand } from '../store';

function Header() {
  const lvl = LEVELS[S.level.value];
  const { goals, shots, streak } = S.stats.value;
  const { deg, r } = S.spot.value;
  const angle = deg ? `${Math.abs(deg)}° ${deg > 0 ? 'R' : 'L'}` : '0°';
  const stats: [string | number, string][] = [
    [goals, 'Goals'],
    [shots, 'Shots'],
    [streak, 'Streak'],
  ];
  return (
    <header>
      <div class="brand">
        {lvl.name}
        <small>{lvl.sub}</small>
      </div>
      <div class="score">
        <div class="stats">
          {stats.map(([v, label]) => (
            <div key={label}>
              <b>{v}</b>
              <span>{label}</span>
            </div>
          ))}
        </div>
        <div class="spot">
          {angle} · {r.toFixed(1)} m
        </div>
      </div>
    </header>
  );
}

function LevelNav() {
  const level = S.level.value;
  const id = LEVELS[level].id,
    driveway = id === 'driveway',
    tutorHere = id !== 'basement'; // the rink always uses the NHL net, so only the tutor toggle
  const toggle = (s: typeof S.tutorOn) => {
    s.value = !s.value;
    rebuildLevel();
  };
  return (
    <nav>
      {LEVELS.map((l, i) => (
        <button key={l.id} aria-pressed={i === level} onClick={() => setLevel(i)}>
          {l.name.replace('THE ', '')}
        </button>
      ))}
      {tutorHere && (
        <button aria-pressed={S.tutorOn.value} onClick={() => toggle(S.tutorOn)}>
          {S.tutorOn.value ? 'Tutor on' : 'Tutor off'}
        </button>
      )}
      {driveway && (
        <button aria-pressed={S.nhlOn.value} onClick={() => toggle(S.nhlOn)}>
          {S.nhlOn.value ? 'NHL net on' : 'NHL net off'}
        </button>
      )}
    </nav>
  );
}

function Card() {
  const card = S.card.value;
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!card) return;
    setOn(true);
    const t = setTimeout(() => setOn(false), 1600);
    return () => clearTimeout(t);
  }, [card?.id]);
  return (
    <div id="card" class={on ? 'on' : ''}>
      <div class="who">{card?.who}</div>
      <div
        class="big"
        style={card && card.big.length > 12 ? { fontSize: 'clamp(40px,8vw,104px)' } : undefined}
      >
        {card?.big}
      </div>
    </div>
  );
}

function Settings({ onClose }: { onClose: () => void }) {
  const done = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    done.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', esc);
    return () => removeEventListener('keydown', esc);
  }, []);
  const setHand = (h: Hand) => {
    S.hand.value = h;
    rebuildStick();
  };
  return (
    <div
      id="settings"
      role="dialog"
      aria-modal="true"
      aria-labelledby="setTitle"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div class="sheet">
        <h2 id="setTitle">Settings</h2>
        <p class="lbl">Shoots</p>
        <div class="seg">
          {(['L', 'R'] as const).map((h) => (
            <button key={h} aria-pressed={S.hand.value === h} onClick={() => setHand(h)}>
              {h === 'L' ? 'Lefty' : 'Righty'}
            </button>
          ))}
        </div>
        <p class="lbl">Credits</p>
        <p class="cred">
          Stick model:{' '}
          <a href="https://sketchfab.com/3d-models/hockey-stick-9256b0ad52504ea38f013a76618428ad">
            “Hockey Stick”
          </a>{' '}
          by <a href="https://sketchfab.com/grimren13">grimren13</a>, licensed{' '}
          <a href="http://creativecommons.org/licenses/by-nc/4.0/">CC BY-NC 4.0</a>. Re-skinned and
          resized.
        </p>
        <p class="cred">Glass break and cat sounds: Pixabay (free to use).</p>
        <p class="cred">Built with three.js and cannon-es (MIT).</p>
        <button id="setClose" ref={done} onClick={onClose}>
          Done
        </button>
      </div>
    </div>
  );
}

function SoundButtons() {
  const muted = S.muted.value;
  return (
    <div id="snd">
      <button
        aria-pressed={!muted && S.hornOn.value}
        disabled={muted}
        onClick={() => (S.hornOn.value = !S.hornOn.value)}
      >
        Horn
      </button>
      <button aria-pressed={!muted} onClick={() => (S.muted.value = !muted)}>
        Sound
      </button>
    </div>
  );
}

export function App() {
  const [settings, setSettings] = useState(false);
  const setBtn = useRef<HTMLButtonElement>(null);
  const close = () => {
    setSettings(false);
    setBtn.current?.focus();
  };
  return (
    <>
      <Header />
      <Card />
      <LevelNav />
      <button id="setBtn" ref={setBtn} aria-haspopup="dialog" onClick={() => setSettings(true)}>
        Settings
      </button>
      {settings && <Settings onClose={close} />}
      <SoundButtons />
    </>
  );
}
