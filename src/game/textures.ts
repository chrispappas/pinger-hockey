// Procedural canvas textures.
import * as THREE from 'three';

// ---------- Textures ----------
// generated once per surface and reused for the rest of the session (cracks/specks stay put)
export type FloorKind = 'carpet' | 'asphalt' | 'ice';
export interface FloorTexture {
  map: THREE.CanvasTexture;
  alphaMap: THREE.CanvasTexture;
}
/** 2D context of a fresh canvas (never null for '2d'). */
export function ctx2d(c: HTMLCanvasElement): CanvasRenderingContext2D {
  return c.getContext('2d')!;
}
export const texCache: Partial<Record<FloorKind, FloorTexture>> = {};
export function floorTexture(kind: FloorKind): FloorTexture {
  return (texCache[kind] ||= makeFloorTexture(kind));
}
export function makeFloorTexture(kind: FloorKind): FloorTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const g = ctx2d(c);
  const base = kind === 'carpet' ? [70, 58, 92] : [58, 60, 66];
  g.fillStyle = `rgb(${base.join()})`;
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
  const ag = ctx2d(a);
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
export function netTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = ctx2d(c);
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
