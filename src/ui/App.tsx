import { canBuzz } from '../game/punch';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { LEVELS, LOCKER_MINI } from '../game/levels';
import { puckScreen } from '../game/input';
import { newSpot, rebuildStick, SCENE_SKIN, stickIcon } from '../game/engine';
import { install, installable } from '../install';
import { AD } from '../game/engine';
import { EARNED_IN, goalsLeft, isOpen } from '../game/progress';
import { startRun } from '../game/run';
import { PlayTab, RunBar, RunResult } from './Runs';
import { shareText } from './share';
import wpgLogo from '../assets/wpg-logo.svg?url';
import {
  LOCKER_MODES,
  S,
  STICK_BALLS,
  TOSSES,
  type Distance,
  type Hand,
  type MenuTab,
  type TossId,
  type Unlock,
} from '../store';
import {
  closeMenu,
  currentScene,
  goScene,
  hasDino,
  hasNetChoice,
  hasProps,
  hasBarrier,
  hasTargets,
  hasMat,
  hasTargetSize,
  hasTutor,
  hasBallChoice,
  distanceIn,
  distancesIn,
  hasDistance,
  isLocked,
  lockerMini,
  optionsChanged,
} from '../router';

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
        <small>
          {((lockerMini(lvl.id) ? LOCKER_MINI.sub : lvl.sub) ?? '').replace(
            'foam ball',
            hasBallChoice(lvl.id) && S.stickBall.value === 'tape' ? 'tape ball' : 'foam ball',
          )}
        </small>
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
        <Goals />
      </div>
    </header>
  );
}

/** What's left to unlock the next thing, under the score. */
function Goals() {
  const g = goalsLeft();
  if (!g) return null;
  return (
    <div class="goals">
      <b>{g.title}</b>
      {g.rows.map(([label, n, of]) => (
        <div key={label} class={n >= of ? 'done' : ''}>
          {label} <span>{n >= of ? '✓' : `${n}/${of}`}</span>
        </div>
      ))}
    </div>
  );
}
const UNLOCK_LABEL: Record<Unlock, string> = {
  driveway: 'Driveway',
  tutor: 'Shooter tutor',
  rink: 'Rink',
  locker: 'Locker room',
};
/** Something just opened: go to it, or carry on. */
function Unlocked() {
  const what = S.unlocked.value!;
  const close = () => (S.unlocked.value = null);
  return (
    <div id="unlocked" role="status">
      <b>{UNLOCK_LABEL[what]} unlocked</b>
      <button
        class="go"
        onClick={() => {
          close();
          if (what === 'tutor') S.tutorOn.value = true;
          goScene(what === 'tutor' ? 'driveway' : what);
        }}
      >
        {what === 'tutor' ? 'Try it' : 'Go there'}
      </button>
      <button onClick={close}>Later</button>
    </div>
  );
}

const DISTANCE_LABEL: Record<Distance, string> = {
  close: 'Close',
  mid: 'Normal',
  far: 'Far',
  long: 'Down the ice',
};
/** How far out to shoot from. */
function DistancePicker({ compact = false }: { compact?: boolean }) {
  const id = currentScene();
  if (!hasDistance(id)) return null;
  return (
    <>
      {!compact && <p class="lbl">Distance</p>}
      <div class="seg" role="group" aria-label="Distance">
        {distancesIn(id).map((d) => (
          <button
            key={d}
            aria-pressed={distanceIn(id) === d}
            onClick={() => {
              S.distance.value = d;
              optionsChanged();
            }}
          >
            {compact && d === 'long' ? 'Long' : DISTANCE_LABEL[d]}
          </button>
        ))}
      </div>
    </>
  );
}

const OnOff = ({ on }: { on: boolean }) => <small class="onoff">{on ? 'ON' : 'OFF'}</small>;

