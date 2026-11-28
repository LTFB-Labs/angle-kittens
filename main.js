// @ts-check
// Angle Kittens: the whole game around the levels. The map of the neighbourhood, the levels (three ways to play:
// follow the helper cat, measure with the protractor, work the angle out from a figure), the doors with padlocks,
// the short scenes of the story, the stars and the saved progress. The endless first game (game.js) is "Практика".
//
// The angle is always measured from the ground forward (to the right): acute is forward and up, right is straight
// up, obtuse is backwards and up. Only the angle decides whether the kitten lands; it picks the strength itself.

import {
  W, H, GW, OX, FLOOR_Y, INK, LOOKS, PLACES, kitten, helperCat, woman, kid, dog, thing, fish, lamp, platform, perch, angleArc,
  popText, shadow, rad, clamp, ease, box, ink,
} from './draw.js';
import { LEVELS, WORLDS } from './levels.js';
import { startGame } from './game.js';
import { HINT_PAGES, hintIds } from './hints.js';

const FRAME_OK = typeof location !== 'undefined' && (['localhost', '127.0.0.1'].includes(location.hostname) || new URLSearchParams(location.search).has('frame'));
/** While the game is being tested: ◀ ▶ to the previous and the next level, also on the published site. */
const LEVEL_BUTTONS = true;
const DEV = typeof location !== 'undefined' && (['localhost', '127.0.0.1'].includes(location.hostname) || new URLSearchParams(location.search).has('dev'));
const KITTENS = ['ginger', 'grey', 'black'];
const PROGRESS_KEY = 'angle-kittens.progress';
const SCORES_KEY = 'angle-kittens.scores';
const OLD_SCORES_KEY = 'angry-kittens.scores';
const PHONE_W = 844;   // the width of an iPhone 15 held sideways, in CSS points

/**
 * @typedef {{ stars: Record<string, number>, seen: Record<string, boolean> }} Progress
 * @typedef {{
 *   sound?: boolean,
 *   loadProgress(): Promise<Progress | null>,
 *   saveProgress(p: Progress): Promise<void>,
 *   loadScores(): Promise<any[]>,
 *   saveScore(s: any): Promise<void>,
 *   onPoint?(cups: number): void,
 *   onWorld?(world: number): void,
 * }} Platform
 */

/** Progress and scores in this browser only (the game opened alone, outside LevAcademy). @returns {Platform} */
export function localPlatform() {
  const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback; } catch { return fallback; } };
  const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } };
  return {
    sound: true,
    loadProgress: async () => read(PROGRESS_KEY, null),
    saveProgress: async (p) => write(PROGRESS_KEY, p),
    loadScores: async () => read(SCORES_KEY, null) ?? read(OLD_SCORES_KEY, []),
    async saveScore(score) {
      const top = [...(read(SCORES_KEY, null) ?? read(OLD_SCORES_KEY, [])), score].sort((a, b) => b.score - a.score).slice(0, 20);
      write(SCORES_KEY, top);
    },
  };
}

// ---------------------------------------------------------------- random numbers

/** A small seeded generator: the first play of a level uses the level id as seed, replays are random. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = (s) => [...s].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) | 0, 7);

// ---------------------------------------------------------------- building a level from its recipe

const KINDS = {
  acute: { lo: 5, hi: 89, say: 'остър ъгъл', name: 'остър' },
  right: { lo: 90, hi: 90, say: 'прав ъгъл', name: 'прав' },
  obtuse: { lo: 91, hi: 175, say: 'тъп ъгъл', name: 'тъп' },
};
const kindOf = (a) => (a < 90 ? 'остър' : a === 90 ? 'прав' : 'тъп');

/**
 * What a step asks, with the numbers drawn.
 * @returns {{ lo: number, hi: number, exact?: number, say: string, small?: string, kind?: string, explain?: string, figure?: any }}
 */
function resolveAsk(ask, rand, prev) {
  const pickStep = (min, max, step) => min + Math.floor(rand() * (Math.floor((max - min) / step) + 1)) * step;
  if (ask.kind) {
    const k = KINDS[ask.kind];
    return { lo: k.lo, hi: k.hi, kind: ask.kind, say: `Скочи под ${k.say}!` };
  }
  if (ask.range) {
    const lo = pickStep(ask.min, ask.max - ask.range, 5);
    return { lo, hi: lo + ask.range, say: `Скочи между ${lo}° и ${lo + ask.range}°!` };
  }
  if (ask.clue) {
    let ans = 45;
    let say = '';
    if (ask.clue === 'minus') { const n = [20, 30, 40, 50, 60][Math.floor(rand() * 5)]; ans = 90 - n; say = `Прав ъгъл минус ${n}°!`; }
    if (ask.clue === 'half') { ans = 45; say = 'Половин прав ъгъл!'; }
    if (ask.clue === 'plus') { const n = [10, 20, 30, 40][Math.floor(rand() * 4)]; ans = 90 + n; say = `С ${n}° повече от прав ъгъл!`; }
    if (ask.clue === 'clock') { const h = [1, 2, 4, 5][Math.floor(rand() * 4)]; ans = h * 30; say = `Колкото е ъгълът между стрелките в ${h} часа!`; }
    if (ask.clue === 'prev') { const n = [10, 20, 30][Math.floor(rand() * 3)]; ans = Math.min(85, (prev ?? 40) + n); say = `С ${ans - (prev ?? 40)}° повече от предишния скок!`; }
    return { lo: ans - 5, hi: ans + 5, say, small: 'Може да сбъркаш с до 5°.', explain: `Търсеният ъгъл е ${ans}°.` };
  }
  if (ask.measure) {
    let E = pickStep(ask.min, ask.max, ask.measure);
    for (let k = 0; k < 8 && (Math.abs(E - 90) < 6 || (prev && Math.abs(E - prev) < 4)); k++) E = pickStep(ask.min, ask.max, ask.measure);
    const tol = 2;
    return { lo: E - tol, hi: E + tol, exact: E, say: 'Измери ъгъла с транспортира и кажи на котето.', small: ask.measure === 10 ? 'Линията пада точно на десетица.' : ask.measure === 5 ? 'Линията пада на петица.' : '' };
  }
  if (ask.figure) return figureAsk(ask, rand);
  throw new Error('unknown ask');
}

/** The figures of the third part: the angle is worked out, never measured. Points are relative to the kitten. */
function figureAsk(ask, rand) {
  // round numbers: every 10° at first, every 5° later (ask.round)
  const r = ask.round || 1;
  const int = (a, b) => { const lo = Math.ceil(a / r), hi = Math.floor(b / r); return (lo + Math.floor(rand() * (hi - lo + 1))) * r; };
  const f = ask.figure;
  const P = (len, deg) => ({ x: Math.cos(rad(deg)) * len, y: -Math.sin(rad(deg)) * len });
  if (f === 'rect') {
    const E = int(25, 65);
    const C = P(210, E);
    const back = !!ask.back;
    const given = 90 - E;
    const ans = back ? 180 - E : E;
    return { lo: ans, hi: ans, exact: ans, hint: back ? `90° + ${given}° = ?` : `90° − ${given}° = ?`, say: back ? 'Какъв е ъгълът от пода напред до диагонала?' : 'Ъглите на правоъгълника са по 90°. Сметни ъгъла за скока.',
      explain: back ? `90° + ${given}° = ${ans}°` : `90° − ${given}° = ${ans}°`,
      figure: { kind: 'rect', C, E, given, back } };
  }
  if (f === 'line') {
    let E = int(30, 150);
    while (Math.abs(E - 90) < 20) E = int(30, 150);
    return { lo: E, hi: E, exact: E, hint: `180° − ${180 - E}° = ?`, say: 'Двата ъгъла до правата линия правят 180°.', explain: `180° − ${180 - E}° = ${E}°`,
      figure: { kind: 'line', C: P(200, E), E, given: 180 - E } };
  }
  if (f === 'right' || f === 'external') {
    const E = int(25, 62);
    const C = P(230, E);
    const B = { x: C.x, y: 0 };
    if (f === 'right') return { lo: E, hi: E, exact: E, hint: `90° − ${90 - E}° = ?`, say: 'В правоъгълния триъгълник двата остри ъгъла правят 90°.', explain: `90° − ${90 - E}° = ${E}°`, figure: { kind: 'right', C, B, E, given: 90 - E } };
    return { lo: E, hi: E, exact: E, hint: `180° − ${90 + E}° = ?, после 90° − това = ?`, say: 'Външният ъгъл и вътрешният до него правят 180°.', explain: `180° − ${90 + E}° = ${90 - E}°, после 90° − ${90 - E}° = ${E}°`, figure: { kind: 'external', C, B, E, given: 90 + E } };
  }
  if (f === 'any') {
    let E = 0, b = 0, c = 0;
    do { E = int(30, 75); b = int(45, 100); c = 180 - E - b; } while (c < 30);
    const base = 220;
    let kc = (base * Math.sin(rad(b))) / Math.sin(rad(c));
    const s = Math.min(1, 250 / Math.max(base, kc));
    kc *= s;
    return { lo: E, hi: E, exact: E, hint: `180° − ${b}° − ${c}° = ?`, say: 'Трите ъгъла на триъгълника правят 180°.', explain: `180° − ${b}° − ${c}° = ${E}°`,
      figure: { kind: 'any', C: P(kc, E), B: { x: base * s, y: 0 }, E, b, c } };
  }
  if (f === 'isosceles') {
    const E = int(35, 70) || 50;
    const half = 110;
    const C = { x: half, y: -half * Math.tan(rad(E)) };
    const scale = Math.min(1, 240 / -C.y);
    return { lo: E, hi: E, exact: E, hint: `(180° − ${180 - 2 * E}°) : 2 = ?`, say: 'Равнобедрен триъгълник: ъглите при основата са равни.', explain: `(180° − ${180 - 2 * E}°) : 2 = ${E}°`,
      figure: { kind: 'isosceles', C: { x: C.x * scale, y: C.y * scale }, B: { x: 2 * half * scale, y: 0 }, E, c: 180 - 2 * E } };
  }
  // equilateral
  return { lo: 60, hi: 60, exact: 60, hint: '180° : 3 = ?', say: 'Равностранен триъгълник: всички страни са равни.', explain: 'Всички ъгли са равни: 180° : 3 = 60°',
    figure: { kind: 'equilateral', C: P(200, 60), B: { x: 200, y: 0 }, E: 60 } };
}

/**
 * Where the target of a step stands, for an angle asked from K. For degrees and figures the line of the angle ends at
 * a point P (or the top C of the figure); the target is under it. When P is high up, the target comes lower, so a
 * maze of several jumps stays on the screen: the line shows the direction of the jump, not its path.
 */
function placeTarget(K, ask, step, rand, xmax) {
  const fit = (T) => ({ x: clamp(T.x, 50, xmax), y: Math.min(FLOOR_Y, Math.max(120, T.y)) });
  const lower = (P, drop) => {
    const T = { x: P.x, y: Math.min(FLOOR_Y, Math.max(P.y + drop, P.y + drop < 250 ? 250 + rand() * 60 : 0)) };
    // never right next to the kitten: push it further along the jump
    const side = Math.sign(P.x - K.x);
    if (side && Math.abs(T.x - K.x) < 190) T.x = K.x + side * 190;
    if (Math.hypot(T.x - K.x, T.y - K.y) < 150) T.x = K.x + (side || 1) * Math.max(Math.abs(P.x - K.x), 150);
    return T;
  };
  const to = step.to || {};
  if (ask.figure) {
    const f = ask.figure;
    const sx = f.back ? -1 : 1;
    let s = (step.first ? 1 : 0.8) * SX;
    for (let k = 0; k < 14; k++) {
      const Cx = K.x + sx * f.C.x * s;
      const Cy = K.y + f.C.y * s;
      const Bx = f.B ? K.x + sx * f.B.x * s : Cx;
      if (Cx >= 50 && Cx <= xmax && Cy >= 96 && Bx >= 20 && Bx <= xmax + 30) break;
      s *= 0.9;
    }
    f.s = s;
    return fit(lower({ x: K.x + sx * f.C.x * s, y: K.y + f.C.y * s }, 22));
  }
  if (ask.kind === 'acute' || ask.kind === 'obtuse') {
    const dx = (to.dx ?? 230) * SX * (0.9 + rand() * 0.2);
    return fit({ x: K.x + dx, y: Math.min(FLOOR_Y, K.y + (to.dy ?? 100)) });
  }
  if (ask.kind === 'right') return fit({ x: K.x, y: K.y - (to.up ?? 130) });
  const mid = ask.exact ?? (ask.lo + ask.hi) / 2;
  const A = ask.exact ?? (ask.lo <= 90 && ask.hi >= 90 ? 90 : mid < 90 ? ask.lo : ask.hi);
  let d = (to.d ?? 230) * SX;
  const drop = to.drop ?? (ask.exact ? 30 : 34);
  for (let k = 0; k < 14; k++) {
    const P = { x: K.x + Math.cos(rad(A)) * d, y: K.y - Math.sin(rad(A)) * d };
    if (P.x >= 50 && P.x <= xmax && P.y >= 96) break;
    d *= 0.88;
  }
  step.d = d;
  return fit(lower({ x: K.x + Math.cos(rad(A)) * d, y: K.y - Math.sin(rad(A)) * d }, drop));
}

// ---------------------------------------------------------------- real jumps (Follow)

const G = 1000;   // gravity, px/s²
/** A level is drawn over the whole width: the distances of the recipes (made for the middle GW) stretch by SX. */
const SX = W / GW;
const HELPER_X = W - 90;

/** Where a jump at `angle` (from the ground forward) with speed V from K comes down to the height y, or null. */
function landAt(K, angle, V, y) {
  const th = rad(angle);
  const vx = V * Math.cos(th);
  const vy = -V * Math.sin(th);
  const disc = vy * vy - 2 * G * (K.y - y);
  if (disc < 0) return null;
  const t = (-vy + Math.sqrt(disc)) / G;
  return { x: K.x + vx * t, y, t };
}

/** The real jump from K at `angle` that comes down exactly on L: velocity and time, or null if L is above that line. */
function flight(K, L, angle) {
  const th = rad(angle);
  const c = Math.cos(th);
  const sn = Math.sin(th);
  const dx = L.x - K.x;
  const dy = L.y - K.y;
  if (Math.abs(c) < 0.03) {
    // straight up, and down onto what is above (or back to the same place)
    if (Math.abs(dx) > 40) return null;
    const v = Math.sqrt(2 * G * (Math.max(K.y - L.y, 0) + 40));
    const disc = v * v - 2 * G * (K.y - L.y);
    if (disc < 0) return null;
    const T = (v + Math.sqrt(disc)) / G;
    return { vx: dx / T, vy: -v, T };
  }
  if (dx * c <= 0) return null;
  const den = 2 * c * c * (dy + dx * (sn / c));
  if (den <= 0) return null;
  const v = Math.sqrt((G * dx * dx) / den);
  const T = dx / (v * c);
  if (!(T > 0.15) || T > 3) return null;
  return { vx: v * c, vy: -v * sn, T };
}
const along = (K, f, t) => ({ x: K.x + f.vx * t, y: K.y + f.vy * t + (G * t * t) / 2 });

/**
 * A target for a jump at angle A: where a real jump with the kitten's strength V comes down. It is never on the
 * straight line of the angle (a jump at 60° lands far and low), so the angle cannot be read from the screen:
 * the helper's words decide.
 */
function placeByJump(K, A, rand, xmax, { y = null, V = null, minDx = 190, avoid = [] } = {}) {
  // the strong jumps first (far apart); the weaker ones only when nothing else fits near an edge
  const Vs = V ? [V] : [...[460, 510, 560, 610, 660, 700].sort(() => rand() - 0.5), 420, 380, 340];
  for (const v of Vs) {
    for (let k = 0; k < 8; k++) {
      const yy = y ?? Math.round(Math.min(FLOOR_Y - 40, FLOOR_Y - 60 - rand() * 170));
      const L = landAt(K, A, v, yy);
      if (!L || L.x < 60 || L.x > xmax) continue;
      if (Math.abs(A - 90) > 2 && Math.abs(L.x - K.x) < minDx) continue;
      if (avoid.some((q) => Math.abs(q.x - L.x) < 120 && Math.abs(q.y - yy) < 70)) continue;
      return { T: { x: L.x, y: yy }, V: v };
    }
  }
  return null;
}

const DECOY_ITEMS = ['cup', 'vase', 'books', 'plant', 'ball'];

/** A target must not sit on a platform that is already there (the route is numbered 1, 2, 3): move it along. */
function apart(T, from, avoid, xmax) {
  const clash = (P) => avoid.some((q) => Math.abs(q.x - P.x) < 120 && Math.abs(q.y - P.y) < 70);
  if (!clash(T)) return T;
  const side = Math.sign(T.x - from.x) || 1;
  for (const dx of [130, 260, 390, -130, -260]) {
    const P = { x: T.x + side * dx, y: T.y };
    if (P.x >= 50 && P.x <= xmax && (P.x - from.x) * side >= 120 && !clash(P)) return P;
  }
  return T;
}

