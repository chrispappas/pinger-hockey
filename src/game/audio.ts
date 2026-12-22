// Synthesized and recorded sound effects.
import { S } from '../store';
import { L, state } from './level';
import type { Floor } from './levels';
import { duckMusic } from './music';
import { CLIPS } from './renderer';

// ---------- Audio (synthesized) ----------
export let ac: AudioContext | null = null;
export const audio = () => {
  if (!ac) {
    try {
      ac = new (
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      )();
    } catch {}
  }
  if (ac?.state === 'suspended') void ac.resume();
  return ac;
};
export function dullPing(vol: number) {
  // back centre bar: lower, shorter, damped ring
  const a = audio();
  if (!a || S.muted.value) return;
  const t = a.currentTime;
  const out = a.createGain();
  out.gain.value = Math.min(1, vol) * 0.45;
  out.connect(a.destination);
  [
    [720, 1, 0.35],
    [2.3 * 720, 0.4, 0.18],
    [4.1 * 720, 0.15, 0.08],
  ].forEach(([f, amp, dur]: number[]) => {
    const o = a.createOscillator(),
      g = a.createGain();
    o.type = 'sine';
    o.frequency.value = f;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(amp, t + 0.002);
    g.gain.exponentialRampToValueAtTime(1e-4, t + dur);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + dur + 0.05);
  });
  noise(0.05, 900, vol * 0.5);
}
// driveway misses: the puck sails off into the neighbourhood
/** Glide pts: [t, freq] pairs. filt: [freq, Q] bandpass stages. */
export function osc(
  type: OscillatorType,
  f0: number,
  pts: [number, number][],
  dur: number,
  vol: number,
  filt?: [number, number][],
) {
  // pts: [[t,freq],...] glide; vibrato via LFO
  const a = audio();
  if (!a || S.muted.value) return;
  const t = a.currentTime;
  const o = a.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  pts.forEach(([dt, f]) => o.frequency.linearRampToValueAtTime(f, t + dt));
  const lfo = a.createOscillator(),
    lg = a.createGain();
  lfo.frequency.value = 6.5;
  lg.gain.value = f0 * 0.03;
  lfo.connect(lg).connect(o.frequency);
  const g = a.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.06);
  g.gain.setValueAtTime(vol, t + dur * 0.7);
  g.gain.exponentialRampToValueAtTime(1e-4, t + dur);
  let node: AudioNode = o;
  (filt || []).forEach(([fq, q]) => {
    const b = a.createBiquadFilter();
    b.type = 'bandpass';
    b.frequency.value = fq;
    b.Q.value = q;
    node.connect(b);
    node = b;
  });
  node.connect(g).connect(a.destination);
  o.start(t);
  lfo.start(t);
  o.stop(t + dur + 0.05);
  lfo.stop(t + dur + 0.05);
}
// recorded clips (Pixabay, free use), decoded on first use; synth falls back until ready
export type ClipName = keyof typeof CLIPS;
export const clipBuf: Partial<Record<ClipName, AudioBuffer | 'loading'>> = {};
export function playClip(name: ClipName, vol = 0.8) {
  const a = audio();
  if (!a || S.muted.value) return false;
  if (!clipBuf[name]) {
    clipBuf[name] = 'loading';
    fetch(CLIPS[name])
      .then((r) => r.arrayBuffer())
      .then((d) => a.decodeAudioData(d))
      .then(
        (b) => (clipBuf[name] = b),
        () => delete clipBuf[name],
      );
    return false;
  }
  if (clipBuf[name] === 'loading') return false;
  const s = a.createBufferSource(),
    g = a.createGain();
  s.buffer = clipBuf[name] as AudioBuffer;
  g.gain.value = vol;
  s.connect(g).connect(a.destination);
  s.start();
  return true;
}
export function warmClips() {
  for (const k of Object.keys(CLIPS) as ClipName[]) if (!clipBuf[k]) playClip(k, 0);
}
export const neighbourhood = {
  glass() {
    if (playClip('glass', 0.9)) return;
    noise(0.05, 3000, 0.7, 'highpass');
    for (let i = 0; i < 14; i++)
      setTimeout(
        () => {
          ping(0.05 + Math.random() * 0.12);
          noise(0.04, 5000 + Math.random() * 4000, 0.25, 'highpass');
        },
        40 + Math.random() * 700,
      );
  },
  scream() {
    for (const [fq, q] of [
      [1100, 4],
      [2600, 6],
    ])
      osc(
        'sawtooth',
        900,
        [
          [0.15, 1250],
          [1.0, 1150],
          [1.4, 800],
        ],
        1.4,
        0.35,
        [[fq, q]],
      );
  },
  cat() {
    if (playClip('cat', 0.8)) return;
    osc(
      'sawtooth',
      420,
      [
        [0.25, 780],
        [0.7, 900],
        [1.1, 520],
      ],
      1.2,
      0.3,
      [[900, 3]],
    );
    osc(
      'square',
      420,
      [
        [0.25, 780],
        [0.7, 900],
        [1.1, 520],
      ],
      1.2,
      0.04,
    );
  },
  garage() {
    noise(0.04, 2500, 0.5);
    [
      [62, 1, 2],
      [97, 0.6, 1.6],
      [151, 0.4, 1.2],
      [233, 0.25, 0.8],
    ].forEach(([f, amp, dur]: number[]) => osc('sine', f, [], dur, amp * 0.6));
    noise(1.2, 300, 0.35);
  },
  can() {
    noise(0.12, 220, 0.9);
    osc('sine', 110, [[0.2, 80]], 0.3, 0.5);
  },
};
export function missReaction() {
  if (state.hitGarage) return; // already made its own racket
  // only big misses reach the neighbourhood: well over the bar (glass more likely) or far wide
  if (!state.planeAt) return;
  const high = state.planeY > L.goalH + 0.4,
    wide = Math.abs(state.planeX) > L.goalW / 2 + 0.6;
  if (!high && !wide) return;
  if (Math.random() < (high ? 0.35 : 0.15)) {
    neighbourhood.glass();
    return;
  }
  const pick = (['scream', 'cat', 'garage', 'can', null] as const)[Math.floor(Math.random() * 5)];
  if (pick) neighbourhood[pick]();
}
export function swish(vol: number) {
  // soft airy brush: slow swell, gentle fade, highs only (no transient)
  const a = audio();
  if (!a || S.muted.value) return;
  const t = a.currentTime,
    dur = 0.35;
  const b = a.createBuffer(1, Math.ceil(a.sampleRate * dur), a.sampleRate),
    d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const s = a.createBufferSource();
  s.buffer = b;
  const hp = a.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 2500;
  const lp = a.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(9000, t);
  lp.frequency.linearRampToValueAtTime(5000, t + dur);
  const g = a.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.07);
  g.gain.exponentialRampToValueAtTime(1e-4, t + dur);
  s.connect(hp).connect(lp).connect(g).connect(a.destination);
  s.start(t);
  s.stop(t + dur);
}
export function ping(vol: number, heavy = false) {
  // metal post: inharmonic partials, long ring. heavy: the NHL net's thick steel pipe rings lower,
  // longer and fuller, with less of the bright top end
  const a = audio();
  if (!a || S.muted.value) return;
  const t = a.currentTime;
  const out = a.createGain();
  out.gain.value = Math.min(1, vol) * 0.5;
  out.connect(a.destination);
  // the NHL net's pitch follows the hit: a tap rings at 1750 Hz, a full-speed shot up at 1980 Hz
  // (vol runs 0.12 for the softest ping to 1 for the hardest)
  const hit = Math.min(1, Math.max(0, (vol - 0.12) / 0.88)),
    f0 = heavy ? 1750 + 230 * hit : 1870,
    ring = heavy ? 1.6 : 1;
  [
    [f0, 1, 1.6],
    [2.76 * f0, 0.5, 0.9],
    [5.4 * f0, heavy ? 0.16 : 0.28, 0.5],
    [8.93 * f0, heavy ? 0.06 : 0.15, 0.25],
    [f0 * 1.004, 0.6, 1.5],
    ...(heavy ? [[0.5 * f0, 0.45, 1.2]] : []), // body of the heavier tube
  ].forEach(([f, amp, dur]: number[]) => {
    dur *= ring;
    const o = a.createOscillator(),
      g = a.createGain();
    o.type = 'sine';
    o.frequency.value = f;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(amp, t + 0.002);
    g.gain.exponentialRampToValueAtTime(1e-4, t + dur);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + dur + 0.05);
  });
  noise(0.03, heavy ? 3500 : 6000, vol * 0.6, 'highpass');
}
export function noise(dur: number, freq: number, vol: number, type: BiquadFilterType = 'lowpass') {
  const a = audio();
  if (!a || S.muted.value) return;
  const t = a.currentTime;
  const b = a.createBuffer(1, Math.ceil(a.sampleRate * dur), a.sampleRate),
    d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2;
  const s = a.createBufferSource();
  s.buffer = b;
  const f = a.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  const g = a.createGain();
  g.gain.value = Math.min(1, vol);
  s.connect(f).connect(g).connect(a.destination);
  s.start(t);
}
// tarp stretched on a frame: a deep, hollow drum THUMP (pitch-dropping sine + body tone + muffled slap)
export function drumThump(vol: number) {
  const a = audio();
  if (!a || S.muted.value) return;
  const t = a.currentTime;
  const out = a.createGain();
  out.gain.value = vol;
  out.connect(a.destination);
  for (const [f0, f1, amp, dur] of [
    [130, 48, 1, 0.55],
    [88, 70, 0.45, 0.7],
    [210, 120, 0.18, 0.2],
  ]) {
    const o = a.createOscillator(),
      g = a.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur * 0.6);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(amp, t + 0.004);
    g.gain.exponentialRampToValueAtTime(1e-4, t + dur);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + dur + 0.05);
  }
  noise(0.06, 400, vol * 0.5);
}
// referee's pea whistle: bright tone with a fast trill (the pea rattling), plus breath noise
export let whistleAt = 0;
export function whistle() {
  const a = audio();
  whistleAt = performance.now();
  if (!a || S.muted.value) return;
  const t = a.currentTime,
    d = 0.7;
  const o = a.createOscillator(),
    lfo = a.createOscillator(),
    lg = a.createGain(),
    g = a.createGain();
  o.type = 'sine';
  o.frequency.value = 2900;
  lfo.frequency.value = 28;
  lg.gain.value = 160;
  lfo.connect(lg).connect(o.frequency);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.22, t + 0.03);
  g.gain.setValueAtTime(0.22, t + d - 0.12);
  g.gain.exponentialRampToValueAtTime(1e-4, t + d);
  o.connect(g).connect(a.destination);
  o.start(t);
  lfo.start(t);
  o.stop(t + d + 0.05);
  lfo.stop(t + d + 0.05);
  noise(d, 5000, 0.08, 'highpass');
}
export function horn() {
  const a = audio();
  if (!a || S.muted.value || !S.hornOn.value) return;
  duckMusic(1.5);
  const t = a.currentTime;
  const g = a.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.12, t + 0.05);
  g.gain.setValueAtTime(0.12, t + 1.1);
  g.gain.exponentialRampToValueAtTime(1e-4, t + 1.6);
  const f = a.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = 1600;
  f.connect(g).connect(a.destination);
  [174.6, 220, 261.6, 349.2].forEach((fr) => {
    const o = a.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = fr;
    o.connect(f);
    o.start(t);
    o.stop(t + 1.7);
  });
}
export const sfx = {
  // a foam target bursting: a dull pop and a spray of crumbs (bigger target, deeper pop)
  pop(r: number) {
    drumThump(0.35 + r * 1.2);
    noise(0.09, 1800, 0.45, 'bandpass');
    noise(0.25, 5000, 0.12, 'highpass');
  },
  /** `quality` 0..1: a well-timed, crisp shot snaps off the blade brighter and louder. */
  shot(kind: 'ball' | 'puck', v: number, slap: boolean, quality: number) {
    noise(0.03, 1400 + 3000 * quality, 0.7 * quality ** 1.5, 'bandpass');
    noise(0.06, kind === 'puck' ? 2500 : 1200, 0.25 + v * 0.02);
    if (kind === 'puck') noise(0.02, 800, 0.5);
    if (slap) {
      noise(0.09, 3500, 0.9, 'highpass');
      noise(0.12, 220, 0.9);
    }
  },
  // a pure shot: a sharp, dry crack over the shot's own sound
  pure() {
    noise(0.035, 4200, 0.9, 'highpass');
    noise(0.09, 1500, 0.7, 'bandpass');
    drumThump(0.35);
  },
  surface(kind: 'ball' | 'puck', floor: Floor, v: number) {
    if (v < 0.4) return;
    noise(
      kind === 'puck' ? 0.025 : 0.05,
      floor === 'carpet' ? 500 : kind === 'puck' ? 2200 : 1100,
      Math.min(0.6, v * 0.08),
    );
  },
  thunk(v: number) {
    if (v < 0.3) return;
    noise(0.12, 180, Math.min(0.8, v * 0.09));
    noise(0.03, 900, Math.min(0.3, v * 0.03));
  },
  net(v: number) {
    if (v < 0.3) return;
    swish(0.025 + 0.07 * Math.min(1, v / 20));
  }, // basketball swish
};