/** Scene picker flyout, bottom left: the button names the current scene. */
function ScenePicker() {
  const id = currentScene();
  const [open, setOpen] = useState(false);
  const title = (n: string) => n.replace(/^THE /, '');
  return (
    <nav class={'flyout left' + (open ? ' open' : '')} aria-label="Scene">
      {open && (
        <div class="flyout-panel">
          {LEVELS.map((l) => (
            <button
              key={l.id}
              aria-pressed={l.id === id}
              onClick={() => {
                setOpen(false);
                if (l.id !== id) goScene(l.id);
              }}
            >
              {title(l.name)}
              {isLocked(l.id) && ' 🔒'}
            </button>
          ))}
        </div>
      )}
      <button
        class="flyout-btn"
        aria-expanded={open}
        aria-label={open ? 'Close scene picker' : 'Change scene'}
        onClick={() => setOpen(!open)}
      >
        {open ? '✕' : title(LEVELS.find((l) => l.id === id)?.name ?? '')}
      </button>
    </nav>
  );
}

/** Scene options flyout, bottom right: net type, tutor, dino, clutter, mat, targets and shot
 *  guides behind one button, so they don't take up the screen. */
/** The locker room's toss choices, as the scene options name them. */
const TOSS_LABEL: Record<TossId, string> = { tape: 'Tape ball', puck: 'Puck', ball: 'Ball' };
function SceneFlyout() {
  const id = currentScene();
  const [open, setOpen] = useState(false);
  const set = (sig: typeof S.tutorOn, v: boolean) => {
    sig.value = v;
    optionsChanged();
  };
  const toggles: [string, typeof S.tutorOn, boolean][] = [
    ['Tutor', S.tutorOn, hasTutor(id)],
    ['Dino', S.dinoOn, hasDino(id)],
    ['Clutter', S.propsOn, hasProps(id)],
    ['Mat', S.matOn, hasMat(id)],
    ['Sauce Barrier', S.barrierOn, hasBarrier(id)],
    ['Targets', S.targetsOn, hasTargets(id)],
  ];
  return (
    <nav class={'flyout' + (open ? ' open' : '')} aria-label="Scene options">
      {open && (
        <div class="flyout-panel">
          <DistancePicker compact />
          {hasNetChoice(id) && (
            <div class="seg">
              <button aria-pressed={!S.nhlOn.value} onClick={() => set(S.nhlOn, false)}>
                Driveway net
              </button>
              <button aria-pressed={S.nhlOn.value} onClick={() => set(S.nhlOn, true)}>
                NHL net
              </button>
            </div>
          )}
          {id === 'locker' && (
            <div class="seg">
              {LOCKER_MODES.map((m) => (
                <button
                  key={m}
                  aria-pressed={S.lockerMode.value === m}
                  onClick={() => {
                    S.lockerMode.value = m;
                    optionsChanged();
                  }}
                >
                  {m === 'toss' ? 'Toss' : 'Mini sticks'}
                </button>
              ))}
            </div>
          )}
          {hasBallChoice(id) && (
            <div class="seg">
              {STICK_BALLS.map((b) => (
                <button
                  key={b}
                  aria-pressed={S.stickBall.value === b}
                  onClick={() => {
                    S.stickBall.value = b;
                    optionsChanged();
                  }}
                >
                  {b === 'ball' ? 'Foam ball' : 'Tape ball'}
                </button>
              ))}
            </div>
          )}
          {id === 'locker' && !lockerMini(id) && (
            <div class="seg">
              {TOSSES.map((t) => (
                <button
                  key={t}
                  aria-pressed={S.toss.value === t}
                  onClick={() => {
                    S.toss.value = t;
                    optionsChanged();
                  }}
                >
                  {TOSS_LABEL[t]}
                </button>
              ))}
            </div>
          )}
          {toggles
            .filter(([, , shown]) => shown)
            .map(([label, sig]) => (
              <button
                key={label}
                aria-pressed={sig.value && !(sig === S.tutorOn && !isOpen('tutor'))}
                disabled={sig === S.tutorOn && !isOpen('tutor')}
                onClick={() => set(sig, !sig.value)}
              >
                {label} {sig === S.tutorOn && !isOpen('tutor') ? '🔒' : <OnOff on={sig.value} />}
              </button>
            ))}
          <button
            aria-pressed={S.guidesOn.value}
            onClick={() => (S.guidesOn.value = !S.guidesOn.value)}
          >
            Shot guides <OnOff on={S.guidesOn.value} />
          </button>
          <button
            aria-pressed={S.followOn.value}
            onClick={() => (S.followOn.value = !S.followOn.value)}
          >
            Follow puck <OnOff on={S.followOn.value} />
          </button>
        </div>
      )}
      <div class="flyout-row">
        <button
          class="help-btn move-btn"
          aria-label={
            id === 'locker' && !lockerMini(id) ? 'Move to another stall' : 'Move to a new spot'
          }
          title={
            id === 'locker' && !lockerMini(id) ? 'Move to another stall' : 'Move to a new spot'
          }
          onClick={newSpot}
        >
          ⇄
        </button>
        <button
          class="help-btn"
          aria-pressed={S.help.value}
          aria-label={S.help.value ? 'Close how to shoot' : 'How to shoot'}
          onClick={() => (S.help.value = !S.help.value)}
        >
          ?
        </button>
        <button
          class="flyout-btn"
          aria-expanded={open}
          aria-label={open ? 'Close scene options' : 'Scene options'}
          onClick={() => setOpen(!open)}
        >
          {open ? '✕' : 'Options'}
        </button>
      </div>
    </nav>
  );
}