/** The level with every number drawn: where the kitten starts, every jump and its target. */
function buildLevel(recipe, seed) {
  const rand = rng(seed);
  const place = PLACES[recipe.place];
  const helper = recipe.mode === 'follow';
  // Follow: the helper stands at the right; Measure and Calculate: the answer panel is at the top right
  const xmax = helper ? W - 200 : recipe.mode === 'calc' ? W - 340 : W - 290;
  // in Measure the whole protractor (radius 180) must fit beside the kitten at the start
  const start = { x: Math.max(recipe.mode === 'measure' ? 190 : 0, Math.round((recipe.start?.x ?? 150) * SX)), y: FLOOR_Y - (recipe.start?.h ?? 0) };
  // world 2, tilted: the kitten is never on the floor; it stands on a slope or hangs under something, and the angle
  // is measured from that line (s.surf), not from the floor
  const tilted = recipe.mode === 'measure' && !!recipe.tilt;
  // hanging levels start high, so there is something above to hang from
  if (tilted) start.y = FLOOR_Y - Math.round(recipe.hang ? 210 + rand() * 90 : recipe.start?.h || 170 + rand() * 80);
  /** @type {{base: number, hang: boolean, kind: string} | null} */
  let startSurf = null;
  /** The perch for a jump of `E` from P: tilted toward the side with room, hanging only when P is high enough. */
  const pickSurf = (P, E, allowHang) => {
    const theme = place.theme;
    const room = P.x < W / 2 ? 1 : -1;
    const options = [];
    for (let k = 0; k < 12; k++) {
      const base = (rand() < 0.5 ? -1 : 1) * Math.round(12 + rand() * 26);
      const hang = allowHang && P.y < 300 && rand() < 0.5;
      const abs = base + (hang ? -E : E);
      const dx = Math.cos(rad(abs)), dy = Math.sin(rad(abs));
      if (dx * room < 0.15) continue;                 // toward the side with room
      if (!hang && P.y > 330 && dy < 0.2) continue;   // low down: the jump goes up
      if (hang && dy > -0.2) continue;                // hanging: the jump goes down
      options.push({ base, hang });
    }
    // nothing fits the rules: a gentle tilt toward the side with room still beats a flat perch
    const pick = options[0] || { base: room * Math.round(10 + rand() * 12) * (E < 90 ? -1 : 1), hang: false };
    const kind = theme === 'attic' ? 'beam' : theme === 'out' ? (pick.hang ? 'rope' : rand() < 0.5 ? 'branch' : 'rope') : pick.hang ? (rand() < 0.5 ? 'chandelier' : 'plank') : 'plank';
    return { ...pick, kind };
  };
  const steps = [];
  let K = start;
  let prevAns = undefined;
  // every platform already on the screen (the start, the targets, the decoys): the scene is fixed for the whole level,
  // so a new decoy that lands near one of them uses that platform
  const taken = start.y < FLOOR_Y - 4 ? [start] : [];
  /** @type {{T: {x: number, y: number}}[]} */
  const allDecoys = [];
  const all = recipe.steps || [];
  all.forEach((s, at) => {
    const from = K;
    // in a maze a jump keeps room for the jumps after it
    const rest = all.length - at - 1;
    const room = rest ? Math.min(xmax, Math.max(from.x + 260, from.x + ((xmax - from.x) / (rest + 1)) * 1.4)) : xmax;
    let ask = resolveAsk(s.ask, rand, prevAns);
    // the straight line can ask a jump back (more than 90°): only where there is room behind the kitten, and forward only where there is room ahead
    const cramped = (q) => q.figure?.kind === 'line' && ((q.exact > 90 && from.x < 400) || (q.exact < 90 && from.x > xmax - 220));
    for (let k = 0; k < 20 && cramped(ask); k++) ask = resolveAsk(s.ask, rand, prevAns);
    let T;
    let V = 0;
    let table = null;
    /** @type {{base: number, hang: boolean, kind: string} | null} */
    let surf = null;
    const decoys = [];
    if (recipe.mode === 'follow') {
      // the angle the target is placed for: the middle of what the helper says (outside the lamp)
      let A = ask.kind ? { acute: 35 + Math.round(rand() * 25), right: 90, obtuse: 120 + Math.round(rand() * 25) }[ask.kind] : Math.round((ask.lo + ask.hi) / 2);
      if (s.block) A = (ask.lo + ask.hi) / 2 < 90 ? Math.round(ask.lo + (ask.hi - s.block - ask.lo) / 2) : Math.round(ask.lo + s.block + (ask.hi - ask.lo - s.block) / 2);
      const lowY = () => Math.round(clamp(from.y + 10 + rand() * 90, FLOOR_Y - 150, FLOOR_Y - 40));
      if (s.target === 'cloth') {
        const top = FLOOR_Y - 110 - Math.floor(rand() * 40);
        const got = placeByJump(from, A, rand, xmax - 170, { y: top + 26, minDx: 220 });
        T = got ? got.T : { x: from.x + 220 * SX, y: top + 26 };
        V = got ? got.V : 480;
        table = { x: T.x + 4, top, w: 170, items: [['cup', 58], ['vase', 108]] };
      } else {
        const opts = ask.kind === 'right' ? { y: from.y - (s.to?.up ?? 130) } : ask.kind ? { y: lowY() } : {};
        const avoid = [start, ...taken];
        const got = placeByJump(from, A, rand, room, { ...opts, avoid }) || placeByJump(from, A, rand, xmax, { ...opts, avoid }) || placeByJump(from, A, rand, xmax, { ...opts, avoid, minDx: 110 }) || placeByJump(from, A, rand, xmax, { ...opts, minDx: 110 });
        // still on a platform that is there already: move it further along the jump (a real jump at A still reaches it)
        T = apart(got ? got.T : placeTarget(from, ask, s, rand, xmax), from, avoid, xmax);
        V = got ? got.V : 480;
      }
      // decoys: the same jump at other angles lands somewhere else; only the helper's words say which one is right
      const near = (P, q) => Math.abs(P.x - q.x) < 130 && Math.abs(P.y - q.y) < 80;
      const tryDecoy = (angle, band, opts) => {
        if (decoys.length >= 2) return;
        for (let k = 0; k < 8; k++) {
          const got = placeByJump(from, angle, rand, xmax, { V, minDx: 140, ...opts }) || placeByJump(from, angle, rand, xmax, { minDx: 140, ...opts });
          if (!got) continue;
          let P = got.T;
          const old = taken.find((q) => near(P, q));
          if (old) P = old;   // a platform that is already there serves as the decoy
          if (Math.abs(P.x - T.x) < 160 && Math.abs(P.y - T.y) < 90) continue;
          if (Math.hypot(P.x - from.x, P.y - from.y) < (angle === 90 ? 110 : 150)) continue;
          if (decoys.some((d) => near(P, d.T))) continue;
          const d = { T: P, lo: band[0], hi: band[1], item: s.item && !old ? DECOY_ITEMS[Math.floor(rand() * DECOY_ITEMS.length)] : null, own: { from, T, list: decoys } };
          decoys.push(d);
          allDecoys.push(d);
          if (!old) taken.push(P);
          return;
        }
      };
      if (!table) {
        const upY = from.y - 165;
        if (ask.kind) {
          // all three always there: ahead, straight above, behind
          if (ask.kind !== 'acute') tryDecoy(35 + Math.round(rand() * 25), [5, 89], { y: lowY() });
          if (ask.kind !== 'right' && upY >= 125) tryDecoy(90, [90, 90], { y: upY });
          if (ask.kind !== 'obtuse') tryDecoy(120 + Math.round(rand() * 25), [91, 175], { y: lowY() });
        } else {
          const fwd = (ask.lo + ask.hi) / 2 < 90;
          const lo = ask.lo, hi = ask.hi;
          const bands = fwd
            ? [[15, lo - 14], [hi + 14, 82], [110, 150], [90, 90]]
            : [[hi + 14, 165], [98, lo - 14], [30, 70], [90, 90]];
          const usable = bands.filter((b) => b[1] - b[0] >= 6 || (b[0] === 90 && b[1] === 90 && upY >= 125 && (lo > 96 || hi < 84)));
          for (const b of usable.sort(() => rand() - 0.5)) {
            if (b[0] === 90) { tryDecoy(90, [87, 93], { y: upY }); continue; }
            const mid = Math.round((b[0] + b[1]) / 2);
            tryDecoy(mid, [mid - 6, mid + 6], {});
          }
        }
      }
    } else if (s.target === 'cloth') {
      const top = FLOOR_Y - 120;
      table = { x: from.x + 220 * SX, top, w: 170, items: [['cup', 58], ['vase', 108]] };
      T = { x: from.x + 220 * SX - 4, y: top + 26 };
    } else if (tilted) {
      // the perch the kitten is on now decides where the line points: its tilt plus (or, hanging, minus) the angle
      surf = pickSurf(from, ask.exact, !!recipe.hang);
      if (steps.length === 0) startSurf = surf; else steps[steps.length - 1].tsurf = surf;
      const abs = surf.base + (surf.hang ? -ask.exact : ask.exact);
      T = apart(placeTarget(from, { ...ask, exact: abs, lo: abs, hi: abs }, { ...s, first: steps.length === 0 }, rand, xmax), from, [start, ...taken], xmax);
      if (T.y > FLOOR_Y - 110) T = { x: T.x, y: FLOOR_Y - 110 - Math.round(rand() * 60) };   // never on the floor
      if (T.y < 110) T = { x: T.x, y: 110 + Math.round(rand() * 40) };
    } else T = apart(placeTarget(from, ask, { ...s, first: steps.length === 0 }, rand, xmax), from, [start, ...taken], xmax);
    const forward = ask.kind ? ask.kind === 'acute' : (ask.exact ?? (ask.lo + ask.hi) / 2) < 90;
    const step = { recipe: s, ask, from, T, V, table, decoys, forward, fish: null, lamp: null, item: tilted ? null : s.item || null, goal: s.goal || null, style: s.target && s.target !== 'cloth' ? s.target : 'auto', surf, tsurf: null };
    // the lamp: blocks the steep side of the range, hanging where those jumps are highest
    if (s.block) {
      const b1 = forward ? ask.hi - s.block : ask.lo;
      const b2 = forward ? ask.hi : ask.lo + s.block;
      const mid = (b1 + b2) / 2;
      let p = bezier(from, T, mid, 0.42);
      if (V) { const th = rad(mid); const f = { vx: V * Math.cos(th), vy: -V * Math.sin(th) }; p = along(from, f, (V * Math.sin(th)) / G); }
      step.lamp = { b1, b2, x: p.x, y: Math.max(60, p.y) };
    }
    // the fish: on the path of a good angle
    if (recipe.fish && !ask.figure) {
      const lo = step.lamp ? (forward ? ask.lo : step.lamp.b2 + 1) : ask.lo;
      const hi = step.lamp ? (forward ? step.lamp.b1 - 1 : ask.hi) : ask.hi;
      const band = { acute: [30, 60], right: [90, 90], obtuse: [120, 150] }[ask.kind] || [lo + 2, hi - 2];
      const F = ask.exact ?? Math.round(band[0] + rand() * Math.max(0, band[1] - band[0]));
      const f = recipe.mode === 'follow' ? flight(from, T, F) : null;
      const p = f ? along(from, f, f.T * 0.5) : bezier(from, T, surf ? surf.base + (surf.hang ? -F : F) : F, 0.5);
      step.fish = { angle: F, x: p.x, y: p.y, got: false };
    }
    prevAns = ask.exact ?? Math.round((ask.lo + ask.hi) / 2);
    steps.push(step);
    // an earlier decoy right where this target is: one platform serves both
    for (const d of allDecoys) if (d.T !== T && Math.abs(d.T.x - T.x) < 130 && Math.abs(d.T.y - T.y) < 80) {
      const i = taken.indexOf(d.T);
      if (i >= 0) taken.splice(i, 1);
      // too close to its own jump once moved here: that jump simply has one decoy less
      const o = d.own;
      if (Math.hypot(T.x - o.T.x, T.y - o.T.y) < 150 || Math.hypot(T.x - o.from.x, T.y - o.from.y) < 110) { o.list.splice(o.list.indexOf(d), 1); continue; }
      d.T = T; d.item = null;
    }
    taken.push(T);
    K = T;
  });
  // last pass over the fixed scene: a decoy that overlaps the start, a target or another decoy goes away
  const clash = (P, q) => P !== q && Math.abs(P.x - q.x) < 110 && Math.abs(P.y - q.y) < 75;
  const kept = [start, ...steps.map((q) => q.T)];
  for (const q of steps) {
    q.decoys = q.decoys.filter((d) => {
      if (kept.includes(d.T)) return true;   // it uses a platform that is there anyway
      if (kept.some((P) => clash(P, d.T))) return false;
      kept.push(d.T);
      return true;
    });
  }
  // the last perch: where the kitten ends up standing
  if (tilted && steps.length) steps[steps.length - 1].tsurf = { base: (rand() < 0.5 ? -1 : 1) * Math.round(10 + rand() * 20), hang: false, kind: place.theme === 'attic' ? 'beam' : place.theme === 'out' ? 'branch' : 'plank' };
  return { recipe, place, theme: place.theme, start, steps, helper, startSurf, tilted, dogX: recipe.dog ? Math.round(recipe.dog * SX) : 0 };
}

/** For the checks in tests: the level builder. */
export { buildLevel, bezier, flight, landAt };

/** The flight: a curve that leaves K at exactly `angle` and lands on L. */
function bezier(K, L, angle, t) {
  const c = control(K, L, angle);
  const u = 1 - t;
  return { x: u * u * K.x + 2 * u * t * c.x + t * t * L.x, y: u * u * K.y + 2 * u * t * c.y + t * t * L.y };
}
function control(K, L, angle) {
  const dist = Math.hypot(L.x - K.x, L.y - K.y);
  const s = clamp(dist * 0.8 + 50, 90, 340);
  return { x: K.x + Math.cos(rad(angle)) * s, y: K.y - Math.sin(rad(angle)) * s };
}

// ---------------------------------------------------------------- the scenes of the story

