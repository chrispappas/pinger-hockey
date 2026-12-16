// @ts-nocheck -- the simulation core is ported verbatim from the original single-file game and
// is not yet typed; the data, store and UI modules around it are strict TypeScript.
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import stickUrl from '../assets/hockey_stick.glb?url';
import glassUrl from '../assets/window-break.mp3?url';
import catUrl from '../assets/cat-scream.mp3?url';
import logoUrl from '../assets/wpg-logo.svg?url';
import hawksUrl from '../assets/winterhawks-logo.jpg?url';
import { LEVELS } from './levels';
import { CARDS, pick, softPost } from './cards';
import { S, loadStats, saveStats } from '../store';

const CLIPS = { glass: glassUrl, cat: catUrl };
const stage = document.getElementById('stage');

// ---------- Renderer / scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
stage.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.05, 100);
scene.add(new THREE.HemisphereLight(0xffffff, 0x664444, 1.1));
const key = new THREE.DirectionalLight(0xffffff, 2.4);
key.position.set(2.5, 6, 4);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
Object.assign(key.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 0.5, far: 20 });
key.shadow.bias = -0.0005;
key.shadow.radius = 4;
scene.add(key);
const rim = new THREE.DirectionalLight(0xffeedd, 1.2);
rim.position.set(-3, 3, -5);
scene.add(rim);

// ---------- Physics ----------
const STEP = 1 / 960; // small step so a 34 m/s puck can't skip past a post
const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.81, 0) });
world.allowSleep = false;
// Broadphase: almost everything is static (the rink alone has ~190 colliders) and only the puck and
// a few props move, so test just the moving bodies against the rest by bounding box. The default
// tests every pair every substep (~18k pairs x 16 substeps a frame): most of the rink's frame time.
class MovingBroadphase extends CANNON.Broadphase {
  collisionPairs(w, p1, p2) {
    const bodies = w.bodies,
      n = bodies.length;
    for (let i = 0; i < n; i++) {
      const a = bodies[i];
      if (a.type !== CANNON.Body.DYNAMIC) continue;
      if (a.aabbNeedsUpdate) a.updateAABB();
      for (let j = 0; j < n; j++) {
        const b = bodies[j];
        // each dynamic pair once (lower index first); dynamic vs static always
        if (b === a || (b.type === CANNON.Body.DYNAMIC && j < i)) continue;
        if (!this.needBroadphaseCollision(a, b)) continue;
        if (b.aabbNeedsUpdate) b.updateAABB();
        if (a.aabb.overlaps(b.aabb)) {
          p1.push(a);
          p2.push(b);
        }
      }
    }
  }
}
world.broadphase = new MovingBroadphase();
world.broadphase.setWorld(world);
world.defaultContactMaterial.contactEquationStiffness = 1e8;
const M = {};
for (const n of [
  'ball',
  'puck',
  'carpet',
  'asphalt',
  'ice',
  'metal',
  'net',
  'tutor',
  'plastic',
  'boards',
  'kick',
  'glass',
])
  M[n] = new CANNON.Material(n);
const cm = (a, b, friction, restitution) => {
  const c = new CANNON.ContactMaterial(M[a], M[b], {
    friction,
    restitution,
    contactEquationStiffness: 1e8,
    contactEquationRelaxation: 3,
  });
  world.addContactMaterial(c);
  return c;
};
cm('ball', 'carpet', 0.6, 0.42);
cm('ball', 'asphalt', 0.5, 0.72);
cm('puck', 'carpet', 0.55, 0.08);
const puckAsphalt = cm('puck', 'asphalt', 0.5, 0.22); // friction drops on the shooting mat (onMat)
cm('puck', 'ice', 0.02, 0.15);
cm('ball', 'ice', 0.05, 0.6);
cm('plastic', 'ice', 0.05, 0.1);
// rink: each surface keeps a share of the puck's speed (see RINK_KEEP: the bounce is also capped
// there, since a hard hit pushed out of these deep colliders could leave faster than it came in)
const RINK_KEEP = { kick: 0.85, glass: 0.8, boards: 0.65 };
cm('puck', 'boards', 0.2, RINK_KEEP.boards);
cm('puck', 'kick', 0.15, RINK_KEEP.kick);
cm('puck', 'glass', 0.1, RINK_KEEP.glass);
cm('ball', 'boards', 0.3, 0.6);
cm('ball', 'kick', 0.3, 0.7);
cm('ball', 'glass', 0.2, 0.75);
cm('ball', 'metal', 0.1, 0.78);
cm('puck', 'metal', 0.12, 0.55);
cm('ball', 'tutor', 0.4, 0.45);
cm('puck', 'tutor', 0.3, 0.3);
cm('ball', 'plastic', 0.4, 0.5);
cm('plastic', 'carpet', 0.7, 0.1);
cm('ball', 'net', 0.9, 0.04);
cm('puck', 'net', 0.9, 0.02);
// rolling/sliding resistance per surface (cannon has no rolling friction)
const ROLL = {
  ball: { carpet: 2.2, asphalt: 0.35, ice: 0.1 },
  puck: { carpet: 3.5, asphalt: 1.5, ice: 0.04 },
};