// goal-card colours, picked at random per goal. Brand red (#d71920) is too dark on the basement's
// purple carpet and the driveway's asphalt (contrast ~1.7:1), so each gets a brighter, fully
// saturated red (lighter reds went pink): a touch towards orange against the purple, pure against the grey. The rink's white
// ice takes the brand red and both navies; the navies get a white glow to lift them off the ice.
const CARD_COLOURS = {
  basement: ['#ff3b1a', '#fff'],
  driveway: ['#ff2a1f', '#fff'],
  rink: ['#0b1630', '#205888', '#d71920'],
  locker: ['#1f5fbf', '#fff'],
};
const GLOW = ['#0b1630', '#205888'];
function Card() {
  const card = S.card.value;
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!card) return;
    setOn(true);
    const t = setTimeout(() => setOn(false), 1600);
    return () => clearTimeout(t);
  }, [card?.id]);
  const scene = currentScene(),
    colour = useMemo(() => {
      const set = CARD_COLOURS[scene];
      return set[Math.floor(Math.random() * set.length)];
    }, [card?.id, scene]);
  return (
    <div
      id="card"
      class={(on ? 'on' : '') + (GLOW.includes(colour) ? ' glow' : '')}
      style={{ color: colour }}
    >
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

/** The game's wood mini-stick, rendered as a righty holds it; mirrored by CSS for lefties. */
function StickIcon({ flip = false }: { flip?: boolean }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    void stickIcon(SCENE_SKIN[currentScene()]).then(setSrc);
  }, [S.level.value]);
  return src ? <img class={`stick${flip ? ' flip' : ''}`} src={src} alt="" /> : null;
}

function SettingsTab() {
  const setHand = (h: Hand) => {
    S.hand.value = h;
    rebuildStick();
  };
  return (
    <>
      <p class="lbl">Shoots</p>
      <div class="seg">
        {(['R', 'L'] as const).map((h) => (
          <button
            key={h}
            class={`hand ${h}`}
            aria-pressed={S.hand.value === h}
            onClick={() => setHand(h)}
          >
            {h === 'L' ? 'Lefty' : 'Righty'}
            {S.hand.value === h && <StickIcon flip={h === 'L'} />}
          </button>
        ))}
      </div>
      {canBuzz && (
        <>
          <p class="lbl">Vibration</p>
          <div class="seg">
            <button aria-pressed={!S.buzzOn.value} onClick={() => (S.buzzOn.value = false)}>
              Off
            </button>
            <button aria-pressed={S.buzzOn.value} onClick={() => (S.buzzOn.value = true)}>
              On
            </button>
          </div>
        </>
      )}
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
      <p class="cred">Music: original, made for Pinger.</p>
      <p class="cred">Glass break and cat sounds: Pixabay (free to use).</p>
      <p class="cred">Built with three.js and cannon-es (MIT).</p>
    </>
  );
}

