// Shot guides (a player setting, S.guidesOn): a vertical two-handle slider on the right edge that
// sets how short a flick's follow-through must be to stay low and how long to go high (FOLLOW,
// fractions of screen height; persisted), and the two bounds drawn as arcs around the puck. The
// track runs from the puck's height up to the top of the screen, so each handle sits level with
// the top of its arc. Both fade to GUIDE_FADE while a shot is being swiped.
import { effect } from '@preact/signals';
import { S } from '../store';
import { wake } from './loop';
import { stage } from './renderer';
import { FOLLOW, OVER } from './shot';

export const TUNE_KEY = 'pinger.follow3';
export const GUIDE_FADE = 0.5;
let box: HTMLDivElement | null = null;
// the puck's screen height, px: the bottom of the track (set each frame by drawBounds)
let puckY = innerHeight * 0.8;
const places: (() => void)[] = [];
/** Arcs at the low and high follow-through lengths around the puck (called from drawTrail). */
export function drawBounds(g: CanvasRenderingContext2D, x: number, y: number, swiping: boolean) {
  const a = swiping ? GUIDE_FADE : 1;
  const help = S.help.value;
  if (box) {
    box.style.opacity = String(a);
    // above the help overlay, and shown under it even when guides are off
    // (not in a run: the arcs are enough, and the track would cross the run bar)
    box.style.display = (S.guidesOn.value || help) && !S.run.value ? '' : 'none';
    if (Math.abs(y - puckY) > 0.5) {
      puckY = y;
      box.style.height = `${y}px`;
      for (const p of places) p();
    }
  }
  if (!S.guidesOn.value && !help) return;
  g.save();
  g.globalAlpha = a;
  g.lineWidth = 3;
  g.setLineDash([10, 6]);
  g.font = '700 13px system-ui';
  g.textAlign = 'center';
  for (const [key, color, label] of [
    ['low', '#f90', 'LOW'],
    ['high', '#09f', 'HIGH'],
  ] as const) {
    const r = FOLLOW[key] * innerHeight;
    // dark under-stroke for contrast (shadowBlur here cost Android Chrome a blur every frame)
    g.beginPath();
    g.arc(x, y, r, Math.PI * 1.05, Math.PI * 1.95);
    g.strokeStyle = '#0008';
    g.lineWidth = 5;
    g.stroke();
    g.strokeStyle = g.fillStyle = color;
    g.lineWidth = 3;
    g.stroke();
    g.fillText(label, x, y - r - 6);
  }
  // where a runaway flick fires itself, sailing over the net
  const r = (FOLLOW.high + OVER) * innerHeight;
  g.strokeStyle = '#f33';
  g.globalAlpha *= 0.6;
  g.setLineDash([3, 7]);
  g.beginPath();
  g.arc(x, y, r, Math.PI * 1.05, Math.PI * 1.95);
  g.stroke();
  g.restore();
}
export function mountTune() {
  try {
    Object.assign(FOLLOW, JSON.parse(localStorage.getItem(TUNE_KEY) ?? '{}'));
  } catch {}
  box = document.createElement('div');
  box.id = 'guide-box'; // styles.css lifts it above the help overlay's dimming
  const el = box;
  el.style.cssText =
    `position:fixed;right:14px;top:0;height:${puckY}px;width:44px;z-index:50;touch-action:none;` +
    'font:11px system-ui;color:#fff;user-select:none;transition:opacity .2s';
  el.innerHTML =
    '<div style="position:absolute;left:20px;top:0;bottom:0;width:4px;background:#fff6;border-radius:2px"></div>';
  stage.appendChild(el);
  effect(() => {
    el.style.display = S.guidesOn.value || S.help.value ? '' : 'none';
    wake(); // also when the help overlay opens or closes: it animates the gauge
  });
  const knob = (key: 'high' | 'low', label: string, color: string) => {
    const k = document.createElement('div');
    k.style.cssText =
      `position:absolute;left:6px;width:32px;height:22px;margin-top:-11px;border-radius:11px;` +
      `background:${color};display:flex;align-items:center;justify-content:center;cursor:ns-resize;` +
      'box-shadow:0 1px 4px #0008;font-weight:600;color:#000';
    const num = document.createElement('span');
    num.style.cssText =
      'position:absolute;right:38px;padding:1px 5px;border-radius:6px;background:#000a;' +
      `color:${color};font:700 12px ui-monospace,monospace;white-space:nowrap`;
    const place = () => {
      // level with the top of the arc; arcs past the top of the screen park the handle at the top
      k.style.top = `${Math.max(11, puckY - FOLLOW[key] * innerHeight)}px`;
      k.textContent = label;
      // the value as it reads in FOLLOW (shot.ts), to copy into the defaults
      num.textContent = FOLLOW[key].toFixed(2);
      k.appendChild(num);
      k.title = `${label === 'H' ? 'High' : 'Low'} at ${Math.round(FOLLOW[key] * 100)}% of screen`;
    };
    k.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      k.setPointerCapture(e.pointerId);
    });
    k.addEventListener('pointermove', (e) => {
      if (!k.hasPointerCapture(e.pointerId)) return;
      let v = (puckY - e.clientY) / innerHeight;
      v = Math.max(0, Math.min(puckY / innerHeight, v));
      // the low handle stays below the high one
      FOLLOW[key] =
        key === 'low' ? Math.min(v, FOLLOW.high - 0.02) : Math.max(v, FOLLOW.low + 0.02);
      for (const p of places) p(); // the other handle may have been pushed along
      localStorage.setItem(TUNE_KEY, JSON.stringify(FOLLOW));
      wake();
    });
    place();
    places.push(place);
    el.appendChild(k);
  };
  knob('high', 'H', '#7cf');
  knob('low', 'L', '#fc7');
}