// ---------- Textures ----------
// generated once per surface and reused for the rest of the session (cracks/specks stay put)
const texCache = {};
function floorTexture(kind) {
  return (texCache[kind] ||= makeFloorTexture(kind));
}
function makeFloorTexture(kind) {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const g = c.getContext('2d');
  const base = kind === 'carpet' ? [70, 58, 92] : [58, 60, 66];
  g.fillStyle = `rgb(${base})`;
  g.fillRect(0, 0, 1024, 1024);
  const img = g.getImageData(0, 0, 1024, 1024),
    d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (Math.random() - 0.5) * (kind === 'carpet' ? 38 : 60);
    const s = kind === 'asphalt' && Math.random() < 0.02 ? 60 : 0;
    d[i] += n + s;
    d[i + 1] += n + s;
    d[i + 2] += n + s;
  }
  g.putImageData(img, 0, 0);
  if (kind === 'asphalt') {
    g.strokeStyle = 'rgba(20,20,20,.6)';
    g.lineWidth = 3;
    for (let k = 0; k < 5; k++) {
      g.beginPath();
      let x = Math.random() * 1024,
        y = Math.random() * 1024;
      g.moveTo(x, y);
      for (let j = 0; j < 8; j++) {
        x += (Math.random() - 0.5) * 90;
        y += (Math.random() - 0.5) * 90;
        g.lineTo(x, y);
      }
      g.stroke();
    }
  }
  // radial alpha fade so the floor "floats" on the gradient
  const a = document.createElement('canvas');
  a.width = a.height = 1024;
  const ag = a.getContext('2d');
  const rg = ag.createRadialGradient(512, 512, 120, 512, 512, 512);
  rg.addColorStop(0, '#fff');
  rg.addColorStop(0.55, '#fff');
  rg.addColorStop(1, '#000');
  ag.fillStyle = rg;
  ag.fillRect(0, 0, 1024, 1024);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return { map: t, alphaMap: new THREE.CanvasTexture(a) };
}
function netTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.strokeStyle = '#fff';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(64, 64);
  g.moveTo(64, 0);
  g.lineTo(0, 64);
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// ---------- Audio (synthesized) ----------
let ac = null;
const audio = () => {
  if (!ac) {
    try {
      ac = new (window.AudioContext || window.webkitAudioContext)();
    } catch {}
  }
  if (ac?.state === 'suspended') ac.resume();
  return ac;
};
function dullPing(vol) {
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
  ].forEach(([f, amp, dur]) => {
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
function osc(type, f0, pts, dur, vol, filt) {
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
  let node = o;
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
const clipBuf = {};
function playClip(name, vol = 0.8) {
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
  s.buffer = clipBuf[name];
  g.gain.value = vol;
  s.connect(g).connect(a.destination);
  s.start();
  return true;
}
function warmClips() {
  for (const k of Object.keys(CLIPS)) if (!clipBuf[k]) playClip(k, 0);
}
const neighbourhood = {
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
    ].forEach(([f, amp, dur]) => osc('sine', f, [], dur, amp * 0.6));
    noise(1.2, 300, 0.35);
  },
  can() {
    noise(0.12, 220, 0.9);
    osc('sine', 110, [[0.2, 80]], 0.3, 0.5);
  },
};
function missReaction() {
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
  const pick = ['scream', 'cat', 'garage', 'can', null][Math.floor(Math.random() * 5)];
  if (pick) neighbourhood[pick]();
}
function swish(vol) {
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
function ping(vol, heavy = false) {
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
  ].forEach(([f, amp, dur]) => {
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
function noise(dur, freq, vol, type = 'lowpass') {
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
function drumThump(vol) {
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
let whistleAt = 0;
function whistle() {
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
function horn() {
  const a = audio();
  if (!a || S.muted.value || !S.hornOn.value) return;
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
let hintT;
function hideHint(ms) {
  clearTimeout(hintT);
  hintT = setTimeout(() => {
    const h = document.getElementById('hint');
    h.style.opacity = 0;
    setTimeout(() => (h.style.display = 'none'), 400);
  }, ms);
}
function nudgeHint() {
  const h = document.getElementById('hint');
  h.style.display = '';
  h.style.opacity = 1;
  hideHint(1000);
  h.animate(
    [{ transform: 'translateX(-8px)' }, { transform: 'translateX(8px)' }, { transform: 'none' }],
    { duration: 250 },
  );
}
const sfx = {
  // a foam target bursting: a dull pop and a spray of crumbs (bigger target, deeper pop)
  pop(r) {
    drumThump(0.35 + r * 1.2);
    noise(0.09, 1800, 0.45, 'bandpass');
    noise(0.25, 5000, 0.12, 'highpass');
  },
  shot(kind, v, slap) {
    noise(0.06, kind === 'puck' ? 2500 : 1200, 0.25 + v * 0.02);
    if (kind === 'puck') noise(0.02, 800, 0.5);
    if (slap) {
      noise(0.09, 3500, 0.9, 'highpass');
      noise(0.12, 220, 0.9);
    }
  },
  surface(kind, floor, v) {
    if (v < 0.4) return;
    noise(
      kind === 'puck' ? 0.025 : 0.05,
      floor === 'carpet' ? 500 : kind === 'puck' ? 2200 : 1100,
      Math.min(0.6, v * 0.08),
    );
  },
  thunk(v) {
    if (v < 0.3) return;
    noise(0.12, 180, Math.min(0.8, v * 0.09));
    noise(0.03, 900, Math.min(0.3, v * 0.03));
  },
  net(v) {
    if (v < 0.3) return;
    swish(0.025 + 0.07 * Math.min(1, v / 20));
  }, // basketball swish
};

// NHL net (kept for a later level), built to regulation proportions (metres): 72"×48" interior mouth, 2⅜" red front
// pipe; white rear frame: base flares to an 88" rear span 40" deep with 18" corner radii, a D-shaped top
// shelf 18.5" back, and a padded centre spine; off-white 1⅝" mesh with a 6" skirt along the base.
const NHL = {
  W: 1.8288,
  H: 1.2192,
  D: 1.016,
  rearW: 2.2352,
  cornerR: 0.4572,
  shelf: 0.4699,
  pipe: 0.0603 / 2,
  mesh: 0.0413,
  skirt: 0.1524,
};
let netBack = null; // (x,y) -> z of the back mesh, for the in-net containment
function buildPipeNet() {
  const P = (x, y, z) => new THREE.Vector3(x, y, z),
    r = NHL.pipe,
    rr = 0.02;
  const X = NHL.W / 2 + r,
    Y = NHL.H + r,
    D = NHL.D,
    RX = NHL.rearW / 2,
    CR = NHL.cornerR,
    rc = 0.16; // pipe centre lines
  const red = new THREE.MeshStandardMaterial({ color: 0xc8102e, metalness: 0.2, roughness: 0.3 });
  const white = new THREE.MeshStandardMaterial({ color: 0xf5f5f5, metalness: 0.1, roughness: 0.4 });
  const canvas = new THREE.MeshStandardMaterial({
    color: 0xeaeaea,
    roughness: 0.85,
    side: THREE.DoubleSide,
  });
  const mouth = new THREE.CurvePath();
  mouth.add(new THREE.LineCurve3(P(-X, 0, 0), P(-X, Y - rc, 0)));
  mouth.add(new THREE.QuadraticBezierCurve3(P(-X, Y - rc, 0), P(-X, Y, 0), P(-X + rc, Y, 0)));
  mouth.add(new THREE.LineCurve3(P(-X + rc, Y, 0), P(X - rc, Y, 0)));
  mouth.add(new THREE.QuadraticBezierCurve3(P(X - rc, Y, 0), P(X, Y, 0), P(X, Y - rc, 0)));
  mouth.add(new THREE.LineCurve3(P(X, Y - rc, 0), P(X, 0, 0)));
  // base: flare back and out from each post to the rear span, 18" corners, straight rear rail
  const by = rr,
    base = new THREE.CurvePath();
  base.add(new THREE.LineCurve3(P(-X, by, 0), P(-RX, by, -(D - CR))));
  base.add(
    new THREE.QuadraticBezierCurve3(P(-RX, by, -(D - CR)), P(-RX, by, -D), P(-RX + CR, by, -D)),
  );
  base.add(new THREE.LineCurve3(P(-RX + CR, by, -D), P(RX - CR, by, -D)));
  base.add(
    new THREE.QuadraticBezierCurve3(P(RX - CR, by, -D), P(RX, by, -D), P(RX, by, -(D - CR))),
  );
  base.add(new THREE.LineCurve3(P(RX, by, -(D - CR)), P(X, by, 0)));
  const wt = X - rc,
    kt = NHL.shelf / 0.75;
  const top = new THREE.CubicBezierCurve3(
    P(-wt, Y, 0),
    P(-wt * 0.8, Y, -kt),
    P(wt * 0.8, Y, -kt),
    P(wt, Y, 0),
  );
  const spine = new THREE.QuadraticBezierCurve3(
    top.getPoint(0.5),
    P(0, Y * 0.35, -D * 0.98),
    P(0, by, -D),
  );
  const pipe = (c, seg, rad, mat) => {
    const m = new THREE.Mesh(new THREE.TubeGeometry(c, seg, rad, 16, false), mat);
    m.castShadow = true;
    levelGroup.add(m);
  };
  pipe(mouth, 160, r, red);
  pipe(base, 140, rr, white);
  pipe(top, 60, rr, white);
  pipe(spine, 24, rr, white);
  pipe(spine, 24, 0.045, canvas); // padded spine
  for (let i = 0; i < 6; i++)
    pipeCyl(spine.getPoint(i / 6), spine.getPoint((i + 1) / 6), 0.045, 'isSpine');
  // physics: red posts + crossbar ring; white base thunks
  const cyl = (a, b, rad, flag) => {
    const len = a.distanceTo(b),
      mid = a.clone().add(b).multiplyScalar(0.5);
    const q = new THREE.Quaternion().setFromUnitVectors(P(0, 1, 0), b.clone().sub(a).normalize());
    addStatic(
      new CANNON.Cylinder(rad, rad, len, 12),
      new CANNON.Vec3(mid.x, mid.y, mid.z),
      'metal',
      new CANNON.Quaternion(q.x, q.y, q.z, q.w),
    )[flag] = true;
  };
  for (let i = 0; i < 24; i++) {
    const [a, b] = puckIron(mouth.getPoint(i / 24), mouth.getPoint((i + 1) / 24));
    cyl(a, b, r, 'isFrame');
  }
  for (let i = 0; i < 20; i++)
    cyl(base.getPoint(i / 20), base.getPoint((i + 1) / 20), rr + 0.01, 'isBase');
  // mesh between hoops (+ roof), and a 6" opaque skirt standing on the base rail
  const surface = (A, B, nu, nv, mat, repU, phys = true) => {
    const pos = [],
      uv = [],
      idx = [];
    for (let i = 0; i <= nu; i++) {
      const t = i / nu,
        a = A(t),
        b = B(t),
        span = a.distanceTo(b);
      for (let j = 0; j <= nv; j++) {
        const s = j / nv,
          p = a.clone().lerp(b, s);
        pos.push(p.x, p.y, p.z);
        uv.push(t * repU, (s * span) / NHL.mesh);
      }
    }
    for (let i = 0; i < nu; i++)
      for (let j = 0; j < nv; j++) {
        const a = i * (nv + 1) + j,
          b = a + nv + 1;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat);
    m.castShadow = true;
    levelGroup.add(m);
    if (!phys) return;
    const C = P(0, Y / 2, -D / 3),
      ex = new THREE.Vector3(),
      ey = new THREE.Vector3(),
      ez = new THREE.Vector3(),
      M4 = new THREE.Matrix4();
    for (let i = 0; i < nu; i += 2) {
      const t0 = i / nu,
        t1 = Math.min(1, (i + 2) / nu),
        p0 = A(t0),
        p1 = A(t1),
        p2 = B(t0),
        p3 = B(t1);
      const c = p0.clone().add(p1).add(p2).add(p3).multiplyScalar(0.25);
      if ([p0, p1, p2, p3].some((q) => q.z > -0.02 && q.y < Y - 0.05)) continue; // keep the goal mouth clear of net colliders
      ex.copy(p1).add(p3).sub(p0).sub(p2).multiplyScalar(0.5);
      const w = ex.length();
      if (w < 1e-4) continue;
      ex.normalize();
      ey.copy(p2).add(p3).sub(p0).sub(p1).multiplyScalar(0.5);
      const h = ey.length();
      ez.crossVectors(ex, ey).normalize();
      ey.crossVectors(ez, ex);
      if (ez.dot(c.clone().sub(C)) < 0) {
        ez.negate();
        ex.negate();
      }
      M4.makeBasis(ex, ey, ez);
      const q = new THREE.Quaternion().setFromRotationMatrix(M4);
      c.addScaledVector(ez, 0.03);
      addStatic(
        new CANNON.Box(new CANNON.Vec3(w / 2 + 0.01, h / 2, 0.03)),
        new CANNON.Vec3(c.x, c.y, c.z),
        'net',
        new CANNON.Quaternion(q.x, q.y, q.z, q.w),
      ).isNet = true;
    }
  };
  const nt = netTexture();
  nt.wrapS = nt.wrapT = THREE.RepeatWrapping;
  const netMat = new THREE.MeshStandardMaterial({
    color: 0xeaeaea,
    alphaMap: nt,
    transparent: true,
    side: THREE.DoubleSide,
    roughness: 0.85,
    depthWrite: false,
  });
  const baseLen = base.getLength();
  surface(
    (t) => top.getPoint(t),
    (t) => base.getPoint(t),
    48,
    8,
    netMat,
    baseLen / NHL.mesh,
  );
  surface(
    (t) => P(-wt + 2 * wt * t, Y, 0),
    (t) => top.getPoint(t),
    24,
    4,
    netMat,
    (2 * wt) / NHL.mesh,
  );
  surface(
    (t) => base.getPoint(t).setY(NHL.skirt),
    (t) => base.getPoint(t).setY(0.002),
    64,
    1,
    canvas,
    1,
    false,
  );
  // back-mesh depth lookup (inside the mouth): rear rail + corners at the floor, shelf at the top
  const tab = (c, n, keep) => {
    const a = [];
    for (let i = 0; i <= n; i++) {
      const p = c.getPoint(i / n);
      if (keep(p)) a.push([p.x, p.z]);
    }
    return a.sort((u, v) => u[0] - v[0]);
  };
  const tb = tab(base, 200, (p) => p.z < -(D - CR) - 1e-3),
    tt = tab(top, 64, () => true);
  const zAt = (T, x) => {
    if (x <= T[0][0]) return T[0][1];
    if (x >= T[T.length - 1][0]) return T[T.length - 1][1];
    for (let i = 1; i < T.length; i++)
      if (T[i][0] >= x) {
        const [x0, z0] = T[i - 1],
          [x1, z1] = T[i];
        return z0 + ((z1 - z0) * (x - x0)) / (x1 - x0 || 1);
      }
    return 0;
  };
  netBack = (x, y) => {
    const f = Math.min(1, Math.max(0, y / Y));
    return zAt(tb, x) * (1 - f) + (Math.abs(x) >= wt ? 0 : zAt(tt, x)) * f;
  };
}
// Driveway street-hockey goal (metres): 54"×44" interior mouth, 1.5" red tube throughout,
// 24" deep rectangular base with 5" rear corners, 10" flat top shelf, diagonal side braces,
// white 1.5" mesh, no skirt or spine.
const STREET = {
  W: 1.3716,
  H: 1.1176,
  D: 0.6096,
  pipe: 0.0381 / 2,
  cornerR: 0.1524,
  shelf: 0.3048,
  shelfR: 0.127,
  mesh: 0.0381,
};
function netSurface(A, B, nu, nv, mat, repU, cellV, C) {
  const P = (x, y, z) => new THREE.Vector3(x, y, z),
    pos = [],
    uv = [],
    idx = [];
  for (let i = 0; i <= nu; i++) {
    const t = i / nu,
      a = A(t),
      b = B(t),
      span = a.distanceTo(b);
    for (let j = 0; j <= nv; j++) {
      const s = j / nv,
        p = a.clone().lerp(b, s);
      pos.push(p.x, p.y, p.z);
      uv.push(t * repU, (s * span) / cellV);
    }
  }
  for (let i = 0; i < nu; i++)
    for (let j = 0; j < nv; j++) {
      const a = i * (nv + 1) + j,
        b = a + nv + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat);
  m.castShadow = true;
  levelGroup.add(m);
  const ex = new THREE.Vector3(),
    ey = new THREE.Vector3(),
    ez = new THREE.Vector3(),
    M4 = new THREE.Matrix4();
  for (let i = 0; i < nu; i++) {
    const t0 = i / nu,
      t1 = (i + 1) / nu,
      p0 = A(t0),
      p1 = A(t1),
      p2 = B(t0),
      p3 = B(t1);
    const c = p0.clone().add(p1).add(p2).add(p3).multiplyScalar(0.25);
    if ([p0, p1, p2, p3].some((q) => q.z > -0.02 && q.y < 2 * C.y - 0.05)) continue; // keep the goal mouth clear of net colliders
    ex.copy(p1).add(p3).sub(p0).sub(p2).multiplyScalar(0.5);
    const w = ex.length();
    if (w < 1e-4) continue;
    ex.normalize();
    ey.copy(p2).add(p3).sub(p0).sub(p1).multiplyScalar(0.5);
    const h = ey.length();
    ez.crossVectors(ex, ey).normalize();
    ey.crossVectors(ez, ex);
    if (ez.dot(c.clone().sub(C)) < 0) {
      ez.negate();
      ex.negate();
    }
    M4.makeBasis(ex, ey, ez);
    const q = new THREE.Quaternion().setFromRotationMatrix(M4);
    c.addScaledVector(ez, 0.03);
    addStatic(
      new CANNON.Box(new CANNON.Vec3(w / 2 + 0.01, h / 2, 0.03)),
      new CANNON.Vec3(c.x, c.y, c.z),
      'net',
      new CANNON.Quaternion(q.x, q.y, q.z, q.w),
    ).isNet = true;
  }
}
// the puck collides as a 3 cm sphere but is only 1.25 cm half-thick: lift the bar's collider by the
// difference so a puck that visibly clears the crossbar doesn't clip it (posts are unaffected)
function puckIron(a, b) {
  if (L.proj !== 'puck') return [a, b];
  const d = b.clone().sub(a),
    hf = Math.abs(d.x) / (d.length() || 1),
    lift = 0.0175 * hf;
  return [a.clone().setY(a.y + lift), b.clone().setY(b.y + lift)];
}
function pipeCyl(a, b, rad, flag) {
  const len = a.distanceTo(b),
    mid = a.clone().add(b).multiplyScalar(0.5);
  const q = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    b.clone().sub(a).normalize(),
  );
  addStatic(
    new CANNON.Cylinder(rad, rad, len, 12),
    new CANNON.Vec3(mid.x, mid.y, mid.z),
    'metal',
    new CANNON.Quaternion(q.x, q.y, q.z, q.w),
  )[flag] = true;
}
function buildStreetNet() {
  const P = (x, y, z) => new THREE.Vector3(x, y, z),
    S = STREET,
    r = S.pipe,
    X = S.W / 2 + r,
    Y = S.H + r,
    D = S.D,
    cR = S.cornerR,
    sh = S.shelf,
    bend = 0.06;
  const red = new THREE.MeshStandardMaterial({ color: 0xd91e2a, metalness: 0.15, roughness: 0.35 });
  const L3 = (a, b) => new THREE.LineCurve3(a, b),
    Q3 = (a, c, b) => new THREE.QuadraticBezierCurve3(a, c, b);
  const path = (...segs) => {
    const c = new THREE.CurvePath();
    segs.forEach((s) => c.add(s));
    return c;
  };
  const mouth = path(
    L3(P(-X, 0, 0), P(-X, Y - bend, 0)),
    Q3(P(-X, Y - bend, 0), P(-X, Y, 0), P(-X + bend, Y, 0)),
    L3(P(-X + bend, Y, 0), P(X - bend, Y, 0)),
    Q3(P(X - bend, Y, 0), P(X, Y, 0), P(X, Y - bend, 0)),
    L3(P(X, Y - bend, 0), P(X, 0, 0)),
  );
  const base = path(
    L3(P(-X, r, 0), P(-X, r, -(D - cR))),
    Q3(P(-X, r, -(D - cR)), P(-X, r, -D), P(-X + cR, r, -D)),
    L3(P(-X + cR, r, -D), P(X - cR, r, -D)),
    Q3(P(X - cR, r, -D), P(X, r, -D), P(X, r, -(D - cR))),
    L3(P(X, r, -(D - cR)), P(X, r, 0)),
  );
  const sR = S.shelfR,
    shelf = path(
      L3(P(-X, Y, 0), P(-X, Y, -(sh - sR))),
      Q3(P(-X, Y, -(sh - sR)), P(-X, Y, -sh), P(-X + sR, Y, -sh)),
      L3(P(-X + sR, Y, -sh), P(X - sR, Y, -sh)),
      Q3(P(X - sR, Y, -sh), P(X, Y, -sh), P(X, Y, -(sh - sR))),
      L3(P(X, Y, -(sh - sR)), P(X, Y, 0)),
    );
  const spine = Q3(P(0, Y, -sh), P(0, Y * 0.3, -D * 0.95), P(0, r, -D));
  const pipe = (c, seg) => {
    const m = new THREE.Mesh(new THREE.TubeGeometry(c, seg, r, 10, false), red);
    m.castShadow = true;
    levelGroup.add(m);
  };
  pipe(mouth, 60);
  pipe(base, 50);
  pipe(shelf, 40);
  pipe(spine, 16); // U shelf + single centre bar
  for (let i = 0; i < 6; i++)
    pipeCyl(spine.getPoint(i / 6), spine.getPoint((i + 1) / 6), r, 'isSpine');
  for (let i = 0; i < 16; i++) {
    const [a, b] = puckIron(mouth.getPoint(i / 16), mouth.getPoint((i + 1) / 16));
    pipeCyl(a, b, r, 'isFrame');
  }
  for (let i = 0; i < 12; i++)
    pipeCyl(base.getPoint(i / 12), base.getPoint((i + 1) / 12), r + 0.01, 'isBase');
  const nt = netTexture();
  nt.wrapS = nt.wrapT = THREE.RepeatWrapping;
  const mat = new THREE.MeshStandardMaterial({
    color: 0xf2f2f2,
    alphaMap: nt,
    transparent: true,
    side: THREE.DoubleSide,
    roughness: 0.9,
    depthWrite: false,
  });
  const C = P(0, Y / 2, -D / 2),
    lerp = (a, b) => (t) => a.clone().lerp(b, t);
  netSurface(
    (t) => shelf.getPoint(t),
    (t) => base.getPoint(t).setY(0),
    20,
    4,
    mat,
    shelf.getLength() / S.mesh,
    S.mesh,
    C,
  ); // sides+back draped shelf→base
  netSurface(
    lerp(P(-X, Y, 0), P(X, Y, 0)),
    lerp(P(-X, Y, -sh), P(X, Y, -sh)),
    4,
    1,
    mat,
    (2 * X) / S.mesh,
    S.mesh,
    C,
  ); // roof
  netBack = (x, y) => -(sh + (D - sh) * (1 - Math.min(1, Math.max(0, y / Y))));
}

// ---------- Level build ----------
let ring,
  L,
  groundBody,
  proj,
  projMesh,
  levelGroup,
  statics = [];
const state = {
  ...loadStats(),
  phase: 'ready',
  shotT: 0,
  scored: false,
  hitPost: false,
  crossed: false,
};
const raw = new Map(); // per-body material name

function clearLevel() {
  rotatingBoard = null;
  speedClock = null;
  if (levelGroup) scene.remove(levelGroup);
  for (const b of world.bodies.slice()) world.removeBody(b);
  statics = [];
}
function addStatic(shape, pos, mat, quat) {
  const b = new CANNON.Body({ mass: 0, material: M[mat] });
  b.addShape(shape);
  b.position.copy(pos);
  if (quat) b.quaternion.copy(quat);
  world.addBody(b);
  raw.set(b, mat);
  return b;
}
function buildLevel(i) {
  clearLevel();
  L = LEVELS[i];
  if (L.id === 'driveway' && S.nhlOn.value && !AD)
    L = { ...L, net: 'nhl', goalW: 1.8288, goalH: 1.2192, goalD: 1.016 }; // NHL net option
  document.getElementById('bg').style.background = L.bg;
  S.level.value = i;
  levelGroup = new THREE.Group();
  scene.add(levelGroup);

  // floor (the rink builds its own sheet of ice, lines and boards)
  if (L.floor === 'ice') buildRink();
  else buildFloor();
  groundBody = addStatic(
    new CANNON.Plane(),
    new CANNON.Vec3(0, 0, 0),
    L.floor,
    new CANNON.Quaternion().setFromEuler(-Math.PI / 2, 0, 0),
  );
  buildGoalAndProps();
}
function buildFloor() {
  const tex = floorTexture(L.floor),
    // basement: reaches the open side; elsewhere past the camera at the farthest spot, before it fades
    size = L.id === 'basement' ? 22 : 2 * (spotMax() * 0.55 + 7);
  tex.map.repeat.set(size / 3, size / 3);
  tex.map.wrapS = tex.map.wrapT = THREE.RepeatWrapping;
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(size / 2, 96),
    new THREE.MeshStandardMaterial({
      map: tex.map,
      // the round floor fades into the backdrop, except in the basement's closed room
      ...(L.id === 'basement' ? {} : { alphaMap: tex.alphaMap, transparent: true }),
      roughness: L.floor === 'carpet' ? 1 : 0.85,
    }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.z = L.id === 'basement' ? L.dist * 0.45 : spotMax() * 0.45;
  floor.receiveShadow = true;
  levelGroup.add(floor);
  if (L.floor === 'asphalt') {
    // painted crease-ish line
    const line = new THREE.Mesh(
      new THREE.PlaneGeometry(L.goalW + 0.4, 0.05),
      new THREE.MeshBasicMaterial({ color: 0xffd400 }),
    );
    line.rotation.x = -Math.PI / 2;
    line.position.y = 0.001;
    levelGroup.add(line);
    // the round floor fades out at its edge, which let the backdrop glow through under the garage:
    // solid asphalt under the back of the driveway, from the garage wall forward
    const apron = tex.map.clone();
    apron.needsUpdate = true;
    apron.repeat.set(20 / 3, 6 / 3);
    const back = new THREE.Mesh(
      new THREE.PlaneGeometry(20, 6),
      new THREE.MeshStandardMaterial({ map: apron, roughness: 0.85 }),
    );
    back.rotation.x = -Math.PI / 2;
    back.position.set(0, -0.002, -L.goalD - 2.6 + 3 - 0.2);
    back.receiveShadow = true;
    levelGroup.add(back);
  }
}
// goal frame & net, projectile, stick, props and camera for the current level
function buildGoalAndProps() {
  // goal frame: posts + crossbar (metal), back/bottom tubing
  const r = L.proj === 'ball' ? 0.018 : 0.03,
    W = L.goalW,
    H = L.goalH,
    D = L.goalD;
  const frameMat = new THREE.MeshStandardMaterial({
    color: L.frame,
    metalness: 0.6,
    roughness: 0.25,
  });
  const tube = (len, pos, axis, base) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 24), frameMat);
    m.position.copy(pos);
    if (axis === 'x') m.rotation.z = Math.PI / 2;
    if (axis === 'z') m.rotation.x = Math.PI / 2;
    m.castShadow = true;
    levelGroup.add(m);
    const q = new CANNON.Quaternion();
    if (axis === 'x') q.setFromEuler(0, 0, Math.PI / 2);
    if (axis === 'z') q.setFromEuler(Math.PI / 2, 0, 0);
    const b = addStatic(
      new CANNON.Cylinder(r, r, len, 16),
      new CANNON.Vec3(pos.x, pos.y, pos.z),
      'metal',
      q,
    );
    if (base) b.isBase = true;
    else b.isFrame = true; // base tubing sits under the mesh: thunk, not ping
  };
  const nt = netTexture();
  nt.repeat.set(W / 0.06, H / 0.06);
  const netMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    alphaMap: nt,
    transparent: true,
    side: THREE.DoubleSide,
    roughness: 1,
    depthWrite: false,
  });
  netBack = null;
  if (L.net === 'street') buildStreetNet();
  else if (L.net === 'nhl')
    buildPipeNet(); // NHL net saved for a later level
  else {
    tube(H, new THREE.Vector3(-W / 2, H / 2, 0), 'y');
    tube(H, new THREE.Vector3(W / 2, H / 2, 0), 'y');
    tube(W + 2 * r, new THREE.Vector3(0, H, 0), 'x');
    tube(W, new THREE.Vector3(0, r, -D), 'x', 1);
    tube(D, new THREE.Vector3(-W / 2, r, -D / 2), 'z', 1);
    tube(D, new THREE.Vector3(W / 2, r, -D / 2), 'z', 1);
    // back upright curve (simplified as angled bars from crossbar to back base)
    for (const sx of [-1, 1]) {
      const a = new THREE.Vector3((sx * W) / 2, H, 0),
        b = new THREE.Vector3((sx * W) / 2, r, -D);
      const len = a.distanceTo(b),
        mid = a.clone().add(b).multiplyScalar(0.5);
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.7, r * 0.7, len, 16), frameMat);
      m.position.copy(mid);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), a.clone().sub(b).normalize());
      m.castShadow = true;
      levelGroup.add(m);
    }
    const panel = (w, h, pos, rotY, rotX = 0) => {
      const tx = nt.clone();
      tx.repeat.set(w / 0.06, h / 0.06);
      tx.needsUpdate = true;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), netMat.clone());
      m.material.alphaMap = tx;
      m.position.copy(pos);
      m.rotation.set(rotX, rotY, 0);
      m.castShadow = true;
      levelGroup.add(m);
    };
    const slant = Math.hypot(H, D),
      ang = Math.atan2(D, H);
    panel(W, slant, new THREE.Vector3(0, H / 2, -D / 2), 0, ang); // back slanted
    panel(D, H, new THREE.Vector3(-W / 2, H / 2, -D / 2), Math.PI / 2); // sides (approx)
    panel(D, H, new THREE.Vector3(W / 2, H / 2, -D / 2), Math.PI / 2);
    // physics net: thick boxes
    const t = 0.05;
    addStatic(
      new CANNON.Box(new CANNON.Vec3(W / 2, slant / 2, t)),
      new CANNON.Vec3(0, H / 2 + t * Math.sin(ang), -D / 2 - t * Math.cos(ang)),
      'net',
      new CANNON.Quaternion().setFromEuler(ang, 0, 0),
    ).isNet = true; // top at crossbar, foot at back bar
    for (const sx of [-1, 1])
      addStatic(
        new CANNON.Box(new CANNON.Vec3(t, H / 2, D / 2)),
        new CANNON.Vec3(sx * (W / 2 + t), H / 2, -D / 2),
        'net',
      ).isNet = true;
    addStatic(
      new CANNON.Box(new CANNON.Vec3(W / 2, t, D / 2)),
      new CANNON.Vec3(0, H + t + r, -D / 2),
      'net',
    ).isNet = true;
  }

  // projectile
  const isBall = L.proj === 'ball';
  const pr = isBall ? 0.032 : 0.038,
    ph = 0.025;
  proj = new CANNON.Body({
    mass: isBall ? 0.035 : 0.17,
    material: M[L.proj],
    linearDamping: isBall ? 0.05 : 0.01,
    angularDamping: isBall ? 0.3 : 0.2,
  });
  // Puck: cannon's cylinder-vs-plane contact catches edges and flips it, so the puck collides with
  // iron/net as a sphere and its ice contact + attitude are handled in the puck postStep below.
  proj.addShape(new CANNON.Sphere(isBall ? pr : 0.03));
  if (!isBall) proj.collisionFilterMask = 1;
  groundBody.collisionFilterGroup = 2;
  proj.radius = pr;
  proj.restY = isBall ? pr : ph / 2;
  proj.kind = L.proj;
  world.addBody(proj);
  projMesh = isBall
    ? new THREE.Mesh(
        new THREE.SphereGeometry(pr, 32, 20),
        new THREE.MeshStandardMaterial({ color: 0xff7a00, roughness: 0.55 }),
      )
    : new THREE.Mesh(
        new THREE.CylinderGeometry(pr, pr, ph, 40),
        new THREE.MeshStandardMaterial({ color: 0x0b0b0b, roughness: 0.92 }), // vulcanised rubber: matte black
      );
  projMesh.castShadow = true;
  levelGroup.add(projMesh);
  ring = new THREE.Mesh(
    new THREE.RingGeometry(pr * 1.6, pr * 2.1, 48),
    new THREE.MeshBasicMaterial({
      color: L.id === 'rink' ? 0x205888 : 0xffffff, // white vanishes on the ice: Winterhawks navy there
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
    }),
  );
  ring.rotation.x = -Math.PI / 2;
  levelGroup.add(ring);
  proj.addEventListener('collide', onCollide);
  dino = null;
  spareStick = null;
  tutor = null;
  garage = null;
  mat = null;
  buildStick();
  // the dino and the loose props are options (the room itself always stays); the ad shows them all
  const dinoOn = S.dinoOn.value || !!AD,
    propsOn = S.propsOn.value || !!AD;
  if (L.id === 'basement') {
    buildBasementCorner();
    if (dinoOn) buildDino();
    if (propsOn) buildClutter();
  } else if (L.id === 'driveway') {
    buildGarage(-L.goalD - 2.6); // the house always stays; the tire leans on its wall
    if (propsOn) buildDrivewayClutter();
    if (S.matOn.value || AD) buildMat();
  }
  if (L.id !== 'basement' && S.tutorOn.value && !AD) buildTutor();
  buildTargets();
  buildSpeedClock();

  // camera
  const cz = L.dist + (isBall ? 1.4 : 2.2),
    cy = isBall ? 0.9 : 1.45;
  spot.r = Math.min(L.dist, spotMax());
  spot.a = 0;
  spot.bag = null;
  spot.bag0 = true;
  spot.cy = cy;
  spot.back = cz - L.dist;
  placeSpot();
}
// ---------- Stick: follows the finger, pivoting from the hands like a (left-handed) shooter ----------
let stick = null;
const HS = () => (S.hand.value === 'L' ? -1 : 1); // lefty = mirrored stick, hands on the other side
const finger = { x: 0, y: 0, on: false };
function woodTexture() {
  return (texCache.wood ||= makeWoodTexture());
}
function makeWoodTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#c8955a';
  g.fillRect(0, 0, 64, 512);
  for (let i = 0; i < 40; i++) {
    g.strokeStyle = `rgba(${(90 + Math.random() * 40) | 0},${(50 + Math.random() * 25) | 0},20,${0.15 + Math.random() * 0.25})`;
    g.lineWidth = 1 + Math.random() * 2;
    g.beginPath();
    let x = Math.random() * 64;
    g.moveTo(x, 0);
    for (let y = 0; y <= 512; y += 32) {
      x += (Math.random() - 0.5) * 3;
      g.lineTo(x, y);
    }
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
// Sketchfab "Hockey Stick" (grimren13, CC BY-NC 4.0): normalised to heel at origin, shaft up +Y,
// blade along +X (mirrored), 1 unit tall; we reskin it per level.
let stickGeo = null,
  stickLoaded;
const stickReady = new Promise((r) => (stickLoaded = r));
new GLTFLoader().load(
  stickUrl,
  (gl) => {
    let mesh = null;
    gl.scene.updateMatrixWorld(true);
    gl.scene.traverse((o) => {
      if (o.isMesh && !mesh) mesh = o;
    });
    if (!mesh) return;
    const geo = mesh.geometry.clone();
    geo.applyMatrix4(mesh.matrixWorld);
    geo.computeBoundingBox();
    const bb = geo.boundingBox,
      H = bb.max.y - bb.min.y,
      pos = geo.attributes.position;
    // blade is at the model's +Y end: sample everything but the blade (the shaft is one long box,
    // vertices only at its ends) for the shaft's centre line, then turn it over
    // origin = middle of the blade (bottom edge), so the puck sits mid-blade
    let x0 = 1e9,
      x1 = -1e9,
      z0 = 1e9,
      z1 = -1e9;
    for (let i = 0; i < pos.count; i++) {
      if (pos.getY(i) > bb.max.y - H * 0.1) {
        const x = pos.getX(i),
          z = pos.getZ(i);
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        z0 = Math.min(z0, z);
        z1 = Math.max(z1, z);
      }
    }
    geo.translate(-(x0 + x1) / 2, -bb.max.y, -(z0 + z1) / 2);
    geo.scale(-1 / H, -1 / H, 1 / H); // 180° about Z: blade down, toe along +X
    // planar UVs so a wood grain runs along the shaft
    const uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      uv[i * 2] = (pos.getX(i) + pos.getZ(i)) * 12;
      uv[i * 2 + 1] = pos.getY(i) * 3;
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.computeBoundingBox();
    stickGeo = geo;
    stickLoaded();
    if (L && levelGroup) {
      if (stick) levelGroup.remove(stick.g);
      buildStick();
      if (L.id === 'basement' && (S.propsOn.value || AD)) buildSpareStick();
    }
  },
  () => {},
);
function buildStick() {
  wake();
  if (stickGeo) return buildModelStick();
  const s = L.id === 'basement' ? 0.45 : 1,
    wood = L.id !== 'basement';
  const mat = wood
    ? new THREE.MeshStandardMaterial({ map: woodTexture(), roughness: 0.7 })
    : new THREE.MeshStandardMaterial({ color: 0x161616, roughness: 0.95, metalness: 0 });
  const tape = new THREE.MeshStandardMaterial({
    color: wood ? 0xf2f2f2 : 0x161616,
    roughness: 0.9,
  });
  const g = new THREE.Group(); // origin = blade heel; +Y up the shaft (unit length, scaled), blade along +X
  const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.032 * s, 1, 0.022 * s), mat);
  shaft.position.y = 0.5;
  shaft.castShadow = true;
  const shaftPivot = new THREE.Group();
  shaftPivot.add(shaft);
  g.add(shaftPivot);
  const knob = new THREE.Mesh(
    new THREE.BoxGeometry(0.036 * s, 0.08, 0.026 * s),
    new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 1 }),
  );
  knob.position.y = 0.96;
  shaftPivot.add(knob);
  // blade: heel + toe sections, toe curved toward the goal
  const bl = 0.3 * s,
    bh = 0.075 * s,
    bt = 0.012 * s;
  const heel = new THREE.Mesh(new THREE.BoxGeometry(bl * 0.6, bh, bt), tape);
  heel.position.set(bl * 0.3, bh / 2, 0);
  heel.castShadow = true;
  const toe = new THREE.Mesh(new THREE.BoxGeometry(bl * 0.45, bh, bt), tape);
  toe.position.set(bl * 0.6 + bl * 0.2, bh / 2, -bl * 0.04);
  toe.rotation.y = 0.25;
  toe.castShadow = true;
  const hosel = new THREE.Mesh(new THREE.BoxGeometry(0.03 * s, bh * 1.2, 0.02 * s), mat);
  hosel.position.set(0, bh * 0.6, 0);
  g.add(heel, toe, hosel);
  levelGroup.add(g);
  stick = { g, shaftPivot, s, bl, cur: new THREE.Vector3(), hands: new THREE.Vector3() };
  stickRest(true);
}
const _sx = new THREE.Vector3(),
  _sy = new THREE.Vector3(),
  _sz = new THREE.Vector3(),
  _sm = new THREE.Matrix4(),
  _gp = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0),
  _sr = new THREE.Raycaster(),
  _st = new THREE.Vector3();
