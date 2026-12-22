// Background music: an original instrumental loop per scene, written out below as notes and played by
// small synth voices (nothing recorded or borrowed). Basement: Saturday-morning cartoon. Driveway: the
// dad next door's 80s rock, through his garage wall. Rink: the organist. Locker room: trap.
import { effect } from '@preact/signals';
import { S, type SceneId } from '../store';
import { ac, audio } from './audio';
import { AD } from './engine';
import { LEVELS } from './levels';

/** Overall level under the game's own sounds; fade in/out (s); how far it dips under the goal horn. */
export const MUSIC = { vol: 0.32, fade: 0.5, duck: 0.25 };

// ---------- Notation ----------
// A bar is a string of tokens, evenly spread over it: a note (c4, f#3), several at once (c4+e4), `-` to
// hold the last one, `.` for silence. Drum bars are 16 characters: x a hit, o a softer one, r a roll.
type Voice =
  | 'xylo'
  | 'flute'
  | 'tuba'
  | 'squeeze'
  | 'slide'
  | 'gtr'
  | 'lead'
  | 'bass'
  | 'organ'
  | 'pedal'
  | 'bell'
  | 'pad'
  | 'sub'
  | 'kick'
  | 'snare'
  | 'hat'
  | 'clap'
  | 'block';
const DRUMS: readonly Voice[] = ['kick', 'snare', 'hat', 'clap', 'block'];
type Section = Partial<Record<Voice, string[]>>;
export interface Track {
  bpm: number;
  /** How late the off-beat eighths come, as a share of an eighth. */
  swing: number;
  vol: number;
  /** Heard through something: a lowpass (Hz), and off to one side (-1..1). */
  muffle?: number;
  pan?: number;
  mix: Partial<Record<Voice, number>>;
  sections: Record<string, Section>;
  song: string;
}
const rep = (n: number, ...bars: string[]) => Array.from({ length: n }, () => bars).flat();

