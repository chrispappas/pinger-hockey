export type Floor = 'carpet' | 'asphalt' | 'ice';
export type NetKind = 'street' | 'nhl';

export interface Level {
  id: 'basement' | 'driveway' | 'rink';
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
  /** multiplies the swipe-to-speed mapping (default 1) */
  speedScale?: number;
  frame: number;
}

// ---------- Levels ----------
export const LEVELS: readonly Level[] = [
  {
    id: 'basement',
    name: 'THE BASEMENT',
    sub: 'Mini-stick · foam ball · carpet',
    who: 'Rec Room Rookie',
    bg: '#1c1915', // a closed room: walls and ceiling all round, so the backdrop barely shows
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
    sub: 'Real puck · asphalt · driveway net',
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
  {
    id: 'rink',
    name: 'THE RINK',
    sub: 'Real puck · ice · NHL net',
    who: 'Beer League Legend',
    bg: 'radial-gradient(ellipse at 50% 25%,#bfe6ff 0%,#3a74b8 45%,#0a1630 100%)',
    floor: 'ice',
    proj: 'puck',
    net: 'nhl',
    goalW: 1.8288,
    goalH: 1.2192,
    goalD: 1.016,
    dist: 7,
    maxSpeed: 46,
    speedScale: 1.35,
    frame: 0xd71920,
  },
];