function restBlade() {
  return spotPt(_st, -HS() * stick.bl * 0.55, 0, spot.r + proj.radius + 0.01);
} // just behind the puck's spot
function stickRest(snap) {
  if (stick && snap) stick.cur.copy(restBlade());
}
function updateStick() {
  if (!stick) return;
  const s = stick.s,
    rest = restBlade().clone();
  let target = rest,
    k = 0.1;
  if (finger.on) {
    _sr.setFromCamera(
      new THREE.Vector2((finger.x / innerWidth) * 2 - 1, -(finger.y / innerHeight) * 2 + 1),
      camera,
    );
    const hit = new THREE.Vector3();
    if (_sr.ray.intersectPlane(_gp, hit)) {
      hit.addScaledVector(spotRight(), -HS() * stick.bl * 0.55); // finger drives the middle of the blade
      // free sweep near the puck; further away the blade lifts (wind-up behind, follow-through ahead)
      const off = hit.sub(rest),
        R = 0.35 * s,
        dist = Math.hypot(off.x, off.z);
      if (dist > R) {
        // past the free zone the blade follows at 60%, out to an arm's reach and no further: a long
        // swipe to the top of the screen would otherwise drag it to the far wall (and through it, in
        // the basement), then let it drift back after the shot
        const ex = Math.min(dist - R, 0.7 * s);
        off.multiplyScalar((R + ex * 0.6) / dist);
        off.y = Math.min(0.5 * s, ex * 0.9);
      }
      target = rest.clone().add(off);
      k = 0.55;
    }
  }
  stick.cur.lerp(target, k);
  // hands: up, left and toward the camera, following the blade partway like real wrists/arms
  const sh = stick.shaft || 1,
    h = spotPt(stick.hands, -HS() * 0.5 * s * sh, 0.95 * s * sh, spot.r + 0.42 * s * sh)
      .sub(spotPt(_sp2, 0, 0, spot.r))
      .add(rest)
      .addScaledVector(_st.copy(stick.cur).sub(rest), 0.55);
  h.y = Math.max(h.y, stick.cur.y + 0.5 * s * sh);
  const heel = stick.cur,
    len = h.distanceTo(heel);
  _sy.copy(h).sub(heel).normalize(); // shaft axis
  _sx.copy(spotRight());
  _sx.addScaledVector(_sy, -_sx.dot(_sy)).normalize(); // blade stays as level as the lie allows
  _sz.crossVectors(_sx, _sy);
  _sm.makeBasis(_sx, _sy, _sz);
  stick.g.quaternion.setFromRotationMatrix(_sm);
  stick.g.position.copy(heel);
  if (stick.shaftPivot) stick.shaftPivot.scale.y = len;
}

let miniGeo = null;
function miniStickGeo() {
  if (miniGeo) return miniGeo;
  miniGeo = stickGeo.clone();
  const p = miniGeo.attributes.position,
    top = 0.13,
    k = 0.6;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    if (y > top) p.setY(i, top + (y - top) * k);
  }
  p.needsUpdate = true;
  miniGeo.computeVertexNormals();
  miniGeo.computeBoundingBox();
  return miniGeo;
}
// ---------- Stick skins ----------
// Each scene's stick finish, plus white tape from the toe back to about a fifth of the way from the heel. Everything that draws
// the model stick (in hand, the basement's spare, the menu icon) goes through stickSkin, so a new
// skin or tape colour shows up everywhere by changing it here.
export const SCENE_SKIN = { basement: 'composite', driveway: 'wood', rink: 'carbon' };
const TAPE = { color: 0xf4f4f0, from: 0.2, to: 0.925 }; // along the blade, heel 0 -> toe 1: bare heel, a sliver of toe
// the blade in the model's own coordinates (see the GLB loader: 1 unit tall, toe along +X): it curves
// from the heel, where it leaves the shaft, down to the toe; tape position is measured along that chord
const BLADE = { heel: [-0.056, 0.105], toe: [0.052, 0.006], top: 0.125 };
let carbonTex = null;
function carbonTexture() {
  if (carbonTex) return carbonTex;
  // 2x2 twill: tows alternate horizontal / vertical in a checkerboard, each with a soft sheen
  const N = 8,
    C = 32,
    c = document.createElement('canvas');
  c.width = c.height = N * C;
  const g = c.getContext('2d');
  for (let i = 0; i < N; i++)
    for (let j = 0; j < N; j++) {
      const horiz = (i + j) % 2 === 0,
        x = i * C,
        y = j * C,
        grd = horiz
          ? g.createLinearGradient(x, y, x, y + C)
          : g.createLinearGradient(x, y, x + C, y);
      grd.addColorStop(0, '#111215');
      grd.addColorStop(0.5, horiz ? '#6a6f78' : '#4a4e56');
      grd.addColorStop(1, '#111215');
      g.fillStyle = grd;
      g.fillRect(x, y, C, C);
      g.strokeStyle = 'rgba(0,0,0,.55)';
      g.lineWidth = 1.5;
      g.strokeRect(x + 0.5, y + 0.5, C - 1, C - 1);
    }
  carbonTex = new THREE.CanvasTexture(c);
  carbonTex.colorSpace = THREE.SRGBColorSpace;
  carbonTex.wrapS = carbonTex.wrapT = THREE.RepeatWrapping;
  // the model's UVs run 12/unit across the shaft and 3/unit along it: chunky ~1.5 cm checks both
  // ways, so the weave still reads at play distance
  carbonTex.repeat.set(0.7, 2.8);
  carbonTex.anisotropy = 8;
  return carbonTex;
}
function stickSkin(kind) {
  const common = { side: THREE.DoubleSide };
  const mat =
    kind === 'wood'
      ? new THREE.MeshStandardMaterial({ ...common, map: woodTexture(), roughness: 0.7 })
      : kind === 'carbon'
        ? new THREE.MeshPhysicalMaterial({
            ...common,
            map: carbonTexture(),
            roughness: 0.4,
            metalness: 0.25,
            clearcoat: 1,
            clearcoatRoughness: 0.15,
          })
        : new THREE.MeshStandardMaterial({ ...common, color: 0x161616, roughness: 0.95 });
  return withTape(mat);
}
// Tape, painted in the shader from the model-space position: no extra geometry or UVs needed.
function withTape(mat) {
  const [hx, hy] = BLADE.heel,
    [tx, ty] = BLADE.toe,
    dx = tx - hx,
    dy = ty - hy,
    l2 = dx * dx + dy * dy;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.tapeColor = { value: new THREE.Color(TAPE.color) };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObj;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vObj;\nuniform vec3 tapeColor;\nfloat tapeT; bool onTape;',
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        tapeT = dot(vObj.xy - vec2(${hx.toFixed(4)}, ${hy.toFixed(4)}), vec2(${dx.toFixed(4)}, ${dy.toFixed(4)})) / ${l2.toFixed(6)};
        onTape = vObj.y < ${BLADE.top.toFixed(3)} && tapeT > ${TAPE.from.toFixed(3)} && tapeT < ${TAPE.to.toFixed(3)};
        if (onTape) {
          // overlapping wraps: a faint darker seam every turn
          float seam = smoothstep(0.0, 0.08, abs(fract(tapeT * 22.0) - 0.5) - 0.42);
          diffuseColor.rgb = tapeColor * (0.93 - 0.12 * seam);
        }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nif (onTape) roughnessFactor = 0.9;',
      )
      .replace(
        '#include <metalnessmap_fragment>',
        '#include <metalnessmap_fragment>\nif (onTape) metalnessFactor = 0.0;',
      );
  };
  mat.customProgramCacheKey = () => 'tape';
  return mat;
}
function buildModelStick() {
  const s = L.id === 'basement' ? 0.45 : 1,
    wood = L.id !== 'basement', // full-size stick (wood or carbon) vs the basement mini-stick
    len = 1.6 * (wood ? 1 : 0.9); // mini: near full-size blade, shaft cut short below
  const mat = stickSkin(SCENE_SKIN[L.id]);
  // mini-stick: same blade & shaft scaled down, then the shaft (above the blade) cut shorter still
  const geo = wood ? stickGeo : miniStickGeo();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.scale.set(len * HS(), len, len);
  mesh.castShadow = true;
  mesh.visible = !AD?.bare;
  const g = new THREE.Group();
  g.add(mesh);
  levelGroup.add(g);
  stick = {
    g,
    shaftPivot: null,
    s: wood ? 1 : 0.9,
    shaft: wood ? 1 : 0.6,
    bl: 0,
    cur: new THREE.Vector3(),
    hands: new THREE.Vector3(),
  };
  stickRest(true);
}
/** A picture of the mini-stick in a skin (SCENE_SKIN) as a righty holds it (shaft leaning left, toe to the right),
 *  rendered once per page load on its own small canvas (a few ms, then the context is freed),
 *  with the same skin as the stick in hand. Resolves to a PNG data URL. */
const iconUrls = {};
export function stickIcon(kind = 'wood') {
  return (iconUrls[kind] ||= stickReady.then(() => {
    const W = 160,
      r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    r.setSize(W, W);
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    const sc = new THREE.Scene();
    sc.add(new THREE.HemisphereLight(0xffffff, 0x886666, 1.6));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(1, 2, 3);
    sc.add(key);
    const mesh = new THREE.Mesh(miniStickGeo(), stickSkin(kind));
    mesh.rotation.set(0.25, 0, 0.6); // lean the shaft left, tip the blade face toward us a little
    const g = new THREE.Group();
    g.add(mesh);
    sc.add(g);
    const box = new THREE.Box3().setFromObject(g),
      c = box.getCenter(new THREE.Vector3()),
      sz = box.getSize(new THREE.Vector3()),
      h = Math.max(sz.x, sz.y) * 0.51;
    const cam = new THREE.OrthographicCamera(c.x - h, c.x + h, c.y + h, c.y - h, -10, 10);
    r.render(sc, cam);
    const url = r.domElement.toDataURL('image/png');
    r.dispose();
    r.forceContextLoss();
    return url;
  }));
}
// ---------- Props: shooter tutor (driveway) & toy T-Rex (basement) ----------
let tutor = null,
  dino = null,
  dinoMesh = null;
// tutor holes in goal coords (x centre, y bottom, w, h); the board blocks everything else
function tutorHoles(W, H) {
  const s = 0.3,
    m = 0.035;
  // top corners are notched right out of the board: open to the crossbar above and the post beside
  const bw = W / 2 - 0.03,
    bh = H - 0.03,
    tw = bw - (W / 2 - m - s);
  return [
    { x: -bw + tw / 2, y: H - m - s, w: tw, h: bh - (H - m - s), k: 'top', oT: 1, oL: 1 },
    { x: bw - tw / 2, y: H - m - s, w: tw, h: bh - (H - m - s), k: 'top', oT: 1, oR: 1 },
    { x: -bw + tw / 2, y: 0, w: tw, h: 0.26, k: 'low', oL: 1 },
    { x: bw - tw / 2, y: 0, w: tw, h: 0.26, k: 'low', oR: 1 },
    { x: 0, y: 0, w: 0.28, h: 0.2, k: 'five' },
  ];
}
function buildTutor() {
  // board hangs just behind the posts & crossbar, inside the frame, so the iron stays exposed
  const W = L.goalW - 0.06,
    H = L.goalH - 0.03,
    Z = -0.045,
    T = 0.012,
    holes = tutorHoles(L.goalW, L.goalH);
  // texture: midnight-blue tarp with the WPG HKY puck logo (wpghockey.ca) between the holes
  const c = document.createElement('canvas'),
    S = 400;
  c.width = Math.round(S * W);
  c.height = Math.round(S * H);
  const g = c.getContext('2d');
  const X = (x) => (x + W / 2) * S,
    Y = (y) => (H - y) * S;
  g.fillStyle = '#191970';
  g.fillRect(0, 0, c.width, c.height);
  const logo = new Image(),
    lw = Math.min(0.62, W * 0.45) * S,
    lh = (lw * 77.333) / 100,
    lx = X(0) - lw / 2,
    ly = Y(H * 0.52) - lh / 2;
  logo.onload = () => {
    g.save();
    g.shadowColor = 'rgba(255,255,255,.55)';
    g.shadowBlur = S * 0.06;
    g.drawImage(logo, lx, ly, lw, lh);
    g.restore();
    tx.needsUpdate = true;
  };
  logo.src = logoUrl;
  for (const h of holes) {
    g.clearRect(X(h.x - h.w / 2), Y(h.y + h.h), h.w * S, h.h * S);
    g.strokeStyle = '#fff';
    g.lineWidth = 6;
    // trim each hole; floor-level holes are cut right out of the bottom edge (no lip under them)
    const x0 = X(h.x - h.w / 2),
      x1 = X(h.x + h.w / 2),
      y0 = Y(h.y),
      y1 = Y(h.y + h.h);
    const seg = (ax, ay, bx, by) => {
      g.beginPath();
      g.moveTo(ax, ay);
      g.lineTo(bx, by);
      g.stroke();
    };
    if (!h.oL) seg(x0, y0, x0, y1);
    if (!h.oR) seg(x1, y0, x1, y1);
    if (!h.oT) seg(x0, y1, x1, y1);
    if (h.y > 0) seg(x0, y0, x1, y0);
    if (h.y === 0) g.clearRect(x0 - 3, y0 - 4, x1 - x0 + 6, 8);
  }
  if (L.net === 'nhl') {
    // round the top corners to sit inside the curved pipe frame
    const R = 0.14 * S;
    g.globalCompositeOperation = 'destination-out';
    for (const [cx, dir] of [
      [R, -1],
      [c.width - R, 1],
    ]) {
      g.beginPath();
      g.moveTo(cx + dir * R, 0);
      g.lineTo(cx + dir * R, R);
      g.arc(cx, R, R, dir < 0 ? Math.PI : 0, -Math.PI / 2, dir < 0 ? false : true);
      g.closePath();
      g.fill();
    }
    g.globalCompositeOperation = 'source-over';
  }
  const tx = new THREE.CanvasTexture(c);
  tx.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(W, H),
    new THREE.MeshStandardMaterial({
      map: tx,
      alphaTest: 0.5,
      side: THREE.DoubleSide,
      roughness: 0.8,
    }),
  );
  m.position.set(0, H / 2, Z);
  m.castShadow = true;
  levelGroup.add(m);
  tutor = { Z, T, holes };
}
// Static box collider matching a box laid out in `obj`'s local frame (obj must already be placed)
function propBox(obj, hx, hy, hz, cx, cy, cz, mat, prop) {
  obj.updateMatrixWorld(true);
  const c = new THREE.Vector3(cx, cy, cz).applyMatrix4(obj.matrixWorld),
    q = obj.getWorldQuaternion(new THREE.Quaternion());
  const b = addStatic(
    new CANNON.Box(new CANNON.Vec3(hx, hy, hz)),
    new CANNON.Vec3(c.x, c.y, c.z),
    mat,
    new CANNON.Quaternion(q.x, q.y, q.z, q.w),
  );
  b.prop = prop;
  return b;
}
// ---------- Driveway clutter: a blue bin, a short fence with a tire leaning on it ----------
// Behind and wide of the net, outside every lane from the ±30° spots.
function buildDrivewayClutter() {
  const W = L.goalW / 2,
    D = L.goalD;
  // blue recycling bin, behind the net to the right
  {
    const blue = new THREE.MeshStandardMaterial({ color: 0x1f5fbf, roughness: 0.55 }),
      dark = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.9 }),
      g = new THREE.Group(),
      w = 0.58,
      d = 0.72,
      h = 1.0;
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), blue);
    body.position.y = h / 2 + 0.03;
    const lid = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, 0.05, d + 0.04), blue);
    lid.position.y = h + 0.055;
    const label = new THREE.Mesh(
      new THREE.PlaneGeometry(0.38, 0.38),
      new THREE.MeshStandardMaterial({ map: recycleTexture(), transparent: true }),
    );
    label.position.set(0, h * 0.62, d / 2 + 0.002);
    g.add(body, lid, label);
    for (const x of [-w / 2 + 0.06, w / 2 - 0.06]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.05, 20), dark);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(x, 0.08, -d / 2 + 0.06);
      g.add(wheel);
    }
    g.traverse((m) => m.isMesh && ((m.castShadow = true), (m.receiveShadow = true)));
    g.position.set(W + 1.0, 0, -D - 0.5);
    g.rotation.y = -0.35;
    levelGroup.add(g);
    propBox(g, w / 2, (h + 0.08) / 2, d / 2, 0, (h + 0.08) / 2, 0, 'plastic', 'bin');
  }
  // an old tire leaning on the garage wall, left of the door
  {
    const gz = -D - 2.6;
    // tire: torus leaning back against the siding
    const R0 = 0.3,
      tube = 0.1;
    const tire = new THREE.Mesh(
      new THREE.TorusGeometry(R0, tube, 16, 40),
      new THREE.MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.85 }),
    );
    const lean = 0.28,
      t = new THREE.Group();
    tire.castShadow = true;
    t.add(tire);
    tire.rotation.x = -lean; // top tipped back onto the wall
    tire.position.set(0, (R0 + tube) * Math.cos(lean), 0.2);
    t.position.set(-GARAGE_DOOR_W / 2 - 0.6, 0, gz);
    levelGroup.add(t);
    // collider: the tire as a ring (a hollow cylinder) of 16 boxes, open in the middle
    tire.updateMatrixWorld(true);
    const tp = new THREE.Vector3(),
      tq = new THREE.Quaternion();
    tire.getWorldPosition(tp);
    tire.getWorldQuaternion(tq);
    const body = new CANNON.Body({ mass: 0, material: M.plastic }),
      N = 16,
      seg = (R0 * 2 * Math.PI) / N / 2 + 0.01;
    for (let k = 0; k < N; k++) {
      const a = (k / N) * Math.PI * 2;
      const q = new CANNON.Quaternion();
      q.setFromAxisAngle(new CANNON.Vec3(0, 0, 1), a);
      // torus lies in its local XY plane: tread band tangent to the ring, tube-thick, tire-wide
      body.addShape(
        new CANNON.Box(new CANNON.Vec3(tube, seg, tube)),
        new CANNON.Vec3(Math.cos(a) * R0, Math.sin(a) * R0, 0),
        q,
      );
    }
    body.position.set(tp.x, tp.y, tp.z);
    body.quaternion.set(tq.x, tq.y, tq.z, tq.w);
    body.prop = 'rubber';
    world.addBody(body);
  }
}
// ---------- Basement corner: beige drywall behind the net and down the left side, white baseboards ----------
// The side wall stops 0.6 m out, short of where the 30°-left lane gets near it.
const BASEMENT_SIDE = -1.5, // left wall
  BASEMENT_RIGHT = 3, // right wall: twice as far from the net as the left
  BASEMENT_FRONT = 7.6, // how far back past the camera the right wall and ceiling run (furthest camera: z = 6.2)
  BASEMENT_NOOK = 0.6, // where the short left wall ends and the wall across to the left begins
  BASEMENT_OPEN = -7, // how far that wall runs left, into the rest of the basement
  BASEMENT_H = 2.59; // 8.5 ft ceiling
