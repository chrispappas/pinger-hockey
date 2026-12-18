// Dev-only tuning: a vertical two-handle slider on the right edge that sets how short a flick's
// follow-through must be to go low and how long to go high (FOLLOW, fractions of screen height).
// Shown on the dev server, Cloudflare preview builds or with ?tune; values persist in localStorage.
// Also draws the two bounds as arcs around the puck: a flick ending inside the inner one stays on
// the ice, one ending past the outer one goes top shelf.
import { wake } from './loop';
import { stage } from './renderer';
import { FOLLOW } from './shot';

export const TUNE_MAX = 0.8; // top of the track, as a fraction of screen height
export const TUNE_KEY = 'pinger.follow2';
export const TUNE =
  import.meta.env.DEV ||
  (!!import.meta.env.CF_PAGES_BRANCH && import.meta.env.CF_PAGES_BRANCH !== 'main') ||
  new URLSearchParams(location.search).has('tune');
/** Arcs at the low and high follow-through lengths around the puck (called from drawTrail). */
export function drawBounds(g: CanvasRenderingContext2D, x: number, y: number) {
  if (!TUNE) return;
  g.save();
  g.lineWidth = 3;
  g.setLineDash([10, 6]);
  g.shadowColor = '#000a';
  g.shadowBlur = 3;
  g.font = '700 13px system-ui';
  g.textAlign = 'center';
  for (const [key, color, label] of [
    ['low', '#f90', 'LOW'],
    ['high', '#09f', 'HIGH'],
  ] as const) {
    const r = FOLLOW[key] * innerHeight;
    g.strokeStyle = g.fillStyle = color;
    g.beginPath();
    g.arc(x, y, r, Math.PI * 1.05, Math.PI * 1.95);
    g.stroke();
    g.fillText(label, x, y - r - 6);
  }
  g.restore();
}
export function mountTune() {
  if (!TUNE) return;
  try {
    Object.assign(FOLLOW, JSON.parse(localStorage.getItem(TUNE_KEY) ?? '{}'));
  } catch {}
  const box = document.createElement('div');
  box.style.cssText =
    'position:fixed;right:14px;top:20%;height:60%;width:44px;z-index:50;touch-action:none;' +
    'font:11px system-ui;color:#fff;user-select:none';
  box.innerHTML =
    '<div style="position:absolute;left:20px;top:0;bottom:0;width:4px;background:#fff6;border-radius:2px"></div>';
  stage.appendChild(box);
  const knob = (key: 'high' | 'low', label: string, color: string) => {
    const k = document.createElement('div');
    k.style.cssText =
      `position:absolute;left:6px;width:32px;height:22px;margin-top:-11px;border-radius:11px;` +
      `background:${color};display:flex;align-items:center;justify-content:center;cursor:ns-resize;` +
      'box-shadow:0 1px 4px #0008;font-weight:600;color:#000';
    const place = () => {
      k.style.top = `${(1 - FOLLOW[key] / TUNE_MAX) * 100}%`;
      k.textContent = label;
      k.title = `${label === 'H' ? 'High' : 'Low'} at ${Math.round(FOLLOW[key] * 100)}% of screen`;
    };
    k.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      k.setPointerCapture(e.pointerId);
    });
    k.addEventListener('pointermove', (e) => {
      if (!k.hasPointerCapture(e.pointerId)) return;
      const r = box.getBoundingClientRect();
      let v = (1 - (e.clientY - r.top) / r.height) * TUNE_MAX;
      v = Math.max(0, Math.min(TUNE_MAX, v));
      // the low handle stays below the high one
      FOLLOW[key] =
        key === 'low' ? Math.min(v, FOLLOW.high - 0.02) : Math.max(v, FOLLOW.low + 0.02);
      place();
      localStorage.setItem(TUNE_KEY, JSON.stringify(FOLLOW));
      wake();
    });
    place();
    box.appendChild(k);
  };
  knob('high', 'H', '#7cf');
  knob('low', 'L', '#fc7');
}