export const TRACKS: Record<SceneId, Track> = {
  basement: {
    bpm: 138,
    swing: 0.3,
    vol: 0.75,
    mix: { xylo: 0.5, flute: 0.26, tuba: 0.5, squeeze: 0.1, slide: 0.16, block: 0.25, hat: 0.1 },
    song: 'A A B A C',
    sections: {
      A: {
        xylo: [
          'c5 e5 g4 e5 . a4 c5 .',
          'b4 d5 g4 . f5 e5 d5 .',
          'e5 . c5 a4 f4 a4 c5 f5',
          'e5 d5 b4 g4 c5 . . .',
        ],
        tuba: ['c3 . g2 .', 'g2 . d3 .', 'f2 . c3 .', 'g2 b2 c3 .'],
        squeeze: ['. e4+g4 . e4+g4', '. f4+b4 . f4+b4', '. f4+a4 . f4+a4', '. f4+b4 . e4+g4'],
        block: rep(4, 'x...o.x.x...o...'),
      },
      B: {
        flute: [
          'a5 - g5 e5 . c5 e5 .',
          'f5 - d5 f5 a5 - - .',
          'g5 f#5 g5 b4 . d5 f5 .',
          'e5 g5 c6 - . . . .',
        ],
        xylo: ['. . . . . . . c6', '. . . . . . d6 c6', '. . . . . . . b5', '. . . . g5 e5 c5 .'],
        tuba: ['a2 . e3 .', 'd3 . a2 .', 'g2 . d3 .', 'c3 g2 c3 .'],
        squeeze: ['. c4+e4 . c4+e4', '. d4+f4 . d4+f4', '. f4+b4 . f4+b4', '. e4+g4 . e4+g4'],
        hat: rep(4, 'x.x.x.x.x.x.x.x.'),
      },
      // tiptoeing about, then a pratfall
      C: {
        tuba: [
          'c3 . . b2 . . a#2 .',
          'a2 . . g#2 . . g2 .',
          'c3 . . b2 . . a#2 .',
          'g2 . . . . . . .',
        ],
        xylo: ['. . e5 . . d#5 . .', '. . c5 . . b4 . .', '. . e5 . . d#5 . .', '. . . . . . . .'],
        slide: ['.', '.', '.', '. c6 - -'],
        block: ['x.....x.....x...', 'x.....x.....x...', 'x.....x.....x...', 'x...............'],
      },
    },
  },
  driveway: {
    bpm: 122,
    swing: 0,
    vol: 0.95,
    muffle: 1500,
    pan: 0.45,
    mix: { gtr: 0.3, lead: 0.2, bass: 0.4, kick: 0.8, snare: 0.55, hat: 0.16 },
    song: 'A A B B A C C B B',
    sections: {
      A: {
        gtr: [
          'e2 . e2 e2 . . g2 - . e2 . a2 - - g2 .',
          'e2 . e2 e2 . . d3 - - . b2 - . a2 g2 .',
          'e2 . e2 e2 . . g2 - . e2 . a2 - - g2 .',
          'e2 . e2 . c3 - - - - . d3 - - - - .',
        ],
        bass: rep(4, 'e2 e2 e2 e2 e2 g2 a2 g2'),
        kick: rep(4, 'x..x....x.x.....'),
        snare: rep(4, '....x.......x...'),
        hat: rep(4, 'x.x.x.x.x.x.x.x.'),
      },
      B: {
        gtr: [
          'c3 - - - - - d3 - - - - - e3 - - -',
          'e3 - - - . . b2 - - - d3 - a2 - - -',
          'c3 - - - - - g2 - - - - - a2 - - -',
          'b2 - - - - - - - b2 . b2 . d3 - - -',
        ],
        lead: [
          'b4 - - d5 - e5 - - - . g5 - f#5 - e5 -',
          'd5 - - b4 - - a4 - b4 - - - - - - .',
          'e5 - - g5 - a5 - - - . b5 - a5 - g5 -',
          'f#5 - - - d5 - - - b4 - - - - - - .',
        ],
        bass: [
          'c3 c3 c3 d3 d3 d3 e3 e3',
          'e3 e3 e3 b2 b2 d3 a2 a2',
          'c3 c3 c3 g2 g2 g2 a2 a2',
          'b2 b2 b2 b2 b2 b2 d3 d3',
        ],
        kick: rep(4, 'x.....x.x.x.....'),
        snare: ['....x.......x...', '....x.......x...', '....x.......x...', '....x.......xoxx'],
        hat: rep(4, 'x...x...x...x...'),
      },
      C: {
        gtr: ['a2 - - - - - - - . . a2 . c3 - - -', 'e2 - - - - - - - . . e2 . g2 - - -'],
        lead: [
          'e5 g5 a5 g5 e5 d5 e5 - - - g5 - a5 - - -',
          'b5 a5 g5 e5 g5 e5 d5 b4 d5 - e5 - - - - .',
        ],
        bass: ['a2 a2 a2 a2 a2 a2 c3 c3', 'e2 e2 e2 e2 e2 e2 g2 g2'],
        kick: rep(2, 'x..x....x.x.....'),
        snare: rep(2, '....x.......x...'),
        hat: rep(2, 'x.x.x.x.x.x.x.x.'),
      },
    },
  },
  rink: {
    bpm: 126,
    swing: 0.28,
    vol: 0.75,
    mix: { organ: 0.17, pedal: 0.4, clap: 0.3 },
    song: 'A B A C',
    sections: {
      A: {
        organ: [
          'f4+a4 . a4 c5 . a4 d5 c5',
          'a#4+d5 . g4 a#4 . d5 c5 .',
          'a4 c5 f5 - e5 d5 c5 a4',
          'g4 a4 a#4 b4 c5+e5 - - .',
        ],
        pedal: ['f2 c3 a2 c3', 'a#2 f2 d3 f2', 'd3 a2 f2 a2', 'c3 g2 c3 e3'],
      },
      // answer phrase, call and clap
      B: {
        organ: [
          'd5+f5 - . d5 c5 . a4 .',
          'c5+e5 - . c5 a#4 . g4 .',
          'a#4+d5 - . a#4 a4 . f4 .',
          'g4+c5 . e4+g4 . c5+e5 - . .',
        ],
        pedal: ['a#2 . a#2 d3', 'c3 . c3 e3', 'g2 . g2 a#2', 'c3 g2 c3 .'],
        clap: rep(4, '....x.......x...'),
      },
      // the wind-up: everything a step higher each bar, and the crowd with it
      C: {
        organ: [
          'f4+a4+c5 . . f4+a4+c5 . f4+a4+c5 . .',
          'f#4+a#4+c#5 . . f#4+a#4+c#5 . f#4+a#4+c#5 . .',
          'g4+b4+d5 . . g4+b4+d5 . g4+b4+d5 . .',
          'g4+a#4+c5+e5 . g4+a#4+c5+e5 . g4+a#4+c5+e5 - - -',
        ],
        pedal: ['f2 . f2 .', 'f#2 . f#2 .', 'g2 . g2 .', 'c3 . c3 .'],
        clap: ['x.....x...x.....', 'x.....x...x.....', 'x.....x...x.....', 'x...x...x.x.x.x.'],
      },
    },
  },
  locker: {
    bpm: 142,
    swing: 0,
    vol: 0.5,
    mix: { bell: 0.24, pad: 0.07, sub: 0.62, kick: 0.6, clap: 0.42, hat: 0.13 },
    song: 'I A A B B A A',
    sections: {
      I: {
        bell: [
          'c5 . . g#4 . . f4 . g4 . . . g#4 . . .',
          'c#5 . . c5 . . g#4 . a#4 . . . . . . .',
          'c5 . . g#4 . . d#5 . c#5 . . c5 . . g#4 .',
          'g4 . . . . . e4 . g4 . . . . . . .',
        ],
        pad: ['f3+g#3+c4 -', 'c#3+f3+g#3 -', 'f3+g#3+c4 -', 'c3+e3+g3 -'],
      },
      A: {
        bell: [
          'c5 . . g#4 . . f4 . g4 . . . g#4 . . .',
          'c#5 . . c5 . . g#4 . a#4 . . . . . . .',
          'c5 . . g#4 . . d#5 . c#5 . . c5 . . g#4 .',
          'g4 . . . . . e4 . g4 . . . . . . .',
        ],
        sub: [
          'f1 - - - - - - . . . f1 - . . g#1 -',
          'c#2 - - - - - . . . . c#2 - d#2 - - -',
          'f1 - - - - - - . . f1 - . g#1 - f1 -',
          'c2 - - - - - . . c2 - . . e2 - c2 -',
        ],
        kick: ['x.........x.....', 'x.........x.....', 'x........x......', 'x.......x.......'],
        clap: rep(4, '........x.......'),
        hat: ['x.x.x.x.x.x.r.x.', 'x.x.xxx.x.x.x.r.', 'x.x.x.x.r.x.x.xx', 'x.x.xxx.x.r.r.xx'],
      },
      B: {
        bell: [
          'f5 . c5 . . g#4 . . f5 . . d#5 . . c5 .',
          'c#5 . g#4 . . f4 . . c#5 . . c5 . . a#4 .',
          'f5 . c5 . . g#4 . . g#5 . . g5 . . d#5 .',
          'e5 . . . c5 . . . g4 . . . . . . .',
        ],
        pad: ['f3+g#3+c4 -', 'c#3+f3+g#3 -', 'f3+g#3+c4 -', 'c3+e3+g3 -'],
        sub: [
          'f1 - - . f1 - - - - . . . g#1 - - -',
          'c#2 - - . c#2 - - - - . . . d#2 - - -',
          'f1 - - . f1 - - - - . . . g#1 - - -',
          'c2 - - - - - - - . . c2 - . . . .',
        ],
        kick: ['x...x.......x...', 'x...x.......x...', 'x...x.......x...', 'x.........x.....'],
        clap: ['........x.......', '........x.......', '........x.......', '........x.....o.'],
        hat: ['x.xxx.x.x.xxx.r.', 'x.xxx.r.x.xxx.x.', 'x.xxx.x.x.xxx.r.', 'r.x.x.x.x.x.r.r.'],
      },
    },
  },
};