function buildBasementCorner() {
  // the corner behind the net on the left, the right wall twice as far from the net and running back
  // past the camera, the room opening out to the left past a short left wall, and a white drywall
  // ceiling at 8.5 ft. Every surface is solid (balls bounce off them all).
  const back = -L.goalD - 0.65,
    side = BASEMENT_SIDE,
    right = BASEMENT_RIGHT,
    front = BASEMENT_FRONT,
    h = BASEMENT_H;
  const paint = new THREE.MeshStandardMaterial({ color: 0xd8c8a6, roughness: 0.95 }),
    trim = new THREE.MeshStandardMaterial({ color: 0xf7f6f1, roughness: 0.5 });
  // in: which way the wall's room side faces (+1 toward +x / +z, -1 the other way)
  const wall = (cx, cz, len, alongX, inn) => {
    const m = new THREE.Mesh(
      alongX ? new THREE.BoxGeometry(len, h, 0.12) : new THREE.BoxGeometry(0.12, h, len),
      paint,
    );
    m.position.set(cx, h / 2, cz);
    m.receiveShadow = true;
    levelGroup.add(m);
    // baseboard: a tall flat board with a rounded cap on top
    const off = 0.07 * inn,
      bb = new THREE.Mesh(
        alongX ? new THREE.BoxGeometry(len, 0.11, 0.02) : new THREE.BoxGeometry(0.02, 0.11, len),
        trim,
      ),
      cap = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, len, 8), trim);
    if (alongX) {
      bb.position.set(cx, 0.055, cz + off);
      cap.rotation.z = Math.PI / 2;
      cap.position.set(cx, 0.112, cz + off - 0.002 * inn);
    } else {
      bb.position.set(cx + off, 0.055, cz);
      cap.rotation.x = Math.PI / 2;
      cap.position.set(cx + off - 0.002 * inn, 0.112, cz);
    }
    bb.receiveShadow = true;
    levelGroup.add(bb, cap);
    const b = addStatic(
      new CANNON.Box(
        alongX ? new CANNON.Vec3(len / 2, h / 2, 0.08) : new CANNON.Vec3(0.08, h / 2, len / 2),
      ),
      new CANNON.Vec3(cx, h / 2, cz),
      'tutor',
    );
    b.prop = 'wood';
  };
  // plan view: the net's corner is a short alcove; past the short left wall the room opens out to
  // the left (a wall runs across from its end), while the right wall runs back past the camera
  const nook = BASEMENT_NOOK,
    open = BASEMENT_OPEN;
  wall((side + right) / 2, back - 0.06, right - side, true, 1); // behind the net
  wall(side - 0.06, (back + nook) / 2, nook - back, false, 1); // the short left wall
  wall((open + side) / 2 - 0.06, nook + 0.06, side - open + 0.12, true, 1); // across to the left
  wall(right + 0.06, (back + front) / 2, front - back, false, -1); // down the right
  wall(open - 0.06, (nook + front) / 2, front - nook, false, 1); // far end of the open side, rarely seen
  // ceiling: white painted drywall, faint sheet seams every 4 ft across the room
  const W = right - open,
    D = front - back,
    c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#f3f2ee';
  g.fillRect(0, 0, 256, 512);
  g.strokeStyle = 'rgba(0,0,0,.05)';
  g.lineWidth = 2;
  const seams = Math.round(D / 1.22);
  for (let i = 1; i < seams; i++) {
    g.beginPath();
    g.moveTo(0, (i / seams) * 512);
    g.lineTo(256, (i / seams) * 512);
    g.stroke();
  }
  const ct = new THREE.CanvasTexture(c);
  ct.colorSpace = THREE.SRGBColorSpace;
  const ceil = new THREE.Mesh(
    new THREE.PlaneGeometry(W, D),
    // unlit: the scene's lights sit above it, so a lit material came out dark brown underneath;
    // a touch below white reads as a white ceiling in a room lit from it
    new THREE.MeshBasicMaterial({ map: ct, color: 0xd6d5d0 }),
  );
  ceil.rotation.x = Math.PI / 2; // facing down
  ceil.position.set((open + right) / 2, h, (back + front) / 2);
  levelGroup.add(ceil);
  const cb = addStatic(
    new CANNON.Box(new CANNON.Vec3(W / 2, 0.08, D / 2)),
    new CANNON.Vec3((open + right) / 2, h + 0.08, (back + front) / 2),
    'tutor',
  );
  cb.prop = 'wood';
  buildTv(back, (side + right) / 2, h);
}
let screenEnvTex = null;
function screenEnv() {
  if (!screenEnvTex) {
    const pm = new THREE.PMREMGenerator(renderer);
    screenEnvTex = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    pm.dispose();
  }
  return screenEnvTex;
}
// A flat-screen on the back wall, centred in the alcove (right of the net), top ~35 cm under the
// ceiling, tilted down a little on its mount. Off: a glossy black panel. Balls bounce off it.
// Sized by its diagonal in inches (16:9), so a bigger set (say, as the player advances) is just a
// different TV_INCHES.
const TV_INCHES = 70;
function buildTv(wallZ, cx, ceilH, inches = TV_INCHES) {
  const diag = inches * 0.0254,
    bezel = 0.012,
    W = diag * (16 / Math.hypot(16, 9)) + 2 * bezel, // 70": 1.55 x 0.87 m picture
    H = diag * (9 / Math.hypot(16, 9)) + 2 * bezel,
    T = 0.045,
    tilt = 0.14, // ~8° down
    top = ceilH - 0.35,
    // bottom edge 6 cm off the wall on the mount, the top leaning out so the screen faces down
    cy = top - (H / 2) * Math.cos(tilt),
    cz = wallZ + 0.06 + T / 2 + (H / 2) * Math.sin(tilt);
  const g = new THREE.Group();
  g.position.set(cx, cy, cz);
  g.rotation.x = tilt; // top out from the wall, face looking down into the room
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(W, H, T),
    new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.5, metalness: 0.3 }),
  );
  body.castShadow = true;
  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(W - 0.02, H - 0.02),
    new THREE.MeshPhysicalMaterial({
      color: 0x050506,
      roughness: 0.08,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.04,
      reflectivity: 0.6,
      envMap: screenEnv(), // a soft generic room to reflect, so the gloss reads
      envMapIntensity: 0.35,
    }),
  );
  screen.position.z = T / 2 + 0.001;
  // wall mount: a short dark arm from the wall to the back of the set
  const arm = new THREE.Mesh(
    new THREE.BoxGeometry(0.3, 0.2, 0.06),
    new THREE.MeshStandardMaterial({ color: 0x222224, roughness: 0.6 }),
  );
  arm.position.set(cx, top - 0.2, wallZ + 0.03);
  g.add(body, screen);
  levelGroup.add(g, arm);
  const b = addStatic(
    new CANNON.Box(new CANNON.Vec3(W / 2, H / 2, T / 2)),
    new CANNON.Vec3(cx, cy, cz),
    'plastic',
    new CANNON.Quaternion().setFromEuler(tilt, 0, 0),
  );
  b.prop = 'tv'; // a hit gets its own card (CARDS.tv) and a hollow plastic thock
}
// ---------- Rink: NHL dimensions, goal line at z = 0 ----------
// End boards 11 ft behind the goal line, 85 ft wide, 28 ft corner radius. Boards are 42 in high
// with a yellow kick plate along the bottom and plexiglass above.
const RINK = {
  halfW: 12.954,
  end: -3.353,
  cornerR: 8.534,
  far: 26,
  boardH: 1.067,
  kickH: 0.25,
  glassH: 1.8,
};
function buildRink() {
  const { halfW, end, cornerR, far, boardH, kickH, glassH } = RINK,
    cx = halfW - cornerR,
    cz = end + cornerR;
  // outline of the ice: far side straight, near end rounded
  const pts = [];
  const N = 16;
  pts.push([-halfW, far]);
  for (let k = 0; k <= N; k++) {
    const a = Math.PI - (k / N) * (Math.PI / 2); // 180° -> 90°: left side round to the end boards
    pts.push([-cx + Math.cos(a) * cornerR, cz - Math.sin(a) * cornerR]);
  }
  for (let k = 0; k <= N; k++) {
    const a = Math.PI / 2 - (k / N) * (Math.PI / 2); // 90° -> 0°: end boards round to the right side
    pts.push([cx + Math.cos(a) * cornerR, cz - Math.sin(a) * cornerR]);
  }
  pts.push([halfW, far]);
  // ice sheet (shape in x / -z, laid flat)
  const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
  const geo = new THREE.ShapeGeometry(shape, 24),
    uv = geo.attributes.uv,
    pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++)
    uv.setXY(i, (pos.getX(i) + halfW) / (2 * halfW), 1 - (-pos.getY(i) - end) / (far - end));
  const ice = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({ map: rinkTexture(), roughness: 0.25, metalness: 0.05 }),
  );
  ice.rotation.x = -Math.PI / 2;
  ice.receiveShadow = true;
  levelGroup.add(ice);
  buildRinkMarkings();
  // boards, kick plate and glass: one panel per outline segment, each with its own collider
  const white = new THREE.MeshStandardMaterial({ color: 0xf4f5f2, roughness: 0.45 }),
    yellow = new THREE.MeshStandardMaterial({ color: 0xf2c200, roughness: 0.5 }),
    cap = new THREE.MeshStandardMaterial({ color: 0x2a2f36, roughness: 0.6 }),
    stanchion = new THREE.MeshStandardMaterial({
      color: 0x9aa3ad,
      roughness: 0.35,
      metalness: 0.7,
    }),
    glass = new THREE.MeshPhysicalMaterial({
      color: 0xe8f4ff,
      roughness: 0.05,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    T = 0.12;
  const panel = (ax, az, bx, bz) => {
    const len = Math.hypot(bx - ax, bz - az) + 0.02,
      mx = (ax + bx) / 2,
      mz = (az + bz) / 2,
      yaw = Math.atan2(-(bz - az), bx - ax),
      // (nx, nz) is the outward normal; push each panel out by half its thickness so the inner
      // face (the group's local +z) sits on the outline
      nx = (bz - az) / (len - 0.02),
      nz = -(bx - ax) / (len - 0.02),
      ox = mx + (nx * T) / 2,
      oz = mz + (nz * T) / 2;
    const g = new THREE.Group();
    g.position.set(ox, 0, oz);
    g.rotation.y = yaw;
    const part = (h, y0, mat) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(len, h, T), mat);
      m.position.y = y0 + h / 2;
      m.receiveShadow = true;
      g.add(m);
    };
    part(kickH, 0, yellow);
    part(boardH - kickH, kickH, white);
    const c = new THREE.Mesh(new THREE.BoxGeometry(len, 0.05, T + 0.06), cap);
    c.position.y = boardH + 0.025;
    g.add(c);
    const gl = new THREE.Mesh(new THREE.BoxGeometry(len, glassH, 0.015), glass);
    gl.position.y = boardH + 0.05 + glassH / 2;
    g.add(gl);
    // stanchions: slim metal posts holding the glass, at each end of the run and every ~1.8 m
    const nPosts = Math.max(1, Math.round(len / 1.8));
    for (let k = 0; k <= nPosts; k++) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.045, glassH, 0.06), stanchion);
      post.position.set(-len / 2 + (k / nPosts) * len, boardH + 0.05 + glassH / 2, 0);
      post.castShadow = true;
      g.add(post);
    }
    levelGroup.add(g);
    // colliders, deep behind the face so nothing pushes through
    const deep = 0.4;
    propBox(g, len / 2, kickH / 2, deep, 0, kickH / 2, -deep + T / 2, 'kick', 'boards');
    propBox(
      g,
      len / 2,
      (boardH - kickH) / 2 + 0.03,
      deep,
      0,
      kickH + (boardH - kickH) / 2 + 0.03,
      -deep + T / 2,
      'boards',
      'boards',
    );
    propBox(
      g,
      len / 2,
      glassH / 2,
      deep,
      0,
      boardH + 0.05 + glassH / 2,
      -deep + T / 2,
      'glass',
      'glass',
    );
  };
  for (let i = 0; i < pts.length - 1; i++) panel(...pts[i], ...pts[i + 1]);
  // dasher-board ads either side of the net. Left: Pinger's own (pingerhockey.app). Right: WPG HKY
  // and the Winterhawks take turns, swapping every BOARD_ROTATE shots. The menu pictures and the
  // ad (?ad mode) always show Pinger and WPG HKY.
  const adH = boardH - kickH - 0.12,
    board = (x, w, ad) => {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(w, adH),
        new THREE.MeshStandardMaterial({ map: adTexture(w / adH, ad), roughness: 0.5 }),
      );
      m.position.set(x, kickH + 0.05 + adH / 2, end + 0.003);
      levelGroup.add(m);
      return m;
    };
  board(-2.6, 3.2, BOARD_ADS.pinger);
  // a touch narrower and pushed out to where the straight boards end, so the net doesn't hide the
  // logo from straight on (0 degrees)
  const rw = 3.0,
    right = board(4.43 - 1.5, rw, BOARD_ADS.wpg);
  rotatingBoard = {
    mesh: right,
    maps: [right.material.map, adTexture(rw / adH, BOARD_ADS.hawks)],
    i: 0,
  };
  showRotatingAd();
}
const BOARD_ROTATE = 15,
  BOARD_ADS = {
    // the full Pinger nameplate, centred, with the address under it
    pinger: {
      plate: '/logo/pinger-nameplate.png',
      plateCrop: [49, 75, 1502, 303], // the plate itself, without the png's transparent margin
      plateAspect: 1502 / 303,
      url: 'pingerhockey.app',
      titleColor: '#10233f',
    },
    wpg: {
      logo: logoUrl,
      logoAspect: 100 / 77.333,
      title: 'WPG HKY',
      titleColor: '#191970',
      sub: 'Winnipeg hockey standings',
      url: 'wpghockey.ca',
    },
    hawks: { logo: hawksUrl, logoAspect: 803 / 1024, title: 'WINTERHAWKS', titleColor: '#d71920' },
  };
let rotatingBoard = null;
// Shot-speed clock: a radar sign with red seven-segment digits. Shows the last shot as "80 km/h",
// then the same shot in mph, swapping every CLOCK_SWAP ms. Rink and driveway: on a little tripod on
// the ground behind the net, off the left post. (Basement: none for now.)
const CLOCK_SWAP = 2200;
let speedClock = null; // { tex, g, c, ms, mph }
// segments a..g (a top, b top-right, c bottom-right, d bottom, e bottom-left, f top-left, g middle)
const SEGS = {
  0: 'abcdef',
  1: 'bc',
  2: 'abdeg',
  3: 'abcdg',
  4: 'bcfg',
  5: 'acdfg',
  6: 'acdefg',
  7: 'abc',
  8: 'abcdefg',
  9: 'abcdfg',
  '-': 'g',
};
function drawDigit(g, ch, x, y, w, h) {
  const t = w * 0.2, // segment thickness
    hh = h / 2,
    on = SEGS[ch] ?? '',
    seg = (k, x0, y0, horiz, len) => {
      g.fillStyle = on.includes(k) ? '#ff2a1a' : 'rgba(255,40,26,0.07)';
      g.shadowColor = on.includes(k) ? '#ff3020' : 'transparent';
      g.shadowBlur = on.includes(k) ? t * 0.9 : 0;
      const e = t / 2;
      g.beginPath();
      if (horiz) {
        g.moveTo(x0, y0);
        g.lineTo(x0 + e, y0 - e);
        g.lineTo(x0 + len - e, y0 - e);
        g.lineTo(x0 + len, y0);
        g.lineTo(x0 + len - e, y0 + e);
        g.lineTo(x0 + e, y0 + e);
      } else {
        g.moveTo(x0, y0);
        g.lineTo(x0 + e, y0 + e);
        g.lineTo(x0 + e, y0 + len - e);
        g.lineTo(x0, y0 + len);
        g.lineTo(x0 - e, y0 + len - e);
        g.lineTo(x0 - e, y0 + e);
      }
      g.closePath();
      g.fill();
    };
  const gap = t * 0.12,
    l = x + t / 2,
    r = x + w - t / 2;
  seg('a', l + gap, y + t / 2, true, r - l - 2 * gap);
  seg('g', l + gap, y + hh, true, r - l - 2 * gap);
  seg('d', l + gap, y + h - t / 2, true, r - l - 2 * gap);
  seg('f', l, y + t / 2 + gap, false, hh - t / 2 - 2 * gap);
  seg('b', r, y + t / 2 + gap, false, hh - t / 2 - 2 * gap);
  seg('e', l, y + hh + gap, false, hh - t / 2 - 2 * gap);
  seg('c', r, y + hh + gap, false, hh - t / 2 - 2 * gap);
  g.shadowBlur = 0;
}
function drawClock() {
  const k = speedClock;
  if (!k) return;
  const { g, c } = k,
    W = c.width,
    H = c.height;
  g.fillStyle = '#060606';
  g.fillRect(0, 0, W, H);
  const mph = k.mph,
    v = k.ms == null ? null : Math.round(k.ms * (mph ? 2.23694 : 3.6)),
    s = v == null ? '---' : String(Math.min(v, 999)).padStart(3, ' ');
  // three big digits on the left, the unit beside them
  const dw = H * 0.4,
    dh = H * 0.72,
    y = (H - dh) / 2;
  for (let i = 0; i < 3; i++)
    drawDigit(g, s[i] === ' ' ? null : s[i], H * 0.08 + i * dw * 1.22, y, dw, dh);
  // both units stacked on the right, km/h over mph: the one showing is lit, the other dim, so the
  // light ping-pongs up and down as the reading swaps
  const ux = H * 0.08 + 3 * dw * 1.22 + H * 0.04,
    uw = W - ux - H * 0.05;
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  [
    ['km/h', !mph, H * 0.3],
    ['mph', mph, H * 0.72],
  ].forEach(([label, lit, cy]) => {
    let fs = H * 0.38;
    g.font = `800 ${fs}px Archivo, system-ui, sans-serif`;
    const tw = g.measureText(label).width;
    if (tw > uw) {
      fs *= uw / tw;
      g.font = `800 ${fs}px Archivo, system-ui, sans-serif`;
    }
    g.fillStyle = lit ? '#ff2a1a' : 'rgba(255,40,26,0.12)';
    g.shadowColor = lit ? '#ff3020' : 'transparent';
    g.shadowBlur = lit ? H * 0.05 : 0;
    g.fillText(label, ux, cy);
  });
  g.shadowBlur = 0;
  k.tex.needsUpdate = true;
}
function buildSpeedClock() {
  speedClock = null;
  if (L.id !== 'rink' && L.id !== 'driveway') return;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 200;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const rink = L.id === 'rink',
    w = rink ? 0.75 : 0.6, // screen width (m)
    h = (w * c.height) / c.width,
    bezel = w * 0.06,
    grp = new THREE.Group(),
    plastic = new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.55, metalness: 0.2 });
  const box = new THREE.Mesh(
    new THREE.BoxGeometry(w + 2 * bezel, h + 2 * bezel, w * 0.12),
    plastic,
  );
  box.castShadow = true;
  grp.add(box);
  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }),
  );
  screen.position.z = w * 0.06 + 0.001;
  grp.add(screen);
  // on a tripod on the ground behind the net, off the left post so the net doesn't hide it,
  // turned a little to face the shooter. It can be knocked over; it's stood back up for the next shot
  const legH = rink ? 0.12 : 0.3,
    // rink: out to the left and up past the goal line, so it sits below the Pinger board, not over it
    x = rink ? -(L.goalW / 2 + 0.7) : -(L.goalW / 2 + 0.5),
    rot = -Math.atan2(x, L.dist) * 0.8,
    z = rink ? 0.5 : -L.goalD - 1.1,
    cy = legH + 0.05 + h / 2 + bezel;
  const metal = new THREE.MeshStandardMaterial({
    color: 0x1a1a1a,
    roughness: 0.4,
    metalness: 0.5,
  });
  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.07, 12), metal);
  head.position.y = -h / 2 - bezel - 0.035;
  grp.add(head);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 2,
      spread = 0.2,
      top = new THREE.Vector3(0, -h / 2 - bezel - 0.06, 0),
      foot = new THREE.Vector3(Math.cos(a) * spread, -cy, Math.sin(a) * spread),
      len = top.distanceTo(foot);
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.03, len, 0.025), metal);
    leg.position.copy(top).add(foot).multiplyScalar(0.5);
    leg.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      top.clone().sub(foot).normalize(),
    );
    leg.castShadow = true;
    grp.add(leg);
  }
  // the body: the display box up top and a wide thin pad where the feet are, so it stands but tips
  const body = new CANNON.Body({
    mass: 1.2,
    material: M.plastic,
    angularDamping: 0.2,
    linearDamping: 0.05,
  });
  body.addShape(new CANNON.Box(new CANNON.Vec3(w / 2 + bezel, h / 2 + bezel, w * 0.06)));
  body.addShape(
    new CANNON.Box(new CANNON.Vec3(0.17, 0.01, 0.17)),
    new CANNON.Vec3(0, -cy + 0.01, 0),
  );
  body.home = new CANNON.Vec3(x, cy + 0.001, z);
  body.homeRot = rot;
  body.halfW = w / 2 + bezel;
  world.addBody(body);
  body.addEventListener('collide', (e) => {
    if (e.body !== proj) return;
    const v = Math.abs(e.contact.getImpactVelocityAlongNormal());
    if (v > 0.3) noise(0.06, 700, Math.min(0.7, v * 0.05), 'bandpass');
    markImpact();
  });
  levelGroup.add(grp);
  speedClock = {
    tex,
    g: c.getContext('2d'),
    c,
    mesh: grp,
    body,
    ms: AD ? 80 / 3.6 : null,
    mph: false,
  };
  resetClock();
  drawClock();
  document.fonts?.load(`800 40px Archivo`).then(() => drawClock());
}
// stood back up where it was (the reading stays: it still shows the last shot)
const _clkV = new THREE.Vector3(),
  _clkCam = new THREE.PerspectiveCamera();
