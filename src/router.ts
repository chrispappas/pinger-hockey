import { LEVELS } from './game/levels';
import { rebuildLevel, setLevel } from './game/engine';
import { endRun } from './game/run';
import { EARNED_IN, isOpen } from './game/progress';
import {
  LOCKER_MODES,
  DISTANCES,
  S,
  STICK_BALLS,
  TOSSES,
  type Distance,
  type LockerMode,
  type SceneId,
  type StickBall,
  type TossId,
} from './store';

// URLs: / (welcome), /basement?dino=on|off&props=on|off,
// /driveway?net=driveway|nhl&tutor=on|off&props=on|off&mat=on|off&barrier=on|off, /rink?tutor=on|off&barrier=on|off; /locker?mode=toss|mini&toss=tape|puck|ball; basement and locker mini sticks: ball=foam|tape;
// scenes with a net take dist=close|mid|far (and long on the rink); /daily opens the daily challenge.
// every scene also takes targets=on|off and size=s|m|l for them.
// Query params override the saved options; the saved options fill in what the URL leaves out.

const sceneIndex = (id: string) => LEVELS.findIndex((l) => l.id === id);
export const hasNetChoice = (id: SceneId) => id === 'driveway';
export const hasTutor = (id: SceneId) => id !== 'basement' && id !== 'locker';
export const hasDino = (id: SceneId) => id === 'basement';
export const hasProps = (id: SceneId) => id === 'basement' || id === 'driveway';
export const hasMat = (id: SceneId) => id === 'driveway';
export const hasBarrier = (id: SceneId) => id === 'driveway' || id === 'rink';
/** every scene offers the target size choice */
/** the locker room's mini-sticks setting: a mini net in the corner instead of tossing at the bins */
export const lockerMini = (id: SceneId) => id === 'locker' && S.lockerMode.value === 'mini';
/** mini-stick scenes: shoot the foam ball or a tape ball */
export const hasBallChoice = (id: SceneId) => id === 'basement' || lockerMini(id);
export const hasTargets = (id: SceneId) => id !== 'locker' || lockerMini(id);
export const hasTargetSize = hasTargets;
/** every net to shoot at has a choice of distances; only the rink has room for the longest */
export const hasDistance = hasTargets;
export const distancesIn = (id: SceneId) => DISTANCES.filter((d) => d !== 'long' || id === 'rink');
/** The distance this scene plays at. */
export const distanceIn = (id: SceneId): Distance =>
  distancesIn(id).includes(S.distance.value) ? S.distance.value : 'far';
export const isLocked = (id: SceneId) => id !== 'basement' && !isOpen(id);
const onOff = (v: boolean) => (v ? 'on' : 'off');
const isOn = (v: string) => ['on', '1', 'true'].includes(v);

function sceneFromPath(): SceneId | null {
  const id = location.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
  return sceneIndex(id) >= 0 ? (id as SceneId) : null;
}

/** The path and query for a scene with the current options. */
export function sceneUrl(id: SceneId) {
  const q = new URLSearchParams();
  if (hasNetChoice(id)) q.set('net', S.nhlOn.value ? 'nhl' : 'driveway');
  if (hasDistance(id)) q.set('dist', distanceIn(id));
  if (hasTutor(id)) q.set('tutor', onOff(S.tutorOn.value));
  if (hasDino(id)) q.set('dino', onOff(S.dinoOn.value));
  if (hasProps(id)) q.set('props', onOff(S.propsOn.value));
  if (hasMat(id)) q.set('mat', onOff(S.matOn.value));
  if (hasBarrier(id)) q.set('barrier', onOff(S.barrierOn.value));
  if (id === 'locker') q.set('mode', S.lockerMode.value);
  if (id === 'locker' && !lockerMini(id)) q.set('toss', S.toss.value);
  if (hasBallChoice(id)) q.set('ball', S.stickBall.value === 'tape' ? 'tape' : 'foam');
  if (hasTargets(id)) q.set('targets', onOff(S.targetsOn.value));
  if (hasTargetSize(id)) q.set('size', S.targetSize.value.toLowerCase());
  const qs = q.toString();
  return `/${id}${qs ? `?${qs}` : ''}`;
}

/** Read options from the query string into the store. */
export function readQuery() {
  const q = new URLSearchParams(location.search);
  const toss = q.get('toss');
  if (toss && (TOSSES as readonly string[]).includes(toss)) S.toss.value = toss as TossId;
  const mode = q.get('mode');
  if (mode && (LOCKER_MODES as readonly string[]).includes(mode))
    S.lockerMode.value = mode as LockerMode;
  const ball = q.get('ball') === 'foam' ? 'ball' : q.get('ball');
  if (ball && (STICK_BALLS as readonly string[]).includes(ball))
    S.stickBall.value = ball as StickBall;
  const dist = q.get('dist');
  if (dist && (DISTANCES as readonly string[]).includes(dist)) S.distance.value = dist as Distance;
  const net = q.get('net');
  if (net === 'nhl' || net === 'driveway' || net === 'street') S.nhlOn.value = net === 'nhl'; // street: older links
  for (const [k, sig] of [
    ['tutor', S.tutorOn],
    ['dino', S.dinoOn],
    ['props', S.propsOn],
    ['mat', S.matOn],
    ['barrier', S.barrierOn],
    ['targets', S.targetsOn],
  ] as const) {
    const v = q.get(k);
    if (v !== null) sig.value = isOn(v);
  }
  const size = q.get('size')?.toUpperCase();
  if (size === 'S' || size === 'M' || size === 'L') S.targetSize.value = size;
}

let started = false;
/** Make the game match the URL. Before the engine starts, only set what it will build. */
function apply() {
  if (started) endRun(false); // its options must be put back before the URL's are read
  readQuery();
  // a link to a scene that isn't open yet lands where you earn it
  const open = (s: SceneId): SceneId => (isLocked(s) ? open(EARNED_IN[s]!) : s);
  const path = sceneFromPath(),
    id = path && open(path);
  const scene = id ?? open(S.lastScene.value);
  const i = Math.max(0, sceneIndex(scene));
  if (id) {
    S.lastScene.value = id;
    S.menu.value = null;
    history.replaceState(null, '', sceneUrl(id)); // fill in the options the URL left out
  } else {
    // /daily: what a shared daily score links to
    const daily = location.pathname.replace(/\/+$/, '') === '/daily';
    if (daily) history.replaceState(null, '', '/');
    S.menu.value = daily ? 'play' : 'welcome';
  }
  if (!started) S.level.value = i;
  else if (i !== S.level.value) setLevel(i);
  else rebuildLevel(); // same scene, options may have changed
}

/** Go to a scene (pushes a history entry). */
export function goScene(id: SceneId) {
  history.pushState(null, '', sceneUrl(id));
  apply();
}

/** Close the menu: on / that means going to the last scene. */
export function closeMenu() {
  if (sceneFromPath()) S.menu.value = null;
  else goScene(S.lastScene.value);
}

/** After an option changes in place: rebuild and keep the URL in step. */
export function optionsChanged() {
  rebuildLevel();
  const id = sceneFromPath();
  if (id) history.replaceState(null, '', sceneUrl(id));
}

export const currentScene = () => LEVELS[S.level.value].id as SceneId;

/** Call once, before the engine starts. Returns false in ?ad mode (no routing). */
export function initRouter() {
  if (new URLSearchParams(location.search).has('ad')) {
    readQuery(); // scene options for captures
    return false;
  }
  apply();
  addEventListener('popstate', apply);
  return true;
}
export function routerStarted() {
  started = true;
}
