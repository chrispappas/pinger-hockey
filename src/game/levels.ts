export type Floor = 'carpet' | 'asphalt' | 'ice';
export type NetKind = 'street' | 'nhl';

export interface Level {
  id: 'basement' | 'driveway' | 'rink' | 'locker';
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
  /** a throwing scene (locker room): no net, stick or targets; tape balls lobbed into bins */
  throw?: boolean;
  /** shots taken from one spot (or seat) before moving to a new one; default SHOTS_PER_SPOT; 0 =
   *  never on its own (the move button only) */
  shotsPerSpot?: number;
}
/** The locker room's mini-sticks setting, laid over its level: the basement's mini net, foam ball and
 *  stick, shot into the corner by the bathroom door (locker.ts MINI_NET); the bins move aside. */
export const LOCKER_MINI: Partial<Level> = {
  sub: 'Mini-stick · foam ball · mini net',
  who: 'Stall Sniper',
  proj: 'ball',
  goalW: 1.2,
  goalH: 0.75,
  goalD: 0.45,
  dist: 3,
  maxSpeed: 14,
  frame: 0xe8e8e8,
  throw: false,
  shotsPerSpot: undefined,
};
/** Shots from one spot before it moves, where a level doesn't set its own shotsPerSpot. */
export const SHOTS_PER_SPOT = 5;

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
  {
    id: 'locker',
    name: 'THE LOCKER ROOM',
    sub: 'Tape balls · garbage can · blue bin',
    who: 'Dressing Room Dunker',
    bg: '#1a1d20', // a closed room
    floor: 'carpet', // physics only: soft and grippy like the rubber floor (locker.ts draws the room)
    proj: 'ball',
    goalW: 0, // no net: nothing crosses a goal mouth (locker.ts scores the bins)
    goalH: 1,
    goalD: 0.3,
    dist: 3,
    maxSpeed: 12,
    frame: 0x8a8f94,
    throw: true,
    shotsPerSpot: 0, // stay at your stall until you press the move button
  },
];