function resetClock() {
  const b = speedClock?.body;
  if (!b) return;
  // home is in the shooter's frame: turned with the shooting spot, it stays in the same place on
  // screen (left of the net) from every angle
  // and on narrow (phone) screens it's slid in toward the net until it's back on screen
  const c = Math.cos(spot.a),
    sn = Math.sin(spot.a),
    h = b.home,
    at = (x) => _clkV.set(x * c + h.z * sn, h.y, -x * sn + h.z * c);
  _clkCam.copy(camera);
  _clkCam.position.copy(camHome);
  _clkCam.lookAt(camTarget);
  _clkCam.updateMatrixWorld();
  const edge = (x) => at(x - b.halfW).project(_clkCam).x, // the clock's left edge on screen
    xIn = -(L.goalW / 2 + b.halfW + 0.1); // nearest it can come: beside the left post
  let x = h.x;
  if (edge(x) < -0.96) {
    let lo = x,
      hi = xIn;
    for (let i = 0; i < 20; i++) {
      const m = (lo + hi) / 2;
      if (edge(m) < -0.96) lo = m;
      else hi = m;
    }
    x = hi;
  }
  b.position.copy(at(x));
  b.velocity.setZero();
  b.angularVelocity.setZero();
  b.quaternion.setFromEuler(0, b.homeRot + spot.a, 0);
  syncClock();
}
function syncClock() {
  const k = speedClock;
  if (!k?.body) return;
  k.mesh.position.copy(k.body.position);
  k.mesh.quaternion.copy(k.body.quaternion);
}
function setClockSpeed(ms) {
  if (!speedClock) return;
  speedClock.ms = ms;
  speedClock.mph = false;
  speedClock.swapAt = performance.now();
  drawClock();
  wake();
}
setInterval(() => {
  const k = speedClock;
  if (!k || k.ms == null || AD) return;
  k.mph = !k.mph;
  drawClock();
  wake();
}, CLOCK_SWAP);
function showRotatingAd() {
  const rb = rotatingBoard;
  if (!rb) return;
  const i = AD ? 0 : Math.floor(state.shots / BOARD_ROTATE) % rb.maps.length;
  if (i === rb.i && rb.mesh.material.map === rb.maps[i]) return;
  rb.i = i;
  rb.mesh.material.map = rb.maps[i];
  rb.mesh.material.needsUpdate = true;
  wake();
}
// A dasher-board ad: logo on the left, a big title and a line of copy beside it, on white
function adTexture(aspect, ad) {
  const H = 256,
    W = Math.round(H * aspect),
    c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  // logo on the side nearest the net (ad.logoRight for the board left of it), text on the other
  const lh = H * 0.86,
    lw = lh * ad.logoAspect,
    lx = ad.logoRight ? W - H * 0.12 - lw : H * 0.12,
    tx = ad.logoRight ? H * 0.14 : lx + lw + H * 0.14,
    tw = W - lw - H * 0.48;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  const logo = new Image();
  // drawn now, then again once the logo and the webfonts arrive: a canvas uses whatever font is
  // loaded at draw time, so before Anton loads the title came out in a thin fallback
  const draw = () => {
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, W, H);
    if (ad.plate) {
      const pw = Math.min(W * 0.94, H * 0.64 * ad.plateAspect),
        ph = pw / ad.plateAspect,
        top = H * 0.05;
      if (logo.complete && logo.naturalWidth)
        g.drawImage(logo, ...ad.plateCrop, (W - pw) / 2, top, pw, ph);
      g.fillStyle = ad.titleColor;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = `800 ${H * 0.22}px Archivo, system-ui, sans-serif`;
      g.fillText(ad.url, W / 2, top + ph + (H - top - ph) / 2, W * 0.9);
      g.textAlign = 'left';
      t.needsUpdate = true;
      wake();
      return;
    }
    g.fillStyle = ad.titleColor;
    g.textBaseline = 'middle';
    // title; then a line of copy; then the web address on its own line, a little bigger
    const [titleY, titleSize] = ad.url ? [0.33, 0.5] : ad.sub ? [0.43, 0.56] : [0.52, 0.56];
    g.font = `${H * titleSize}px Anton, Impact, sans-serif`;
    g.fillText(ad.title, tx, H * titleY, tw);
    g.fillStyle = '#111111'; // near-black on white: readable from the far end of the ice
    g.font = `800 ${H * (ad.url ? 0.115 : 0.13)}px Archivo, system-ui, sans-serif`;
    if (ad.sub) g.fillText(ad.sub, tx, H * (ad.url ? 0.65 : 0.72), tw);
    if (ad.url) {
      g.fillStyle = ad.titleColor;
      g.font = `800 ${H * 0.16}px Archivo, system-ui, sans-serif`;
      g.fillText(ad.url, tx, H * 0.84, tw);
    }
    if (logo.complete && logo.naturalWidth) g.drawImage(logo, lx, (H - lh) / 2, lw, lh);
    t.needsUpdate = true;
    wake();
  };
  logo.onload = draw;
  logo.src = ad.plate || ad.logo;
  draw();
  Promise.all([
    document.fonts.load(`${H * 0.56}px Anton`),
    document.fonts.load(`800 ${H * 0.16}px Archivo`),
  ]).then(draw, () => {});
  return t;
}
// Painted markings as flat geometry just above the ice: crisp at any distance (antialiased edges)
// where a texture smears into jaggies.
function buildRinkMarkings() {
  const { halfW, end, cornerR } = RINK,
    Y = 0.0015,
    LW = 0.051, // 2 in lines
    mk = (color) =>
      new THREE.MeshStandardMaterial({
        color,
        roughness: 0.3,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    red = mk(0xc8102e),
    blue = mk(0x0b3d91),
    creaseFill = mk(0x6fb6e8);
  const flat = (geo, mat, x = 0, z = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, Y, z);
    m.receiveShadow = true;
    levelGroup.add(m);
    return m;
  };
  const seg = (x0, z0, x1, z1, w = LW, mat = red) => {
    const len = Math.hypot(x1 - x0, z1 - z0),
      m = flat(new THREE.PlaneGeometry(len, w), mat, (x0 + x1) / 2, (z0 + z1) / 2);
    m.rotation.z = Math.atan2(-(z1 - z0), x1 - x0);
  };
  // goal line, board to board where it meets the corner curves
  const gx = halfW - cornerR + Math.sqrt(cornerR ** 2 - (end + cornerR) ** 2);
  seg(-gx, 0, gx, 0);
  // trapezoid behind the net
  seg(-2.743, 0, -4.267, end);
  seg(2.743, 0, 4.267, end);
  // goal crease: fill, then a red outline (sides out 4.5 ft, closed by a 6 ft arc)
  const cr = 1.829,
    cw = 1.219,
    a0 = Math.asin(cw / cr); // angle off straight-out where the arc meets the sides
  const crease = new THREE.Shape();
  crease.moveTo(-cw, 0);
  crease.lineTo(-cw, -Math.sqrt(cr * cr - cw * cw));
  crease.absarc(0, 0, cr, -Math.PI / 2 - a0, -Math.PI / 2 + a0, false);
  crease.lineTo(cw, 0);
  crease.closePath();
  const cf = flat(new THREE.ShapeGeometry(crease, 48), creaseFill);
  cf.position.y = Y * 0.5;
  const sideZ = Math.sqrt(cr * cr - cw * cw);
  seg(-cw, 0, -cw, sideZ);
  seg(cw, 0, cw, sideZ);
  flat(new THREE.RingGeometry(cr - LW / 2, cr + LW / 2, 96, 1, -Math.PI / 2 - a0, 2 * a0), red);
  // end-zone faceoff circles, dots, hash marks and L-shapes
  for (const sx of [-1, 1]) {
    const fx = sx * 6.706,
      fz = 6.096,
      R = 4.572;
    flat(new THREE.RingGeometry(R - LW / 2, R + LW / 2, 192), red, fx, fz);
    flat(new THREE.CircleGeometry(0.305, 48), red, fx, fz);
    for (const hx of [-1, 1])
      for (const dz of [-0.851, 0.851]) {
        const x0 = fx + hx * Math.sqrt(R * R - dz * dz);
        seg(x0, fz + dz, x0 + hx * 0.61, fz + dz);
      }
    for (const lx of [-1, 1])
      for (const lz of [-1, 1]) {
        const x0 = fx + lx * 0.305,
          z0 = fz + lz * 0.457;
        seg(x0, z0, x0 + lx * 1.219, z0);
        seg(x0, z0, x0, z0 + lz * 0.914);
      }
  }
  // blue line, 64 ft out (1 ft wide)
  seg(-halfW, 19.507, halfW, 19.507, 0.305, blue);
}
function rinkTexture() {
  const { halfW, end, far, cornerR } = RINK,
    S = 48, // px per metre
    w = Math.round(2 * halfW * S),
    h = Math.round((far - end) * S),
    c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d'),
    X = (x) => (x + halfW) * S,
    Z = (z) => (z - end) * S;
  // light ice blue, with faint skate scratches
  g.fillStyle = '#c4e6f8';
  g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(255,255,255,.35)';
  g.lineWidth = 1;
  for (let k = 0; k < 900; k++) {
    const x = Math.random() * w,
      y = Math.random() * h,
      a = Math.random() * Math.PI,
      l = 10 + Math.random() * 60;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(
      x + Math.cos(a) * l * 0.5 + 4,
      y + Math.sin(a) * l * 0.5,
      x + Math.cos(a) * l,
      y + Math.sin(a) * l,
    );
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
// ---------- Garage: the house front behind the driveway, door centred behind the net ----------
const GARAGE_DOOR_W = 4.9;
// the garage wall's extent, for the face clamp in tick (null off the driveway)
// ---------- Bullseye targets ----------
// Round foam targets hung in the net's corners, facing the shooter: yellow bullseye, then red, blue,
// black and white rings. Top two corners on the basement's mini net, all four on the others; small,
// medium or large (TARGET_SIZES, the player's pick). A shot through one pops it in
// a burst of foam and carries on; any other it meets on that shot is solid. Popped ones stay gone
// until all are, then a fresh set goes up on the next setup.
const TARGET_SIZES = { S: 0.25, M: 0.4, L: 0.55 }, // diameters, m
  TARGET_RINGS = ['#ffffff', '#111111', '#1f5fd1', '#d71920', '#ffd400'], // outside in
  TARGET_T = 0.025; // foam thickness
let targets = [],
  targetTex = null,
  bits = []; // foam chunks from popped targets
function targetTexture() {
  if (targetTex) return targetTex;
  const N = 256,
    c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d');
  TARGET_RINGS.forEach((col, i) => {
    g.fillStyle = col;
    g.beginPath();
    g.arc(N / 2, N / 2, (N / 2) * (1 - i / TARGET_RINGS.length), 0, Math.PI * 2);
    g.fill();
  });
  targetTex = new THREE.CanvasTexture(c);
  targetTex.colorSpace = THREE.SRGBColorSpace;
  targetTex.anisotropy = 8;
  return targetTex;
}
function targetSpots() {
  const D = TARGET_SIZES[S.targetSize.value] || TARGET_SIZES.M,
    r = D / 2,
    pipe = L.net === 'nhl' ? 0.03 : L.net === 'street' ? 0.019 : 0.015,
    x = L.goalW / 2 - pipe - r - 0.005,
    yTop = L.goalH - pipe - r - 0.005,
    yLow = r + 0.02,
    // back to front, clockwise from the bottom left: overlapping targets stack in that order (each a
    // foam thickness in front of the last) instead of z-fighting
    spots = [
      [-x, yTop, 1],
      [x, yTop, 2],
    ];
  if (L.id !== 'basement') {
    // a short net with big targets: tuck the bottom pair in toward the middle so none overlap
    const dy = yTop - yLow,
      need = D + 0.01,
      xl = dy >= need ? x : x - Math.sqrt(need * need - dy * dy);
    spots.push([-xl, yLow, 0], [xl, yLow, 3]);
  }
  return { r, spots };
}
function buildTargets() {
  targets = [];
  bits = [];
  if (!(S.targetsOn.value || AD)) return;
  const { r, spots } = targetSpots(),
    face = new THREE.MeshStandardMaterial({ map: targetTexture(), roughness: 0.8 }),
    foam = new THREE.MeshStandardMaterial({ color: 0xf2f0ea, roughness: 0.95 });
  for (const [x, y, k] of spots) {
    const z = -0.03 + k * TARGET_T * 1.1;
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, TARGET_T, 40), [foam, face, foam]);
    m.rotation.x = Math.PI / 2; // cap (the rings) toward the shooter
    m.position.set(x, y, z); // at the goal line, hung off the frame
    m.castShadow = true;
    levelGroup.add(m);
    targets.push({ mesh: m, r, popped: false });
  }
}
function popTarget(t) {
  t.popped = true;
  state.hitTargets = 1;
  levelGroup.remove(t.mesh);
  // foam burst: chunks in the ring colours, flung out and forward, falling and fading
  const p = t.mesh.position,
    n = 26 + Math.round(t.r * 60);
  for (let i = 0; i < n; i++) {
    const col = TARGET_RINGS[(Math.random() * TARGET_RINGS.length) | 0],
      sz = t.r * (0.12 + Math.random() * 0.22),
      m = new THREE.Mesh(
        new THREE.BoxGeometry(sz, sz, TARGET_T * 0.8),
        new THREE.MeshStandardMaterial({ color: col, roughness: 0.9, transparent: true }),
      ),
      a = Math.random() * Math.PI * 2,
      rr = Math.random() * t.r;
    m.position.set(p.x + Math.cos(a) * rr, p.y + Math.sin(a) * rr, p.z);
    m.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    levelGroup.add(m);
    const sp = 1.5 + Math.random() * 3;
    bits.push({
      m,
      v: new THREE.Vector3(Math.cos(a) * sp, Math.sin(a) * sp + 1.5, (Math.random() - 0.3) * 2.5),
      w: new THREE.Vector3(
        Math.random() * 20 - 10,
        Math.random() * 20 - 10,
        Math.random() * 20 - 10,
      ),
      t: 0,
    });
  }
  sfx.pop(t.r);
  wake();
}
function updateBits(dt) {
  if (!bits.length) return;
  bits = bits.filter((b) => {
    b.t += dt;
    b.v.y -= 9.81 * dt;
    b.v.multiplyScalar(1 - 1.5 * dt); // foam is light: air drag
    b.m.position.addScaledVector(b.v, dt);
    if (b.m.position.y < 0.01) {
      b.m.position.y = 0.01;
      b.v.y = Math.abs(b.v.y) * 0.3;
      b.v.x *= 0.6;
      b.v.z *= 0.6;
      b.w.multiplyScalar(0.6);
    }
    b.m.rotation.x += b.w.x * dt;
    b.m.rotation.y += b.w.y * dt;
    b.m.rotation.z += b.w.z * dt;
    if (b.t > 1.6) b.m.material.opacity = Math.max(0, 1 - (b.t - 1.6) / 0.6);
    if (b.t > 2.2) {
      levelGroup.remove(b.m);
      b.m.geometry.dispose();
      b.m.material.dispose();
      return false;
    }
    return true;
  });
}
// Strength: a target only breaks if the shot meets it at TARGET_BREAK or more (m/s, along its
// face): about a third of the scene's hardest shot, so a soft shot just thuds off. Only the first
// target a shot hits can break; any other it meets on the same shot is solid foam.
const TARGET_BREAK = { basement: 5, driveway: 12, rink: 16 };
let tgPrevZ = null;
world.addEventListener('postStep', () => {
  if (!targets.length || !proj || state.phase === 'ready') return void (tgPrevZ = null);
  const p = proj.position,
    v = proj.velocity,
    r = proj.radius,
    prev = tgPrevZ;
  tgPrevZ = p.z;
  if (prev === null || v.z >= 0) return;
  for (const t of targets) {
    if (t.popped) continue;
    const q = t.mesh.position,
      front = q.z + TARGET_T / 2 + r;
    if (prev < front || p.z >= front) continue; // didn't reach its face
    if ((p.x - q.x) ** 2 + (p.y - q.y) ** 2 > (t.r + r * 0.5) ** 2) continue;
    const speed = -v.z;
    if (!state.hitTargets && speed >= (TARGET_BREAK[L.id] || 12)) {
      popTarget(t);
      v.scale(0.85, v); // punching through foam costs a little
    } else {
      p.z = front;
      v.z = speed * 0.3; // foam: a dead bounce
      v.x *= 0.7;
      v.y *= 0.7;
      tgPrevZ = p.z;
      if (speed > 0.3) noise(0.05, 600, Math.min(0.4, speed * 0.03)); // foam thud
      markImpact();
    }
    return;
  }
});
/** Once every target is down, hang a fresh set for the next shot. */
function restockTargets() {
  if (targets.length && targets.every((t) => t.popped)) {
    buildTargets();
  }
}
// ---------- Shooting mat (driveway) ----------
// A slick plastic shooting pad under the puck, like the ones you lay on the driveway: it moves with
// the shooting spot (you'd carry it over). On it the puck slides with far less friction than on
// asphalt, so the same swipe comes off the blade faster (MAT.speed).
const MAT = { w: 1.8, d: 1.1, mu: 0.12, roll: 0.2, friction: 0.08, speed: 1.15 };
let mat = null,
  matTex = null;
function matTexture() {
  if (matTex) return matTex;
  // interlocking white tiles (30 cm), faint seams, and grey scuffs where pucks have been fired
  const N = 512,
    c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d');
  g.fillStyle = '#d9dcdf';
  g.fillRect(0, 0, N, N);
  const T = N / 6;
  g.strokeStyle = 'rgba(80,90,100,.35)';
  g.lineWidth = 2;
  for (let i = 1; i < 6; i++) {
    g.beginPath();
    g.moveTo(i * T, 0);
    g.lineTo(i * T, N);
    g.moveTo(0, i * T);
    g.lineTo(N, i * T);
    g.stroke();
  }
  for (let i = 0; i < 70; i++) {
    const x = N * (0.25 + Math.random() * 0.5),
      y = N * (0.3 + Math.random() * 0.4),
      l = 10 + Math.random() * 60,
      a = -Math.PI / 2 + (Math.random() - 0.5) * 0.8;
    g.strokeStyle = `rgba(40,40,45,${0.04 + Math.random() * 0.1})`;
    g.lineWidth = 1 + Math.random() * 3;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    g.stroke();
  }
  matTex = new THREE.CanvasTexture(c);
  matTex.colorSpace = THREE.SRGBColorSpace;
  matTex.anisotropy = 8;
  return matTex;
}
function buildMat() {
  const m = new THREE.Mesh(
    new THREE.BoxGeometry(MAT.w, 0.006, MAT.d),
    new THREE.MeshStandardMaterial({ map: matTexture(), roughness: 0.35 }),
  );
  m.receiveShadow = true;
  levelGroup.add(m);
  mat = m;
  placeMat();
}
function placeMat() {
  if (!mat) return;
  mat.position.set(spot.x, 0.003, spot.z);
  mat.rotation.y = spot.a;
}
/** Is a point on the shooting mat? (in the mat's own frame: it follows the spot's angle) */
function onMat(p) {
  if (!mat) return false;
  const dx = p.x - mat.position.x,
    dz = p.z - mat.position.z,
    c = Math.cos(spot.a),
    s = Math.sin(spot.a);
  return Math.abs(dx * c - dz * s) < MAT.w / 2 && Math.abs(dx * s + dz * c) < MAT.d / 2;
}
let garage = null;
// A hard shot sinks up to half a metre into the wall before cannon pushes it back out, which looks
// like it went through: once a step has registered the hit (sound, call), put the puck back on the
// face and send it out again.
function clampToGarage() {
  if (!garage || !proj) return;
  const p = proj.position,
    v = proj.velocity,
    r = proj.radius,
    inDoor = Math.abs(p.x) < garage.doorW / 2 && p.y < garage.doorH,
    face = garage.z + (inDoor ? -0.095 : 0);
  if (Math.abs(p.x) > garage.wallW / 2 || p.y > garage.wallH || p.z > face + r || p.z < face - 1)
    return;
  p.z = face + r;
  if (v.z < 0) v.z = -v.z * 0.35;
}
function buildGarage(z) {
  const g = new THREE.Group(),
    wallW = 18, // wide and tall enough that a miss can't sail past or over it
    wallH = 5.4,
    doorW = GARAGE_DOOR_W,
    doorH = 2.15;
  // siding: horizontal lap boards
  const sc = document.createElement('canvas');
  sc.width = 256;
  sc.height = 256;
  const sg = sc.getContext('2d');
  sg.fillStyle = '#c9c1b2';
  sg.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 32) {
    const grd = sg.createLinearGradient(0, y, 0, y + 32);
    grd.addColorStop(0, '#ddd6c8');
    grd.addColorStop(0.85, '#c4bcad');
    grd.addColorStop(1, '#8f887c');
    sg.fillStyle = grd;
    sg.fillRect(0, y, 256, 32);
  }
  const sTex = new THREE.CanvasTexture(sc);
  sTex.colorSpace = THREE.SRGBColorSpace;
  sTex.wrapS = sTex.wrapT = THREE.RepeatWrapping;
  // one wall with the door opening cut out: an extruded shape's front-face UVs are its x/y in
  // metres, so the boards run on unbroken round the opening (no seams between separate panels)
  const wallShape = new THREE.Shape()
    .moveTo(-wallW / 2, 0)
    .lineTo(wallW / 2, 0)
    .lineTo(wallW / 2, wallH)
    .lineTo(-wallW / 2, wallH)
    .closePath();
  wallShape.holes.push(
    new THREE.Path()
      .moveTo(-doorW / 2, 0)
      .lineTo(-doorW / 2, doorH)
      .lineTo(doorW / 2, doorH)
      .lineTo(doorW / 2, 0)
      .closePath(),
  );
  sTex.repeat.set(1 / 1.2, 1 / 1.2);
  const wall = new THREE.Mesh(
    new THREE.ExtrudeGeometry(wallShape, { depth: 0.2, bevelEnabled: false }),
    new THREE.MeshStandardMaterial({ map: sTex, roughness: 0.85 }),
  );
  wall.position.z = -0.2; // front face flush with z = 0
  g.add(wall);
  const sideW = (wallW - doorW) / 2,
    headH = wallH - doorH;
  // door: four sectional rows of raised panels, a row of small windows up top
  const dc = document.createElement('canvas');
  dc.width = 1024;
  dc.height = 448;
  const dg = dc.getContext('2d');
  dg.fillStyle = '#f1f0ec';
  dg.fillRect(0, 0, 1024, 448);
  const rows = 4,
    cols = 8,
    rh = 448 / rows,
    cw = 1024 / cols;
  for (let r = 0; r < rows; r++) {
    // section seam
    dg.fillStyle = '#b9b7b0';
    dg.fillRect(0, r * rh, 1024, 3);
    for (let c = 0; c < cols; c++) {
      const x = c * cw + 12,
        y = r * rh + 16,
        w = cw - 24,
        h = rh - 32;
      if (r === 0) {
        dg.fillStyle = '#2d3a46';
        dg.fillRect(x + 6, y + 8, w - 12, h - 16);
        dg.fillStyle = 'rgba(255,255,255,.18)';
        dg.fillRect(x + 6, y + 8, (w - 12) * 0.35, h - 16);
        continue;
      }
      // raised panel: light top/left bevel, shadow bottom/right
      dg.fillStyle = '#d8d6cf';
      dg.fillRect(x, y + h - 5, w, 5);
      dg.fillRect(x + w - 5, y, 5, h);
      dg.fillStyle = '#ffffff';
      dg.fillRect(x, y, w, 4);
      dg.fillRect(x, y, 4, h);
    }
  }
  const dTex = new THREE.CanvasTexture(dc);
  dTex.colorSpace = THREE.SRGBColorSpace;
  dTex.anisotropy = 4;
  const door = new THREE.Mesh(
    new THREE.BoxGeometry(doorW, doorH, 0.05),
    new THREE.MeshStandardMaterial({ map: dTex, roughness: 0.5, metalness: 0.15 }),
  );
  door.position.set(0, doorH / 2, -0.12);
  g.add(door);
  // white trim round the opening, and a dark eave along the top
  const trim = new THREE.MeshStandardMaterial({ color: 0xf6f6f2, roughness: 0.6 });
  for (const sx of [-1, 1]) {
    const t = new THREE.Mesh(new THREE.BoxGeometry(0.12, doorH + 0.12, 0.06), trim);
    t.position.set(sx * (doorW / 2 + 0.06), (doorH + 0.12) / 2, 0.02);
    g.add(t);
  }
  const top = new THREE.Mesh(new THREE.BoxGeometry(doorW + 0.24, 0.12, 0.06), trim);
  top.position.set(0, doorH + 0.06, 0.02);
  g.add(top);
  const eave = new THREE.Mesh(
    new THREE.BoxGeometry(wallW + 0.4, 0.22, 0.5),
    new THREE.MeshStandardMaterial({ color: 0x3b3f45, roughness: 0.8 }),
  );
  eave.position.set(0, wallH + 0.11, 0.05);
  g.add(eave);
  g.traverse((m) => m.isMesh && ((m.castShadow = true), (m.receiveShadow = true)));
  eave.castShadow = false; // its shadow falls past the shadow map's edge and shows as a clipped block
  g.position.set(0, 0, z);
  levelGroup.add(g);
  garage = { z, wallW, wallH, doorW, doorH };
  // colliders: the door (booms) and the wall either side and above it (thuds); each is a deep block
  // behind its visible face so a hard shot can't push through
  propBox(g, doorW / 2, doorH / 2, 0.5, 0, doorH / 2, -0.095 - 0.5, 'tutor', 'garage');
  for (const sx of [-1, 1])
    propBox(
      g,
      sideW / 2,
      wallH / 2,
      0.5,
      sx * (doorW / 2 + sideW / 2),
      wallH / 2,
      -0.5,
      'tutor',
      'wood',
    );
  propBox(g, doorW / 2, headH / 2, 0.5, 0, doorH + headH / 2, -0.5, 'tutor', 'wood');
}
let recycleTex = null;
function recycleTexture() {
  // the three chasing arrows: a rounded triangle split into three bands, each starting mid-side,
  // folding round a corner and ending in an arrowhead that points at the next band
  if (recycleTex) return recycleTex;
  const S = 256,
    c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const R = S * 0.36,
    cx = S / 2,
    cy = S * 0.56,
    rc = S * 0.09; // corner rounding
  const corners = [0, 1, 2].map((k) => {
    const a = -Math.PI / 2 + (k * 2 * Math.PI) / 3;
    return [cx + Math.cos(a) * R, cy + Math.sin(a) * R];
  });
  // sample the rounded-triangle outline (clockwise) at even spacing
  const raw = [];
  for (let k = 0; k < 3; k++) {
    const [ax, ay] = corners[k],
      [bx, by] = corners[(k + 1) % 3];
    // corner arc at b, between edges a->b and b->next
    const nx = corners[(k + 2) % 3];
    const u1 = Math.hypot(bx - ax, by - ay),
      dx1 = (bx - ax) / u1,
      dy1 = (by - ay) / u1,
      u2 = Math.hypot(nx[0] - bx, nx[1] - by),
      dx2 = (nx[0] - bx) / u2,
      dy2 = (nx[1] - by) / u2,
      cut = rc * Math.tan(Math.PI / 3); // tangent distance for a 120° turn
    for (let t = cut; t <= u1 - cut; t += 1) raw.push([ax + dx1 * t, ay + dy1 * t]);
    const sx = bx - dx1 * cut,
      sy = by - dy1 * cut,
      ex = bx + dx2 * cut,
      ey = by + dy2 * cut;
    for (let t = 0; t <= 1; t += 0.05) {
      // quadratic bezier through the corner gives a smooth fold
      const m = 1 - t;
      raw.push([
        m * m * sx + 2 * m * t * bx + t * t * ex,
        m * m * sy + 2 * m * t * by + t * t * ey,
      ]);
    }
  }
  const n = raw.length,
    band = S * 0.085,
    gap = Math.round(n * 0.035),
    head = Math.round(n * 0.06);
  g.lineCap = 'butt';
  g.lineJoin = 'round';
  g.strokeStyle = g.fillStyle = '#fff';
  g.lineWidth = band;
  const mid = Math.round(n / 6); // middle of the first side
  for (let k = 0; k < 3; k++) {
    const i0 = mid + Math.round((k * n) / 3) + gap,
      i1 = mid + Math.round(((k + 1) * n) / 3) - gap - head;
    const P = (i) => raw[((i % n) + n) % n];
    g.beginPath();
    g.moveTo(...P(i0));
    for (let i = i0 + 1; i <= i1; i++) g.lineTo(...P(i));
    g.stroke();
    // arrowhead from i1 to i1+head along the outline
    const [x0, y0] = P(i1),
      [x1, y1] = P(i1 + head),
      dir = Math.atan2(y1 - y0, x1 - x0),
      w = band * 1.15;
    g.beginPath();
    g.moveTo(x0 + Math.cos(dir + Math.PI / 2) * w, y0 + Math.sin(dir + Math.PI / 2) * w);
    g.lineTo(x1, y1);
    g.lineTo(x0 + Math.cos(dir - Math.PI / 2) * w, y0 + Math.sin(dir - Math.PI / 2) * w);
    g.closePath();
    g.fill();
  }
  recycleTex = new THREE.CanvasTexture(c);
  recycleTex.colorSpace = THREE.SRGBColorSpace;
  recycleTex.anisotropy = 4;
  return recycleTex;
}
// ---------- Basement clutter: odds and ends behind and beside the net, clear of the shooting lane ----------
// Lanes run from spots within ±30° and 4 m to the goal mouth, so everything sits behind the net
// or well wide of the posts.
function buildClutter() {
  const W = L.goalW / 2,
    D = L.goalD;
  // soccer ball behind the net, left: classic white ball with black pentagons. The pentagons sit on
  // the 12 vertices of an icosahedron; each face of a finely subdivided sphere is coloured by whether
  // it falls inside one (a pentagon with corners pointing at the neighbouring vertices).
  {
    const r = 0.11,
      pos = new THREE.Vector3(-W - 0.35, r, -D - 0.25);
    const ico = new THREE.IcosahedronGeometry(1, 0),
      ip = ico.attributes.position,
      verts = [];
    for (let i = 0; i < ip.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(ip, i).normalize();
      if (!verts.some((u) => u.distanceToSquared(v) < 1e-6)) verts.push(v);
    }
    const geo = new THREE.IcosahedronGeometry(r, 5).toNonIndexed(),
      gp = geo.attributes.position,
      col = new Float32Array(gp.count * 3),
      c = new THREE.Vector3(),
      a = new THREE.Vector3(),
      b = new THREE.Vector3();
    const inPentagon = (d) => {
      // nearest vertex, then a pentagon of ~0.36 rad circumradius in that vertex's tangent plane
      let best = verts[0],
        bd = -2;
      for (const v of verts) {
        const t = v.dot(d);
        if (t > bd) ((bd = t), (best = v));
      }
      const ang = Math.acos(Math.min(1, bd));
      if (ang > 0.37) return false;
      // reference direction: towards one neighbouring vertex (neighbours are 63.4° away)
      const nb = verts.find((v) => v !== best && Math.abs(v.dot(best) - 0.4472) < 0.01);
      a.copy(nb).addScaledVector(best, -nb.dot(best)).normalize();
      b.crossVectors(best, a);
      const x = d.dot(a),
        y = d.dot(b),
        phi = Math.atan2(y, x),
        sector = (2 * Math.PI) / 5,
        local = (((phi % sector) + sector) % sector) - sector / 2;
      // inside a regular pentagon: apothem / cos(angle from the edge normal)
      return ang < (0.36 * Math.cos(Math.PI / 5)) / Math.cos(local);
    };
    for (let i = 0; i < gp.count; i += 3) {
      c.set(0, 0, 0);
      for (let k = 0; k < 3; k++) c.add(a.fromBufferAttribute(gp, i + k));
      const dark = inPentagon(c.normalize().clone());
      for (let k = 0; k < 3; k++)
        col.set(dark ? [0.03, 0.03, 0.03] : [0.92, 0.92, 0.9], (i + k) * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.computeVertexNormals();
    const ball = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45 }),
    );
    ball.position.copy(pos);
    ball.rotation.set(0.4, 1.1, 0.2);
    ball.castShadow = true;
    levelGroup.add(ball);
    addStatic(new CANNON.Sphere(r), new CANNON.Vec3(pos.x, pos.y, pos.z), 'plastic').prop = 'soft';
  }
  // a stray striped sock, crumpled behind the net on the right
  {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = '#2b5fb8';
    g.fillRect(0, 0, 64, 256);
    for (const [y, col] of [
      [8, '#d33a2c'],
      [26, '#f2f2f2'],
      [44, '#d33a2c'],
    ]) {
      g.fillStyle = col;
      g.fillRect(0, y, 64, 9);
    }
    g.fillStyle = '#9a958c'; // grey heel & toe
    g.fillRect(0, 150, 64, 30);
    g.fillRect(0, 226, 64, 30);
    const tx = new THREE.CanvasTexture(c);
    tx.colorSpace = THREE.SRGBColorSpace;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.1, 0, 0.03),
      new THREE.Vector3(0.18, 0, 0.0),
      new THREE.Vector3(0.24, 0, -0.07),
      new THREE.Vector3(0.27, 0, -0.14),
    ]);
    const sock = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 40, 0.035, 12),
      new THREE.MeshStandardMaterial({ map: tx, roughness: 1 }),
    );
    sock.scale.set(1.3, 0.55, 1.3); // lying flat
    sock.position.set(W + 0.3, 0.014, -D * 0.4);
    sock.rotation.y = -0.5;
    sock.updateMatrixWorld(true);
    sock.castShadow = true;
    sock.receiveShadow = true;
    levelGroup.add(sock);
    propBox(sock, 0.19, 0.02, 0.1, 0.14, 0, -0.04, 'net', 'soft');
  }
  buildSpareStick();
}
// a spare mini-stick, the same model and finish as the one in hand, dropped past the left post
let spareStick = null; // { mesh, body, loose }
function buildSpareStick() {
  if (!stickGeo || L.id !== 'basement') return;
  if (spareStick) {
    levelGroup.remove(spareStick.mesh);
    world.removeBody(spareStick.body);
  }
  const len = 1.6 * 0.9,
    geo = miniStickGeo();
  const mesh = new THREE.Mesh(geo, stickSkin('composite'));
  mesh.scale.set(len, len, len);
  mesh.castShadow = true;
  // collider from the model's bounds: a thin shaft box plus the blade. The body's origin is its centre
  // of mass, so it sits halfway up the shaft (at the blade it would right itself like a weeble).
  const bb = geo.boundingBox,
    top = bb.max.y * len,
    bl0 = bb.min.x * len,
    bl1 = bb.max.x * len,
    com = top / 2;
  mesh.position.y = -com;
  const holder = new THREE.Group();
  holder.add(mesh);
  levelGroup.add(holder);
  const body = new CANNON.Body({
    mass: 0,
    material: M.plastic,
    angularDamping: 0.05,
    linearDamping: 0.05,
  });
  body.addShape(
    new CANNON.Box(new CANNON.Vec3(0.014, (top - 0.08) / 2, 0.012)),
    new CANNON.Vec3(0, 0.08 + (top - 0.08) / 2 - com, 0),
  );
  body.addShape(
    new CANNON.Box(new CANNON.Vec3((bl1 - bl0) / 2, 0.035, 0.008)),
    new CANNON.Vec3((bl0 + bl1) / 2, 0.035 - com, 0),
  );
  body.prop = 'wood';
  // home: blade on the carpet a little out from the corner, shaft resting back into it
  const cx = BASEMENT_SIDE + 0.03,
    cz = -L.goalD - 0.65 + 0.03,
    out = 0.15,
    base = new THREE.Vector3(cx + out, 0.001, cz + out),
    tip = new THREE.Vector3(cx, top, cz),
    q = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      tip.clone().sub(base).normalize(),
    );
  // heel into the corner, toe pointing out into the room (the toe is the model's +X)
  q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 4));
  const c = new THREE.Vector3(0, com, 0).applyQuaternion(q).add(base);
  body.home = {
    p: new CANNON.Vec3(c.x, c.y, c.z),
    q: new CANNON.Quaternion(q.x, q.y, q.z, q.w),
  };
  world.addBody(body);
  spareStick = { mesh: holder, body, loose: false };
  restSpareStick();
  // first touch from the ball knocks it loose: from then on it's a real body and falls over
  body.addEventListener('collide', (e) => {
    if (e.body !== proj || spareStick?.body !== body || spareStick.loose) return;
    spareStick.loose = true;
    body.type = CANNON.Body.DYNAMIC;
    body.mass = 0.2;
    body.updateMassProperties();
    body.velocity.copy(proj.velocity).scale(0.4, body.velocity);
    // topple: it tips forward along the side wall, out of the corner and clear of the net, with a
    // short push so the corner contacts don't just stand it back up (see the preStep below)
    spareStick.fall = new CANNON.Vec3(1, 0, 0); // top heads +z, toward the shooter
    spareStick.fallT = 0.35;
    body.angularVelocity.copy(spareStick.fall).scale(5, body.angularVelocity);
    body.wakeUp();
    wake();
  });
}
world.addEventListener('preStep', () => {
  const st = spareStick;
  if (!st?.loose || !(st.fallT > 0)) return;
  st.fallT -= STEP;
  st.body.torque.addScaledVector(0.35, st.fall, st.body.torque);
});
function restSpareStick() {
  const st = spareStick;
  if (!st) return;
  const b = st.body;
  st.loose = false;
  b.type = CANNON.Body.STATIC;
  b.mass = 0;
  b.updateMassProperties();
  b.velocity.setZero();
  b.angularVelocity.setZero();
  b.position.copy(b.home.p);
  b.quaternion.copy(b.home.q);
  st.mesh.position.copy(b.position);
  st.mesh.quaternion.copy(b.quaternion);
}
function buildDino() {
  const green = new THREE.MeshStandardMaterial({ color: 0x3fbf4f, roughness: 0.45 }),
    dark = new THREE.MeshStandardMaterial({ color: 0x111111 });
  const belly = new THREE.MeshStandardMaterial({ color: 0xc9e86a, roughness: 0.5 });
  const COM = 0.17,
    grp = new THREE.Group(),
    add = (geo, mat, x, y, z, rz = 0, sx = 1, sy = 1, sz = 1) => {
      const o = new THREE.Mesh(geo, mat);
      o.position.set(x, y - COM, z);
      o.rotation.z = rz;
      o.scale.set(sx, sy, sz);
      o.castShadow = true;
      grp.add(o);
      return o;
    };
  add(new THREE.SphereGeometry(0.1, 24, 16), green, 0, 0.2, 0, 0.5, 1.3, 0.95, 0.85); // body
  add(new THREE.SphereGeometry(0.07, 20, 12), belly, 0.05, 0.18, 0, 0.5, 1, 1.1, 0.85); // belly
  add(new THREE.BoxGeometry(0.15, 0.09, 0.085), green, 0.12, 0.33, 0, -0.1); // head
  add(new THREE.BoxGeometry(0.1, 0.03, 0.07), green, 0.14, 0.275, 0, 0.15); // jaw
  for (const z of [-0.03, 0.03])
    add(new THREE.SphereGeometry(0.011, 8, 8), dark, 0.15, 0.35, z * 1.45);
  add(new THREE.ConeGeometry(0.06, 0.3, 16), green, -0.2, 0.12, 0, Math.PI / 2 + 0.35); // tail
  for (const z of [-0.045, 0.045]) {
    add(new THREE.BoxGeometry(0.06, 0.13, 0.045), green, -0.01, 0.065, z); // legs
    add(new THREE.BoxGeometry(0.09, 0.02, 0.05), green, 0.01, 0.01, z);
    add(new THREE.BoxGeometry(0.045, 0.016, 0.016), green, 0.09, 0.22, z * 1.1, -0.6);
  } // tiny arms
  dinoMesh = grp;
  levelGroup.add(grp);
  dino = new CANNON.Body({
    mass: 0.17,
    material: M.plastic,
    angularDamping: 0.15,
    linearDamping: 0.05,
  });
  const sh = (s, x, y, z, q) => dino.addShape(s, new CANNON.Vec3(x, y - COM, z), q);
  sh(new CANNON.Sphere(0.1), 0, 0.2, 0);
  sh(new CANNON.Box(new CANNON.Vec3(0.075, 0.045, 0.043)), 0.12, 0.33, 0);
  sh(
    new CANNON.Box(new CANNON.Vec3(0.13, 0.025, 0.03)),
    -0.2,
    0.08,
    0,
    new CANNON.Quaternion().setFromEuler(0, 0, 0.35),
  );
  sh(new CANNON.Box(new CANNON.Vec3(0.05, 0.07, 0.045)), 0, 0.07, 0);
  dino.home = new CANNON.Vec3(-L.goalW / 2 + 0.22, COM + 0.002, 0.5); // in front of the left half of the mouth
  world.addBody(dino);
  resetDino();
  dino.addEventListener('collide', (e) => {
    if (e.body !== proj) return;
    const v = Math.abs(e.contact.getImpactVelocityAlongNormal());
    if (v > 0.3) {
      noise(0.05, 900, Math.min(0.6, v * 0.06), 'bandpass');
      state.hitDino = true;
    }
    markImpact();
  });
}
function resetDino() {
  if (!dino) return;
  dino.position.copy(dino.home);
  dino.velocity.setZero();
  dino.angularVelocity.setZero();
  dino.quaternion.setFromEuler(0, 0.5, 0);
  dino.down = false;
}
const _up = new CANNON.Vec3();
function syncProps() {
  syncClock();
  if (spareStick?.loose) {
    spareStick.mesh.position.copy(spareStick.body.position);
    spareStick.mesh.quaternion.copy(spareStick.body.quaternion);
  }
  if (!dino) return;
  dinoMesh.position.copy(dino.position);
  dinoMesh.quaternion.copy(dino.quaternion);
  dino.quaternion.vmult(new CANNON.Vec3(0, 1, 0), _up);
  if (_up.y < 0.5 && !dino.down) {
    dino.down = true;
    state.dinoDown = true;
    noise(0.15, 250, 0.6);
    whistle();
  }
}