// ---------- Score: the notation as timed events ----------
interface Note {
  voice: Voice;
  /** Start and length in sixteenths from the top of the loop. */
  at: number;
  len: number;
  midi: number;
  vel: number;
}
const SEMI: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
function midi(n: string) {
  const m = /^([a-g])(#?)(\d)$/.exec(n);
  if (!m) throw new Error(`music: bad note "${n}"`);
  return SEMI[m[1]] + (m[2] ? 1 : 0) + (Number(m[3]) + 1) * 12;
}
export function score(t: Track): { notes: Note[]; steps: number } {
  const notes: Note[] = [];
  let bar = 0;
  for (const name of t.song.split(' ')) {
    const sec = t.sections[name];
    let bars = 0;
    for (const [v, lines] of Object.entries(sec) as [Voice, string[]][]) {
      bars = Math.max(bars, lines.length);
      lines.forEach((line, i) => {
        const at0 = (bar + i) * 16;
        if (DRUMS.includes(v)) {
          Array.from(line).forEach((c, k) => {
            if (c === 'r')
              for (let j = 0; j < 3; j++)
                notes.push({
                  voice: v,
                  at: at0 + k + (j * 2) / 3,
                  len: 1,
                  midi: 0,
                  vel: 0.6 + j * 0.2,
                });
            else if (c !== '.')
              notes.push({ voice: v, at: at0 + k, len: 1, midi: 0, vel: c === 'o' ? 0.5 : 1 });
          });
          return;
        }
        const toks = line.split(' '),
          w = 16 / toks.length;
        let last: Note[] = [];
        toks.forEach((tok, k) => {
          if (tok === '-') for (const n of last) n.len += w;
          else if (tok === '.') last = [];
          else {
            last = tok
              .split('+')
              .map((n) => ({ voice: v, at: at0 + k * w, len: w, midi: midi(n), vel: 1 }));
            notes.push(...last);
          }
        });
      });
    }
    bar += bars;
  }
  return { notes: notes.sort((a, b) => a.at - b.at), steps: bar * 16 };
}

// ---------- Voices ----------
const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);
let hiss: AudioBuffer | null = null;
function hissOf(a: BaseAudioContext) {
  if (hiss?.sampleRate === a.sampleRate) return hiss;
  hiss = a.createBuffer(1, a.sampleRate, a.sampleRate);
  const d = hiss.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return hiss;
}
/** A track's instruments, wired to `out`. Works on a live or an offline context. */
export function makeBand(a: BaseAudioContext, t: Track, out: AudioNode) {
  let front: AudioNode = out;
  if (t.pan && a.createStereoPanner) {
    const p = a.createStereoPanner();
    p.pan.value = t.pan;
    p.connect(front);
    front = p;
  }
  if (t.muffle) {
    const f = a.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = t.muffle;
    f.connect(front);
    front = f;
  }
  const bus: Partial<Record<Voice, AudioNode>> = {};
  const drive = (amount: number, tone: number, to: AudioNode) => {
    const w = a.createWaveShaper(),
      f = a.createBiquadFilter(),
      c = new Float32Array(1024);
    for (let i = 0; i < c.length; i++) c[i] = Math.tanh((i / 511.5 - 1) * amount);
    w.curve = c;
    f.type = 'lowpass';
    f.frequency.value = tone;
    w.connect(f).connect(to);
    return w;
  };
  for (const [v, vol] of Object.entries(t.mix) as [Voice, number][]) {
    const g = a.createGain();
    g.gain.value = vol * t.vol;
    g.connect(front);
    bus[v] =
      v === 'gtr'
        ? drive(5, 3200, g)
        : v === 'lead'
          ? drive(3, 3800, g)
          : v === 'sub'
            ? drive(2.2, 1400, g)
            : g;
  }
  /** One oscillator with an envelope: attack, then a hold to `dur` (or a decay to nothing), release. */
  const tone = (
    to: AudioNode,
    type: OscillatorType,
    f: number,
    at: number,
    dur: number,
    vol: number,
    { atk = 0.005, rel = 0.05, decay = false, from = 0, vib = 0 } = {},
  ) => {
    const o = a.createOscillator(),
      g = a.createGain(),
      end = at + dur + (decay ? 0 : rel);
    o.type = type;
    if (from) {
      o.frequency.setValueAtTime(from, at);
      o.frequency.exponentialRampToValueAtTime(f, at + Math.min(dur, decay ? 0.09 : dur * 0.9));
    } else o.frequency.setValueAtTime(f, at);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(vol, at + atk);
    if (!decay) g.gain.setValueAtTime(vol, Math.max(at + atk, at + dur));
    g.gain.exponentialRampToValueAtTime(1e-4, end);
    if (vib) {
      const l = a.createOscillator(),
        lg = a.createGain();
      l.frequency.value = 6;
      lg.gain.value = f * vib;
      l.connect(lg).connect(o.frequency);
      l.start(at);
      l.stop(end);
    }
    o.connect(g).connect(to);
    o.start(at);
    o.stop(end + 0.01);
  };
  const burst = (
    to: AudioNode,
    type: BiquadFilterType,
    f: number,
    at: number,
    dur: number,
    vol: number,
  ) => {
    const s = a.createBufferSource(),
      fl = a.createBiquadFilter(),
      g = a.createGain();
    s.buffer = hissOf(a);
    fl.type = type;
    fl.frequency.value = f;
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(1e-4, at + dur);
    s.connect(fl).connect(g).connect(to);
    s.start(at, Math.random() * 0.5, dur + 0.01);
  };
  /** Play a note at time `at`, `dur` seconds long. */
  return (n: Note, at: number, dur: number) => {
    const to = bus[n.voice];
    if (!to) return;
    const f = hz(n.midi),
      v = n.vel;
    switch (n.voice) {
      case 'xylo':
        tone(to, 'sine', f, at, 0.35, 0.8, { atk: 0.002, decay: true });
        tone(to, 'sine', f * 4, at, 0.09, 0.3, { atk: 0.001, decay: true });
        break;
      case 'flute':
        tone(to, 'triangle', f, at, dur * 0.9, 0.9, { atk: 0.04, rel: 0.08, vib: 0.008 });
        break;
      case 'tuba':
        tone(to, 'triangle', f, at, Math.min(dur * 0.7, 0.3), 0.9, { atk: 0.02, rel: 0.08 });
        tone(to, 'sine', f * 2, at, Math.min(dur * 0.6, 0.2), 0.25, { atk: 0.02 });
        break;
      case 'squeeze':
        tone(to, 'sawtooth', f, at, 0.09, 0.5, { atk: 0.01, rel: 0.06 });
        break;
      case 'slide': // up and away, like a slide whistle
        tone(to, 'sine', f, at, dur, 0.9, { atk: 0.03, from: f / 2.6, vib: 0.012 });
        break;
      case 'gtr': // a power chord: root, fifth, octave
        for (const [k, amp] of [
          [1, 0.34],
          [1.4983, 0.28],
          [2, 0.2],
        ])
          tone(to, 'sawtooth', f * k, at, dur * 0.85, amp, { atk: 0.004, rel: 0.04 });
        break;
      case 'lead':
        tone(to, 'sawtooth', f, at, dur * 0.95, 0.4, { atk: 0.01, vib: dur > 0.3 ? 0.008 : 0 });
        tone(to, 'sawtooth', f * 1.004, at, dur * 0.95, 0.3, { atk: 0.01 });
        break;
      case 'bass':
        tone(to, 'triangle', f / 2, at, dur * 0.8, 0.9);
        tone(to, 'sawtooth', f / 2, at, dur * 0.8, 0.18);
        break;
      case 'organ': // drawbars, with the rotating speaker's wobble
        for (const [k, amp] of [
          [0.5, 0.35],
          [1, 0.8],
          [1.5, 0.25],
          [2, 0.45],
          [4, 0.18],
        ])
          tone(to, 'sine', f * k, at, dur * 0.88, amp, { atk: 0.008, rel: 0.04, vib: 0.004 });
        break;
      case 'pedal':
        tone(to, 'sine', f, at, dur * 0.8, 0.8, { atk: 0.012 });
        tone(to, 'sine', f * 2, at, dur * 0.8, 0.3, { atk: 0.012 });
        break;
      case 'bell':
        tone(to, 'sine', f, at, 0.7, 0.8, { atk: 0.003, decay: true });
        tone(to, 'triangle', f * 2.01, at, 0.35, 0.25, { atk: 0.002, decay: true });
        break;
      case 'pad':
        tone(to, 'sawtooth', f, at, dur * 0.95, 0.35, { atk: 0.25, rel: 0.2 });
        tone(to, 'triangle', f * 1.005, at, dur * 0.95, 0.6, { atk: 0.25, rel: 0.2 });
        break;
      case 'sub': // an 808: a thump that settles onto the note and rings
        tone(to, 'sine', f, at, dur, 0.75, { atk: 0.004, rel: 0.12 });
        tone(to, 'sine', f, at, 0.09, 0.4, { atk: 0.002, decay: true, from: f * 3 });
        break;
      case 'kick':
        tone(to, 'sine', 48, at, 0.22, v, { atk: 0.002, decay: true, from: 150 });
        break;
      case 'snare':
        burst(to, 'highpass', 1200, at, 0.19, 0.6 * v);
        tone(to, 'triangle', 180, at, 0.12, 0.6 * v, { atk: 0.002, decay: true, from: 260 });
        break;
      case 'clap':
        for (const d of [0, 0.011, 0.023]) burst(to, 'bandpass', 1500, at + d, 0.03, 0.8 * v);
        burst(to, 'bandpass', 1500, at + 0.03, 0.16, 0.9 * v);
        break;
      case 'hat':
        burst(to, 'highpass', 7500, at, 0.05, 0.8 * v);
        break;
      case 'block':
        tone(to, 'sine', v < 1 ? 780 : 1040, at, 0.06, 0.8, { atk: 0.001, decay: true });
        break;
    }
  };
}
/** Seconds from the loop's top to a sixteenth, swing included. */
export function stepTime(t: Track, at: number) {
  const s16 = 60 / t.bpm / 4,
    in8 = at % 4; // the second eighth of each beat leans back
  return (at + (in8 >= 2 ? t.swing * 2 * (1 - (in8 - 2) / 2) : 0)) * s16;
}

