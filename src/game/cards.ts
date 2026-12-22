export const softPost = (): string => {
  const x = Math.random();
  return x < 0.3 ? 'DOINK' : x < 0.8 ? 'DING' : 'BOINK';
};
// random, but never the same card twice in a row from the same list
const lastPick = new WeakMap<readonly unknown[], number>();
export const pick = <T>(a: readonly T[]): T => {
  let i = Math.floor(Math.random() * a.length);
  if (a.length > 1 && i === lastPick.get(a))
    i = (i + 1 + Math.floor(Math.random() * (a.length - 1))) % a.length;
  lastPick.set(a, i);
  return a[i];
};
export const CARDS: Record<string, readonly string[]> = {
  miss: [
    'MISSED',
    'OFF TARGET',
    'NOT TODAY',
    'YIKES',
    'WHIFF',
    'NOPE',
    'SO CLOSE',
    'ROBBED BY AIR',
  ],
  // a miss with a reason (missCue, mark.ts): the card agrees with it
  high: ['SAILED IT', 'OVER THE BAR', 'TOO HIGH', 'UP AND OUT'],
  wide: ['WIDE', 'PULLED IT', 'JUST WIDE OF IT'],
  short: ['NEEDS MORE', 'RAN OUT OF GAS', 'TOO SOFT'],
  lob: ['FROM DOWNTOWN', 'RAINMAKER', 'HAIL MARY', 'OUT OF ORBIT', 'SKY HOOK'],
  bottle: ['HYDRATED', 'WATER BREAK', 'BOTTLE FLIP', 'SPILL ON AISLE 5', 'DRINK UP'],
  // locker room: where the tape ball ended up
  can: ['TRASH TALK', 'IN THE CAN', 'GARBAGE GOAL', 'BAGGED IT', 'NOTHING BUT BAG'],
  bin: ['RECYCLED', 'BLUE BIN BEAUTY', 'SORTED', 'REDUCE REUSE RIFLE'],
  bath: [
    'REMEMBER TO FLUSH',
    "POSEIDON'S KISS",
    'SET THE TONE',
    'WHO LEFT THE SEAT UP',
    "PLUMBER'S NIGHTMARE",
  ],
  duff: ['DUFFED IT', 'OOPSIE', 'WHIFF', 'SHANKED IT', 'FAN ON IT'],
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
    "IT WASN'T ME",
  ],
  noTarget: [
    'NO BULLSEYE',
    "DOESN'T COUNT",
    'MISSED THE TARGET',
    'AIM FOR THE RINGS',
    'WAVED OFF',
    'NICE TRY',
    'WRONG HOLE',
    'THE TARGET IS RIGHT THERE',
    'NO DICE',
    'RINGS: 1, YOU: 0',
    'ROBIN HOOD WEEPS',
    'STILL STANDING',
    'FOAM: UNDEFEATED',
    'NO GOAL',
    'CALLED BACK',
    'ON TARGET? NOPE',
    'BULLSEYE? MORE LIKE BULL-MISS',
    'THE FOAM MOCKS YOU',
    'GOAL... NOT',
  ],
  tires: ['THREADED IT', 'NOTHING BUT RUBBER', 'TIRELESS', 'GOOD YEAR'],
  tireMiss: ['FLAT', 'BLOWOUT', 'RUBBER BABY', 'SPUN OUT', 'NOT SO WHEELY GOOD'],
  mark: ['CALLED IT', 'THAT’S THE ONE', 'ON THE MONEY', 'DEADEYE'],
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