const camTarget = new THREE.Vector3(),
  camHome = new THREE.Vector3();
// ---------- Shooting spot: on an arc around the bottom-middle of the goal mouth (origin) ----------
// a = angle off straight-on (+ = shooter's right of centre), r = distance; moves every 5 shots
// distance range per scene, m: no point-blank slappers (they could outrun the net's catch), and
// room to back right out where the scene allows it
const SPOT_RANGE = { basement: [2.2, 4.5], driveway: [4, 10], rink: [4.5, 12] },
  spotMin = () => (SPOT_RANGE[L.id] || [4, 10])[0],
  SPOT_ANG = Math.PI / 6,
  SPOT_STEP = Math.PI / 18,
  spotMax = () => (SPOT_RANGE[L.id] || [4, 10])[1],
  spot = { a: 0, r: 5, x: 0, z: 5, cy: 1.45, back: 2.2 };
const _sp2 = new THREE.Vector3(),
  _sR = new THREE.Vector3();
function spotPt(v, x, y, z) {
  const c = Math.cos(spot.a),
    s = Math.sin(spot.a);
  return v.set(x * c + z * s, y, -x * s + z * c);
} // shooter frame -> world
function spotRight() {
  return _sR.set(Math.cos(spot.a), 0, -Math.sin(spot.a));
}
function placeSpot() {
  spot.x = spot.r * Math.sin(spot.a);
  spot.z = spot.r * Math.cos(spot.a);
  spotPt(camHome, 0, spot.cy, spot.r + spot.back);
  placeMat();
  camera.position.copy(camHome);
  frameCamera();
  resetProj();
  stickRest(true);
  const deg = Math.round((spot.a * 180) / Math.PI);
  S.spot.value = { deg, r: spot.r };
}
function moveSpot() {
  // angles (-30°..+30° in 10° steps; fewer in the basement) come from a shuffled bag: each visited once per cycle
  // the basement's right wall runs past the camera: only up to +20° keeps the camera inside it
  const n = Math.round(spot.a / SPOT_STEP),
    m = Math.round(SPOT_ANG / SPOT_STEP),
    [kLo, kHi] = L.id === 'basement' ? [-m, 2] : [-m, m];
  if (!spot.bag?.length) {
    const first = spot.bag0;
    spot.bag0 = false;
    spot.bag = [];
    for (let k = kLo; k <= kHi; k++) if (!(first && k === n)) spot.bag.push(k); // the first cycle counts the starting angle
    for (let i = spot.bag.length - 1; i > 0; i--) {
      const j = (Math.random() * (i + 1)) | 0;
      [spot.bag[i], spot.bag[j]] = [spot.bag[j], spot.bag[i]];
    }
    if (spot.bag[0] === n) {
      const j = 1 + ((Math.random() * (spot.bag.length - 1)) | 0);
      [spot.bag[0], spot.bag[j]] = [spot.bag[j], spot.bag[0]];
    }
  } // never stay put
  spot.a = spot.bag.shift() * SPOT_STEP;
  let r,
    hi = spotMax();
  do {
    r = spotMin() + Math.random() * (hi - spotMin());
  } while (Math.abs(r - spot.r) < 0.4);
  spot.r = r;
  placeSpot();
}

// Aim the camera so the puck sits ~28% above the bottom edge and the goal fits across.
function frameCamera() {
  const asp = innerWidth / innerHeight;
  camera.aspect = asp;
  camera.fov = asp < 1 ? Math.min(70, 42 / Math.max(0.55, asp) ** 0.6) : 42;
  camera.updateProjectionMatrix();
  const P = spotPt(new THREE.Vector3(), 0, 0, spot.r);
  let lo = -L.goalD,
    hi = spot.r - 0.05;
  for (let i = 0; i < 30; i++) {
    // look-at z: nearer target tilts down, puck rises on screen
    const z = (lo + hi) / 2;
    spotPt(camTarget, 0, 0, z);
    camera.position.copy(camHome);
    camera.lookAt(camTarget);
    camera.updateMatrixWorld();
    const y = P.clone().project(camera).y;
    if (y < -0.45) lo = z;
    else hi = z;
  }
}
function resetProj() {
  wake();
  restockTargets();
  proj.velocity.setZero();
  proj.angularVelocity.setZero();
  proj.quaternion.set(0, 0, 0, 1);
  Object.assign(puck, { spin: 0, yaw: 0, wobble: 0, phase: 0 });
  netState.in = false;
  netState.z = proj.position.z;
  proj.position.set(spot.x, proj.restY + 0.001, spot.z);
  if (dino?.down) resetDino();
  resetClock();
  // a knocked-over spare stick stays down; it's stood back up when the level is rebuilt
  Object.assign(state, {
    impactAt: 0,
    planeAt: 0,
    planeX: 0,
    planeY: 0,
    predict: null,
    hitTutor: false,
    hitDino: false,
    hitGarage: false,
    hitTv: false,
    hitTargets: 0,
    noTarget: false,
    dinoDown: false,
    netInside: false,
    phase: 'ready',
    scored: false,
    hitPost: false,
    crossed: false,
    lastNet: 0,
  });
}

// settled 1.5 s after the first impact, or 1.5 s after crossing the goal-mouth plane untouched;
// 4 s after the shot as a safety net (e.g. a dribbler that stops short)
const shotSettled = () => {
  const now = performance.now(),
    t = state.impactAt || state.planeAt;
  return (t && now - t > 1500) || now - state.shotAt > 4000;
};
const markImpact = () => {
  if (state.phase !== 'ready' && !state.impactAt) state.impactAt = performance.now();
};
function onCollide(e) {
  const other = e.body,
    v = Math.abs(e.contact.getImpactVelocityAlongNormal());
  if (other !== groundBody) markImpact();
  if (proj.kind === 'puck' && (other.isFrame || other.isNet)) {
    puck.wobble = Math.min(0.5, puck.wobble + v * 0.04);
    puck.spin *= -0.6 + Math.random() * 0.4;
  }
  if (other.isFrame) {
    if (v > 0.3) {
      // soft foam ball only rings the iron on a hard hit; below that it just knocks
      const thr = proj.kind === 'ball' ? 4 : 0.8,
        top = proj.kind === 'ball' ? 14 : 30;
      if (v >= thr)
        ping(0.12 + 0.88 * Math.min(1, (v - thr) / (top - thr)) ** 0.7, L.net === 'nhl');
      else noise(0.05, proj.kind === 'ball' ? 600 : 1500, Math.min(0.5, v * 0.1)); // iron only counts for BAR DOWN / POST & IN (and the early miss) if it's touched before the net
      const first = !state.netInside && !(netState.in && proj.position.z < -0.12);
      if (first && !state.hitPost) {
        state.ironY = proj.position.y;
        state.postT = state.shotT;
        state.postSoft = v < (proj.kind === 'ball' ? 7 : 12);
      }
      if (first) state.hitPost = true;
      flash();
    }
  } else if (other.prop === 'garage') {
    // the door booms on a real hit, just rattles on a dribbler
    if (v > 3) {
      if (!state.hitGarage) neighbourhood.garage();
      state.hitGarage = true;
    } else if (v > 0.3) noise(0.08, 500, Math.min(0.4, v * 0.1));
  } else if (other.prop === 'tv') {
    if (v > 0.3) {
      state.hitTv = true;
      const vol = Math.min(0.7, v * 0.06);
      drumThump(vol * 0.5); // hollow plastic back
      noise(0.05, 3200, vol, 'highpass'); // the glass panel's crack
    }
  } else if (other.prop === 'boards' || other.prop === 'glass') {
    // never leave faster than RINK_KEEP of the speed it came in with (kick plate, glass, boards)
    const keep = RINK_KEEP[raw.get(other)] ?? RINK_KEEP.boards;
    if (!tutorKill.pending || keep < tutorKill.keep)
      ((tutorKill.pre = proj.velocity.length()),
        (tutorKill.keep = keep),
        (tutorKill.pending = true));
    // the end boards bang; the glass rattles with a higher crack on top
    if (v > 0.3) {
      const vol = Math.min(0.8, v * 0.04);
      drumThump(vol);
      if (other.prop === 'glass') noise(0.08, 2600, vol * 0.5, 'highpass');
      else noise(0.05, 700, vol * 0.6);
    }
  } else if (other.prop) {
    // clutter: plastic bin booms, wood and rubber knock dully, soft stuff barely makes a sound
    if (v > 0.3) {
      const vol = Math.min(0.6, v * 0.05);
      if (other.prop === 'bin') drumThump(vol);
      else if (other.prop === 'wood') noise(0.06, 900, vol);
      else if (other.prop === 'soft') noise(0.04, 300, vol * 0.3);
      else noise(0.07, 380, vol);
    }
  } else if (other.isNet) {
    sfx.net(v);
  } else if (other.isTutor) {
    if (!tutorKill.pending)
      ((tutorKill.pre = proj.velocity.length()),
        (tutorKill.keep = 0.3),
        (tutorKill.pending = true));
    if (v > 0.3) {
      state.hitTutor = true;
      noise(0.07, 1400, Math.min(0.7, v * 0.05), 'bandpass');
      noise(0.1, 160, Math.min(0.6, v * 0.04));
    }
  } else if (other.isSpine) {
    if (v > 0.5) dullPing(0.15 + 0.85 * Math.min(1, v / 25));
    else sfx.thunk(v);
    if (!tutorKill.pending) {
      tutorKill.pre = proj.velocity.length();
      tutorKill.keep = 0.25;
      tutorKill.pending = true;
    }
  } else if (other.isBase) {
    sfx.thunk(v);
    if (!tutorKill.pending) {
      tutorKill.pre = proj.velocity.length();
      tutorKill.keep = Math.random() < 0.05 ? 0.6 : 0.1;
      tutorKill.pending = true;
    }
  } else if (other === groundBody) {
    sfx.surface(proj.kind, L.floor, v);
  }
}

