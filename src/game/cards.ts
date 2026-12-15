export const softPost = (): string => {
  const x = Math.random();
  return x < 0.3 ? 'DOINK' : x < 0.8 ? 'DING' : 'BOINK';
};
export const pick = <T>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];
export const CARDS: Record<string, readonly string[]> = {
  miss: [
    'WIDE',
    'MISSED',
    'OFF TARGET',
    'NOT TODAY',
    'YIKES',
    'WHIFF',
    'SAILED IT',
    'NOPE',
    'SO CLOSE',
    'HIGH & WIDE',
    'ROBBED BY AIR',
  ],
  ping: ['PING!', 'CLANG', 'IRON', 'TING', 'RANG IT'],
  barOut: ['BAR DOINK', 'BAR DOINK', 'CROSSBAR', 'SO CLOSE TO BAR DOWN', 'BAR & OUT'],
  top: ['TOP CHED', 'TOP SHELF', 'TOP BINS', 'TOP CHEESE', 'WHERE MAMA KEEPS THE COOKIES'],
  five: ['FIVE HOLE', 'THROUGH THE LEGS', 'BETWEEN THE PIPES'],
  picked: ['PICKED IT', 'PICKED THE CORNER', 'LASER', 'THREADED IT'],
  bar: ['BAR DOWN', 'BAR DOWN!', 'CROSSBAR & IN'],
  post: ['POST & IN', 'OFF THE POST & IN', 'PIPE & IN'],
  dinoDown: ['EXTINCT', 'CLEVER GIRL', 'AH AH AH', 'METEOR', 'FOSSILIZED'],
  dinoHit: ['RAWR', 'DINO SAVE', 'T-REX STOP', 'SHORT ARMS, BIG SAVE'],
  dinoGoal: ['DINO DOWN', 'JURASSIC SNIPE', 'EXTINCTION EVENT'],
  tv: [
    'DAD MAD',
    'RUH ROH',
    'YIKES',
    'NOT THE TV',
    'MOM!',
    "YOU'RE GROUNDED",
    'THERE GOES THE WARRANTY',
  ],
  tutor: ['STONED', 'DENIED', 'BRICKED', 'WALL', 'NO SOUP'],
  slap: ['SLAPPER', 'CANNON', 'BOOMER', 'ONE-TIMER', 'HEAVY'],
  snipe: ['SNIPE', 'SNIPED', 'DIRTY', 'DANGLE & SNIPE', 'CHIRP THIS'],
  banana: ['BANANA', 'BENDER', 'CURVEBALL', 'SWERVE'],
  fire: ['ON FIRE', 'HEATING UP', 'UNSTOPPABLE', 'HAT TRICK HEAT'],
  goal: [
    'GOAL',
    'SCORES',
    'BURIED IT',
    'TUCKED IT',
    'LIGHT THE LAMP',
    'TOP OF THE CREASE',
    'IN THE BACK',
    'MONEY',
  ],
};