// ---------- Playing ----------
const AHEAD = 0.35; // seconds scheduled in advance: rides out a busy frame
let on: { scene: SceneId; gain: GainNode; timer: ReturnType<typeof setInterval> } | null = null;
const cache = new Map<SceneId, ReturnType<typeof score>>();
function stop() {
  if (!on) return;
  const { gain, timer } = on;
  on = null;
  clearInterval(timer);
  gain.gain.cancelScheduledValues(ac!.currentTime);
  gain.gain.setTargetAtTime(0, ac!.currentTime, MUSIC.fade / 4);
  setTimeout(() => gain.disconnect(), MUSIC.fade * 1000 + 300);
}
function play(scene: SceneId) {
  if (on?.scene === scene) return;
  stop();
  const a = audio();
  if (!a) return;
  const t = TRACKS[scene];
  if (!cache.has(scene)) cache.set(scene, score(t));
  const { notes, steps } = cache.get(scene)!,
    gain = a.createGain();
  gain.gain.setValueAtTime(0, a.currentTime);
  gain.gain.linearRampToValueAtTime(MUSIC.vol, a.currentTime + MUSIC.fade);
  gain.connect(a.destination);
  const band = makeBand(a, t, gain),
    s16 = 60 / t.bpm / 4,
    loop = steps * s16;
  let top = a.currentTime + 0.1, // when this time round the loop began
    i = 0;
  const pump = () => {
    // held up (a sleeping phone): carry on from now, rather than playing what was missed all at once
    if (notes[i] && top + stepTime(t, notes[i].at) < a.currentTime - 0.2)
      top = a.currentTime + 0.05 - stepTime(t, notes[i].at);
    for (;;) {
      const n = notes[i],
        at = top + stepTime(t, n.at);
      if (at > a.currentTime + AHEAD) return;
      band(n, Math.max(at, a.currentTime), n.len * s16);
      if (++i === notes.length) {
        i = 0;
        top += loop;
      }
    }
  };
  on = { scene, gain, timer: setInterval(pump, 100) };
  pump();
}
/** Dip under a louder moment for `s` seconds. */
export function duckMusic(s: number) {
  if (!on || !ac) return;
  const g = on.gain.gain,
    t = ac.currentTime;
  g.cancelScheduledValues(t);
  g.setTargetAtTime(MUSIC.vol * MUSIC.duck, t, 0.04);
  g.setTargetAtTime(MUSIC.vol, t + s, 0.25);
}
export const musicPlaying = () => on?.scene ?? null;
/** Call once. Browsers only allow sound after a touch, so it waits for the first one. */
export function initMusic() {
  if (AD) return;
  let touched = false;
  const update = () => {
    const scene = LEVELS[S.level.value].id as SceneId,
      want = S.musicOn.value && !S.muted.value;
    if (touched && want && !document.hidden) play(scene);
    else stop();
  };
  for (const ev of ['pointerdown', 'pointerup', 'keydown'] as const)
    addEventListener(ev, () => {
      if (touched && ac?.state === 'running') return;
      touched = true;
      audio();
      update();
    });
  document.addEventListener('visibilitychange', update);
  effect(update);
}