/** @type {Record<string, { frames: { place: string, draw: (g: CanvasRenderingContext2D, t: number) => void, text: string }[] }>} */
const SCENES = {
  intro: { frames: [
    { place: 'kids', text: 'Това е котката-помощник. Тя знае всичко за ъглите.', draw(g, t) { helperCat(g, 600, FLOOR_Y, { binoculars: false, mood: 'happy' }); kitten(g, 380, FLOOR_Y - 20, LOOKS.ginger, { mood: 'happy', squash: Math.abs(Math.sin(t * 4)) * 0.2 }); } },
    { place: 'kids', text: 'Ъгълът се мери от пода напред: напред и нагоре е остър, право нагоре е прав, назад е тъп.', draw(g) { kitten(g, 480, FLOOR_Y - 20, LOOKS.ginger); angleArc(g, 480, FLOOR_Y, 60); helperCat(g, 760, FLOOR_Y, { binoculars: true }); } },
    { place: 'kids', text: 'Слушай помощника и скачай под ъгъла, който ти каже!', draw(g) { helperCat(g, 600, FLOOR_Y, { binoculars: true }); kitten(g, 380, FLOOR_Y - 20, LOOKS.ginger, { mood: 'fierce' }); } },
  ] },
  kidnap: { frames: [
    { place: 'kitchen', text: 'Хладилникът се отвори… но изведнъж през прозореца влезе лошото хлапе от съседната къща!', draw(g) { helperCat(g, 600, FLOOR_Y, { mood: 'happy' }); kid(g, 450, FLOOR_Y, { mood: 'grin', arms: 'up' }); kitten(g, 260, FLOOR_Y - 20, LOOKS.ginger, { mood: 'sour' }); } },
    { place: 'kitchen', text: '„Ха! Тази котка вече е моя!“ И избяга с котката-помощник.', draw(g, t) { kid(g, 700 + t * 40, FLOOR_Y, { mood: 'grin', arms: 'hold', step: Math.sin(t * 14) * 3, flip: true }); helperCat(g, 690 + t * 40, FLOOR_Y - 120, { mood: 'sour' }); kitten(g, 260, FLOOR_Y - 20, LOOKS.ginger, { mood: 'hiss' }); } },
    { place: 'kitchen', text: 'Помощника го няма. Сега ще трябва сам да мериш ъглите. Отиди да го спасиш!', draw(g) { kitten(g, 480, FLOOR_Y - 20, LOOKS.ginger, { mood: 'fierce' }); } },
  ] },
  notebook: { frames: [
    { place: 'kids', text: 'В детската стая котето намира транспортир и стара тетрадка.', draw(g) { platform(g, 480, FLOOR_Y - 90, 140, 'in', 'cabinet'); thing(g, 'notebook', 450, FLOOR_Y - 92); thing(g, 'protractor', 510, FLOOR_Y - 92); kitten(g, 300, FLOOR_Y - 20, LOOKS.ginger, { mood: 'happy' }); } },
    { place: 'kids', text: 'В тетрадката пише: 1. Средата на транспортира е там, където стои котето. 2. Нулата е по пода, напред. 3. Числото е там, където минава линията към целта.', draw(g) { drawProtractor(g, 420, FLOOR_Y, 150, false); g.save(); g.strokeStyle = '#ff5b4a'; g.lineWidth = 3; g.setLineDash([8, 6]); g.beginPath(); g.moveTo(420, FLOOR_Y); g.lineTo(420 + Math.cos(rad(50)) * 220, FLOOR_Y - Math.sin(rad(50)) * 220); g.stroke(); g.restore(); kitten(g, 420, FLOOR_Y - 20, LOOKS.ginger, { size: 0.8 }); } },
    { place: 'kids', text: 'Транспортирът е на котето. Прочети числото и избери отговора. Котето скача точно под този ъгъл.', draw(g) { kitten(g, 480, FLOOR_Y - 20, LOOKS.ginger, { mood: 'fierce' }); } },
  ] },
  fail: { frames: [
    { place: 'nroom', text: 'Котето почти отвори клетката… но хлапето я грабна!', draw(g) { kid(g, 560, FLOOR_Y, { mood: 'angry', arms: 'hold' }); thing(g, 'cage', 560, FLOOR_Y - 110); helperCat(g, 560, FLOOR_Y - 116, { size: 0.8, mood: 'sour' }); kitten(g, 330, FLOOR_Y - 20, LOOKS.ginger, { mood: 'hiss' }); } },
    { place: 'garden', text: 'Хлапето избяга в къщичката си на дървото в градината. И взе транспортира!', draw(g, t) { platform(g, 720, 230, 120, 'out', 'treehouse'); kid(g, 400 + t * 60, FLOOR_Y, { mood: 'grin', arms: 'hold', step: Math.sin(t * 14) * 3 }); thing(g, 'protractor', 430 + t * 60, FLOOR_Y - 90); } },
    { place: 'nhall', text: 'Транспортира го няма. Но в коридора котето намери линийка, молив и калкулатор!', draw(g) { kitten(g, 400, FLOOR_Y - 20, LOOKS.ginger, { mood: 'happy' }); thing(g, 'ruler', 560, FLOOR_Y); thing(g, 'pencil', 650, FLOOR_Y); thing(g, 'calculator', 730, FLOOR_Y); } },
    { place: 'nhall', text: 'С линийката и молива котето чертае фигура. Ти решаваш какво да сметнеш, а калкулаторът смята.', draw(g) { kitten(g, 480, FLOOR_Y - 20, LOOKS.ginger, { mood: 'fierce' }); thing(g, 'calculator', 600, FLOOR_Y); } },
  ] },
  escape: { frames: [
    { place: 'treehouse', text: 'Котето скочи в къщичката и одраска хлапето!', draw(g) { platform(g, 600, 250, 160, 'out', 'treehouse'); kid(g, 380, FLOOR_Y, { mood: 'scared', arms: 'up' }); kitten(g, 560, 230, LOOKS.ginger, { mood: 'hiss' }); } },
    { place: 'treehouse', text: 'Хлапето падна в купчина листа. Котето скъса въжетата на клетката…', draw(g) { platform(g, 600, 250, 160, 'out', 'treehouse'); g.fillStyle = '#e9a43b'; for (let k = 0; k < 14; k++) { g.beginPath(); g.ellipse(300 + (k % 7) * 26, FLOOR_Y - 10 - Math.floor(k / 7) * 14, 16, 8, k, 0, Math.PI * 2); g.fill(); } kid(g, 360, FLOOR_Y + 30, { mood: 'scared', arms: 'up', size: 0.8 }); helperCat(g, 620, 250, { mood: 'happy', size: 0.9 }); kitten(g, 560, 230, LOOKS.ginger, { mood: 'happy' }); } },
    { place: 'kids', text: '…и двете котки избягаха заедно у дома. Браво! Ти спаси котката-помощник!', draw(g, t) { helperCat(g, 560, FLOOR_Y, { mood: 'happy' }); kitten(g, 400, FLOOR_Y - 20 - Math.abs(Math.sin(t * 5)) * 10, LOOKS.ginger, { mood: 'happy' }); } },
  ] },
};

