// The level's events: a flow of boxes that starts at "the level begins". No drawing here: the runner says what
// should happen (a character's state or line, show or hide a thing, the level is done) and the editor (later the
// game) does it.
//
// A box is one of:
//   { type: 'start', next }
//   { type: 'act', who, state, args: { text, seconds }, wait }   a character (its library id, or a placed one's id,
//                                                     or 'narrator') does a state; 'say' takes a text, others may last seconds
//   { type: 'wait', branches: [{ event, next }] }         waits for the first of these events
//   { type: 'if', cond, yes, no }                        a condition, two branches
//   { type: 'show', target, visible, next }              shows or hides a placed thing or character (by id)
//   { type: 'tasks', next }                               the game tasks run (tasks.js); the flow goes on after the last one
//   { type: 'done' }                                      the level is done
//   { type: 'fail' }                                      the level is failed (the fail window)
// event: { kind: 'goal' (goal id or any) | 'miss' | 'break' (thing id, or any of an item, or any) | 'bonus' | 'bonuses' | 'time'
//          | 'near' (the kitten comes within r scene pixels of a placed thing or character, by id)
//          | 'touch' (the kitten touches a thing, a line or a shape: by id, any of an item, or any), id, item, seconds, r,
//          kitten (only this kitten's: '@start' or a placed character's id; none: any kitten) }
// cond:  { kind: 'misses' | 'stars' | 'bonuses' (at least n) | 'goal' (this goal is reached) | 'kitten' (this kitten is
//          the one being moved), n, id }
//
// The one rule that keeps flows short: a branch that ends goes back to the nearest "wait" above it, so after
// "try again" the level waits for the kitten again.

export const SAY = 'say';
export const NARRATOR = 'narrator';
/** How near (scene pixels) the kitten has to come for a "near" event, unless the event says. */
export const NEAR_R = 120;

/** A new flow: only the start box. */
export function newFlow() {
  return { id: 'start', type: 'start', next: null };
}

/** Does the flow end the level itself (it has a "done" box)? */
export function hasDone(node) {
  if (!node) return false;
  if (node.type === 'done') return true;
  if (node.type === 'wait') return node.branches.some((b) => hasDone(b.next));
  if (node.type === 'if') return hasDone(node.yes) || hasDone(node.no);
  return hasDone(node.next);
}

/** How long a line stays up, in seconds: long enough to read it. */
export function sayTime(text) {
  return Math.max(2.2, Math.min(8, 1.2 + String(text || '').length * 0.06));
}

/**
 * Runs a flow. `facts` gives the level's state for conditions: stars(), bonuses(), bonusTotal, won(id), kitten() (the one moved).
 * Feed it events with handle(), time with tick(); take what it wants done from `out` (and empty it).
 */
export function createRunner(root, facts) {
  const out = [];
  const waits = [];                     // the waits passed on the way down: the nearest is where an ended branch returns
  let waiting = null;
  let waited = 0;                       // seconds in the current wait (for time events)
  let pause = 0;                        // a line being read before the flow goes on
  let after = null;                     // where to go when the pause ends
  let misses = 0;
  let over = false;
  const held = [];                      // events that came while a line was being read: handled when it ends
  let tasksAt = null;                   // the "tasks" box the flow stopped at, until the tasks are done

  function test(c) {
    if (!c) return false;
    if (c.kind === 'misses') return misses >= (c.n ?? 1);
    if (c.kind === 'stars') return facts.stars() >= (c.n ?? 1);
    if (c.kind === 'bonuses') return facts.bonuses() >= (c.n ?? 1);
    if (c.kind === 'goal') return facts.won(c.id);
    if (c.kind === 'kitten') return facts.kitten?.() === c.id;
    return false;
  }

  function go(node) {
    let n = node;
    for (let guard = 0; guard < 500; guard++) {
      if (over) return;
      if (!n) {
        // a branch ended: back to the nearest wait above, or the flow is over
        waiting = waits[waits.length - 1] || null;
        waited = 0;
        return;
      }
      switch (n.type) {
        case 'start':
          n = n.next;
          break;
        case 'act':
          out.push({ type: 'act', who: n.who || NARRATOR, state: n.state || SAY, args: n.args || {} });
          if (n.wait && (n.state || SAY) === SAY) {
            pause = sayTime(n.args?.text);
            after = n.next;
            waiting = null;
            return;
          }
          n = n.next;
          break;
        case 'show':
          out.push({ type: 'show', target: n.target, visible: n.visible !== false });
          n = n.next;
          break;
        case 'if':
          n = test(n.cond) ? n.yes : n.no;
          break;
        case 'wait':
          if (waits[waits.length - 1] !== n) waits.push(n);
          waiting = n;
          waited = 0;
          return;
        case 'tasks':
          out.push({ type: 'tasks' });
          tasksAt = n;
          waiting = null;
          return;
        case 'done':
        case 'fail':
          out.push({ type: n.type });
          over = true;
          waiting = null;
          return;
        default:
          n = n.next;
      }
    }
  }

  function matches(e, ev) {
    if (!e) return false;
    if (e.kitten && ev.who && e.kitten !== ev.who) return false;   // only this kitten's
    if (e.kind === 'goal') return ev.type === 'goal' && (!e.id || e.id === ev.id);
    if (e.kind === 'miss') return ev.type === 'miss';
    if (e.kind === 'break') return ev.type === 'break' && (!e.id || e.id === ev.id) && (!e.item || e.item === ev.item);
    if (e.kind === 'touch') return ev.type === 'touch' && (!e.id || e.id === ev.id) && (!e.item || e.item === ev.item);
    if (e.kind === 'near') return ev.type === 'near' && e.id === ev.id && (e.r ?? NEAR_R) === ev.r;
    if (e.kind === 'bonus') return ev.type === 'bonus';
    if (e.kind === 'bonuses') return ev.type === 'bonus' && facts.bonusTotal > 0 && facts.bonuses() >= facts.bonusTotal;
    return false;
  }

  function take(ev) {
    if (over || !waiting) return;
    const b = waiting.branches.find((x) => matches(x.event, ev));
    if (b) go(b.next);
  }
  /** After a line: the events that came meanwhile, in order, until the next line starts. */
  function takeHeld() {
    while (held.length && pause <= 0) take(/** @type {any} */ (held.shift()));
  }

  return {
    out,
    get waiting() { return waiting; },
    get over() { return over; },
    start() { go(root); },
    /** An event of the level: { type: 'goal' | 'miss' | 'break' | 'bonus' | 'near' | 'tasksDone', id, item (what broke: its library item), r (near: the zone), who (the kitten) }. */
    handle(ev) {
      if (ev.type === 'tasksDone') { const n = tasksAt; tasksAt = null; if (n) go(n.next); return; }
      if (ev.type === 'miss') misses++;
      if (pause > 0) { held.push(ev); return; }
      take(ev);
    },
    tick(dt) {
      if (over) return;
      if (pause > 0) {
        pause -= dt;
        if (pause <= 0) { pause = 0; go(after); takeHeld(); }
        return;
      }
      if (!waiting) return;
      waited += dt;
      const b = waiting.branches.find((x) => x.event?.kind === 'time' && waited >= (x.event.seconds ?? 3));
      if (b) go(b.next);
    },
  };
}