function SceneTab() {
  const id = currentScene();
  const set = (sig: typeof S.tutorOn, v: boolean) => {
    sig.value = v;
    optionsChanged();
  };
  return (
    <>
      <DistancePicker />
      {hasNetChoice(id) && (
        <>
          <p class="lbl">Net</p>
          <div class="seg">
            <button aria-pressed={!S.nhlOn.value} onClick={() => set(S.nhlOn, false)}>
              Driveway
            </button>
            <button aria-pressed={S.nhlOn.value} onClick={() => set(S.nhlOn, true)}>
              NHL
            </button>
          </div>
        </>
      )}
      {id === 'rink' && <p class="cred">The rink always plays the NHL net.</p>}
      {hasDino(id) && (
        <>
          <p class="lbl">Dino</p>
          <div class="seg">
            <button aria-pressed={!S.dinoOn.value} onClick={() => set(S.dinoOn, false)}>
              Off
            </button>
            <button aria-pressed={S.dinoOn.value} onClick={() => set(S.dinoOn, true)}>
              On
            </button>
          </div>
        </>
      )}
      {hasProps(id) && (
        <>
          <p class="lbl">{id === 'basement' ? 'Basement clutter' : 'Driveway clutter'}</p>
          <div class="seg">
            <button aria-pressed={!S.propsOn.value} onClick={() => set(S.propsOn, false)}>
              Off
            </button>
            <button aria-pressed={S.propsOn.value} onClick={() => set(S.propsOn, true)}>
              On
            </button>
          </div>
        </>
      )}
      {hasMat(id) && (
        <>
          <p class="lbl">Shooting mat</p>
          <div class="seg">
            <button aria-pressed={!S.matOn.value} onClick={() => set(S.matOn, false)}>
              Off
            </button>
            <button aria-pressed={S.matOn.value} onClick={() => set(S.matOn, true)}>
              On
            </button>
          </div>
        </>
      )}
      <p class="lbl">Bullseye targets</p>
      <div class="seg">
        <button aria-pressed={!S.targetsOn.value} onClick={() => set(S.targetsOn, false)}>
          Off
        </button>
        <button aria-pressed={S.targetsOn.value} onClick={() => set(S.targetsOn, true)}>
          On
        </button>
      </div>
      {hasTargetSize(id) && S.targetsOn.value && (
        <div class="seg">
          {(['S', 'M', 'L'] as const).map((z) => (
            <button
              key={z}
              aria-pressed={S.targetSize.value === z}
              onClick={() => {
                S.targetSize.value = z;
                optionsChanged();
              }}
            >
              {{ S: 'Small', M: 'Medium', L: 'Large' }[z]}
            </button>
          ))}
        </div>
      )}
      {hasTutor(id) && (
        <>
          <p class="lbl">Shooter tutor</p>
          <div class="seg">
            <button
              aria-pressed={!S.tutorOn.value || !isOpen('tutor')}
              onClick={() => set(S.tutorOn, false)}
            >
              Off
            </button>
            <button
              aria-pressed={S.tutorOn.value && isOpen('tutor')}
              disabled={!isOpen('tutor')}
              onClick={() => set(S.tutorOn, true)}
            >
              {isOpen('tutor') ? 'On' : '🔒 On'}
            </button>
          </div>
          {!isOpen('tutor') && (
            <p class="cred">Hit targets in the basement and the driveway to unlock it.</p>
          )}
        </>
      )}
    </>
  );
}

/** Share Pinger: the phone's share sheet where there is one, else copy the link.
 *  Resolves true when it copied (so the button can say so). */
async function sharePinger() {
  const { goals, streak } = S.stats.value;
  const url = 'https://pingerhockey.app/';
  const text = goals
    ? `I've scored ${goals} goal${goals === 1 ? '' : 's'} in Pinger${streak > 1 ? `, ${streak} in a row` : ''}. Can you go bar down?`
    : 'Pinger: flick a puck, go bar down. Free 3D hockey shooting in your browser.';
  return shareText(text, url);
}
function ShareButton({ compact = false }: { compact?: boolean }) {
  const [copied, setCopied] = useState(false);
  const share = async () => {
    if (await sharePinger()) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };
  if (compact)
    return (
      <button id="shareBtn" aria-label="Share Pinger" onClick={() => void share()}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="18" cy="5" r="3" />
          <circle cx="6" cy="12" r="3" />
          <circle cx="18" cy="19" r="3" />
          <path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4" />
        </svg>
        {copied && <span class="copied">Link copied</span>}
      </button>
    );
  return (
    <button class="play share" onClick={() => void share()}>
      {copied ? 'Link copied' : 'Share Pinger'}
    </button>
  );
}