// ---------- Input: gesture tracking ----------
// Samples every pointer position (incl. coalesced events), then reads the gesture on release:
//  • contact  – an upward stroke must pass through the puck's hit zone
//  • power    – peak finger speed around contact
//  • aim      – release point projected onto the goal plane
//  • spin     – how much the path bows sideways (curved swipe = sidespin)
//  • slap     – a checkmark: quick down-stroke, sharp turn, fast up-stroke through the puck
const pts = [];
let activeId = null;
const cvs = renderer.domElement;
cvs.style.touchAction = 'none';
const trail = document.createElement('canvas');
// sized in CSS: the backing store is devicePixelRatio times bigger (sizeTrail), and without an
// explicit CSS size it displayed at that size, so on phones the swipe path came out 2-3x too big
// and offset from the finger
trail.style.cssText =
  'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;opacity:0.8';
stage.appendChild(trail);
const tg = trail.getContext('2d');
let trailPts = [],
  trailColor = '#fff';
function sizeTrail() {
  const d = Math.min(devicePixelRatio, 2);
  trail.width = innerWidth * d;
  trail.height = innerHeight * d;
  tg.setTransform(d, 0, 0, d, 0, 0);
}
sizeTrail();
addEventListener('resize', sizeTrail);

function puckScreen() {
  const c = proj.position,
    v = new THREE.Vector3(c.x, c.y, c.z).project(camera);
  const e = new THREE.Vector3(c.x + proj.radius, c.y, c.z).project(camera);
  const x = ((v.x + 1) / 2) * innerWidth,
    y = ((1 - v.y) / 2) * innerHeight;
  return { x, y, r: Math.max(44, Math.abs(((e.x - v.x) / 2) * innerWidth) * 3) };
}
const toScreen = (x, y, z) => {
  const v = new THREE.Vector3(x, y, z).project(camera);
  return { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight };
};
function segDist(a, b, p) {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    l = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l));
  return Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y);
}

let holdTimer;
function sample(e) {
  finger.x = e.clientX;
  finger.y = e.clientY;
  finger.on = true;
  const list = e.getCoalescedEvents?.() || [];
  const evs = list.length ? list : [e];
  for (const c of evs) {
    const p = { x: c.clientX, y: c.clientY, t: c.timeStamp || performance.now() };
    const q = pts[pts.length - 1];
    if (q && p.t <= q.t) p.t = q.t + 0.5;
    pts.push(p);
    trailPts.push({ x: p.x, y: p.y, t: performance.now() });
  }
  if (pts.length > 400) pts.splice(0, pts.length - 400);
}
cvs.addEventListener('pointerdown', (e) => {
  wake();
  if (state.phase !== 'ready' || activeId !== null) return;
  audio();
  activeId = e.pointerId;
  pts.length = 0;
  trailPts = [];
  trailColor = '#fff';
  sample(e);
  try {
    cvs.setPointerCapture(e.pointerId);
  } catch {}
  clearTimeout(holdTimer);
  holdTimer = setTimeout(() => finish(), 1500); // never get stuck
});
cvs.addEventListener('pointermove', (e) => {
  if (e.pointerId !== activeId) return;
  wake();
  sample(e);
  if (trailColor === '#fff' && readGesture(true)?.slap) trailColor = '#ffd400';
});
cvs.addEventListener('pointerup', (e) => {
  if (e.pointerId !== activeId) return;
  sample(e);
  finish();
});
cvs.addEventListener('pointercancel', (e) => {
  if (e.pointerId === activeId) finish();
});
cvs.addEventListener('lostpointercapture', (e) => {
  if (e.pointerId === activeId) finish();
});

function finish() {
  finger.on = false;
  clearTimeout(holdTimer);
  if (activeId === null) return;
  activeId = null;
  const g = readGesture(false);
  if (g) shoot(g);
  else nudgeHint();
}

function readGesture(live) {
  if (pts.length < 3) return null;
  const ps = puckScreen(),
    H = innerHeight;
  // contact: first segment moving upward that passes through the hit zone
  let ci = -1;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1],
      b = pts[i];
    if (b.y < a.y - 0.5 && segDist(a, b, ps) < ps.r) {
      ci = i;
      break;
    }
  }
  if (ci < 0) return null;
  // lowest point of the stroke leading into contact (start of the up-stroke)
  let lo = ci;
  for (let i = ci; i >= 0; i--) {
    if (pts[i].y >= pts[lo].y) lo = i;
    if (pts[lo].y - pts[i].y > 24) break;
  }
  // slap: a real down-stroke into that low point, quick, then a sharp turn upward
  let slap = false,
    charge = 0,
    top = lo;
  for (let i = lo; i >= 0; i--) {
    if (pts[i].y < pts[top].y) top = i;
    if (pts[lo].t - pts[i].t > 450) break;
  }
  const down = { x: pts[lo].x - pts[top].x, y: pts[lo].y - pts[top].y },
    downLen = Math.hypot(down.x, down.y);
  if (
    down.y > Math.max(28, H * 0.035) &&
    down.y > Math.abs(down.x) * 0.5 &&
    pts[ci].t - pts[lo].t < 260
  ) {
    const end = pts[pts.length - 1],
      up = { x: end.x - pts[lo].x, y: end.y - pts[lo].y },
      upLen = Math.hypot(up.x, up.y);
    const cos = (down.x * up.x + down.y * up.y) / (downLen * upLen || 1);
    if (upLen > downLen * 0.8 && cos < -0.25) {
      slap = true;
      charge = Math.min(1, downLen / (H * 0.18));
    }
  }
  if (live) return { slap };
  // power: peak speed over ~40ms windows around contact
  const t0 = pts[ci].t - 90,
    t1 = pts[ci].t + 90;
  let peak = 0;
  for (let i = 0; i < pts.length; i++) {
    if (pts[i].t < t0 || pts[i].t > t1) continue;
    for (let j = i + 1; j < pts.length; j++) {
      const dt = pts[j].t - pts[i].t;
      if (dt < 35) continue;
      peak = Math.max(
        peak,
        pts[i].y - pts[j].y > 0
          ? (Math.hypot(pts[j].x - pts[i].x, pts[j].y - pts[i].y) / dt) * 1000
          : 0,
      );
      break;
    }
  }
  if (!peak) {
    const a = pts[Math.max(0, ci - 1)],
      b = pts[pts.length - 1];
    peak = (Math.hypot(b.x - a.x, b.y - a.y) / Math.max(16, b.t - a.t)) * 1000;
  }
  // spin: sideways bow of the up-stroke relative to its chord
  const A = pts[lo],
    B = pts[pts.length - 1],
    cx = B.x - A.x,
    cy = B.y - A.y,
    cl = Math.hypot(cx, cy) || 1;
  let bow = 0;
  for (let i = lo; i < pts.length; i++) {
    const d = (cx * (pts[i].y - A.y) - cy * (pts[i].x - A.x)) / cl;
    if (Math.abs(d) > Math.abs(bow)) bow = d;
  }
  bow = bow / cl;
  if (Math.abs(bow) < 0.05 || cl < 40) bow = 0;
  return { release: B, pxs: peak, bow: THREE.MathUtils.clamp(bow, -0.45, 0.45), slap, charge };
}

const ray = new THREE.Raycaster(),
  goalPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
const MAGNUS = { ball: 2.4e-4, puck: 0 }; // lateral force per (rad/s · m/s)
// Fly the shot forward (gravity + floor bounces, ignoring spin/iron) to see where it meets the
// goal mouth. Returns the crossing point if it should go in (through a tutor hole if one is up).
function predictShot() {
  const r = proj.radius,
    ry = proj.kind === 'puck' ? 0.0125 : r,
    p = { x: proj.position.x, y: proj.position.y, z: proj.position.z },
    v = { x: proj.velocity.x, y: proj.velocity.y, z: proj.velocity.z };
  const h = 1 / 960,
    gl = goalLine(),
    tz = tutor ? tutor.Z + tutor.T + r : null;
  let tutorOk = !tutor;
  for (let i = 0; i < 960; i++) {
    const pz = p.z;
    p.x += v.x * h;
    p.y += v.y * h;
    p.z += v.z * h;
    v.y -= 9.81 * h;
    if (p.y < proj.restY) {
      p.y = proj.restY;
      v.y = v.y < -0.6 ? -v.y * 0.22 : 0;
    }
    if (tz !== null && pz >= tz && p.z < tz) {
      if (Math.abs(p.x) < L.goalW / 2 && p.y < L.goalH)
        tutorOk = tutor.holes.some(
          (h) =>
            (h.oL || p.x >= h.x - h.w / 2 + r) &&
            (h.oR || p.x <= h.x + h.w / 2 - r) &&
            (h.y === 0 || p.y >= h.y + ry) &&
            (h.oT || p.y <= h.y + h.h - ry),
        );
    }
    if (pz >= gl && p.z < gl) {
      const inMouth = Math.abs(p.x) < L.goalW / 2 - r - 0.01 && p.y < L.goalH - ry - 0.01;
      return inMouth && tutorOk ? { x: p.x, y: p.y, z: 0 } : null;
    }
    if (v.z >= 0) return null;
  }
  return null;
}
function shoot(g) {
  warmClips();
  const isBall = proj.kind === 'ball';
  // the same swipe comes off the blade faster on levels with a speedScale (fresh ice is quick)
  // off the slick shooting mat the puck leaves the blade quicker than off grippy asphalt
  const slick = !isBall && onMat(proj.position) ? MAT.speed : 1,
    top = L.maxSpeed * slick;
  let speed = THREE.MathUtils.clamp(
    (g.pxs / innerHeight) * 4.5 * (L.speedScale ?? 1) * slick,
    top * 0.45,
    top,
  );
  if (g.slap) speed = Math.min(top * 1.35, speed * (1.2 + 0.4 * g.charge) + 2);
  // human limits, not superheroes: the NHL's hardest slapper is ~108 mph and its best wristers
  // ~90. Speed is as swiped up to a knee (80 mph slap, 70 wrist), then tapers toward a hard ceiling
  // (110 / 90 mph) that only a perfect full-power shot on the rink gets near
  const knee = (g.slap ? 80 : 70) / 2.23694,
    cap = (g.slap ? 110 : 90) / 2.23694;
  if (speed > knee) speed = knee + (cap - knee) * Math.tanh((speed - knee) / (cap - knee));
  // aim: release point on the goal plane (clamped to sensible heights)
  ray.setFromCamera(
    new THREE.Vector2((g.release.x / innerWidth) * 2 - 1, -(g.release.y / innerHeight) * 2 + 1),
    camera,
  );
  const hit = new THREE.Vector3();
  if (!ray.ray.intersectPlane(goalPlane, hit) || hit.y > L.goalH * 2.2) {
    hit.set(hit.x || 0, L.goalH * 1.6, 0);
  }
  hit.x = THREE.MathUtils.clamp(hit.x, -L.goalW * 2, L.goalW * 2);
  const err =
    (Math.random() < 0.8 ? 0.015 : 0.06) * (speed / L.maxSpeed) * (g.slap ? 2 : 1) * L.goalW; // mostly where the finger ends
  // lofting: aimed heights are pulled toward the middle of the net (a bell curve around ~half height),
  // so lifted shots rarely die low or sail way over; deliberate ground shots (aimed very low) stay low
  const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5; // ~normal, -1..1
  const Hn = L.goalH;
  // trust the finger. Ending just OUTSIDE the frame (over a top corner, wide of a post) snaps safely
  // inside: a goal. Ending ON the frame or inside it flies true, so aiming at the iron still rings it.
  const pipe = L.net === 'nhl' ? 0.03 : L.net === 'street' ? 0.019 : 0.03,
    hw = L.goalW / 2,
    snap = 0.3 * Hn,
    safe = 0.09;
  const onNet = Math.abs(hit.x) < hw + snap && hit.y < Hn + snap;
  if (onNet) {
    // iron is a target too: ending within a band of a post or the crossbar aims dead at the pipe
    const band = 0.1,
      ix = hw + pipe,
      iy = Hn + pipe,
      ax = Math.abs(hit.x);
    const onPost = Math.abs(ax - ix) < band && hit.y < iy + band,
      onBar = Math.abs(hit.y - iy) < band && ax < ix + band;
    const outX = ax > ix + band,
      outY = hit.y > iy + band;
    if (onPost || onBar) {
      // catch the inside half of the pipe more often than not so it rings in: aimed so posts go in ~60%, crossbar ~70% (bar down!)
      if (onPost && (!onBar || Math.abs(ax - ix) < Math.abs(hit.y - iy)))
        hit.x = Math.sign(hit.x) * (Math.random() < 0.75 ? hw + pipe * 0.45 : ix + pipe * 0.8);
      else hit.y = Math.random() < 0.8 ? Hn + 0.004 : iy + pipe * 0.8;
    } else {
      if (outX) hit.x = Math.sign(hit.x) * (hw - safe);
      if (outY) hit.y = Hn - safe;
      else if (hit.y > 0.06 * Hn) hit.y = Math.max(hit.y, 0.15 * Hn);
    }
    if (!(onPost || onBar)) {
      hit.x += gauss() * err * 0.25;
      hit.y += gauss() * err * 0.15;
    } else {
      hit.x += gauss() * 0.006;
      hit.y += gauss() * 0.006;
    }
  } else {
    hit.x += gauss() * err;
    hit.y += gauss() * err * 0.7;
  }
  hit.y = Math.max(proj.restY, hit.y);
  const p = proj.position,
    d0 = Math.hypot(hit.x - p.x, hit.z - p.z),
    tt = d0 / speed;
  // spin: curved swipe -> sidespin. Ball bends (Magnus), puck just stays flat & stable.
  // the blade's curve: cups the shot (a touch more lift) and, for the ball, adds a slight natural hook;
  // the puck comes off the curve spinning one way for righties, the other for lefties
  const curved = stick && !stick.shaftPivot,
    hook = curved && isBall && !onNet ? 0.05 * HS() : 0;
  if (curved && !onNet) hit.y += 0.03 * L.goalH;
  const wyF = THREE.MathUtils.clamp(g.bow * 420, -90, 90),
    wy = THREE.MathUtils.clamp((g.bow + hook) * 420, -90, 90);
  // pre-compensate the finger's Magnus bend (not the blade's hook) so the ball finishes where the finger did
  const bend = isBall
    ? 0.5 * ((MAGNUS.ball * Math.abs(wyF) * speed) / proj.mass) * tt * tt * Math.sign(-wyF)
    : 0;
  const tx = hit.x - bend,
    dx = tx - p.x,
    dz = hit.z - p.z,
    d = Math.hypot(dx, dz);
  let vy = (hit.y - p.y + 0.5 * 9.81 * tt * tt) / tt;
  vy = Math.min(vy, speed * 0.7);
  proj.velocity.set((dx / d) * speed, vy, (dz / d) * speed);
  if (isBall) proj.angularVelocity.set(0, wy, 0);
  else {
    // pucks always leave the blade spinning; harder shots spin faster and wobble less
    const sign = wy ? Math.sign(wy) : -HS(),
      pf = speed / L.maxSpeed;
    puck.spin = sign * (25 + 45 * pf + Math.abs(wy) * 0.6);
    puck.yaw = 0;
    puck.phase = Math.random() * 6.28;
    // slappers go past maxSpeed (pf > 1): a negative base to a fractional power is NaN, which used to
    // poison the puck's orientation and bounding box so it passed through everything
    puck.wobble = THREE.MathUtils.clamp(0.22 * Math.max(0, 1 - pf) ** 1.5, 0.015, 0.22);
  }
  state.shotSpeed = speed;
  state.predict = predictShot();
  state.shotType = g.slap ? 'slap' : Math.abs(g.bow) > 0.15 ? 'curve' : 'wrist';
  sfx.shot(proj.kind, speed, g.slap);
  state.phase = 'flying';
  state.shotT = 0;
  state.shotAt = performance.now();
  state.shots++;
  if (L.id === 'rink') showRotatingAd();
  setClockSpeed(proj.velocity.length());
  trPts = [];
  document.getElementById('hint').style.opacity = 0;
  updateStats();
}
// Magnus force (ball) and gyroscopic flatness (spinning puck), applied every physics substep
world.addEventListener('preStep', () => {
  if (!proj || state.phase !== 'flying') return;
  const w = proj.angularVelocity,
    v = proj.velocity;
  if (proj.kind === 'ball') {
    const k = MAGNUS.ball;
    proj.force.x += k * (w.y * v.z);
    proj.force.z += k * (-w.y * v.x);
  }
});
// Tutor board, swept analytically every substep (no tunnelling, exact holes).
// Clean through a hole = goes on to the net. Overlapping a hole's edge or the board = bounce,
// keeping only 30% of the incoming speed (edges deflect a little sideways, like soft iron).
let tutPrev = null;
// with the tutor up, a shot only counts once it's through the board
const goalLine = () => (tutor ? tutor.Z + tutor.T : 0); // board face: anything bounced is clamped well in front of it
world.addEventListener('postStep', () => {
  if (!tutor || !proj || state.phase !== 'flying') {
    tutPrev = null;
    return;
  }
  const p = proj.position,
    v = proj.velocity,
    r = proj.radius,
    ry = proj.kind === 'puck' ? 0.0125 : r;
  const zc = tutor.Z + tutor.T + r;
  if (tutPrev && tutPrev.z >= zc && p.z < zc && v.z < 0) {
    const f = (tutPrev.z - zc) / (tutPrev.z - p.z || 1),
      x = tutPrev.x + (p.x - tutPrev.x) * f,
      y = tutPrev.y + (p.y - tutPrev.y) * f;
    const W = L.goalW / 2 - 0.03,
      Ht = L.goalH - 0.03;
    if (Math.abs(x) < L.goalW / 2 && y < L.goalH) {
      // anywhere in the mouth: the board plus the thin gap round its edge
      let clean = false,
        edge = null;
      for (const h of tutor.holes) {
        const x0 = h.x - h.w / 2,
          x1 = h.x + h.w / 2,
          y0 = h.y,
          y1 = h.y + h.h;
        const overlaps = x > x0 - r && x < x1 + r && y > y0 - ry && y < y1 + ry;
        if (!overlaps) continue;
        if (
          (h.oL || x >= x0 + r) &&
          (h.oR || x <= x1 - r) &&
          (y0 === 0 || y >= y0 + ry) &&
          (h.oT || y <= y1 - ry)
        ) {
          clean = true;
          break;
        }
        edge = h;
      }
      // a puck squeezing through the gap between board and iron gets by only ~5% of the time
      if (!clean && (Math.abs(x) >= W || y >= Ht) && Math.random() < 0.05) clean = true;
      if (!clean) {
        const pre = v.length();
        p.z = zc;
        v.z = Math.abs(v.z);
        if (edge) {
          const cx = edge.x,
            cy = edge.y + edge.h / 2;
          v.x += (x < cx ? -1 : 1) * Math.abs(v.z) * 0.4 * Math.random();
          v.y += (y < cy ? -1 : 1) * Math.abs(v.z) * 0.3 * Math.random();
        }
        const sp = v.length();
        if (sp > 0) v.scale((pre * 0.1) / sp, v); // board eats ~90%
        state.hitTutor = true;
        markImpact();
        const vol = Math.min(1, 0.25 + pre * 0.03);
        if (edge) noise(0.05, 2600, vol * 0.5, 'bandpass');
        drumThump(edge ? vol * 0.6 : vol);
        if (proj.kind === 'puck') puck.wobble = Math.min(0.5, puck.wobble + 0.2);
      }
    }
  }
  tutPrev = { x: p.x, y: p.y, z: p.z };
});
// Tutor board soaks up ~70% of the shot: after the bounce resolves, keep only 30% of incoming speed
const tutorKill = { pending: false, pre: 0, keep: 0.3, steps: 1 }; // also used by the net's base bars (keep 10%, 5% of the time a live 60%)
world.addEventListener('postStep', () => {
  if (!tutorKill.pending) return;
  // the cap holds for tutorKill.steps substeps (default 1): the rink's deep colliders can keep
  // pushing the puck out for a few substeps after the first contact
  if (--tutorKill.steps <= 0) ((tutorKill.pending = false), (tutorKill.steps = 1));
  const v = proj.velocity,
    sp = v.length(),
    want = tutorKill.pre * tutorKill.keep;
  if (sp > want) v.scale(want / sp, v);
});
// Net containment: once the shot enters the mouth, keep it inside the cage (no tunnelling
// through the mesh on hard shots); the mesh soaks up nearly all the energy.
const netState = { in: false, z: 0, e: 0.2, k: 0.85 };
let outPrev = null; // last step's position, for the outside-of-the-net sweep
world.addEventListener('postStep', () => {
  if (!proj || state.phase === 'ready') return void (outPrev = null);
  const p = proj.position,
    v = proj.velocity,
    W = L.goalW,
    H = L.goalH,
    D = L.goalD,
    r = proj.radius;
  const gl = goalLine();
  if (!netState.in && netState.z >= gl && p.z < gl && Math.abs(p.x) < W / 2 && p.y < H) {
    netState.in = true;
    if (targets.length && !state.hitTargets)
      state.noTarget = true; // targets on: no bust, no goal
    else if (!state.scored) {
      state.scored = state.crossed = true;
      state.scoreY = p.y;
      state.scoreX = p.x;
      resolve();
    } // horn + card the instant it crosses
    // ~1 in 3 shots gets hung up dead in the mesh; the rest bounce off it and drop
    const hung = Math.random() < 0.2;
    netState.e = hung ? 0.06 : 0.2 + Math.random() * 0.2;
    netState.k = hung ? 0.5 : 0.85;
  }
  const backZ = (x, y) => (netBack ? netBack(x, y) : -D * (1 - Math.min(1, Math.max(0, y) / H))); // back mesh
  // from outside (a miss coming back off the house, the boards or a wall): the mesh's outer faces
  // are walls too. Swept from the last step, so a fast rebound can't slip through the thin boxes.
  if (!netState.in && outPrev && p.y < H + r) {
    let hit = 0;
    const zb = backZ(p.x, p.y) - r;
    if (outPrev.z <= backZ(outPrev.x, outPrev.y) - r && p.z > zb && Math.abs(p.x) < W / 2 + r) {
      p.z = zb;
      if (v.z > 0) ((hit = v.z), (v.z *= -0.25), (v.x *= 0.85));
    }
    const xo = W / 2 + r;
    if (
      Math.abs(outPrev.x) >= xo &&
      Math.abs(p.x) < xo &&
      p.z < 0 &&
      p.z > backZ((Math.sign(p.x) * W) / 2, p.y)
    ) {
      p.x = Math.sign(outPrev.x) * xo;
      if (v.x * p.x < 0) ((hit = Math.max(hit, Math.abs(v.x))), (v.x *= -0.25), (v.z *= 0.85));
    }
    if (hit > 0.3) sfx.net(hit);
  }
  outPrev = { x: p.x, y: p.y, z: p.z };
  netState.z = p.z;
  if (!netState.in) return;
  let hit = 0;
  const xm = W / 2 - r;
  if (Math.abs(p.x) > xm) {
    p.x = Math.sign(p.x) * xm;
    if (v.x * p.x > 0) {
      hit = Math.max(hit, Math.abs(v.x));
      v.x *= -netState.e;
      v.z *= netState.k;
    }
  }
  if (p.y > H - r) {
    p.y = H - r;
    if (v.y > 0) {
      hit = Math.max(hit, v.y);
      v.y *= -netState.e;
    }
  }
  const zb = backZ(p.x, p.y) + r;
  if (p.z < zb) {
    p.z = zb;
    if (v.z < 0) {
      hit = Math.max(hit, -v.z);
      v.z *= -netState.e;
      v.x *= netState.k;
      if (v.y > 0) v.y *= netState.k * 0.6;
    }
  }
  const front = Math.min(-r, gl - 0.005);
  if (p.z > front && v.z > 0) {
    p.z = front;
    v.z = 0;
  }
  if (hit > 0.3) {
    markImpact();
    state.netInside = true;
    (p.y < 0.07 ? sfx.thunk : sfx.net)(hit);
    if (proj.kind === 'puck') puck.wobble = Math.min(0.5, puck.wobble + 0.15);
  }
});
// Puck: owns its ground contact and attitude. Spin keeps it flat (gyroscopic); the
// tilt is a small precessing wobble that decays, bigger on soft shots and after hitting iron.
const PUCK_MU = { asphalt: 0.6, carpet: 0.55, ice: 0.03 }; // rubber on asphalt grips: pucks die fast (ice will be its own surface)
const puck = { spin: 0, yaw: 0, phase: 0, wobble: 0 };
const _qy = new CANNON.Quaternion(),
  _qt = new CANNON.Quaternion(),
  _ax = new CANNON.Vec3(),
  _Y = new CANNON.Vec3(0, 1, 0);