/** The protractor: a half disc with the 0 forward (right), centre at (x, y). */
function drawProtractor(g, x, y, R, faint, rot = 0, handle = false) {
  g.save();
  g.translate(x, y);
  g.rotate(-rad(rot));
  g.globalAlpha = faint ? 0.75 : 0.92;
  g.fillStyle = 'rgba(255,240,150,.85)';
  g.strokeStyle = INK; g.lineWidth = 2;
  g.beginPath(); g.arc(0, 0, R, Math.PI, 0); g.closePath(); g.fill(); g.stroke();
  g.globalAlpha = 1;
  g.lineWidth = 1;
  for (let a = 0; a <= 180; a++) {
    const len = a % 10 === 0 ? 18 : a % 5 === 0 ? 11 : 6;
    const c = Math.cos(rad(a)), s = Math.sin(rad(a));
    g.beginPath(); g.moveTo(c * R, -s * R); g.lineTo(c * (R - len), -s * (R - len)); g.stroke();
  }
  g.fillStyle = INK;
  g.font = `800 ${Math.round(R / 10)}px ui-rounded, system-ui, sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let a = 0; a <= 180; a += 10) {
    const c = Math.cos(rad(a)), s = Math.sin(rad(a));
    g.fillText(String(a), c * (R - 34), -s * (R - 34));
  }
  // the inner scale runs the other way, like on a real protractor: it reads from whichever end is the 0
  g.font = `700 ${Math.round(R / 14)}px ui-rounded, system-ui, sans-serif`;
  g.fillStyle = '#9a4a12';
  for (let a = 0; a <= 180; a += 10) {
    const c = Math.cos(rad(a)), s = Math.sin(rad(a));
    g.fillText(String(180 - a), c * (R - 64), -s * (R - 64));
  }
  g.fillStyle = INK;
  g.beginPath(); g.moveTo(-R, 0); g.lineTo(R, 0); g.stroke();
  // the centre: a small cross, it goes on the point where the two lines meet
  g.lineWidth = 2;
  g.beginPath(); g.moveTo(-12, 0); g.lineTo(12, 0); g.moveTo(0, 0); g.lineTo(0, -16); g.stroke();
  g.beginPath(); g.arc(0, 0, 3, 0, Math.PI * 2); g.fill();
  if (handle) {
    // the round handle beyond the 0: drag it to turn the protractor
    g.strokeStyle = INK; g.lineWidth = 3;
    g.beginPath(); g.moveTo(R, 0); g.lineTo(R + 14, 0); g.stroke();
    g.fillStyle = '#ff6b2c'; g.beginPath(); g.arc(R + 26, 0, 14, 0, Math.PI * 2); g.fill(); g.stroke();
    g.strokeStyle = '#fff'; g.lineWidth = 2.5;
    g.beginPath(); g.arc(R + 26, 0, 7, -2.4, 1.2); g.stroke();
  }
  g.restore();
}

// ---------------------------------------------------------------- the app

/** @param {HTMLElement} root @param {Platform} platformApi @returns {() => void} */
export function startApp(root, platformApi) {
  root.classList.add('angle-kittens');
  /** @type {Progress} */
  let progress = { stars: {}, seen: {} };
  let disposeCurrent = () => {};
  let practiceOn = false;

  root.innerHTML = `
    <div class="ak-stage">
      <canvas aria-label="Angle Kittens"></canvas>
      <div class="ak-hud" data-hud hidden>
        <div class="ak-pill ak-level" data-title></div>
        <div class="ak-pill ak-lives" data-lives></div>
        <div class="ak-pill ak-goal" data-stars hidden></div>
      </div>
      <div class="ak-buttons" data-buttons hidden>
        ${LEVEL_BUTTONS ? '<button type="button" class="ak-round ak-dev" data-act="prev" title="Предишно ниво (dev)">◀</button><button type="button" class="ak-round ak-dev" data-act="next" title="Следващо ниво (dev)">▶</button><label class="ak-round ak-dev ak-tilt" title="Наклон: завърти телефона като волан"><input type="checkbox" data-tilt>📱</label>' : ''}
        <button type="button" class="ak-round ak-bulb" data-act="hints" title="Съвети" aria-label="Съвети">💡</button>
        <button type="button" class="ak-round" data-act="restart" title="Отначало" aria-label="Отначало">↻</button>
        <button type="button" class="ak-round" data-act="map" title="Картата" aria-label="Картата">⌂</button>
      </div>
      <div class="ak-bubble" data-bubble hidden aria-live="polite"></div>
      <div class="ak-pad" data-pad hidden></div>
      <div class="ak-lock" data-lock hidden></div>
      <div class="ak-screen" data-screen hidden></div>
      <div class="ak-book" data-book hidden></div>
    </div>
    <p class="ak-rotate">Завърти телефона хоризонтално, за да е по-голяма играта.</p>`;
  const $ = (/** @type {string} */ s) => /** @type {HTMLElement} */ (root.querySelector(s));
  const stage = $('.ak-stage');
  const canvas = /** @type {HTMLCanvasElement} */ ($('canvas'));
  const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  const screen = $('[data-screen]');
  const bubble = $('[data-bubble]');
  const pad = $('[data-pad]');
  const lockEl = $('[data-lock]');
  const hud = $('[data-hud]');
  const buttons = $('[data-buttons]');
  const book = $('[data-book]');

  // ---------- size ----------
  let scale = 1;
  /** @type {Record<string, HTMLCanvasElement>} */
  let backgrounds = {};
  function resize() {
    // always sideways: on an upright screen the whole game is turned 90°
    root.classList.toggle('ak-turned', innerHeight > innerWidth);
    // the phone frame is only for trying it on a computer (locally, or with ?frame); the published game takes the whole screen
    const framed = (FRAME_OK) && matchMedia('(pointer: fine)').matches && Math.min(innerWidth, innerHeight) > 520;
    root.classList.toggle('ak-framed', framed);
    if (practiceOn) return;
    // on an iPhone the corners and the Dynamic Island are kept free (the safe area is the root's padding)
    const cs = getComputedStyle(root);
    const padW = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
    const padH = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
    const availW = (root.clientWidth || innerWidth) - padW - (framed ? 80 : 0);
    const availH = (root.clientHeight || innerHeight) - padH - (framed ? 110 : 0);
    // in the frame: the real size of a phone held sideways (iPhone 15: 844 × 390 points), smaller only if it does not fit
    const cssW = Math.min(framed ? PHONE_W : Infinity, availW, availH * (W / H));
    if (!(cssW > 0)) return;
    stage.style.width = `${cssW}px`;
    stage.style.height = `${cssW * (H / W)}px`;
    scale = (cssW * (devicePixelRatio || 1)) / W;
    canvas.width = Math.round(W * scale);
    canvas.height = Math.round(H * scale);
    backgrounds = {};
  }
  function background(name) {
    if (!backgrounds[name]) {
      const c = Object.assign(document.createElement('canvas'), { width: canvas.width, height: canvas.height });
      const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
      g.scale(scale, scale);
      g.translate(OX, 0);
      PLACES[name].paint(g);
      backgrounds[name] = c;
    }
    return backgrounds[name];
  }

  // ---------- sound ----------
  /** @type {AudioContext | null} */
  let audio = null;
  function unlockAudio() {
    if (platformApi.sound === false || audio) return;
    try { audio = new AudioContext(); } catch { audio = null; }
  }
  function tone(freq, duration, { type = 'sine', volume = 0.12, to = freq, delay = 0 } = {}) {
    if (!audio) return;
    const t = audio.currentTime + delay;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = /** @type {OscillatorType} */ (type);
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + duration);
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
    osc.connect(gain).connect(audio.destination);
    osc.start(t); osc.stop(t + duration);
  }
  function noise(duration, { volume = 0.15, filter = 'highpass', freq = 3000, delay = 0 } = {}) {
    if (!audio) return;
    const t = audio.currentTime + delay;
    const buffer = audio.createBuffer(1, Math.ceil(audio.sampleRate * duration), audio.sampleRate);
    const data = buffer.getChannelData(0);
    for (let k = 0; k < data.length; k++) data[k] = Math.random() * 2 - 1;
    const src = audio.createBufferSource(); src.buffer = buffer;
    const f = audio.createBiquadFilter(); f.type = /** @type {BiquadFilterType} */ (filter); f.frequency.value = freq;
    const gain = audio.createGain();
    gain.gain.setValueAtTime(volume, t); gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
    src.connect(f).connect(gain).connect(audio.destination); src.start(t);
  }
  function sound(name) {
    if (!audio) return;
    if (name === 'stretch') tone(300, 0.12, { type: 'triangle', to: 420, volume: 0.05 });
    if (name === 'jump') { tone(420, 0.18, { type: 'triangle', to: 900, volume: 0.09 }); }
    if (name === 'meow') { tone(620, 0.16, { type: 'triangle', to: 980, volume: 0.1 }); tone(980, 0.26, { type: 'triangle', to: 520, volume: 0.1, delay: 0.15 }); }
    if (name === 'land') tone(220, 0.12, { to: 160, volume: 0.12 });
    if (name === 'slide') tone(500, 0.3, { to: 300, volume: 0.04 });
    if (name === 'crash') { noise(0.35, { volume: 0.22, filter: 'bandpass', freq: 2500 }); [2600, 3400, 2900].forEach((f, k) => tone(f, 0.25, { delay: 0.03 + k * 0.05, volume: 0.04 })); }
    if (name === 'scold') [330, 262, 330, 247].forEach((f, k) => tone(f, 0.13, { type: 'square', to: f * 0.9, delay: k * 0.17, volume: 0.05 }));
    if (name === 'thud') tone(150, 0.2, { to: 60, volume: 0.2 });
    if (name === 'hiss') noise(0.6, { volume: 0.12, freq: 4000 });
    if (name === 'fish') [880, 1320].forEach((f, k) => tone(f, 0.12, { delay: k * 0.07, volume: 0.07 }));
    if (name === 'win') [523, 659, 784, 1047, 1319].forEach((f, k) => tone(f, 0.14, { delay: k * 0.08, volume: 0.09 }));
    if (name === 'lose') [440, 349, 262].forEach((f, k) => tone(f, 0.25, { delay: k * 0.18, type: 'triangle', volume: 0.1 }));
    if (name === 'click') tone(700, 0.05, { type: 'square', volume: 0.03 });
    if (name === 'unlock') [660, 990].forEach((f, k) => tone(f, 0.1, { delay: k * 0.08, type: 'square', volume: 0.05 }));
    if (name === 'bark') { tone(260, 0.12, { type: 'sawtooth', to: 180, volume: 0.08 }); tone(260, 0.12, { type: 'sawtooth', to: 180, volume: 0.08, delay: 0.2 }); }
  }

  // ---------- particles ----------
  /** @type {{ x: number, y: number, vx: number, vy: number, rot: number, vr: number, color: string, size: number, life: number, kind: string }[]} */
  let bits = [];
  function dust(x, y) {
    for (let k = 0; k < 10; k++) bits.push({ x, y, vx: (Math.random() - 0.5) * 160, vy: -Math.random() * 120, rot: 0, vr: 0, color: 'rgba(255,255,255,.8)', size: 4 + Math.random() * 5, life: 0.6, kind: 'puff' });
  }
  function crash(x, y, kind) {
    sound('crash');
    const shard = { cup: ['#ffffff', '#ff5b4a'], vase: ['#4fb0ff', '#ffffff'], jar: ['#dff0ff', '#ff7a3d'] }[kind] || ['#ffffff', '#ffd23f'];
    for (let k = 0; k < 14; k++) bits.push({ x, y: y - 6, vx: (Math.random() - 0.5) * 380, vy: -120 - Math.random() * 260, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 16, color: shard[k % 3 === 0 ? 1 : 0], size: 5 + Math.random() * 6, life: 1.4, kind: 'shard' });
  }
  function hearts(x, y) {
    for (let k = 0; k < 7; k++) bits.push({ x: x + (Math.random() - 0.5) * 30, y, vx: (Math.random() - 0.5) * 90, vy: -90 - Math.random() * 90, rot: 0, vr: 0, color: k % 2 ? '#ff5b8a' : '#ffd23f', size: 9 + Math.random() * 5, life: 1.3, kind: k % 2 ? 'heart' : 'star' });
  }
  function updateBits(dt) {
    for (const b of bits) {
      b.life -= dt; b.x += b.vx * dt; b.y += b.vy * dt; b.rot += b.vr * dt;
      if (b.kind === 'shard') { b.vy += 800 * dt; if (b.y > FLOOR_Y + 6) { b.y = FLOOR_Y + 6; b.vy *= -0.3; b.vx *= 0.6; } } else b.vy += (b.kind === 'puff' ? 0 : 60) * dt;
    }
    bits = bits.filter((b) => b.life > 0);
  }
  function drawBits(g) {
    for (const b of bits) {
      g.globalAlpha = clamp(b.life / 0.4, 0, 1);
      g.fillStyle = b.color;
      g.save(); g.translate(b.x, b.y); g.rotate(b.rot);
      if (b.kind === 'shard') { ink(g, 1.2); g.beginPath(); g.moveTo(-b.size / 2, b.size / 3); g.lineTo(0, -b.size / 2); g.lineTo(b.size / 2, b.size / 2); g.closePath(); g.fill(); g.stroke(); }
      else if (b.kind === 'heart') { const s = b.size / 10; g.beginPath(); g.moveTo(0, 4 * s); g.bezierCurveTo(-10 * s, -2 * s, -5 * s, -10 * s, 0, -5 * s); g.bezierCurveTo(5 * s, -10 * s, 10 * s, -2 * s, 0, 4 * s); g.fill(); }
      else if (b.kind === 'star') { g.beginPath(); for (let k = 0; k < 10; k++) { const r = k % 2 ? b.size * 0.25 : b.size * 0.6; g.lineTo(Math.cos((k * Math.PI) / 5 - Math.PI / 2) * r, Math.sin((k * Math.PI) / 5 - Math.PI / 2) * r); } g.closePath(); g.fill(); }
      else { g.beginPath(); g.arc(0, 0, b.size, 0, Math.PI * 2); g.fill(); }
      g.restore();
    }
    g.globalAlpha = 1;
  }

  // ---------- screens over the canvas ----------
  function showScreen(html) {
    screen.classList.remove('ak-start', 'ak-top-only', 'ak-captions');
    screen.innerHTML = `<div class="ak-card">${html}</div>`;
    screen.hidden = false;
    /** @type {HTMLElement | null} */ (screen.querySelector('button'))?.focus();
  }
  function hideScreen() { screen.hidden = true; screen.innerHTML = ''; }

  // ---------- the three views: map, level, scene ----------
  /** @type {'title' | 'map' | 'level' | 'scene'} */
  let view = 'title';
  const starsOf = (id) => progress.stars[id] || 0;
  const indexOf = (id) => LEVELS.findIndex((l) => l.id === id);
  const unlocked = (i) => DEV || i === 0 || starsOf(LEVELS[i - 1].id) > 0;
  const totalStars = () => LEVELS.reduce((sum, l) => sum + starsOf(l.id), 0);
  const save = () => platformApi.saveProgress(progress).catch((error) => console.warn('Напредъкът не се записа:', error));

  // ===================================================== the hint book (💡)
  // One idea per page with a drawing (hints.js). In a level the book opens on that level's pages; after them come the
  // pages of the levels already reached, so the book grows as the child plays. On the map it shows all reached pages.
  /** @type {string[]} */
  let bookPages = [], bookHere = [];
  let bookAt = 0;
  function openBook() {
    const cur = view === 'level' && L ? levelIndex : -1;
    bookHere = cur >= 0 ? hintIds(LEVELS[cur]) : [];
    /** @type {string[]} */
    const reached = [];
    LEVELS.forEach((level, i) => { if (unlocked(i) && (cur < 0 || i <= cur)) hintIds(level).forEach((id) => { if (!reached.includes(id)) reached.push(id); }); });
    bookPages = [...bookHere, ...reached.filter((id) => !bookHere.includes(id))];
    if (!bookPages.length) return;
    bookAt = 0; renderBook(); sound('click');
  }
  function renderBook() {
    const id = bookPages[bookAt], page = HINT_PAGES[id];
    book.hidden = false;
    book.innerHTML = `
      <div class="ak-bookcard">
        <div class="ak-booktop">
          <span class="ak-booktitle">📖 Книжка със съвети</span>
          ${bookHere.includes(id) ? '<span class="ak-booktag">За това ниво</span>' : ''}
          <button type="button" class="ak-round ak-bookclose" data-act="book-close" title="Затвори" aria-label="Затвори">✕</button>
        </div>
        <div class="ak-bookpage">
          <div class="ak-bookpic">${page.pic}</div>
          <div class="ak-booktext"><h3>${page.title}</h3><p>${page.text}</p></div>
        </div>
        <div class="ak-booknav">
          <button type="button" data-act="book-prev" aria-label="Предишна страница" ${bookAt === 0 ? 'disabled' : ''}>‹</button>
          <span>${bookAt + 1} / ${bookPages.length}</span>
          <button type="button" data-act="book-next" aria-label="Следваща страница" ${bookAt === bookPages.length - 1 ? 'disabled' : ''}>›</button>
        </div>
      </div>`;
  }
  const closeBook = () => { book.hidden = true; };
  book.addEventListener('click', (event) => { if (event.target === book) closeBook(); });

  // ===================================================== the map
  /** Node positions: each part is a house (or the garden) with its levels on a winding path. */
  const AREAS = [
    { world: 1, x: 22, w: 296, color: '#5cbcff', roof: '#ff7a3d', label: 'Нашата къща' },
    { world: 2, x: 332, w: 296, color: '#ff8fa3', roof: '#c9304a', label: 'Съседната къща' },
    { world: 3, x: 642, w: 296, color: '#7fd36b', roof: null, label: 'Къщичката на дървото' },
  ];
  const nodes = LEVELS.map((level, i) => {
    const area = AREAS[level.world - 1];
    const inWorld = LEVELS.filter((l) => l.world === level.world);
    const k = inWorld.indexOf(level);
    const perRow = 5;
    const row = Math.floor(k / perRow);
    const col = row % 2 ? perRow - 1 - (k % perRow) : k % perRow;
    const rows = Math.ceil(inWorld.length / perRow);
    const top = 182;
    const gap = (FLOOR_Y - 30 - top) / Math.max(1, rows - 1);
    return { i, x: area.x + 34 + col * ((area.w - 68) / (perRow - 1)), y: FLOOR_Y - 30 - row * gap * (rows > 1 ? 1 : 0), level };
  });
  function drawMap(t) {
    const g = ctx;
    g.setTransform(scale, 0, 0, scale, 0, 0);
    const sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#5cbcff'); sky.addColorStop(1, '#2f8fe8');
    g.fillStyle = sky; g.fillRect(0, 0, W, H);
    g.fillStyle = '#5bc236'; g.fillRect(0, FLOOR_Y + 10, W, H - FLOOR_Y);
    g.setTransform(scale, 0, 0, scale, OX * scale, 0);
    for (const a of AREAS) {
      ink(g, 2.4);
      g.fillStyle = 'rgba(20,70,150,.25)'; g.beginPath(); g.roundRect(a.x + 6, 150, a.w, FLOOR_Y + 14 - 150, 18); g.fill();
      g.fillStyle = a.color; g.beginPath(); g.roundRect(a.x, 144, a.w, FLOOR_Y + 14 - 144, 18); g.fill(); g.stroke();
      if (a.roof) {
        g.fillStyle = a.roof; g.beginPath(); g.moveTo(a.x - 12, 150); g.lineTo(a.x + a.w / 2, 82); g.lineTo(a.x + a.w + 12, 150); g.closePath(); g.fill(); g.stroke();
      } else {
        g.fillStyle = '#9a5b2e'; g.beginPath(); g.roundRect(a.x + a.w / 2 - 12, 96, 24, 60, 4); g.fill(); g.stroke();
        g.fillStyle = '#5bc236'; g.beginPath(); g.ellipse(a.x + a.w / 2, 100, 96, 40, 0, 0, Math.PI * 2); g.fill(); g.stroke();
        g.fillStyle = '#e9a466'; g.beginPath(); g.roundRect(a.x + a.w / 2 - 30, 70, 60, 36, 4); g.fill(); g.stroke();
      }
      popText(g, a.label, a.x + a.w / 2, 132, 20);
    }
    // the path between the levels
    g.strokeStyle = 'rgba(255,255,255,.65)'; g.lineWidth = 5; g.setLineDash([2, 10]); g.lineCap = 'round';
    g.beginPath(); nodes.forEach((n, k) => (k ? g.lineTo(n.x, n.y) : g.moveTo(n.x, n.y))); g.stroke();
    g.setLineDash([]);
    for (const n of nodes) {
      const open = unlocked(n.i);
      const stars = starsOf(n.level.id);
      const next = open && !stars;
      const r = next ? 17 + Math.sin(t * 5) * 1.5 : 15;
      ink(g, 2.4);
      g.fillStyle = !open ? '#b9c6d6' : stars ? '#ffd23f' : '#ffffff';
      g.beginPath(); g.arc(n.x, n.y, r, 0, Math.PI * 2); g.fill(); g.stroke();
      g.fillStyle = open ? INK : '#7a8796';
      g.font = '800 12px ui-rounded, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(n.level.mode === 'lock' ? '🔒' : n.level.id.split('-')[1], n.x, n.y + 1);
      if (stars) {
        g.font = '10px system-ui'; g.fillStyle = '#fff';
        g.fillText('★'.repeat(stars) + '☆'.repeat(3 - stars), n.x, n.y + 24);
      }
    }
    g.textBaseline = 'alphabetic';
    // where the kitten is: the next level
    const nextNode = nodes.find((n) => unlocked(n.i) && !starsOf(n.level.id)) || nodes[nodes.length - 1];
    kitten(g, nextNode.x, nextNode.y - 34 - Math.abs(Math.sin(t * 4)) * 4, LOOKS.ginger, { size: 0.6, mood: 'happy' });
  }
  function showMap() {
    view = 'map';
    stopLevel();
    hud.hidden = true; buttons.hidden = true; pad.hidden = true; lockEl.hidden = true; bubble.hidden = true;
    const practiceOpen = DEV || starsOf(LEVELS.filter((l) => l.world === 1).at(-1).id) > 0;
    showTop(`
      <div class="ak-maptop">
        <button type="button" class="ak-round ak-home" data-act="title" title="Началният екран" aria-label="Началният екран">◀</button>
        <h1 class="ak-title ak-small">Angle Kittens</h1>
        <div class="ak-pill">★ <b>${totalStars()}</b> / ${LEVELS.length * 3}</div>
        <button type="button" class="ak-round ak-bulb ak-mapbulb" data-act="hints" title="Съвети" aria-label="Съвети">💡</button>
        <button type="button" class="ak-button ak-mini${practiceOpen ? '' : ' ak-off'}" data-act="practice" ${practiceOpen ? '' : 'disabled title="Отключва се след нашата къща"'}>Упражнение</button>
      </div>`);
  }
  /** A thin bar over the map (not a full screen). */
  function showTop(html) {
    screen.classList.remove('ak-start');
    screen.innerHTML = html;
    screen.hidden = false;
    screen.classList.add('ak-top-only');
  }
  function mapClick(x, y) {
    for (const n of nodes) {
      if (Math.hypot(x - n.x, y - n.y) < 20) {
        if (!unlocked(n.i)) { sound('thud'); return; }
        sound('click');
        openLevel(n.i);
        return;
      }
    }
  }

  // ===================================================== the start screen
  function showTitle() {
    view = 'title';
    stopLevel();
    hud.hidden = true; buttons.hidden = true; pad.hidden = true; lockEl.hidden = true; bubble.hidden = true;
    const practiceOpen = DEV || starsOf(LEVELS.filter((l) => l.world === 1).at(-1).id) > 0;
    const started = totalStars() > 0;
    screen.classList.remove('ak-top-only', 'ak-captions');
    screen.classList.add('ak-start');
    screen.innerHTML = `
      <div class="ak-startbox">
        <h1 class="ak-title ak-big">Angle Kittens</h1>
        <p class="ak-lead">Скачай, мери и смятай ъглите!</p>
        <div class="ak-startbuttons">
          <button type="button" class="ak-button" data-act="go-map">${started ? 'Продължи' : 'Играй'}</button>
          <button type="button" class="ak-button ak-secondary${practiceOpen ? '' : ' ak-off'}" data-act="practice" ${practiceOpen ? '' : 'disabled title="Отключва се след нашата къща"'}>Упражнение</button>
        </div>
        ${started ? `<p class="ak-help ak-starsline">★ ${totalStars()} от ${LEVELS.length * 3}</p>` : ''}
      </div>`;
    screen.hidden = false;
    /** @type {HTMLElement | null} */ (screen.querySelector('button'))?.focus();
  }
  /** The start screen behind the buttons: the kids' room, the helper with binoculars, kittens jumping at angles. */
  function drawTitle(t) {
    const g = ctx;
    g.setTransform(scale, 0, 0, scale, 0, 0);
    g.drawImage(background('kids'), 0, 0, W, H);
    g.setTransform(scale, 0, 0, scale, OX * scale, 0);
    platform(g, 860, FLOOR_Y - 190, 110, 'in', 'cabinet');
    helperCat(g, 860, FLOOR_Y - 190, { binoculars: true });
    const looks = ['ginger', 'grey', 'black'];
    looks.forEach((name, k) => {
      const period = 2.4;
      const u = ((t + k * 0.8) % period) / period;
      const from = { x: 90 + k * 40, y: FLOOR_Y };
      const angle = [40, 60, 75][k];
      const to = { x: from.x + 520 - k * 60, y: FLOOR_Y };
      if (u < 0.25) kitten(g, from.x, FLOOR_Y - 20, LOOKS[name], { squash: (u / 0.25) * 0.4 });
      else if (u < 0.85) {
        const v = (u - 0.25) / 0.6;
        const p = bezier(from, to, angle, v);
        const q = bezier(from, to, angle, Math.min(1, v + 0.02));
        kitten(g, p.x, p.y - 18, LOOKS[name], { pose: 'ball', mood: 'happy', rot: Math.atan2(q.y - p.y, q.x - p.x) * 0.5 });
        if (v < 0.3) angleArc(g, from.x, FLOOR_Y, angle, { r: 30, ground: 70 });
      } else kitten(g, to.x, FLOOR_Y - 20, LOOKS[name], { mood: 'happy' });
    });
  }

  // ===================================================== the scenes
  /** @type {null | { name: string, k: number, t: number, then: () => void }} */
  let scene = null;
  function playScene(name, then) {
    view = 'scene';
    hud.hidden = true; buttons.hidden = true; pad.hidden = true; lockEl.hidden = true; bubble.hidden = true;
    scene = { name, k: 0, t: 0, then };
    progress.seen[name] = true; save();
    sceneCard();
  }
  function sceneCard() {
    if (!scene) return;
    const frame = SCENES[scene.name].frames[scene.k];
    screen.classList.remove('ak-top-only', 'ak-start');
    screen.innerHTML = `<div class="ak-caption"><p>${frame.text}</p><div class="ak-caption-buttons"><button type="button" class="ak-button ak-mini ak-secondary" data-act="skip">Пропусни</button><button type="button" class="ak-button ak-mini" data-act="scene-next">Напред</button></div></div>`;
    screen.hidden = false;
    screen.classList.add('ak-captions');
  }
  function sceneNext(skip) {
    if (!scene) return;
    scene.k += 1; scene.t = 0;
    if (skip || scene.k >= SCENES[scene.name].frames.length) {
      const then = scene.then;
      scene = null;
      screen.classList.remove('ak-captions');
      hideScreen();
      then();
      return;
    }
    sceneCard();
  }
  function drawScene(dt) {
    if (!scene) return;
    scene.t += dt;
    const frame = SCENES[scene.name].frames[scene.k];
    const g = ctx;
    g.setTransform(scale, 0, 0, scale, 0, 0);
    g.drawImage(background(frame.place), 0, 0, W, H);
    g.setTransform(scale, 0, 0, scale, OX * scale, 0);
    frame.draw(g, scene.t);
  }

  // ===================================================== a level
  /** @type {any} */
  let L = null;          // the built level
  let levelIndex = 0;
  /** @type {'intro' | 'aim' | 'fly' | 'hit' | 'miss' | 'won' | 'lost'} */
  let state = 'intro';
  let clock = 0;
  let stepIndex = 0;
  let kittensLeft = 3;
  let lostAny = false;
  let fishGot = 0;
  let fishTotal = 0;
  let K = { x: 0, y: 0 };      // where the kitten stands now
  let aim = 60;
  let pull = 0;
  let aiming = false;
  /** The joystick of Follow: it appears where the finger touches; its direction is the direction of the jump. @type {{bx: number, by: number, x: number, y: number} | null} */
  let joy = null;   // .sling: the knob is in the lower half, pulled back like an elastic band
  const JOY_R = 115;   // big, so a finger can steer it easily
  // tilt (the 📱 box): the phone turned like a steering wheel turns the angle, a tap jumps
  let tiltOn = false;
  /** @type {{x: number, y: number} | null} gravity on the screen when the jump began: held like that it is 90° */
  let tiltZero = null;
  /** @type {number | null} */
  let tiltAim = null;
  let tiltSeen = false;
  /** @type {any} */
  let shot = null;
  let cloth = 0;
  /** @type {any[]} */
  let falling = [];   // items knocked down
  let shout = null;
  let womanSince = -1;
  let dogAwake = -10;
  let protractor = { x: 180, y: FLOOR_Y - 4, R: 180, drag: false, dx: 0, dy: 0, rot: 0, turn: false, turnFrom: 0 };
  let tries = 0;      // for the padlocks
  let stepMisses = 0;
  let figT = 0;       // seconds since the figure began to be drawn (the pencil draws it) // misses on this jump: the full sum is told after the second
  let showPullHint = false;

  function openLevel(i) {
    levelIndex = clamp(i, 0, LEVELS.length - 1);
    const recipe = LEVELS[levelIndex];
    if (recipe.scene && !progress.seen[recipe.scene]) { playScene(recipe.scene, () => startLevel()); return; }
    startLevel();
  }

  function startLevel() {
    const recipe = LEVELS[levelIndex];
    view = 'level';
    screen.classList.remove('ak-top-only', 'ak-captions', 'ak-start');
    hideScreen();
    const first = !progress.stars[recipe.id];
    L = recipe.mode === 'lock' ? { recipe, place: PLACES[recipe.place], theme: PLACES[recipe.place].theme, steps: [], start: { x: 0, y: FLOOR_Y } } : buildLevel(recipe, first ? hash(recipe.id) : Math.floor(Math.random() * 1e9));
    stepIndex = 0;
    kittensLeft = 3;
    lostAny = false;
    fishGot = 0;
    fishTotal = L.steps.filter((s) => s.fish).length;
    bits = []; falling = []; shout = null; womanSince = -1; dogAwake = -10;
    tries = 0;
    showPullHint = !!recipe.tutorial && recipe.mode === 'follow';
    hud.hidden = false; buttons.hidden = false;
    $('[data-title]').textContent = `${recipe.id} · ${recipe.title}`;
    updateLives();
    if (recipe.mode === 'lock') { state = 'aim'; openLock(); return; }
    lockEl.hidden = true;
    K = { ...L.steps[0].from };
    protractor = { x: K.x < W / 2 ? W / 2 + 160 : W / 2 - 160, y: 230, R: 180, drag: false, dx: 0, dy: 0, rot: 0, turn: false, turnFrom: 0 };
    beginStep();
  }

  function stopLevel() { L = null; pad.hidden = true; lockEl.hidden = true; }

  const step = () => L.steps[stepIndex];

  function beginStep() {
    const s = step();
    K = { ...s.from };
    state = 'intro';
    clock = 0;
    shot = null;
    cloth = 0;
    pull = 0;
    aim = s.forward ? 60 : 120;
    // the protractor waits at the bottom right: the child drags it onto the kitten and lines it up by hand (no snapping)
    protractor.x = W - protractor.R - 48; protractor.y = H - (L.tilted ? 34 : 8);   // the turning handle beyond the 0 stays on the screen
    protractor.drag = false; protractor.turn = false; protractor.rot = 0;
    pad.hidden = true;
    stepMisses = 0;
    figT = 0;
    tiltZero = null; tiltAim = null;   // tilt: the way the phone is held now is 90°
    sayStep();
  }

  function sayStep() {
    const s = step();
    const recipe = L.recipe;
    if (recipe.mode === 'follow') say(s.ask.say, s.ask.small || (stepIndex === 0 && recipe.tutorial ? 'Слушай мен, не гледай къде са нещата! Насочи с пръст натам, накъдето да скочи, или дръпни назад като ластик, и пусни.' : ''));
    // Measure and Calculate: the words go into the answer panel at the side, so nothing covers the protractor or the figure
    else if (recipe.mode === 'measure') note(recipe.note && stepIndex === 0 ? 'Бележка от хлапето: „Намери ме под този ъгъл!“' : (L.tilted ? 'Сложи транспортира на точката и го завърти по линията, на която е котето.' : 'Довлачи транспортира върху котето и прочети къде минава линията.'), recipe.note ? 'Измери червената линия.' : s.ask.small || '');
    else note(s.ask.say, '');
  }
  let padNote = '';
  function note(text, small) {
    bubble.hidden = true;
    padNote = `<p class="ak-pad-note">${text}${small ? `<small>${small}</small>` : ''}</p>`;
  }

  function updateLives() {
    $('[data-lives]').innerHTML = KITTENS.map((name, k) => `<i class="${k < 3 - kittensLeft ? 'ak-lost' : ''}" aria-hidden="true">🐱</i>`).join('');
    $('[data-lives]').setAttribute('aria-label', `Котета: ${kittensLeft}`);
  }

  const currentLook = () => LOOKS[KITTENS[3 - kittensLeft] || 'ginger'];

  // ---------- the bubble ----------
  function say(text, small = '') {
    bubble.innerHTML = `<b>${text}</b>${small ? `<small>${small}</small>` : ''}`;
    bubble.hidden = false;
    placeBubble();
  }
  function placeBubble() {
    if (!L) return;
    if (L.helper) {
      bubble.style.left = `${(HELPER_X / W) * 100}%`;
      bubble.style.top = `${((FLOOR_Y - 270) / H) * 100}%`;
      bubble.classList.remove('ak-right', 'ak-center');
    } else {
      bubble.style.left = '50%';
      bubble.style.top = `${(64 / H) * 100}%`;
      bubble.classList.add('ak-center');
    }
  }

  // ---------- jumping ----------
  /** What happens for this angle: 'hit', 'short', 'over', 'wrong' (the wrong way) or 'bonk' (the lamp). */
  function judge(s, a) {
    if (s.lamp && a >= s.lamp.b1 && a <= s.lamp.b2) return 'bonk';
    if (a >= s.ask.lo && a <= s.ask.hi) return 'hit';
    if (s.decoys?.some((d) => a >= d.lo && a <= d.hi)) return 'decoy';
    const dirA = a < 90 ? 1 : a > 90 ? -1 : 0;
    const dirT = Math.abs(s.T.x - K.x) < 20 ? 0 : Math.sign(s.T.x - K.x);
    if (dirA !== dirT) return 'wrong';
    if (dirA === 1) return a < s.ask.lo ? 'short' : 'over';
    if (dirA === -1) return a > s.ask.hi ? 'short' : 'over';
    return 'short';
  }

  function jump(a) {
    if (state !== 'aim' || !L || !step()) return;
    const s = step();
    const outcome = judge(s, a);
    const dirA = a < 90 ? 1 : a > 90 ? -1 : 0;
    let land;
    const follow = L.recipe.mode === 'follow';
    // on a perch the answer is measured from its line: the jump goes along the perch's tilt plus the answer
    const fa = s.surf ? s.surf.base + (s.surf.hang ? -a : a) : a;
    if (outcome === 'hit') land = { x: s.T.x, y: s.T.y };
    else if (s.surf) {
      const dist = Math.hypot(s.T.x - K.x, s.T.y - K.y) * (a < s.ask.exact ? 0.55 : 1.4);
      land = { x: clamp(K.x + Math.cos(rad(fa)) * dist, 30, W - 30), y: FLOOR_Y };
    }
    else if (outcome === 'decoy') { const d = s.decoys.find((q) => a >= q.lo && a <= q.hi); land = { x: d.T.x, y: d.T.y }; }
    else if (outcome === 'bonk') land = { x: s.lamp.x, y: s.lamp.y + 10 };
    else if (follow && s.V) {
      // a real jump with the kitten's strength, down to the floor
      const p = landAt(K, a, s.V, FLOOR_Y);
      land = { x: clamp(p ? p.x : K.x, 30, W - 30), y: FLOOR_Y };
    }
    else if (outcome === 'wrong') land = { x: clamp(K.x + (dirA || (Math.random() < 0.5 ? -1 : 1)) * (dirA ? 140 : 0), 40, W - 40), y: dirA ? FLOOR_Y : K.y };
    else if (outcome === 'short') land = { x: K.x + (s.T.x - K.x) * 0.55, y: FLOOR_Y };
    else land = { x: clamp(s.T.x + Math.sign(s.T.x - K.x || 1) * (80 + Math.abs(a - (s.ask.exact ?? (s.ask.lo + s.ask.hi) / 2)) * 2), 30, W - 30), y: FLOOR_Y };
    const phys = follow ? flight(K, land, a) : null;
    const dist = Math.hypot(land.x - K.x, land.y - K.y);
    shot = { a, fa, outcome, from: { ...K }, land, phys, t: 0, T: phys ? phys.T : 0.45 + dist / 900, x: K.x, y: K.y };
    if (s.fish && outcome === 'hit' && Math.abs(a - s.fish.angle) <= (s.ask.exact ? 0 : 3)) s.fish.got = true;
    state = 'fly';
    clock = 0;
    pull = 0;
    aiming = false;
    pad.hidden = true;
    bubble.hidden = true;
    showPullHint = false;
    sound('jump');
  }

  function verdict(s, a, outcome) {
    const mode = L.recipe.mode;
    if (outcome === 'bonk') return ['Бум! Котето удари лампата.', `Ъгълът ${a}° минава през лампата. Опитай по-малък${s.forward ? '' : ' наклон'}.`];
    if (mode === 'follow') {
      if (outcome === 'decoy' && !s.ask.kind) return [`Това беше ${a}°, а котката каза между ${s.ask.lo}° и ${s.ask.hi}°.`, 'Слушай котката, не гледай къде е нещото!'];
      if (s.ask.kind) return outcome === 'hit' ? [`Браво! ${a}° е ${kindOf(a)} ъгъл.`, ''] : [`${a}° е ${kindOf(a)} ъгъл, а трябва ${KINDS[s.ask.kind].say}.`, ''];
      if (outcome === 'hit') return [`Браво! ${a}° е между ${s.ask.lo}° и ${s.ask.hi}°.`, ''];
      return a < s.ask.lo ? [`${a}° е по-малко от ${s.ask.lo}°.`, s.ask.explain || ''] : [`${a}° е повече от ${s.ask.hi}°.`, s.ask.explain || ''];
    }
    if (mode === 'measure') return outcome === 'hit' ? [a === s.ask.exact ? `Точно! ${a}°.` : `Почти! Ъгълът е ${s.ask.exact}°, ти каза ${a}°.`, ''] : [`Ти каза ${a}°, а ъгълът е ${s.ask.exact}°.`, a < s.ask.exact ? 'Котето не стигна.' : 'Котето прелетя.'];
    const said = String(a).replace('.', ',');
    if (outcome === 'hit') return [`Браво! ${s.ask.explain}`, ''];
    return [calcSaid ? `Ти сметна ${calcSaid}°, а ъгълът е ${s.ask.exact}°.` : `Ти каза ${said}°, а ъгълът е ${s.ask.exact}°.`, stepMisses >= 1 ? s.ask.explain : 'Виж пак кои ъгли са дадени и какво правило важи.'];
  }

  function land() {
    const s = step();
    const o = shot.outcome;
    const [text, small] = verdict(s, shot.a, o);
    clock = 0;
    if (o === 'hit') {
      K = { ...shot.land };
      state = 'hit';
      sound(s.goal ? 'win' : 'land');
      if (s.fish?.got) { fishGot += 1; sound('fish'); shout = { text: 'Рибка!', x: s.fish.x, y: s.fish.y - 20, t: 0 }; }
      if (s.goal) hearts(K.x, K.y - 40);
      say(text, small);
    } else {
      state = 'miss';
      stepMisses += 1;
      K = { ...shot.land };
      if (o === 'bonk') K.y = FLOOR_Y;
      sound('thud');
      dust(K.x, K.y);
      lostAny = true;
      if (L.recipe.dog) { dogAwake = 0; sound('bark'); }
      say(text, small);
    }
  }

  function afterHit() {
    stepIndex += 1;
    if (stepIndex >= L.steps.length) { win(); return; }
    beginStep();
  }

  function afterMiss() {
    kittensLeft -= 1;
    updateLives();
    if (kittensLeft <= 0) { lose(); return; }
    beginStep();
  }

  function starsNow() {
    if (L.recipe.mode === 'lock') return tries <= 1 ? 3 : tries === 2 ? 2 : 1;
    if (fishTotal) return 1 + (lostAny ? 0 : 1) + (fishGot === fishTotal ? 1 : 0);
    return kittensLeft === 3 ? 3 : kittensLeft === 2 ? 2 : 1;
  }

  function win() {
    state = 'won';
    pad.hidden = true; lockEl.hidden = true;
    const recipe = L.recipe;
    const stars = starsNow();
    const before = starsOf(recipe.id);
    progress.stars[recipe.id] = Math.max(before, stars);
    save();
    sound('win');
    const worldDone = !before && LEVELS.filter((l) => l.world === recipe.world).every((l) => starsOf(l.id) > 0);
    if (worldDone) platformApi.onWorld?.(recipe.world);
    const goOn = () => {
      showScreen(`
        <h2 class="ak-title ak-small">Браво!</h2>
        <p class="ak-final">${'★'.repeat(stars)}<span class="ak-dim">${'★'.repeat(3 - stars)}</span></p>
        <p class="ak-help">${fishTotal ? `Рибки: ${fishGot} от ${fishTotal}. ` : ''}${lostAny ? 'Опитай без нито едно паднало коте.' : 'Без нито едно паднало коте!'}</p>
        ${levelIndex < LEVELS.length - 1 ? '<button type="button" class="ak-button" data-act="next-level">Следващо ниво</button>' : '<p class="ak-record">Това беше последното ниво!</p>'}
        <button type="button" class="ak-button ak-secondary" data-act="restart">Пак</button>
        <button type="button" class="ak-button ak-secondary" data-act="map">Картата</button>`);
    };
    if (recipe.after) setTimeout(() => playScene(recipe.after, () => { view = 'level'; goOn(); }), 900);
    else setTimeout(goOn, 700);
  }

  function lose() {
    state = 'lost';
    pad.hidden = true;
    sound('lose');
    setTimeout(() => showScreen(`
      <h2 class="ak-title ak-small">Котетата се умориха</h2>
      <p class="ak-help">Нищо! Ъглите ще са други, опитай пак.</p>
      <button type="button" class="ak-button" data-act="restart">Пак</button>
      <button type="button" class="ak-button ak-secondary" data-act="map">Картата</button>`), 500);
  }

  // ---------- the padlocks ----------
  /** @type {{ angle: number, value: number, choices: (number | string)[], open: boolean }[]} */
  let locks = [];
  function openLock() {
    const type = L.recipe.lock;
    const rnd = Math.random;
    if (type === 'words') {
      const angles = [20 + Math.floor(rnd() * 50), 90, 110 + Math.floor(rnd() * 50)].sort(() => rnd() - 0.5);
      locks = angles.map((angle) => ({ angle, value: 0, choices: ['остър', 'прав', 'тъп'], open: false }));
    } else if (type === 'eye') {
      const pool = [30, 60, 90, 120, 150].sort(() => rnd() - 0.5).slice(0, 3);
      locks = pool.map((angle) => ({ angle, value: 2, choices: [30, 60, 90, 120, 150], open: false }));
    } else {
      const pool = new Set();
      while (pool.size < 3) pool.add(15 + Math.floor(rnd() * 31) * 5);
      const choices = []; for (let a = 0; a <= 180; a += 5) choices.push(a);
      locks = [...pool].map((angle) => ({ angle, value: 18, choices, open: false }));
    }
    const intro = type === 'words' ? 'Какъв е всеки ъгъл: остър, прав или тъп?' : type === 'eye' ? 'Колко градуса е всеки ъгъл? Прецени на око.' : 'Измери всеки ъгъл с транспортира върху него.';
    say(intro, 'Нагласи трите катинара и натисни „Отключи“.');
    renderLock();
  }
  function correct(l) {
    const v = l.choices[l.value];
    if (typeof v === 'string') return v === kindOf(l.angle);
    return v === l.angle;
  }
  function renderLock() {
    lockEl.hidden = false;
    lockEl.innerHTML = `
      <div class="ak-locks">
        ${locks.map((l, k) => `
          <div class="ak-lockbox ${l.open ? 'ak-open' : ''}" data-lock-k="${k}">
            <canvas width="200" height="150" data-pic="${k}"></canvas>
            <div class="ak-spin">
              <button type="button" data-spin="${k}:-1" aria-label="Назад" ${l.open ? 'disabled' : ''}>◀</button>
              <b>${l.choices[l.value]}${typeof l.choices[l.value] === 'number' ? '°' : ''}</b>
              <button type="button" data-spin="${k}:1" aria-label="Напред" ${l.open ? 'disabled' : ''}>▶</button>
            </div>
          </div>`).join('')}
      </div>
      <button type="button" class="ak-button ak-unlock" data-act="unlock">Отключи</button>`;
    locks.forEach((l, k) => {
      const c = /** @type {HTMLCanvasElement} */ (lockEl.querySelector(`[data-pic="${k}"]`));
      const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
      g.fillStyle = l.open ? '#d9ffd0' : '#ffffff'; g.fillRect(0, 0, 200, 150);
      const ox = 100, oy = 128;
      if (L.recipe.lock === 'protractor') drawProtractor(g, ox, oy, 92, true);
      if (tries >= 2 && !l.open) { g.strokeStyle = 'rgba(0,0,0,.18)'; g.lineWidth = 3; g.beginPath(); g.moveTo(ox, oy); g.lineTo(ox, oy - 90); g.stroke(); }
      angleArc(g, ox, oy, l.angle, { r: 30, ground: 85 });
      g.strokeStyle = INK; g.lineWidth = 4; g.lineCap = 'round';
      g.beginPath(); g.moveTo(ox, oy); g.lineTo(ox + 85, oy); g.moveTo(ox, oy); g.lineTo(ox + Math.cos(rad(l.angle)) * 85, oy - Math.sin(rad(l.angle)) * 85); g.stroke();
    });
  }
  function spin(k, d) {
    const l = locks[k];
    if (!l || l.open) return;
    l.value = (l.value + d + l.choices.length) % l.choices.length;
    sound('click');
    renderLock();
  }
  function tryUnlock() {
    tries += 1;
    let all = true;
    for (const l of locks) { if (correct(l)) l.open = true; else all = false; }
    renderLock();
    if (all) { sound('unlock'); setTimeout(() => { lockEl.hidden = true; win(); }, 500); return; }
    sound('thud');
    lockEl.querySelectorAll('.ak-lockbox:not(.ak-open)').forEach((el) => { el.classList.remove('ak-shake'); void /** @type {HTMLElement} */ (el).offsetWidth; el.classList.add('ak-shake'); });
    say('Някои катинари още са заключени.', tries >= 2 ? 'Подсказка: сивата линия е прав ъгъл (90°), сравни с нея.' : 'Опитай пак.');
  }

  // ---------- update ----------
  function update(dt) {
    updateBits(dt);
    if (shout) { shout.t += dt; if (shout.t > 1.2) shout = null; }
    if (view !== 'level' || !L || L.recipe.mode === 'lock') return;
    clock += dt;
    figT += dt;
    if (tiltOn && tiltAim !== null && L.recipe.mode === 'follow' && state === 'aim' && !joy) {
      let a = tiltAim;
      if (step()?.ask.kind && Math.abs(a - 90) < 4) a = 90;
      aim = a; pull = 56;
    }
    dogAwake += dt;
    if (state === 'intro' && clock > 0.6) {
      state = 'aim';
      clock = 0;
      if (L.recipe.mode !== 'follow') showChoices();
    }
    if (state === 'fly' && shot) {
      shot.t = Math.min(shot.t + dt, shot.T);
      const u = ease(shot.t / shot.T) * 0.35 + (shot.t / shot.T) * 0.65;
      const p = shot.phys ? along(shot.from, shot.phys, shot.t) : bezier(shot.from, shot.land, shot.fa ?? shot.a, u);
      shot.x = p.x; shot.y = p.y;
      if (shot.t >= shot.T) land();
    }
    if (state === 'hit') {
      const s = step();
      if (s.table) {
        cloth = Math.min(1, cloth + dt / 0.9);
        for (const [kind, at] of s.table.items) {
          const id = `${stepIndex}:${kind}`;
          const x = s.table.x + Number(at) - cloth * 140;
          if (x < s.table.x && !falling.some((f) => f.id === id)) { falling.push({ id, kind, x, y: s.table.top - 3, vx: -60, vy: 0, rot: 0, broken: false }); sound('slide'); }
        }
        if (cloth >= 1 && womanSince < 0 && L.recipe.woman) { womanSince = 0; }
      }
      if (womanSince >= 0) { womanSince += dt; if (womanSince > 1.2 && womanSince - dt <= 1.2) sound('scold'); }
      const wait = s.table ? (L.recipe.woman ? 4.2 : 1.8) : s.goal ? 1.4 : 0.9;
      if (clock > wait) { womanSince = -1; afterHit(); }
    }
    for (const f of falling) {
      if (f.broken) continue;
      f.vy += 1000 * dt; f.x += f.vx * dt; f.y += f.vy * dt; f.rot -= 4 * dt;
      if (f.y >= FLOOR_Y) { f.broken = true; crash(f.x, FLOOR_Y, f.kind); }
    }
    if (state === 'miss') {
      if (clock > 0.5 && !shout) { shout = { text: 'Сссс!', x: K.x, y: K.y - 50, t: 0 }; sound('hiss'); }
      if (clock > 2) { shout = null; afterMiss(); }
    }
  }

  // ---------- draw a level ----------
  function drawLevel(t) {
    const g = ctx;
    g.setTransform(scale, 0, 0, scale, 0, 0);
    g.drawImage(background(L.recipe.place), 0, 0, W, H);
    // a level uses the whole width of the screen (the map and the scenes keep the middle)
    if (L.recipe.mode === 'lock') { drawLockScene(g, t); drawBits(g); return; }
    const theme = L.theme;
    // the start platform, the targets (all of them: the route is visible), the helper
    if (L.startSurf) perch(g, L.start.x, L.start.y, L.startSurf.base, L.startSurf.hang, L.startSurf.kind);
    else if (L.start.y < FLOOR_Y - 4) platform(g, L.start.x, L.start.y, 92, theme, theme === 'in' && FLOOR_Y - L.start.y > 150 ? 'cabinet' : 'auto');
    if (L.helper) { platform(g, HELPER_X, FLOOR_Y - 210, 100, theme, theme === 'in' ? 'fridge' : 'fencepost'); helperCat(g, HELPER_X, FLOOR_Y - 210, { binoculars: state === 'intro' || state === 'aim', mood: state === 'hit' ? 'happy' : state === 'miss' ? 'sour' : 'calm' }); }
    if (L.dogX) dog(g, L.dogX, FLOOR_Y, { awake: dogAwake >= 0 && dogAwake < 2.4, t });
    // every platform of the level, the tallest at the back: a low box in front of the fridge stays visible
    /** @type {{x: number, y: number, draw: () => void, top: () => void}[]} */
    const parts = [];
    L.steps.forEach((s, k) => {
      const done = k < stepIndex || (k === stepIndex && state === 'hit');
      parts.push({
        x: s.T.x, y: s.table ? s.table.top : s.T.y,
        draw: () => (s.table ? drawTable(g, s) : s.tsurf ? perch(g, s.T.x, s.T.y, s.tsurf.base, s.tsurf.hang, s.tsurf.kind) : platform(g, s.T.x, s.T.y, s.goal === 'cage' && s.style === 'treehouse' ? 130 : 84, theme, s.style)),
        top: () => {
          if (!s.table) {
            if (s.item) thing(g, s.item, s.T.x + 18 * (s.forward ? 1 : -1), s.T.y - 2);   // stays: the scene is fixed
            if (s.goal === 'jar') thing(g, 'jar', s.T.x + 22, s.T.y - 2);
            if (s.goal === 'cage') { thing(g, 'cage', s.T.x + 26, s.T.y - 2); helperCat(g, s.T.x + 26, s.T.y - 6, { size: 0.7, mood: k === stepIndex && state === 'hit' ? 'happy' : 'sour' }); }
          }
          order(g, s, k, done, t);
        },
      });
    });
    // the decoys of every jump: the scene stays the same from the first jump to the last
    const drawn = [L.start, ...L.steps.map((q) => q.T)];
    for (const q of L.steps) for (const d of q.decoys) {
      if (drawn.some((p) => Math.abs(p.x - d.T.x) < 3 && Math.abs(p.y - d.T.y) < 3)) continue;
      drawn.push(d.T);
      parts.push({ x: d.T.x, y: d.T.y, draw: () => platform(g, d.T.x, d.T.y, 84, theme, 'auto'), top: () => { if (d.item) thing(g, d.item, d.T.x + 14, d.T.y - 2); } });
    }
    parts.sort((p, q) => p.y - q.y);
    for (const p of parts) { p.draw(); p.top(); }
    for (const q of L.steps) if (q.lamp) lamp(g, q.lamp.x, q.lamp.y);
    // what is asked on this step: the figure or the line to measure
    const s = step();
    if (s && (state === 'aim' || state === 'intro')) {
      if (L.recipe.mode === 'measure') drawMeasureLine(g, s);
      if (L.recipe.mode === 'calc') drawFigure(g, s);
    }
    // every fish of the level stays where it is until it is caught
    for (const q of L.steps) if (q.fish && !q.fish.got) fish(g, q.fish.x, q.fish.y, t);
    for (const f of falling) if (!f.broken) thing(g, f.kind, f.x, f.y, f.rot);
    // the kitten
    const look = currentLook();
    if (state === 'fly' && shot) {
      const p2 = shot.phys ? along(shot.from, shot.phys, Math.min(shot.T, shot.t + 0.02)) : bezier(shot.from, shot.land, shot.fa ?? shot.a, Math.min(1, shot.t / shot.T + 0.02));
      const rot = Math.atan2(p2.y - shot.y, p2.x - shot.x) * 0.5;
      kitten(g, shot.x, shot.y - 18, look, { pose: 'ball', mood: 'fierce', rot, flip: shot.land.x < shot.from.x });
    } else if (state === 'miss') {
      const squash = clock < 0.25 ? Math.sin((clock / 0.25) * Math.PI) * 0.6 : 0;
      kitten(g, K.x, K.y - 20, look, { mood: clock < 0.5 ? 'sour' : 'hiss', squash });
    } else if (state === 'hit' && step()?.table) {
      kitten(g, K.x + 6, K.y - 6, look, { pose: 'hang', mood: cloth > 0.3 ? 'happy' : 'fierce' });
    } else {
      const crouch = aiming || pull > 0 ? Math.min(0.5, pull / 120) : 0;
      const opts = { mood: state === 'hit' || state === 'won' ? 'happy' : 'calm', squash: crouch, flip: L.recipe.mode === 'follow' ? aim > 90 : !s?.forward };
      const on = surfNow();
      if (on) {
        // tilted with its perch; hanging: head down, paws on the underside
        g.save(); g.translate(K.x, K.y); g.rotate(-rad(on.base)); if (on.hang) g.scale(1, -1);
        kitten(g, 0, -20, look, opts);
        g.restore();
      } else kitten(g, K.x, K.y - 20, look, opts);
    }
    if (L.recipe.mode === 'follow' && state === 'aim' && (aiming || pull > 0)) {
      angleArc(g, K.x, K.y, aim);   // the arc only, no number: the child judges the angle by eye
    }
    if (joy && state === 'aim') {
      drawJoy(g, joy.bx, joy.by, joy.x, joy.y, 1);
    }
    if (L.recipe.mode === 'measure' && (state === 'aim' || state === 'intro')) { drawVertex(g, step()); drawProtractor(g, protractor.x, protractor.y, protractor.R, true, protractor.rot, !!L.tilted); }
    if (showPullHint && state === 'aim' && !aiming && !tiltOn) drawPullHint(g, t);
    if (tiltOn && L.recipe.mode === 'follow' && state === 'aim') popText(g, 'Завърти телефона като волан и докосни екрана за скок', W / 2, H - 26, 20, 1);
    if (state === 'hit' && womanSince >= 0) {
      const since = womanSince;
      const walkIn = ease(clamp((since - 0.3) / 0.7, 0, 1));
      const walkOut = ease(clamp((since - 3) / 0.8, 0, 1));
      const edge = W + 80;
      const stand = W - 330;
      const x = edge + (stand - edge) * walkIn + (edge - stand) * walkOut;
      woman(g, x, FLOOR_Y, { angry: since > 1.1 && since < 3, step: walkIn < 1 || walkOut > 0 ? Math.sin(since * 18) * 3 : 0, t: since });
      if (since > 1.1 && since < 3) popText(g, 'Котко! Покривката ми!', x - 40, FLOOR_Y - 250, 24, since - 1.1, '#c9304a');
    }
    drawBits(g);
    if (shout) popText(g, shout.text, shout.x, shout.y, 24, shout.t);
  }

  /** The number of a target on its platform: the route is known from the start (1, 2, 3); done ones get a tick. */
  function order(g, s, k, done, t) {
    if (L.steps.length < 2) return;
    const now = k === stepIndex && !done;
    // in Measure and Calculate the line or the figure already points at the current target, and its labels are there
    if (now && L.recipe.mode !== 'follow') return;
    const r = now ? 16 + Math.sin(t * 5) * 1.5 : 14;
    const x = s.T.x;
    const y = s.T.y + (s.table ? 40 : 28);
    g.save();
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2);
    g.fillStyle = done ? '#5ec46a' : now ? '#ffd23f' : '#ffffff';
    g.fill(); g.lineWidth = 3; g.strokeStyle = String(INK); g.stroke();
    g.fillStyle = String(INK);
    g.font = `800 ${now ? 18 : 16}px ui-rounded, system-ui, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(String(k + 1), x, y + 1);   // the number stays; a done one only turns green
    g.restore();
  }

  function drawTable(g, s) {
    const tb = s.table;
    const x = tb.x;
    ink(g, 2);
    shadow(g, x + tb.w / 2, FLOOR_Y, tb.w * 1.2);
    g.fillStyle = INK;
    g.fillRect(x + 12, tb.top + 8, 12, FLOOR_Y - tb.top - 8); g.fillRect(x + tb.w - 24, tb.top + 8, 12, FLOOR_Y - tb.top - 8);
    g.fillStyle = '#c9773a';
    g.fillRect(x + 14, tb.top + 8, 8, FLOOR_Y - tb.top - 8); g.fillRect(x + tb.w - 22, tb.top + 8, 8, FLOOR_Y - tb.top - 8);
    g.fillStyle = '#b5652e'; g.beginPath(); g.roundRect(x - 2, tb.top - 2, tb.w + 4, 12, 4); g.fill();
    const pull = cloth * 140;
    const right = x + tb.w + 5 - pull;
    g.fillStyle = '#ff5b4a';
    if (right > x) {
      g.beginPath(); g.moveTo(x - 4, tb.top - 4); g.lineTo(right, tb.top - 4); g.lineTo(right, tb.top + 54 - pull * 0.3);
      for (let k = right; k > x - 4; k -= 12) g.quadraticCurveTo(k - 6, tb.top + 59, Math.max(x - 4, k - 12), tb.top + 54);
      g.closePath(); g.fill(); g.stroke();
      g.fillStyle = 'rgba(255,255,255,.55)';
      for (let cx = x; cx < right - 8; cx += 22) for (let cy = tb.top; cy < tb.top + 46; cy += 22) g.fillRect(cx, cy, 11, 11);
    }
    const hang = Math.min(54 + pull * 0.9, FLOOR_Y - tb.top - 6);
    g.fillStyle = '#ff5b4a';
    g.beginPath(); g.moveTo(x - 4, tb.top - 4); g.lineTo(x + 2, tb.top - 4); g.lineTo(x - 2, tb.top + hang); g.lineTo(x - 14, tb.top + hang - 4); g.closePath(); g.fill(); g.stroke();
    for (const [kind, at] of tb.items) {
      const id = `${L.steps.indexOf(s)}:${kind}`;
      if (falling.some((f) => f.id === id)) continue;
      thing(g, String(kind), x + Number(at) - pull, tb.top - 3);
    }
  }

  /** The perch the kitten is on now (world 2, tilted), or null on a flat place or in the air. */
  function surfNow() {
    if (!L?.tilted || state === 'miss' || state === 'fly') return null;
    const s = step() || L.steps[L.steps.length - 1];
    return state === 'hit' || state === 'won' || !step() ? s.tsurf : s.surf;
  }

  function drawMeasureLine(g, s) {
    const base = s.surf ? s.surf.base : 0;
    const E = s.surf ? base + (s.surf.hang ? -s.ask.exact : s.ask.exact) : s.ask.exact;   // the direction on the screen
    const len = s.surf ? clamp(Math.hypot(s.T.x - K.x, s.T.y - K.y), 170, 330) : Math.abs(Math.cos(rad(E))) > 0.05 ? Math.abs((s.T.x - K.x) / Math.cos(rad(E))) + 20 : 200;
    const tip = { x: K.x + Math.cos(rad(E)) * len, y: K.y - Math.sin(rad(E)) * len };
    const bx = Math.cos(rad(base)) * 210, by = -Math.sin(rad(base)) * 210;
    g.save();
    g.lineCap = 'round';
    // a dark edge under every line, so it shows on a white fence or a white wall too
    // the line the angle is measured from (0° forward, 180° back): solid, on both sides
    for (const [color, width] of [[String(INK), 5], ['#ffffff', 2.5]]) {
      g.strokeStyle = color; g.lineWidth = width;
      g.beginPath(); g.moveTo(K.x - bx, K.y - by); g.lineTo(K.x + bx, K.y + by); g.stroke();
    }
    // the line to measure
    g.setLineDash([12, 8]);
    for (const [color, width] of [[String(INK), 6], [L.recipe.note ? '#ff3b3b' : '#ffffff', 3]]) {
      g.strokeStyle = color; g.lineWidth = width;
      g.beginPath(); g.moveTo(K.x, K.y); g.lineTo(tip.x, tip.y); g.stroke();
    }
    g.restore();
  }

  /** Where the two lines meet: a clear point over the kitten's paws, the centre of the protractor goes here. */
  function drawVertex(g, s) {
    const base = s.surf ? s.surf.base : 0;
    const E = s.surf ? base + (s.surf.hang ? -s.ask.exact : s.ask.exact) : s.ask.exact;
    const end = { x: K.x + Math.cos(rad(E)) * 48, y: K.y - Math.sin(rad(E)) * 48 };
    const bx = Math.cos(rad(base)) * 40, by = -Math.sin(rad(base)) * 40;
    g.save();
    g.lineCap = 'round';
    for (const [color, width] of [[String(INK), 6], [L.recipe.note ? '#ff3b3b' : '#ffffff', 3]]) {
      g.strokeStyle = color; g.lineWidth = width;
      g.beginPath(); g.moveTo(K.x - bx, K.y - by); g.lineTo(K.x + bx, K.y + by); g.moveTo(K.x, K.y); g.lineTo(end.x, end.y); g.stroke();
    }
    g.fillStyle = '#ff3b3b'; g.strokeStyle = String(INK); g.lineWidth = 2.5;
    g.beginPath(); g.arc(K.x, K.y, 9, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = '#ffffff'; g.beginPath(); g.arc(K.x, K.y, 2.6, 0, Math.PI * 2); g.fill();
    g.restore();
  }

  /** The figure of a calc step, around the kitten, with the given angles and a ? at the kitten. */
  function drawFigure(g, s) {
    const f = s.ask.figure;
    const sc = f.s || 1;
    const sx = f.back ? -1 : 1;
    const P = (p) => ({ x: K.x + sx * p.x * sc, y: K.y + p.y * sc });
    const C = P(f.C);
    const Kp = { x: K.x, y: K.y };
    g.save();
    g.lineCap = 'round'; g.lineJoin = 'round';
    // the kitten draws the figure with a ruler and a pencil, line after line; the angles are written at the end
    let budget = figT / 0.32;
    /** @type {{a: {x: number, y: number}, b: {x: number, y: number}, end: {x: number, y: number}} | null} */
    let tip = null;
    const part = (a, b) => {
      if (budget <= 0) return null;
      const u = Math.min(1, budget);
      budget -= 1;
      const end = { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
      if (u < 1) tip = { a, b, end };
      return end;
    };
    const beam = (a, b0, color = '#ffffff', w = 5) => { const b = part(a, b0); if (!b) return; g.strokeStyle = INK; g.lineWidth = w + 3; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); g.strokeStyle = color; g.lineWidth = w; g.stroke(); };
    const dashed = (a, b0) => { const b = part(a, b0); if (!b) return; g.strokeStyle = '#ffd23f'; g.lineWidth = 3; g.setLineDash([10, 8]); g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); g.setLineDash([]); };
    const label = (text, x, y, color) => {
      if (budget <= 0) return; g.font = '800 20px ui-rounded, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 5; g.strokeStyle = INK; g.strokeText(text, x, y); g.fillStyle = color; g.fillText(text, x, y); };
    const dir = (o, p) => Math.atan2(p.y - o.y, p.x - o.x);
    /** The angle at o between the directions a1 and a2, the short way, with its label. */
    const mark = (o, a1, a2, text, color, r = 34) => {
      if (budget <= 0) return;
      let d = a2 - a1;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d <= -Math.PI) d += Math.PI * 2;
      g.strokeStyle = color; g.lineWidth = 3;
      g.beginPath(); g.arc(o.x, o.y, r, a1, a1 + d, d < 0); g.stroke();
      const m = a1 + d / 2;
      label(text, o.x + Math.cos(m) * (r + 22), o.y + Math.sin(m) * (r + 22), color);
    };
    const square = (o, a1, a2) => { if (budget <= 0) return; g.strokeStyle = '#ffffff'; g.lineWidth = 2.5; const u = { x: Math.cos(a1) * 16, y: Math.sin(a1) * 16 }, v = { x: Math.cos(a2) * 16, y: Math.sin(a2) * 16 }; g.beginPath(); g.moveTo(o.x + u.x, o.y + u.y); g.lineTo(o.x + u.x + v.x, o.y + u.y + v.y); g.lineTo(o.x + v.x, o.y + v.y); g.stroke(); };
    const tick = (a, b) => { if (budget <= 0) return; const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; const n = Math.atan2(b.y - a.y, b.x - a.x) + Math.PI / 2; g.strokeStyle = '#ff5b4a'; g.lineWidth = 3; g.beginPath(); g.moveTo(m.x - Math.cos(n) * 8, m.y - Math.sin(n) * 8); g.lineTo(m.x + Math.cos(n) * 8, m.y + Math.sin(n) * 8); g.stroke(); };
    const GIVEN = '#7cf0ff', ASK = '#ffd23f';
    const forwardGround = 0;
    if (f.kind === 'rect') {
      const B = { x: C.x, y: K.y }, D = { x: K.x, y: C.y };
      beam(Kp, B); beam(B, C); beam(C, D); beam(D, Kp);
      dashed(Kp, C);
      mark(Kp, -Math.PI / 2, dir(Kp, C), `${f.given}°`, GIVEN, 50);
      mark(Kp, forwardGround, dir(Kp, C), '?', ASK, 30);
    } else if (f.kind === 'line') {
      beam({ x: K.x - 240, y: K.y }, { x: K.x + 240, y: K.y }, '#e9a466', 6);
      dashed(Kp, C);
      mark(Kp, dir(Kp, C), -Math.PI + 0.0001, `${f.given}°`, GIVEN, 44);
      mark(Kp, forwardGround, dir(Kp, C), '?', ASK, 28);
    } else if (f.kind === 'right' || f.kind === 'external') {
      const B = P(f.B);
      beam(Kp, B); beam(B, C); beam(C, Kp);
      dashed(Kp, C);
      square(B, dir(B, Kp), dir(B, C));
      if (f.kind === 'right') mark(C, dir(C, B), dir(C, Kp), `${f.given}°`, GIVEN, 36);
      else {
        const ext = { x: C.x + (C.x - K.x) * 0.35, y: C.y + (C.y - K.y) * 0.35 };
        dashed(C, ext);
        // the external angle is more than 90°: between the line straight down and the continuation of the jump line
        let a1 = dir(C, B), a2 = dir(C, ext);
        g.strokeStyle = GIVEN; g.lineWidth = 3;
        if (budget > 0) { g.beginPath(); g.arc(C.x, C.y, 30, a2, a1, false); g.stroke(); }
        const m = (a1 + (a2 < a1 ? a2 : a2 - Math.PI * 2)) / 2;
        label(`${f.given}°`, C.x + Math.cos(m) * 56, C.y + Math.sin(m) * 56, GIVEN);
      }
      mark(Kp, forwardGround, dir(Kp, C), '?', ASK, 34);
    } else {
      const B = P(f.B);
      beam(Kp, B); beam(B, C); beam(C, Kp);
      dashed(Kp, C);
      if (f.kind === 'any') {
        mark(B, dir(B, Kp), dir(B, C), `${f.b}°`, GIVEN, 32);
        mark(C, dir(C, Kp), dir(C, B), `${f.c}°`, GIVEN, 32);
      } else if (f.kind === 'isosceles') {
        tick(Kp, C); tick(B, C);
        mark(C, dir(C, Kp), dir(C, B), `${f.c}°`, GIVEN, 32);
      } else { tick(Kp, C); tick(B, C); tick(Kp, B); }
      mark(Kp, forwardGround, dir(Kp, C), '?', ASK, 34);
    }
    if (tip) rulerAndPencil(g, tip.a, tip.b, tip.end);
    g.restore();
  }

  /** The ruler along the line being drawn and the pencil at its end. */
  function rulerAndPencil(g, a, b, end) {
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    g.save();
    g.translate(a.x, a.y); g.rotate(ang);
    // the ruler, just beside the line
    g.globalAlpha = 0.85;
    g.fillStyle = '#ffe58a'; g.strokeStyle = String(INK); g.lineWidth = 2;
    g.beginPath(); g.roundRect(-20, 5, len + 40, 22, 4); g.fill(); g.stroke();
    g.globalAlpha = 1;
    g.lineWidth = 1.5;
    for (let x = -10; x < len + 30; x += 12) { g.beginPath(); g.moveTo(x, 5); g.lineTo(x, (Math.round(x / 12) % 5 === 0) ? 15 : 10); g.stroke(); }
    g.restore();
    // the pencil, its point on the end of the line
    g.save();
    g.translate(end.x, end.y); g.rotate(-1.05);
    g.strokeStyle = String(INK); g.lineWidth = 2.5; g.lineJoin = 'round';
    g.fillStyle = '#f2c79a'; g.beginPath(); g.moveTo(0, 0); g.lineTo(9, -18); g.lineTo(-9, -18); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = String(INK); g.beginPath(); g.moveTo(0, 0); g.lineTo(3, -6); g.lineTo(-3, -6); g.closePath(); g.fill();
    g.fillStyle = '#ffd23f'; g.fillRect(-9, -70, 18, 52); g.strokeRect(-9, -70, 18, 52);
    g.fillStyle = '#ff9db5'; g.beginPath(); g.roundRect(-9, -84, 18, 14, 4); g.fill(); g.stroke();
    g.restore();
  }

  /**
   * The joystick where the finger went down and the knob where it is now. The upper half points the jump; the line
   * across is the ground; in the lower half an elastic band runs from both ends of that line to the knob.
   */
  function drawJoy(g, bx, by, x, y, alpha) {
    g.save();
    g.globalAlpha = alpha;
    g.lineCap = 'round'; g.lineJoin = 'round';
    g.fillStyle = 'rgba(255,255,255,.28)'; g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 3;
    g.beginPath(); g.arc(bx, by, JOY_R, 0, Math.PI * 2); g.fill(); g.stroke();
    // the lower half a little darker: the place to pull back
    g.fillStyle = 'rgba(20,60,130,.18)';
    g.beginPath(); g.arc(bx, by, JOY_R, 0, Math.PI); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(255,255,255,.75)'; g.lineWidth = 2.5; g.setLineDash([8, 7]);
    g.beginPath(); g.moveTo(bx - JOY_R, by); g.lineTo(bx + JOY_R, by); g.stroke();
    g.setLineDash([]);
    if (y > by + 4) {
      // pulled back: an elastic band
      for (const [color, width] of [[String(INK), 7], ['#ff6b4a', 4]]) {
        g.strokeStyle = color; g.lineWidth = width;
        g.beginPath(); g.moveTo(bx - JOY_R, by); g.lineTo(x, y); g.lineTo(bx + JOY_R, by); g.stroke();
      }
    } else {
      g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = 6;
      g.beginPath(); g.moveTo(bx, by); g.lineTo(x, y); g.stroke();
    }
    g.fillStyle = '#ffd23f'; g.strokeStyle = String(INK); g.lineWidth = 3;
    g.beginPath(); g.arc(x, y, 36, 0, Math.PI * 2); g.fill(); g.stroke();
    g.restore();
  }

  /** The first levels: a faint joystick, pushed up toward the jump and then pulled back like an elastic band, until the child touches the screen. */
  function drawPullHint(g, t) {
    const bx = W / 2, by = H - 135;
    const back = Math.floor(t / 2) % 2 === 1;
    const u = (t % 2) / 2;
    const push = Math.sin(Math.min(1, u * 1.6) * Math.PI / 2) * (back ? -1 : 1);
    const a = rad(step()?.forward === false ? 130 : 50);
    drawJoy(g, bx, by, bx + Math.cos(a) * JOY_R * push, by - Math.sin(a) * JOY_R * push, 0.6);
    popText(g, back ? 'или го дръпни назад като ластик и пусни!' : 'Насочи джойстика натам, накъдето да скочи котето…', W / 2, by - JOY_R - 30, 24, 1);
  }

  function drawLockScene(g, t) {
    const name = L.recipe.lock;
    if (name === 'words') {
      platform(g, W / 2, FLOOR_Y - 300, 220, 'in', 'fridge');
    } else {
      ink(g, 2.4);
      box(g, W / 2 - 100, FLOOR_Y - 330, 200, 330, name === 'eye' ? '#ffffff' : '#c9304a', 8);
    }
    kitten(g, W / 2 - 220, FLOOR_Y - 20, currentLook(), { mood: 'calm' });
    void t;
  }

  /** Four answers to pick from: the right one and three that are close or a typical mistake. */
  function choicesFor(s) {
    const E = s.ask.exact;
    const ok = (a) => a >= 5 && a <= 175 && Math.abs(a - E) > 2;
    let wrong = [];
    if (L.recipe.mode === 'measure') {
      const d = s.recipe.ask.measure >= 10 ? 10 : 5;
      wrong = [E - d, E + d, E + 2 * d, E - 2 * d];
    } else {
      const f = s.ask.figure;
      const given = f.given ?? f.c ?? f.b ?? 30;
      wrong = [given, 180 - E, E + 10, E - 10, 90 - E, E + 20];
    }
    const picked = [];
    for (const a of wrong) if (ok(a) && !picked.includes(a) && picked.length < 3) picked.push(a);
    for (let d = 15; picked.length < 3; d += 5) { const a = E + (picked.length % 2 ? -d : d); if (ok(a) && !picked.includes(a)) picked.push(a); }
    return [E, ...picked].sort(() => Math.random() - 0.5);
  }
  /** @type {number[]} */
  let choices = [];
  function showChoices() {
    const s = step();
    if (L.recipe.mode === 'calc') { showCalc(s); return; }
    pad.classList.remove('ak-pad-calc');
    pad.classList.toggle('ak-pad-measure', L.recipe.mode === 'measure');
    choices = choicesFor(s);
    pad.innerHTML = `${padNote}<p class="ak-pad-ask">${L.recipe.mode === 'measure' ? 'Колко е ъгълът?' : s.recipe.ask.hint ? s.ask.hint : 'Колко е ъгълът при котето?'}</p>
      <div class="ak-choices">${choices.map((a, k) => `<button type="button" data-choice="${k}">${a}°</button>`).join('')}</div>`;
    pad.hidden = false;
  }
  // ---------- the calculator (Calculate): the child decides what to compute, the calculator does the sum ----------
  const OPS = ['+', '−', ':'];
  /** @type {{ tokens: string[], done: boolean }} */
  let calc = { tokens: [], done: false };
  /** Left to right, like a pocket calculator: 180 − 80 : 2 is (180 − 80) : 2. */
  function calcValue(tokens) {
    let v = null, op = null;
    for (const t of tokens) {
      if (OPS.includes(t)) { op = t; continue; }
      const n = Number(t);
      v = v === null ? n : op === '+' ? v + n : op === '−' ? v - n : n ? v / n : NaN;
    }
    return v;
  }
  const calcShown = (v) => (v === null || !Number.isFinite(v) ? '' : String(Math.round(v * 10) / 10).replace('.', ','));
  /** The template of the sum without its numbers, for the first figure of a kind: "180° − …° − …° = ?". */
  const template = (hint) => hint.replace(/\d+/g, (n) => (['90', '180', '2', '3'].includes(n) ? n : '…'));
  function showCalc(s) {
    calc = { tokens: [], done: false };
    // the rule and the shape of the sum only where the figure is new; after that the child knows it
    const help = s.recipe.ask.hint ? `${padNote}<p class="ak-calc-help">${template(s.ask.hint)}</p>` : '<p class="ak-pad-ask">Колко е ъгълът при котето?</p>';
    pad.innerHTML = `${help}
      <div class="ak-calc-screen"><span data-calc-expr></span><b data-calc-value>0</b></div>
      <div class="ak-calc-keys">${['7', '8', '9', ':', '4', '5', '6', '−', '1', '2', '3', '+', 'C', '0', '⌫', '='].map((k) => `<button type="button" data-key="${k}" class="${OPS.includes(k) || k === '=' ? 'ak-op' : k === 'C' || k === '⌫' ? 'ak-fn' : ''}">${k}</button>`).join('')}</div>
      <button type="button" class="ak-calc-jump" data-calc-jump disabled>Скочи!</button>`;
    pad.hidden = false;
    pad.classList.add('ak-pad-calc');
    pad.classList.remove('ak-pad-measure');
    calcShow();
  }
  /** The number the kitten would jump with now. */
  function calcNow() {
    const t = calc.tokens.filter((x, k, all) => !(OPS.includes(x) && k === all.length - 1));
    return t.length ? calcValue(t) : null;
  }
  function calcShow() {
    const expr = $('[data-calc-expr]');
    if (!expr) return;
    expr.textContent = calc.tokens.join(' ') + (calc.done ? ' =' : '');
    // the big number is always the result of what is typed so far (180 : 3 shows 60, not 3)
    $('[data-calc-value]').textContent = calcShown(calcNow()) || '0';
    const a = calcNow();
    const btn = /** @type {HTMLButtonElement} */ ($('[data-calc-jump]'));
    const ok = a !== null && Number.isFinite(a) && a >= 1 && a <= 179;
    btn.disabled = !ok;
    btn.textContent = ok ? `Скочи на ${calcShown(a)}°` : 'Скочи!';
  }
  function calcKey(k) {
    if (state !== 'aim' || L?.recipe.mode !== 'calc') return;
    sound('click');
    const t = calc.tokens;
    const last = t[t.length - 1];
    if (/^\d$/.test(k)) {
      if (calc.done) { calc = { tokens: [], done: false }; }
      const tt = calc.tokens;
      const l = tt[tt.length - 1];
      if (l && !OPS.includes(l)) { if (l.length < 3) tt[tt.length - 1] = l === '0' ? k : l + k; } else tt.push(k);
    } else if (OPS.includes(k)) {
      if (calc.done) { const v = calcNow(); calc = { tokens: v === null ? [] : [calcShown(v).replace(',', '.')], done: false }; }
      const tt = calc.tokens;
      const l = tt[tt.length - 1];
      if (!l) return calcShow();
      if (OPS.includes(l)) tt[tt.length - 1] = k; else tt.push(k);
    } else if (k === '=') {
      if (OPS.includes(last)) t.pop();
      if (t.length) calc.done = true;
    } else if (k === 'C') calc = { tokens: [], done: false };
    else if (k === '⌫') {
      calc.done = false;
      if (!last) return calcShow();
      if (OPS.includes(last) || last.length === 1) t.pop(); else t[t.length - 1] = last.slice(0, -1);
    }
    calcShow();
  }
  let calcSaid = '';
  function calcJump() {
    if (state !== 'aim' || L?.recipe.mode !== 'calc') return;
    const a = calcNow();
    if (a === null || !Number.isFinite(a) || a < 1 || a > 179) return;
    const t = calc.tokens.filter((x, k, all) => !(OPS.includes(x) && k === all.length - 1));
    calcSaid = t.length > 1 ? `${t.join(' ')} = ${calcShown(a)}` : '';
    sound('click');
    jump(Math.round(a * 10) / 10);
  }

  function choose(k) {
    if (state !== 'aim' || L?.recipe.mode === 'follow' || L?.recipe.mode === 'lock' || choices[k] === undefined) return;
    sound('click');
    jump(choices[k]);
  }

  // ---------- input ----------
  const shift = () => (view === 'level' ? 0 : OX);
  // Palm guard: a strip along every edge of the game ignores touches, so a hand holding the phone does not aim or tap.
  // Nothing to tap lives there except the buttons at the top (the CSS keeps panels out of it, see --ak-edge).
  const EDGE = 0.045; // of the game's width; the same distance in pixels on all four sides
  const nearEdge = (event) => {
    const box = canvas.getBoundingClientRect(), turned = root.classList.contains('ak-turned');
    const fx = turned ? (event.clientY - box.top) / box.height : (event.clientX - box.left) / box.width;
    const fy = turned ? (box.right - event.clientX) / box.width : (event.clientY - box.top) / box.height;
    const my = (EDGE * W) / H;
    return fx < EDGE || fx > 1 - EDGE || fy < my || fy > 1 - my;
  };
  const toGame = (event) => {
    const box = canvas.getBoundingClientRect();
    if (root.classList.contains('ak-turned')) {
      // turned 90° clockwise: the canvas x runs down the screen, its y runs to the left
      return { x: ((event.clientY - box.top) / box.height) * W - shift(), y: ((box.right - event.clientX) / box.width) * H };
    }
    return { x: ((event.clientX - box.left) / box.width) * W - shift(), y: ((event.clientY - box.top) / box.height) * H };
  };
  /**
   * The stick moved toward p. In the upper half it points where the kitten jumps (up and forward is acute);
   * in the lower half it is pulled back like an elastic band and the kitten jumps the other way.
   */
  function aimJoy(p) {
    let dx = p.x - joy.bx, dy = joy.by - p.y;
    const d = Math.hypot(dx, dy);
    if (d > JOY_R) { dx *= JOY_R / d; dy *= JOY_R / d; }
    joy.x = joy.bx + dx; joy.y = joy.by - dy;
    joy.sling = dy < -4;
    pull = Math.min(90, (Math.min(d, JOY_R) / JOY_R) * 90);
    if (d < 6) return;
    let a = joy.sling ? (Math.atan2(-dy, -dx) * 180) / Math.PI : (Math.atan2(Math.max(0, dy), dx) * 180) / Math.PI;
    a = clamp(a, 5, 175);
    if (step()?.ask.kind && Math.abs(a - 90) < 4) a = 90;
    aim = a;
  }


  /**
   * Tilt: gravity on the plane of the screen. The angle between the way it points now and the way it pointed when the
   * jump began is how far the phone was turned, like a steering wheel (clockwise: forward, to a smaller angle).
   * Only the change is used, so it works however the phone is held and whatever sign the browser gives.
   */
  function onTilt(event) {
    const g0 = event.accelerationIncludingGravity;
    if (!g0 || g0.x == null || g0.y == null) return;
    const len = Math.hypot(g0.x, g0.y);
    if (len < 2.5) return;   // lying flat: no clear tilt
    const c = { x: g0.x / len, y: g0.y / len };
    tiltSeen = true;
    if (!tiltZero) { tiltZero = c; tiltAim = 90; return; }
    const roll = (Math.atan2(tiltZero.x * c.y - tiltZero.y * c.x, tiltZero.x * c.x + tiltZero.y * c.y) * 180) / Math.PI;
    const target = clamp(90 - roll * 2, 5, 175);
    tiltAim = tiltAim === null ? target : tiltAim + (target - tiltAim) * 0.35;
  }
  async function setTilt(on) {
    const box = /** @type {HTMLInputElement | null} */ (root.querySelector('[data-tilt]'));
    if (on) {
      const DM = /** @type {any} */ (globalThis.DeviceMotionEvent);
      try {
        // iPhone: the motion sensor only after the user allows it, and only from a tap
        if (DM && typeof DM.requestPermission === 'function' && (await DM.requestPermission()) !== 'granted') throw new Error('denied');
      } catch {
        if (box) box.checked = false;
        say('Телефонът не позволи наклона.', 'Разреши „Motion & Orientation“ за Safari и опитай пак.');
        return;
      }
      tiltOn = true; tiltZero = null; tiltAim = null; tiltSeen = false;
      addEventListener('devicemotion', onTilt);
      setTimeout(() => { if (tiltOn && !tiltSeen) { setTilt(false); if (box) box.checked = false; say('Тук няма сензор за наклон.', 'Пробвай на телефон.'); } }, 1500);
    } else {
      tiltOn = false; tiltAim = null; tiltZero = null; pull = 0;
      removeEventListener('devicemotion', onTilt);
    }
  }
  root.addEventListener('change', (event) => {
    const el = /** @type {HTMLInputElement} */ (event.target);
    if (el.matches?.('[data-tilt]')) setTilt(el.checked);
  });

  canvas.addEventListener('pointerdown', (event) => {
    unlockAudio();
    if (nearEdge(event)) return; // a hand resting on the edge of the screen does nothing
    const p = toGame(event);
    if (view === 'map') { mapClick(p.x, p.y); return; }
    if (view !== 'level' || !L || state !== 'aim') return;
    if (L.recipe.mode === 'measure') {
      const pr = protractor;
      const handle = { x: pr.x + Math.cos(rad(pr.rot)) * (pr.R + 26), y: pr.y - Math.sin(rad(pr.rot)) * (pr.R + 26) };
      const pointer = (Math.atan2(pr.y - p.y, p.x - pr.x) * 180) / Math.PI;
      if (L.tilted && Math.hypot(p.x - handle.x, p.y - handle.y) < 30) {
        // the round handle turns it around its centre; it never snaps
        pr.turn = true; pr.turnFrom = pointer - pr.rot;
        canvas.setPointerCapture(event.pointerId);
        return;
      }
      // inside the half disc, in the protractor's own frame (it may be turned)
      const lx = (p.x - pr.x) * Math.cos(rad(pr.rot)) - (p.y - pr.y) * Math.sin(rad(pr.rot));
      const ly = (p.x - pr.x) * Math.sin(rad(pr.rot)) + (p.y - pr.y) * Math.cos(rad(pr.rot));
      if (Math.hypot(lx, ly) < pr.R && ly < 10) {
        pr.drag = true; pr.dx = pr.x - p.x; pr.dy = pr.y - p.y;
        canvas.setPointerCapture(event.pointerId);
      }
      return;
    }
    if (L.recipe.mode !== 'follow') return;
    if (tiltOn && tiltAim !== null) { showPullHint = false; jump(Math.round(aim)); return; }
    // the joystick: wherever the finger touches, so it never covers the kitten
    joy = { bx: p.x, by: p.y, x: p.x, y: p.y };
    aiming = true;
    showPullHint = false;
    canvas.setPointerCapture(event.pointerId);
    pull = 0;
  });
  canvas.addEventListener('pointermove', (event) => {
    const p = toGame(event);
    if (protractor.turn) {
      protractor.rot = (Math.atan2(protractor.y - p.y, p.x - protractor.x) * 180) / Math.PI - protractor.turnFrom;
      return;
    }
    if (protractor.drag) {
      protractor.x = p.x + protractor.dx; protractor.y = p.y + protractor.dy;
      return;
    }
    if (aiming && joy) aimJoy(p);
  });
  canvas.addEventListener('pointerup', (event) => {
    if (protractor.drag || protractor.turn) { protractor.drag = false; protractor.turn = false; return; }
    if (!aiming) return;
    aiming = false;
    if (joy) aimJoy(toGame(event));
    joy = null;
    // let go with the stick pushed or pulled out: the kitten jumps; back in the middle: nothing happens
    if (pull > 18) jump(Math.round(aim));
    else pull = 0;
  });
  canvas.addEventListener('pointercancel', () => { aiming = false; joy = null; pull = 0; protractor.drag = false; protractor.turn = false; });

  pad.addEventListener('click', (event) => {
    const el = /** @type {HTMLElement} */ (event.target);
    const key = el.closest?.('[data-key]')?.getAttribute('data-key');
    if (key) { calcKey(key); /** @type {HTMLElement} */ (el.closest('button'))?.blur(); return; }
    if (el.closest?.('[data-calc-jump]')) { calcJump(); return; }
    const k = el.closest?.('[data-choice]')?.getAttribute('data-choice');
    if (k !== null && k !== undefined) choose(Number(k));
  });
  lockEl.addEventListener('click', (event) => {
    const el = /** @type {HTMLElement} */ (event.target);
    const sp = el.closest?.('[data-spin]')?.getAttribute('data-spin');
    if (sp) { const [k, d] = sp.split(':').map(Number); spin(k, d); return; }
    if (el.closest?.('[data-act="unlock"]')) tryUnlock();
  });
  root.addEventListener('click', (event) => {
    const act = /** @type {HTMLElement} */ (event.target).closest?.('[data-act]')?.getAttribute('data-act');
    if (!act || act === 'unlock') return;
    unlockAudio();
    if (act === 'hints') { openBook(); return; }
    if (act === 'book-prev' || act === 'book-next') { bookAt = clamp(bookAt + (act === 'book-next' ? 1 : -1), 0, bookPages.length - 1); renderBook(); sound('click'); return; }
    if (act === 'book-close') { closeBook(); return; }
    closeBook();
    if (act === 'map') { hideScreen(); showMap(); }
    if (act === 'go-map') { screen.classList.remove('ak-start'); hideScreen(); showMap(); }
    if (act === 'title') { hideScreen(); showTitle(); }
    if (act === 'restart') { hideScreen(); if (view !== 'map') startLevel(); }
    if (act === 'next-level') { hideScreen(); openLevel(levelIndex + 1); }
    if (act === 'prev') { hideScreen(); scene = null; screen.classList.remove('ak-captions'); startLevelAt(levelIndex - 1); }
    if (act === 'next') { hideScreen(); scene = null; screen.classList.remove('ak-captions'); startLevelAt(levelIndex + 1); }
    if (act === 'scene-next') sceneNext(false);
    if (act === 'skip') sceneNext(true);
    if (act === 'practice') openPractice();
  });
  function startLevelAt(i) { levelIndex = clamp(i, 0, LEVELS.length - 1); startLevel(); }

  const onKey = (/** @type {KeyboardEvent} */ event) => {
    if (view !== 'level' || !L || state !== 'aim') return;
    if (L.recipe.mode === 'follow') {
      const stepDeg = event.shiftKey ? 5 : 1;
      const turn = { ArrowLeft: stepDeg, ArrowUp: stepDeg, ArrowRight: -stepDeg, ArrowDown: -stepDeg }[event.key];
      if (turn) { event.preventDefault(); aim = clamp(Math.round(aim) + turn, 5, 175); pull = 56; }
      if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); if (pull > 0) jump(Math.round(aim)); else pull = 56; }
      return;
    }
    if (L.recipe.mode === 'lock') return;
    if (L.recipe.mode === 'calc') {
      const k = { '-': '−', '/': ':', '*': null, Backspace: '⌫', Escape: 'C', Delete: 'C' }[event.key] ?? event.key;
      if (event.key === 'Enter') { event.preventDefault(); if (calc.done) calcJump(); else calcKey('='); return; }
      if (k && (/^\d$/.test(k) || [...OPS, '=', 'C', '⌫'].includes(k))) { event.preventDefault(); calcKey(k); }
      return;
    }
    if (/^[1-4]$/.test(event.key)) choose(Number(event.key) - 1);
  };
  addEventListener('keydown', onKey);

  // ---------- practice: the first, endless game ----------
  function openPractice() {
    practiceOn = true;
    cancelAnimationFrame(frame);
    const holder = document.createElement('div');
    holder.className = 'ak-practice';
    root.replaceChildren(holder);
    const stop = startGame(holder, {
      sound: platformApi.sound,
      loadScores: () => platformApi.loadScores(),
      saveScore: (s) => platformApi.saveScore(s),
      onPoint: platformApi.onPoint,
    });
    const back = Object.assign(document.createElement('button'), { type: 'button', className: 'ak-round ak-back', textContent: '⌂', title: 'Картата' });
    back.addEventListener('click', () => { stop(); practiceOn = false; disposeCurrent(); disposeCurrent = () => {}; restart(); });
    holder.append(back);
  }
  let restart = () => {};

  // ---------- loop ----------
  let last = performance.now();
  let frame = 0;
  function loop(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const t = now / 1000;
    update(dt);
    if (view === 'title') drawTitle(t);
    else if (view === 'map') drawMap(t);
    else if (view === 'scene') drawScene(dt);
    else if (L) drawLevel(t);
    frame = requestAnimationFrame(loop);
  }

  // dev only: a handle for quick checks (play a level, give the right answer, play a scene)
  if (DEV) {
    /** @type {any} */ (root).__ak = {
      view: () => view, state: () => state, data: () => L, stepIndex: () => stepIndex, pro: () => ({ ...protractor }), kitten: () => ({ ...K }), level: () => LEVELS[levelIndex]?.id, stars: () => ({ ...progress.stars }),
      start: (i) => startLevelAt(i),
      scene: (name) => playScene(name, () => showMap()),
      sceneNext: () => sceneNext(false),
      jump: (a) => jump(a),
      solve() {
        if (L?.recipe.mode === 'lock') { locks.forEach((l) => { l.value = l.choices.findIndex((v) => (typeof v === 'string' ? v === kindOf(l.angle) : v === l.angle)); }); tryUnlock(); return; }
        const s = step();
        let a = s.ask.exact ?? (s.ask.kind ? { acute: 45, right: 90, obtuse: 135 }[s.ask.kind] : Math.round((s.ask.lo + s.ask.hi) / 2));
        if (s.lamp) a = s.forward ? Math.max(s.ask.lo, s.lamp.b1 - 2) : Math.min(s.ask.hi, s.lamp.b2 + 2);
        if (s.fish) a = s.fish.angle;
        jump(a);
      },
    };
  }

  const sizes = new ResizeObserver(() => resize());
  sizes.observe(root);
  addEventListener('resize', resize);
  resize();
  platformApi.loadProgress().then((p) => {
    if (p && p.stars) progress = { stars: p.stars || {}, seen: p.seen || {} };
  }).catch((error) => console.warn('Напредъкът не се зареди:', error)).finally(() => showTitle());
  frame = requestAnimationFrame(loop);

  const dispose = () => {
    cancelAnimationFrame(frame);
    removeEventListener('keydown', onKey);
    removeEventListener('devicemotion', onTilt);
    removeEventListener('resize', resize);
    sizes.disconnect();
    audio?.close();
    root.replaceChildren();
  };
  restart = () => { dispose(); startApp(root, platformApi); };
  return dispose;
}