/** Install as an app, where the browser allows it (see install.ts). */
function InstallButton() {
  const how = installable.value;
  if (how === 'prompt')
    return (
      <button class="play install" onClick={() => void install()}>
        Install the app
      </button>
    );
  if (how === 'ios')
    return (
      <p class="cred tip">
        Play it like an app: tap Share, then <b>Add to Home Screen</b>.
      </p>
    );
  return null;
}

function WelcomeTab() {
  const cur = S.menu.value && location.pathname !== '/' ? currentScene() : null;
  const muted = S.muted.value;
  return (
    <>
      <img class="logo" src="/logo/pinger-nameplate.png" alt="Pinger" />
      <p class="lbl">Choose your scene</p>
      <div class="scenes">
        {LEVELS.map((l) => (
          <button
            key={l.id}
            class="scene"
            aria-current={cur === l.id ? 'true' : undefined}
            onClick={() => goScene(l.id)}
          >
            <span class="shot" style={{ backgroundImage: `url(/scenes/${l.id}-card.jpg)` }} />
            <b>{l.name.replace('THE ', '')}</b>
            <small>
              {isLocked(l.id)
                ? `🔒 Unlock it ${EARNED_IN[l.id] === 'rink' ? 'on' : 'in'} the ${EARNED_IN[l.id]}`
                : l.sub}
            </small>
          </button>
        ))}
      </div>
      <p class="lbl">Sound</p>
      <div class="seg">
        <button aria-pressed={!muted} onClick={() => (S.muted.value = !muted)}>
          {muted ? 'Sound off' : 'Sound on'}
        </button>
        <button
          aria-pressed={!muted && S.hornOn.value}
          disabled={muted}
          onClick={() => (S.hornOn.value = !S.hornOn.value)}
        >
          {S.hornOn.value ? 'Horn on' : 'Horn off'}
        </button>
        <button
          aria-pressed={!muted && S.musicOn.value}
          disabled={muted}
          onClick={() => (S.musicOn.value = !S.musicOn.value)}
        >
          {S.musicOn.value ? 'Music on' : 'Music off'}
        </button>
      </div>
      <ShareButton />
      <InstallButton />
      <a class="wpg" href="https://wpghockey.ca">
        <img src={wpgLogo} alt="" />
        <span>Winnipeg hockey standings at wpghockey.ca</span>
      </a>
    </>
  );
}