world.addEventListener('postStep', () => {
  if (!proj || proj.kind !== 'puck') return;
  puckAsphalt.friction = onMat(proj.position) ? MAT.friction : 0.5; // slick plastic vs grippy asphalt
  const h = STEP,
    p = proj.position,
    v = proj.velocity;
  let onIce = false;
  if (p.y <= proj.restY + 1e-4) {
    onIce = true;
    p.y = proj.restY;
    if (v.y < 0) {
      const iv = -v.y;
      sfx.surface('puck', L.floor, iv);
      v.y = iv > 0.6 ? iv * 0.22 : 0;
      if (iv > 0.6) puck.wobble = Math.min(0.35, puck.wobble + iv * 0.03);
    }
    const hs = Math.hypot(v.x, v.z);
    if (hs > 0) {
      const ns = Math.max(0, hs - (onMat(p) ? MAT.mu : PUCK_MU[L.floor]) * 9.81 * h);
      v.x *= ns / hs;
      v.z *= ns / hs;
    }
  }
  puck.spin *= onIce ? 0.999 : 0.99995;
  puck.yaw += puck.spin * h;
  puck.phase += h * Math.max(6, Math.abs(puck.spin) * 0.35);
  puck.wobble *= onIce ? 0.99 : 0.9993;
  _qy.setFromAxisAngle(_Y, puck.yaw);
  _ax.set(Math.cos(puck.phase), 0, Math.sin(puck.phase));
  _qt.setFromAxisAngle(_ax, puck.wobble * (onIce ? 0.25 : 1));
  _qt.mult(_qy, proj.quaternion);
  proj.angularVelocity.setZero();
});
function drawTrail() {
  const now = performance.now();
  trailPts = trailPts.filter((p) => now - p.t < 450);
  tg.clearRect(0, 0, innerWidth, innerHeight);
  if (trailPts.length < 2) return;
  // one solid colour, older segments thinner: drawn opaque and faded as a whole by the canvas's
  // CSS opacity. Per-segment alpha stacked up where round caps overlap, which beaded the line into
  // blobs on phones (they deliver many short coalesced segments)
  tg.lineCap = 'round';
  tg.lineJoin = 'round';
  tg.strokeStyle = trailColor;
  for (let i = 1; i < trailPts.length; i++) {
    const a = trailPts[i - 1],
      b = trailPts[i],
      f = 1 - (now - b.t) / 450;
    tg.lineWidth = 1 + f * 11;
    tg.beginPath();
    tg.moveTo(a.x, a.y);
    tg.lineTo(b.x, b.y);
    tg.stroke();
  }
}

// ---------- Shot trail (3D ribbon, holds 1s then fades) ----------
const TR_N = 600,
  trGeo = new THREE.BufferGeometry();
trGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TR_N * 2 * 3), 3));
trGeo.setAttribute('a', new THREE.BufferAttribute(new Float32Array(TR_N * 2), 1));
{
  const idx = [];
  for (let i = 0; i < TR_N - 1; i++) {
    const k = i * 2;
    idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
  }
  trGeo.setIndex(idx);
}
const trMesh = new THREE.Mesh(
  trGeo,
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { c: { value: new THREE.Color(0xffffff) } },
    vertexShader:
      'attribute float a;varying float va;void main(){va=a;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'uniform vec3 c;varying float va;void main(){gl_FragColor=vec4(c,va);}',
  }),
);
trMesh.frustumCulled = false;
trMesh.renderOrder = 10;
scene.add(trMesh);
// sample every physics substep (not every render frame) so even a 40 m/s puck leaves a continuous ribbon
world.addEventListener('postStep', () => {
  if (!proj) return;
  const now = performance.now();
  if (!(state.phase === 'flying' || (state.phase === 'done' && now - state.doneAt < 400))) return;
  const p = proj.position,
    last = trPts[trPts.length - 1];
  if (!last || Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z) > 0.02) {
    trPts.push({ x: p.x, y: p.y + 0.004, z: p.z, t: now });
    if (trPts.length > TR_N) trPts.shift();
  }
});
let trPts = [];
const _t = new THREE.Vector3(),
  _s = new THREE.Vector3(),
  _cd = new THREE.Vector3();
function updateTrail() {
  const now = performance.now();
  trPts = trPts.filter((q) => now - q.t < 1500);
  const pos = trGeo.attributes.position.array,
    al = trGeo.attributes.a.array,
    n = trPts.length,
    w = proj.radius * 0.8;
  camera.getWorldDirection(_cd);
  for (let i = 0; i < TR_N; i++) {
    const q = trPts[Math.min(i, n - 1)];
    if (!q || i >= n) {
      al[i * 2] = al[i * 2 + 1] = 0;
      if (q) {
        for (const k of [0, 1]) pos.set([q.x, q.y, q.z], (i * 2 + k) * 3);
      }
      continue;
    }
    const a = trPts[Math.max(0, i - 1)],
      b = trPts[Math.min(n - 1, i + 1)];
    _t.set(b.x - a.x, b.y - a.y, b.z - a.z);
    _s.crossVectors(_t, _cd)
      .normalize()
      .multiplyScalar(w * (0.3 + (0.7 * i) / Math.max(1, n - 1)));
    pos.set([q.x + _s.x, q.y + _s.y, q.z + _s.z], i * 6);
    pos.set([q.x - _s.x, q.y - _s.y, q.z - _s.z], i * 6 + 3);
    const age = now - q.t,
      f = age < 1000 ? 1 : 1 - (age - 1000) / 500;
    al[i * 2] = al[i * 2 + 1] = 0.7 * f;
  }
  trGeo.attributes.position.needsUpdate = true;
  trGeo.attributes.a.needsUpdate = true;
}

// ---------- Result card ----------
function showCard(big, who) {
  S.card.value = { big, who, id: (S.card.value?.id ?? 0) + 1 };
}
function flash() {
  document
    .getElementById('bg')
    .animate([{ filter: 'brightness(1.6)' }, { filter: 'brightness(1)' }], { duration: 250 });
}
function updateStats() {
  S.stats.value = { goals: state.goals, shots: state.shots, streak: state.streak };
  saveStats(S.stats.value);
}
const MISS = CARDS.miss;
function resolve() {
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

// ---------- Loop ----------
let camT = 0;
const _cb = new THREE.Vector3(),
  _cl = new THREE.Vector3(),
  _cp = new THREE.Vector3(),
  _ct = new THREE.Vector3(),
  chase = { w: 0 };
const clock = new THREE.Clock();
let prevZ = 0;
// ---------- Loop scheduling: sleep when nothing moves (battery) ----------
// The loop stops once the puck is set, the stick is at rest, the camera has settled and the
// trails have faded. Input, level changes, resets and resizes wake it.
let running = false,
  quietFrames = 0;
export function wake() {
  quietFrames = 0;
  if (running) return;
  running = true;
  clock.getDelta(); // don't count the sleep as one huge frame
  requestAnimationFrame(tick);
}
const _camErr = new THREE.Vector3();
// a resting body jitters ~0.01 m/s in contact; below these it counts as settled
const moving = (b) =>
  b.velocity.lengthSquared() > 0.0025 || b.angularVelocity.lengthSquared() > 0.04;
const dinoMoving = () =>
  (!!dino && moving(dino)) ||
  (!!spareStick?.loose && moving(spareStick.body)) ||
  (!!speedClock?.body && moving(speedClock.body));
function isQuiet() {
  if (state.phase !== 'ready' || finger.on || trailPts.length || trPts.length || chase.w > 0.001)
    return false;
  if (stick && stick.cur.distanceToSquared(restBlade()) > 1e-8) return false;
  if (_camErr.copy(camera.position).sub(camHome).lengthSq() > 1e-8) return false;
  if (dinoMoving()) return false;
  if (bits.length) return false;
  return true;
}
function next() {
  quietFrames = isQuiet() ? quietFrames + 1 : 0;
  if (quietFrames > 20) {
    running = false;
    ring.material.opacity = 0.6; // freeze the pulse at a visible level
    renderer.render(scene, camera);
    return;
  }
  requestAnimationFrame(tick);
}
// ?perf: a small readout of frame rate, physics cost per frame and the last shot's flight time
// against what its speed says it should be (is a shot that looks slow the game, or the device?)
const PERF = new URLSearchParams(location.search).has('perf');
let perfEl = null,
  perfN = 0,
  perfDt = 0,
  perfPh = 0;
let perfShot = null,
  perfShots = [],
  perfHead = '';
function perfFrame(raw, ms, dt) {
  if (!perfEl) {
    perfEl = document.createElement('div');
    perfEl.style.cssText =
      'position:fixed;left:50%;transform:translateX(-50%);top:64px;z-index:99;font:12px/1.3 monospace;color:#0f0;background:#000c;padding:4px 6px;border-radius:4px;white-space:pre;max-width:96vw;overflow:hidden';
    const txt = document.createElement('div'),
      btn = document.createElement('button');
    btn.textContent = 'Copy';
    btn.style.cssText =
      'margin-top:4px;font:12px monospace;color:#000;background:#0f0;border:0;border-radius:3px;padding:3px 10px';
    btn.onclick = () => {
      const t = txt.textContent + '\n' + navigator.userAgent;
      (navigator.clipboard?.writeText(t) ?? Promise.reject()).then(
        () => (btn.textContent = 'Copied'),
        () => (btn.textContent = 'Copy failed'),
      );
      setTimeout(() => (btn.textContent = 'Copy'), 1500);
    };
    perfEl.append(txt, btn);
    perfEl.txt = txt;
    document.body.appendChild(perfEl);
  }
  // per shot, until it reaches the goal line: game time vs wall time, frames, the worst frame
  if (state.phase === 'flying') {
    if (!perfShot || perfShot.at !== state.shotAt)
      perfShot = { at: state.shotAt, sim: 0, frames: 0, worst: 0, done: false };
    if (!perfShot.done) {
      perfShot.sim += dt;
      perfShot.frames++;
      perfShot.worst = Math.max(perfShot.worst, raw);
      if (state.planeAt) {
        perfShot.done = true;
        const P = proj.position;
        perfShots.unshift(
          `${(state.shotSpeed * 3.6).toFixed(0)} km/h ${state.shotType}: ${(state.planeAt - state.shotAt).toFixed(0)} ms wall, ` +
            `${(perfShot.sim * 1000).toFixed(0)} ms game, ${((spot.r / state.shotSpeed) * 1000).toFixed(0)} ideal; ` +
            `${perfShot.frames} frames, worst ${(perfShot.worst * 1000).toFixed(0)} ms; ` +
            `now ${proj.velocity.length().toFixed(1)} m/s at (${P.x.toFixed(1)},${P.y.toFixed(1)})`,
        );
        perfShots.length = Math.min(perfShots.length, 8);
      }
    }
  }
  perfN++;
  perfDt += raw;
  perfPh += ms;
  if (perfN >= 20) {
    perfHead = `${L.id} · ${(perfN / perfDt).toFixed(0)} fps · physics ${(perfPh / perfN).toFixed(1)} ms/frame`;
    perfN = perfDt = perfPh = 0;
  }
  perfEl.txt.textContent = [perfHead, ...perfShots].join('\n');
}
// fixed steps, run until the game has caught up with the clock. (cannon's own catch-up mode,
// world.step(STEP, dt, max), bails out once a frame's stepping takes longer than one STEP of wall
// time: ~1 ms at 960 Hz, so it dropped most of every frame and shots crawled at a fraction of their
// real speed, worst on phones.) Capped at 0.1 s of game time per frame.
let physAcc = 0;
function stepWorld(dt) {
  physAcc += dt;
  let n = 0;
  while (physAcc >= STEP && n < 104) {
    world.step(STEP);
    physAcc -= STEP;
    n++;
  }
  if (n >= 104) physAcc = 0;
}
function tick() {
  const raw = clock.getDelta(),
    dt = Math.min(raw, 0.1);
  prevZ = proj.position.z;
  // physics only runs while a shot is live or a prop is still settling; a set puck needs none
  if (state.phase !== 'ready' || dinoMoving()) {
    const t0 = PERF && performance.now();
    stepWorld(dt);
    if (PERF) perfFrame(raw, performance.now() - t0, dt);
    clampToGarage();
  }
  // rolling / sliding resistance when on the floor
  const p = proj.position,
    v = proj.velocity;
  if (p.y < proj.restY + 0.006) {
    const k = proj.kind === 'puck' && onMat(p) ? MAT.roll : ROLL[proj.kind][L.floor],
      hs = Math.hypot(v.x, v.z);
    if (hs > 0) {
      const ns = Math.max(0, hs - k * dt);
      v.x *= ns / hs;
      v.z *= ns / hs;
    }
    if (proj.kind === 'ball') {
      proj.angularVelocity.scale(1 - Math.min(1, k * dt * 0.5), proj.angularVelocity);
    }
  }
  // goal detection: crossed the goal line inside the frame

  if (state.phase === 'flying') {
    state.shotT += dt;
    const sp = v.length();
    // the call (card + horn) lands with the camera stop (see shotSettled)
    if (!state.planeAt && p.z < 0) {
      state.planeAt = performance.now();
      state.planeX = p.x;
      state.planeY = p.y;
    }
    // off the iron / tutor and heading back out (or 0.3s after a post still not in), or stopped dead: call it now
    if (state.hitTutor && !state.scored && !state.hitPost && v.z > 0.3) resolve();
    else if (state.hitPost && !state.scored && (v.z > 0.5 || state.shotT - state.postT > 0.3))
      resolve();
    else if (!state.scored && state.shotT > 0.6 && sp < 0.15) resolve();
    else if (shotSettled()) resolve();
  }
  drawTrail();
  updateTrail();
  updateBits(dt);
  syncProps();
  updateStick();
  projMesh.position.copy(p);
  projMesh.quaternion.copy(proj.quaternion);
  ring.visible = state.phase === 'ready' && !AD?.bare;
  ring.position.set(p.x, 0.002, p.z);
  ring.material.opacity = 0.35 + 0.3 * Math.sin(performance.now() / 250);
  // camera holds still 1.5 s after the shot's first impact
  // (iron, net, tutor, dino), or after crossing the goal-mouth plane untouched; resumes on the next setup
  if (state.phase === 'ready') camT = 0;
  else camT += dt;
  if ((state.phase === 'done' && !state.scored) || (state.phase !== 'ready' && shotSettled())) {
    renderer.render(scene, camera);
    next();
    return;
  }
  // subtle camera follow
  const follow = state.phase === 'flying' ? 0.12 : 0;
  const base = _cb.set(camHome.x + (p.x - spot.x) * follow, camHome.y, camHome.z),
    look = _cl.set(camTarget.x + (p.x - spot.x) * 0.15, camTarget.y, camTarget.z);
  // slapper chase cam: swoop in behind the puck and ride it to the net, then ease back
  // chase only slappers predicted to score; once it's past the line, hold on the spot it crossed
  const pr = state.predict,
    crossed = pr && p.z < 0.05;
  const wantChase =
    pr &&
    state.shotType === 'slap' &&
    state.shotSpeed > 25 &&
    (state.phase === 'flying' || performance.now() - (state.doneAt || 0) < 900);
  chase.w += ((wantChase ? 1 : 0) - chase.w) * (wantChase ? 0.12 : 0.06);
  if (chase.w > 0.001) {
    if (pr) chase.c = pr;
    if (crossed || !pr) {
      const c = chase.c || pr || p;
      _cp.set(c.x * 0.6, c.y + 0.35, 1.5);
      _ct.set(c.x * 0.8, c.y, -0.2);
    } else {
      const ahead = Math.max(0.6, Math.min(1.1, p.z + 0.6));
      _cp.set(p.x * 0.8, p.y + 0.18 + 0.2 * ahead, p.z + ahead);
      _ct.set(p.x + (pr.x - p.x) * 0.5, p.y + (pr.y - p.y) * 0.5 + 0.02, Math.min(p.z - 1, -0.2));
    }
    base.lerp(_cp, chase.w);
    look.lerp(_ct, chase.w);
  }
  camera.position.lerp(base, chase.w > 0.001 ? 0.35 : 0.08);
  camera.lookAt(look);
  if (AD?.tilt) camera.rotateX(AD.tilt); // ?tilt=: pitch the ad camera (negative looks down)
  renderer.render(scene, camera);
  next();
}

// ---------- Public API (used by the UI) ----------
export function setLevel(i) {
  buildLevel(i);
  state.streak = 0;
  updateStats();
}
export function rebuildLevel() {
  buildLevel(S.level.value);
}
export function rebuildStick() {
  if (stick) {
    levelGroup.remove(stick.g);
    buildStick();
  }
}
export function start() {
  addEventListener('keydown', (e) => {
    if (e.key === ' ' || e.key === 'r') resetProj();
  });
  addEventListener('resize', () => {
    renderer.setSize(innerWidth, innerHeight);
    wake();
    if (L) frameCamera();
  });
  if (AD) {
    document.body.classList.add('ad');
    if (AD.hand === 'L' || AD.hand === 'R') S.hand.value = AD.hand;
    buildLevel(AD.level);
    if (AD.bare) {
      projMesh.visible = false;
      return;
    }
    wake();
    adLoop();
    return;
  }
  buildLevel(S.level.value);
  updateStats();
  wake();
  hideHint(1000);
}

// ?ad=<level>: no UI, no sound, the game plays itself: a swipe every few seconds at a random
// corner, sometimes a slapper. Used by ad.html for the wpghockey.ca banner.
const AD = (() => {
  const q = new URLSearchParams(location.search).get('ad');
  return q === null
    ? null
    : {
        level: Math.max(0, Math.min(2, +q || 0)),
        tilt: +(new URLSearchParams(location.search).get('tilt') ?? 0) || 0,
        hand: new URLSearchParams(location.search).get('hand'), // ?hand=L|R: for scene captures
        bare: new URLSearchParams(location.search).has('bare'), // ?bare: no stick or puck (menu cards)
      };
})();
const frame = () => new Promise((r) => requestAnimationFrame(r));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function adSwipe() {
  const ps = puckScreen(),
    H = innerHeight,
    corner = [-1, 1][Math.floor(Math.random() * 2)],
    aim = toScreen(
      corner * L.goalW * (0.3 + Math.random() * 0.12),
      L.goalH * (0.35 + Math.random() * 0.45),
      0,
    ),
    slap = Math.random() < 0.3,
    // swipe speed for ~70% of the level's max (the engine maps px/s over screen height to m/s)
    pxs = (0.7 * L.maxSpeed * H) / 4.5 / (L.speedScale ?? 1),
    path = [];
  const start = { x: ps.x - corner * 10, y: ps.y + H * 0.05 };
  if (slap)
    path.push({ x: start.x, y: start.y - H * 0.16, dt: 0 }, { x: start.x, y: start.y, dt: 120 });
  else path.push({ x: start.x, y: start.y, dt: 0 });
  // up through the puck toward the aim point, cut off part way like a real flick
  const end = { x: ps.x + (aim.x - ps.x) * 0.45, y: ps.y + (aim.y - ps.y) * 0.45 },
    len = Math.hypot(end.x - start.x, end.y - start.y),
    n = 8;
  for (let i = 1; i <= n; i++)
    path.push({
      x: start.x + ((end.x - start.x) * i) / n,
      y: start.y + ((end.y - start.y) * i) / n,
      dt: (len / pxs / n) * 1000,
    });
  let t = performance.now();
  const ev = (p) => ({ clientX: p.x, clientY: p.y, timeStamp: (t += p.dt), pointerId: 1 });
  activeId = 1;
  pts.length = 0;
  trailPts = [];
  trailColor = slap ? '#ffd400' : '#fff';
  for (const p of path) {
    sample(ev(p));
    wake();
    await frame();
  }
  finish();
}
async function adLoop() {
  await sleep(900 + Math.random() * 900); // the three panels drift out of step
  for (;;) {
    while (state.phase !== 'ready') await sleep(100);
    await sleep(700);
    await adSwipe();
    await sleep(500);
  }
}
