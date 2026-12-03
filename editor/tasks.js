// Game tasks: steps where a character asks the player for something, checks it, and on "yes" sends the kitten
// to a place in the scene; then the next step. After the last step the player controls the kitten as usual.
// No drawing here: the runner says what should happen and the editor (later the game) does it.
//
// A task:
//   { id, input: 'angle', ask: { who, text }, cond, yes: { who, state, text, place }, no: { who, state, text } }
//   input: what the player gives; for now only 'angle' (with the paw); later a number field or a calculator.
//   cond:  { kind: 'acute' | 'right' | 'obtuse' | 'range' (min..max) | 'exact' (value ± tol), min, max, value, tol }
//   who:   a character's library id (or 'narrator'); state: 'say' (with text) or one of its states.
//   place: the id of a place (scene.places: { id, x, y }, where the kitten should stand), or '' to stay.

export const INPUTS = [['angle', 'an angle with the paw']];
export const CONDS = [
  ['acute', 'acute angle (under 90°)'],
  ['right', 'right angle (90°)'],
  ['obtuse', 'obtuse angle (over 90°)'],
  ['range', 'angle between'],
  ['exact', 'exactly this angle'],
];

/** Is the angle (degrees, 0 = right, 90 = up, 180 = left) what the condition asks for? */
export function angleOk(cond, a) {
  const c = cond || { kind: 'acute' };
  if (c.kind === 'acute') return a > 0 && a < 90;
  if (c.kind === 'right') return Math.abs(a - 90) <= (c.tol ?? 1);
  if (c.kind === 'obtuse') return a > 90 && a < 180;
  if (c.kind === 'range') return a >= (c.min ?? 0) && a <= (c.max ?? 180);
  if (c.kind === 'exact') return Math.abs(a - (c.value ?? 45)) <= (c.tol ?? 3);
  return false;
}

/** The angles the condition accepts, as [from, to] (for the jump: an angle near the player's that still works). */
export function angleRange(cond) {
  const c = cond || { kind: 'acute' };
  if (c.kind === 'acute') return [1, 89];
  if (c.kind === 'right') return [90 - (c.tol ?? 1), 90 + (c.tol ?? 1)];
  if (c.kind === 'obtuse') return [91, 179];
  if (c.kind === 'range') return [c.min ?? 0, c.max ?? 180];
  if (c.kind === 'exact') return [(c.value ?? 45) - (c.tol ?? 3), (c.value ?? 45) + (c.tol ?? 3)];
  return [0, 180];
}

/**
 * The speed (m/s) for a jump at `angle` degrees that goes `dx` metres to the side and `up` metres up, or null when
 * that angle cannot get there (for example to the left at an acute angle, or a point above the line of the jump).
 */
export function speedFor(angle, dx, up, g) {
  const a = (angle * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  if (Math.abs(dx) < 0.03) {
    // straight up: only onto something above, reaching it just as the jump turns
    if (Math.abs(c) > 0.03 || up <= 0) return null;
    return Math.sqrt(2 * g * (up + 0.12));
  }
  if (c * dx <= 0) return null;                       // the jump goes the other way
  const den = 2 * c * (dx * s - up * c);
  if (den <= 0) return null;                          // the place is above the line of this jump
  if (Math.abs(dx) * s < 2 * up * Math.abs(c)) return null;   // it would still be going up there: it must come down onto it
  const v = Math.sqrt((g * dx * dx) / den);
  return Number.isFinite(v) ? v : null;
}

/**
 * The jump to a place: the player's angle when it can get there, otherwise the nearest angle that can (inside
 * `range` first, then anywhere), so the kitten always lands where the task says. Speeds over `maxSpeed` are skipped.
 * Returns { angle, speed, own } (own: the player's own angle was used) or null.
 */
export function solveJump(angle, dx, up, g, range = [0, 180], maxSpeed = 22) {
  const ok = (a) => { const v = speedFor(a, dx, up, g); return v && v <= maxSpeed ? v : null; };
  const own = angle >= 5 && angle <= 175 ? ok(angle) : null;   // the kitten jumps between 5° and 175°
  if (own) return { angle, speed: own, own: true };
  for (const [lo, hi] of [range, [5, 175]]) {
    for (let d = 1; d <= 180; d++) {
      for (const a of [angle - d, angle + d]) {
        if (a < Math.max(lo, 5) || a > Math.min(hi, 175)) continue;
        const v = ok(a);
        if (v) return { angle: a, speed: v, own: false };
      }
    }
  }
  return null;
}

/**
 * Runs the tasks in order. Take what it wants done from `out` (and empty it):
 *   { type: 'act', who, state, args }      a character says or does something
 *   { type: 'jump', place, range }          the kitten jumps to this place (range: the angles the task accepted)
 *   { type: 'done' }                        no tasks left: the player controls the kitten
 * Give it the player's answer with answer(angle) and tell it when the kitten has landed with landed().
 */
export function createTaskRunner(tasks) {
  const out = [];
  let i = -1;
  let phase = 'idle';                   // 'answer' (waiting for the player), 'jump' (the kitten is on its way), 'done'
  const actOf = (r) => ({ type: 'act', who: r?.who || 'narrator', state: r?.state || 'say', args: { text: r?.text || '', seconds: r?.seconds || 0 } });
  function next() {
    i++;
    const t = tasks[i];
    if (!t) { phase = 'done'; out.push({ type: 'done' }); return; }
    phase = 'answer';
    if (t.ask?.text) out.push(actOf({ ...t.ask, state: 'say' }));
  }
  return {
    out,
    get index() { return i; },
    get phase() { return phase; },
    get task() { return tasks[i] || null; },
    start() { if (phase === 'idle') next(); },
    /** The player's answer; true when it was right. */
    answer(angle) {
      const t = tasks[i];
      if (phase !== 'answer' || !t) return false;
      if (!angleOk(t.cond, angle)) {
        if (t.no && (t.no.text || (t.no.state && t.no.state !== 'say'))) out.push(actOf(t.no));
        return false;
      }
      if (t.yes && (t.yes.text || (t.yes.state && t.yes.state !== 'say'))) out.push(actOf(t.yes));
      if (t.yes?.place) { phase = 'jump'; out.push({ type: 'jump', place: t.yes.place, angle, range: angleRange(t.cond) }); }
      else next();
      return true;
    },
    landed() { if (phase === 'jump') next(); },
  };
}