function Menu() {
  const tab = S.menu.value!;
  const id = currentScene();
  const sceneName = LEVELS[S.level.value].name.replace('THE ', '');
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    panel.current?.querySelector<HTMLElement>('[role=tab][aria-selected=true]')?.focus();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && closeMenu();
    addEventListener('keydown', esc);
    return () => removeEventListener('keydown', esc);
  }, []);
  const tabs: [MenuTab, string][] = [
    ['welcome', 'Welcome'],
    ['play', 'Play'],
    ['settings', 'Settings'],
    ['scene', sceneName[0] + sceneName.slice(1).toLowerCase()],
  ];
  return (
    <div id="menu" role="dialog" aria-modal="true" aria-label="Menu">
      <div class="underlay" style={{ backgroundImage: `url(/scenes/${id}-${S.hand.value}.jpg)` }} />
      <div class="panel" ref={panel}>
        <div class="tabs" role="tablist">
          {tabs.map(([t, label]) => (
            <button key={t} role="tab" aria-selected={tab === t} onClick={() => (S.menu.value = t)}>
              {label}
            </button>
          ))}
          <button class="x" aria-label="Close menu" onClick={closeMenu}>
            ✕
          </button>
        </div>
        {/* every tab is laid out in one grid cell, so the panel keeps the tallest tab's height */}
        <div class="body">
          {(
            [
              ['welcome', WelcomeTab],
              ['play', PlayTab],
              ['settings', SettingsTab],
              ['scene', SceneTab],
            ] as const
          ).map(([t, Content]) => (
            <div key={t} class="pane" role="tabpanel" hidden={tab !== t} inert={tab !== t}>
              <Content />
              {t !== 'welcome' && t !== 'play' && (
                <button class="play" onClick={closeMenu}>
                  Back to the {id}
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** How to shoot: a dimmed overlay with the instructions. The puck, gauge (a looping demo fill) and
 *  shot guides stay visible through it, guides even when they're off in Options. Tap to close. */
function HelpOverlay() {
  const ps = puckScreen(),
    hole = ps.r * 2.2;
  // the shooting hint would sit on top of the overlay's labels
  useEffect(() => {
    document.body.classList.add('help-open');
    return () => document.body.classList.remove('help-open');
  }, []);
  // two layers: the dimming goes under the guides (z 54 < 56), the text over them (z 57)
  return (
    <>
      <div
        id="help-dim"
        style={{
          background: `radial-gradient(circle at ${ps.x}px ${ps.y}px, transparent ${hole}px, rgba(4, 10, 24, 0.6) ${hole + 70}px)`,
        }}
      />
      <div id="help" role="dialog" aria-label="How to shoot" onClick={() => (S.help.value = false)}>
        <div class="help-card">
          <h2>How to shoot</h2>
          <dl>
            <dt>Wrist shot</dt>
            <dd>
              Touch the puck and hold. The ring fills: the fuller, the harder. Then flick forward.
            </dd>
            <dt>Snap shot</dt>
            <dd>Hold, pull back a little, then flick. Loads twice as fast, but not as hard.</dd>
            <dt>Slapshot</dt>
            <dd>
              Touch the puck and pull back to wind up: the further, the harder. Then swing forward
              through the puck. The hardest shot, with the smallest gold band.
            </dd>
            <dt>Saucer</dt>
            <dd>
              Hold, slide out sideways the way the green arrow points, then hook forward like a J.
              The ring turns green once it's on. Your forward push aims it, where you let go sets
              how high it floats, and the gauge sets how far it carries before it drops.
            </dd>
            <dt>Lob</dt>
            <dd>
              The same J out the other way, along the purple arrow: high and long, over anything.
              Best from down the ice.
            </dd>
            <dt>Aim</dt>
            <dd>The direction of your flick aims left and right.</dd>
            <dt>Height</dt>
            <dd>
              How far you flick past the puck. Stop inside <b class="lo">LOW</b> to keep it on the
              ice; carry on to <b class="hi">HIGH</b> for top shelf. Past HIGH it sails over the
              net, and at the red line it shoots by itself.
            </dd>
            <dt>Power</dt>
            <dd>
              Let go in the ring's gold band for a pure shot: full speed, dead straight. Past it
              your aim starts to sway, and the shot goes where the needle points.
            </dd>
            <dt>Crisp</dt>
            <dd>A fast, straight flick is more forgiving, whichever shot you take.</dd>
            <dt>Next shot</dt>
            <dd>Don't wait: touch the puck again as soon as the last one is called.</dd>
            <dt>Shot guides</dt>
            <dd>
              The arcs show LOW and HIGH. Drag the handles on the right to suit your swipe. Turn
              them on in Options.
            </dd>
          </dl>
          <button
            class="help-lesson"
            onClick={(e) => {
              e.stopPropagation();
              startRun('lesson');
            }}
          >
            Practise it step by step
          </button>
          <p class="help-close">Tap anywhere to close</p>
        </div>
        <div class="help-tag" style={{ left: `${ps.x}px`, top: `${ps.y + hole * 0.75}px` }}>
          Touch the puck
        </div>
      </div>
    </>
  );
}

export function App() {
  const open = S.menu.value !== null,
    run = S.run.value,
    play = !open && !run;
  // a new player's first time in the basement opens with the lesson
  const fresh =
    play &&
    !AD &&
    !S.lessonDone.value &&
    S.stats.value.shots === 0 &&
    currentScene() === 'basement' &&
    location.pathname !== '/';
  useEffect(() => {
    if (fresh) startRun('lesson');
  }, [fresh]);
  useEffect(() => {
    document.body.classList.toggle('run', !!run);
  }, [!!run]);
  return (
    <>
      {run ? !run.over && <RunBar /> : <Header />}
      {!run?.over && <Card />}
      {run?.over && <RunResult />}
      {play && S.unlocked.value && <Unlocked />}
      {play && S.help.value && <HelpOverlay />}
      {play && <SceneFlyout />}
      {play && <ScenePicker />}
      {play && (
        <button id="burger" aria-label="Menu" onClick={() => (S.menu.value = 'welcome')}>
          <span />
          <span />
          <span />
        </button>
      )}
      {play && <ShareButton compact />}
      {open && <Menu />}
    </>
  );
}
