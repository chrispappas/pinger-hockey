export type Floor = 'carpet' | 'asphalt';
export type NetKind = 'street' | 'nhl';

export interface Level {
  id: 'basement' | 'driveway';
  name: string;
  sub: string;
  who: string;
  bg: string;
  floor: Floor;
  proj: 'ball' | 'puck';
  net?: NetKind;
  goalW: number;
  goalH: number;
  goalD: number;
  dist: number;
  maxSpeed: number;
  frame: number;
}

// ---------- Levels ----------
export const LEVELS: readonly Level[] = [
  {
    id: 'basement',
    name: 'THE BASEMENT',
    sub: 'Mini-stick · foam ball · carpet',
    who: 'Rec Room Rookie',
    bg: 'radial-gradient(ellipse at 50% 30%,#ff9a3c 0%,#e2492f 45%,#5a1240 100%)',
    floor: 'carpet',
    proj: 'ball',
    goalW: 1.2,
    goalH: 0.75,
    goalD: 0.45,
    dist: 3.2,
    maxSpeed: 14,
    frame: 0xe8e8e8,
  },
  {
    id: 'driveway',
    name: 'THE DRIVEWAY',
    sub: 'Real puck · asphalt · full-size net',
    who: 'Cul-de-sac Sniper',
    bg: 'radial-gradient(ellipse at 50% 30%,#4fd1ff 0%,#1f6fd1 45%,#0b1a4a 100%)',
    floor: 'asphalt',
    proj: 'puck',
    net: 'street',
    goalW: 1.3716,
    goalH: 1.1176,
    goalD: 0.6096,
    dist: 6.5,
    maxSpeed: 34,
    frame: 0xd71920,
  },
];
