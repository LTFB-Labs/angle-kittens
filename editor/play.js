// The physics world for a scene, and the kitten that plays in it. No drawing here: editor.js draws.
// Units: the scene is in pixels; the physics works in metres, PPM pixels to the metre.

import { convexPieces, selfIntersects } from './shapes.js';

export const PPM = 60;
const KITTEN_R = 28;                    // the kitten's body radius in scene pixels at size 1

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const rad = (deg) => (deg * Math.PI) / 180;

/** Pieces are cut once per outline and remembered. */
const pieceCache = new Map();
export function piecesOf(item) {
  const key = JSON.stringify(item.outline);
  if (!pieceCache.has(key)) pieceCache.set(key, convexPieces(item.outline || []));
  return pieceCache.get(key);
}

/**
 * The points of a solid (a ground line or a closed shape) as the physics and the drawing use them:
 * with `smooth` the drawn points are only guides and a curve goes through them.
 */
export function solidPoints(solid) {
  const pts = solid.points || [];
  if (!solid.smooth || pts.length < 3) return pts;
  const closed = solid.kind === 'shape';
  const n = pts.length;
  const at = (i) => (closed ? pts[(i + n) % n] : pts[clamp(i, 0, n - 1)]);
  const out = [];
  const spans = closed ? n : n - 1;
  for (let i = 0; i < spans; i++) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    const steps = Math.max(2, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 10));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  if (!closed) out.push(pts[n - 1]);
  return out;
}

/** Points with no two closer than `min` pixels (the physics rejects edges that are too short). */
function spaced(pts, min, closed) {
  const out = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) >= min) out.push(p);
  }
  if (closed && out.length > 2) {
    const a = out[0];
    const b = out[out.length - 1];
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < min) out.pop();
  }
  return out;
}

/**
 * How a placed thing stands: what its item says, 'static' (does not move, like furniture), 'dynamic' (falls and is pushed)
 * or 'hang' (held at the item's nail point, swings when pushed, falls when knocked off); "pinned here" makes it static.
 */
export function holdOf(placed, item) {
  if (placed.pinned) return 'static';
  return item?.body === 'dynamic' || item?.body === 'hang' ? item.body : 'static';
}
/** How long a hanging thing swings after a push: `swing` 0 (stops at once) to 10 (swings on and on), 5 when not set. */
export const SWING = 5;
function swingDamping(swing = SWING) {
  return 12 * (0.1 / 12) ** (swing / 10);   // 0 → 12, 5 → 1.1, 10 → 0.1
}
/** Where a hanging thing is held when no point was chosen: the middle of its top (picture pixels). */
export function nailOf(item) {
  return [Math.round(item.w / 2), Math.round(item.h * 0.1)];
}

/** How a placed item maps its picture's pixels to the scene: scale k and mirror. */
export function itemScale(item, placed) {
  const k = (item.size / item.w) * (placed.scale || 1);
  return { kx: placed.flip ? -k : k, ky: k };
}

/**
 * Builds the physics for a scene. With `kitten: false` only the things are simulated
 * (the editor uses that to let placed things fall and settle).
 */
export function buildWorld(pl, scene, library, { kitten = true, breaking = kitten } = {}) {
  const m = (x, y) => ({ x: x / PPM, y: y / PPM });
  const world = new pl.World({ gravity: { x: 0, y: scene.gravity ?? 14 } });
  const items = new Map(library.items.map((it) => [it.id, it]));
  const bodies = [];                    // { body, placed, item, nail }: nail is the joint a hanging thing is held by
  let wall = null;                      // what the nails are in

  // the edges of the screen, each one if the scene asks for it
  const edges = scene.edges || {};
  const edge = (x, y, hw, hh) => {
    const b = world.createBody({ position: m(x, y) });
    b.createFixture(new pl.Box(hw / PPM, hh / PPM), { friction: 0.8 });
    b.setUserData({ kind: 'wall' });
  };
  if (edges.left) edge(-40, scene.h / 2 - 1000, 40, scene.h / 2 + 1000);
  if (edges.right) edge(scene.w + 40, scene.h / 2 - 1000, 40, scene.h / 2 + 1000);
  if (edges.bottom) edge(scene.w / 2, scene.h + 40, scene.w / 2 + 200, 40);
  if (edges.top) edge(scene.w / 2, -40, scene.w / 2 + 200, 40);

  // the solids drawn over the background: ground lines and closed shapes, invisible in the game
  for (const s of scene.solids || []) {
    const closed = s.kind === 'shape';
    const pts = spaced(solidPoints(s), 1.5, closed);
    if (pts.length < 2 || (closed && pts.length < 3)) continue;
    const body = world.createBody({ position: { x: 0, y: 0 } });
    const opt = { friction: s.friction ?? 0.8, restitution: s.bounce ?? 0 };
    const v = pts.map(([x, y]) => ({ x: x / PPM, y: y / PPM }));
    if (!closed) {
      body.createFixture(new pl.Chain(v, false), opt);
    } else if (selfIntersects(pts)) {
      body.createFixture(new pl.Chain(v, true), opt);
    } else {
      for (const piece of convexPieces(pts)) body.createFixture(new pl.Polygon(piece.map(([x, y]) => ({ x: x / PPM, y: y / PPM }))), opt);
    }
    body.setUserData({ kind: 'solid', id: s.id, target: s.target ? 'touch' : null, name: s.name || (closed ? 'форма' : 'земя'), passBelow: !closed && s.passBelow !== false });
  }
  for (const placed of scene.placed) {
    const item = items.get(placed.item);
    if (!item) continue;
    // a decoration (interaction off, like a clock on the wall): drawn where it is placed, but it has no shape,
    // so the kitten and the other things pass it by, and it does not fall
    if (placed.interactive === false) {
      const body = world.createBody({ position: m(placed.x, placed.y), angle: rad(placed.angle || 0) });
      body.setUserData({ kind: 'decor', id: placed.id, name: item.name });
      bodies.push({ body, placed, item });
      continue;
    }
    // a bonus hangs where it is placed and the kitten passes through it, taking it
    const bonus = !!placed.bonus;
    const how = holdOf(placed, item);
    // hanging (a picture, a clock): it moves like a thing that falls, held at one point until a hard hit knocks it off
    const hang = !bonus && how === 'hang' ? item.nail || nailOf(item) : null;
    const dynamic = !bonus && how !== 'static';
    const def = { position: m(placed.x, placed.y), angle: rad(placed.angle || 0) };
    const body = dynamic ? world.createDynamicBody({ ...def, angularDamping: hang ? swingDamping(item.swing) : 0.4 }) : world.createBody(def);
    const { kx, ky } = itemScale(item, placed);
    let made = 0;
    for (const piece of piecesOf(item)) {
      const pts = piece.map(([x, y]) => ({ x: ((x - item.w / 2) * kx) / PPM, y: ((y - item.h / 2) * ky) / PPM }));
      if (polyArea(pts) * PPM * PPM < 2) continue;
      body.createFixture(new pl.Polygon(pts), { density: item.density ?? 1, friction: item.friction ?? 0.6, restitution: item.bounce ?? 0.1, isSensor: bonus });
      made++;
    }
    if (!made) body.createFixture(new pl.Box((item.w * Math.abs(kx)) / 2 / PPM, (item.h * ky) / 2 / PPM), { density: item.density ?? 1, friction: item.friction ?? 0.6, isSensor: bonus });
    const breakable = dynamic && !!item.breakable;
    body.setUserData(bonus
      ? { kind: 'bonus', id: placed.id, name: item.name }
      : { kind: 'thing', id: placed.id, target: targetKind(placed.target), name: item.name, breakable, strength: item.strength ?? 6, kittenBreaks: item.kittenBreaks !== false, passBelow: !!item.passBelow });
    let nail = null;
    if (hang) {
      // the nail: the point of the picture (its pixels) where it is held, in the scene
      const lx = (hang[0] - item.w / 2) * kx;
      const ly = (hang[1] - item.h / 2) * ky;
      const a = rad(placed.angle || 0);
      const at = m(placed.x + lx * Math.cos(a) - ly * Math.sin(a), placed.y + lx * Math.sin(a) + ly * Math.cos(a));
      nail = world.createJoint(new pl.RevoluteJoint({}, wall ||= world.createBody(), body, at));
    }
    bodies.push({ body, placed, item, nail });
  }
  const cat = kitten ? createKitten(pl, world, scene) : null;
  const bonuses = scene.placed.filter((p) => p.bonus && items.has(p.item)).length;
  const sim = { world, bodies, kitten: cat, shards: [], stars: starsOf(scene), bonuses, update: (/** @type {number} */ dt) => {} };
  const steps = [];
  if (breaking) steps.push(addBreaking(pl, sim, scene));
  if (breaking) steps.push(addNails(sim, scene));
  if (cat) steps.push(addBonuses(sim));
  sim.update = (dt) => { for (const step of steps) step(dt); };
  return sim;
}

// ---------------------------------------------------------------- breaking
export const SHARD_LIFE = 2.6;                 // seconds a shard stays before it is gone
export const SHARD_FADE = 0.8;          // the last seconds it fades out
const KITTEN_BIT = 0x0002;              // shards do not hit the kitten
const FALL_STUN = 3;                    // metres (180 px, a third of the screen): landing this far below the flight's highest point stuns the kitten

/**
 * A breakable thing breaks when one hit changes its speed by more than its strength (metres a second):
 * a glass (about 4) breaks when it falls off a table, a crate (about 12) only under a heavy landing.
 * It is replaced by shards cut from its own picture; they fly apart, lie a moment and fade.
 */
function addBreaking(pl, sim, scene) {
  const { world, bodies, shards } = sim;
  // "break only in order": a break goal whose turn has not come does not break at all
  const notYet = (ud) => scene.breakInOrder && sim.kitten?.inOrder && ud.target === 'break' && !sim.kitten.isCurrent(ud.id);
  const hit = new Set();
  // a thing with "breaks from the kitten's hit" off does not break while the kitten touches it,
  // not even pressed against the table under it: it breaks only when pushed off, falling on something
  const kittenBody = sim.kitten?.body;
  const nearKitten = new Set();
  let age = 0;
  world.on('post-solve', (contact, impulse) => {
    if (age < 0.3) return;              // the first moment: things find their place without breaking
    const a = contact.getFixtureA().getBody();
    const c = contact.getFixtureB().getBody();
    if (kittenBody && (a === kittenBody || c === kittenBody)) {
      const other = a === kittenBody ? c : a;
      if (other.getUserData()?.kittenBreaks === false) { nearKitten.add(other); return; }
    }
    let push = 0;
    for (const v of impulse.normalImpulses) push = Math.max(push, v);
    for (const b of [a, c]) {
      const ud = b.getUserData();
      if (ud?.breakable && push / b.getMass() > ud.strength && !notYet(ud)) hit.add(b);
    }
  });
  return (dt) => {
    age += dt;
    for (const b of hit) if (!nearKitten.has(b)) shatter(b);
    hit.clear();
    nearKitten.clear();
    for (let i = shards.length - 1; i >= 0; i--) {
      const s = shards[i];
      s.age += dt;
      if (s.age > SHARD_LIFE) { world.destroyBody(s.body); shards.splice(i, 1); }
    }
  };

  function shatter(b) {
    const i = bodies.findIndex((e) => e.body === b);
    if (i < 0) return;
    const { item, placed } = bodies[i];
    const goal = b.getUserData()?.target === 'break';
    bodies.splice(i, 1);
    const { kx, ky } = itemScale(item, placed);
    const pos = b.getPosition();
    const ang = b.getAngle();
    const vel = b.getLinearVelocity();
    const spin = b.getAngularVelocity();
    const cos = Math.cos(ang);
    const sin = Math.sin(ang);
    world.destroyBody(b);
    for (const poly of shardsOf(item)) {
      const c = centroid(poly);
      const ox = ((c[0] - item.w / 2) * kx) / PPM;
      const oy = ((c[1] - item.h / 2) * ky) / PPM;
      const rx = ox * cos - oy * sin;
      const ry = ox * sin + oy * cos;
      const pts = poly.map(([x, y]) => ({ x: ((x - c[0]) * kx) / PPM, y: ((y - c[1]) * ky) / PPM }));
      if (polyArea(pts) * PPM * PPM < 3) continue;
      const sb = world.createDynamicBody({ position: { x: pos.x + rx, y: pos.y + ry }, angle: ang, angularDamping: 0.3 });
      try {
        sb.createFixture(new pl.Polygon(pts), { density: item.density ?? 1, friction: 0.6, restitution: 0.15, filterMaskBits: 0xffff & ~KITTEN_BIT });
      } catch { world.destroyBody(sb); continue; }
      const len = Math.hypot(rx, ry) || 1;
      const kick = 0.8 + Math.random() * 1.6;
      sb.setLinearVelocity({ x: vel.x - spin * ry + (rx / len) * kick, y: vel.y + spin * rx + (ry / len) * kick - 0.6 });
      sb.setAngularVelocity(spin + (Math.random() - 0.5) * 8);
      sb.setUserData({ kind: 'shard' });
      shards.push({ body: sb, item, poly, c, kx, ky, age: 0 });
    }
    sim.kitten?.events.push({ type: 'break', x: pos.x * PPM, y: pos.y * PPM, id: placed.id });
    if (goal) sim.kitten?.win(pos.x * PPM, pos.y * PPM, placed.id);
  }
}

/**
 * A hanging thing comes off its nail when its pull on the nail is more than `grip` times its weight (NAIL_GRIP when not set;
 * 0: it never comes off): hanging still it pulls with its weight; the kitten jumping into its side pulls about 10–25 times that
 * (it swings), the kitten landing on top of it 30–70 times (it falls).
 */
export const NAIL_GRIP = 30;
function addNails(sim, scene) {
  const g = scene.gravity ?? 14;
  let age = 0;
  return (dt) => {
    age += dt;
    if (age < 0.3 || !dt) return;       // the first moment: things find their place
    for (const e of sim.bodies) {
      if (!e.nail) continue;
      const pull = e.nail.getReactionForce(1 / dt).length();
      const grip = e.item.grip ?? NAIL_GRIP;
      if (!grip || pull <= grip * e.body.getMass() * g) continue;
      sim.world.destroyJoint(e.nail);
      e.nail = null;
      const p = e.body.getPosition();
      sim.kitten?.events.push({ type: 'fall', x: p.x * PPM, y: p.y * PPM, id: e.placed.id });
    }
  };
}

/** Bonuses: when the kitten touches one, it is taken (gone from the world) and counted in `kitten.bonus`. */
function addBonuses(sim) {
  const { world, bodies, kitten } = sim;
  const touched = new Set();
  world.on('begin-contact', (c) => {
    const a = c.getFixtureA().getBody();
    const b = c.getFixtureB().getBody();
    const other = a === kitten.body ? b : b === kitten.body ? a : null;
    if (other?.getUserData()?.kind === 'bonus') touched.add(other);
  });
  return () => {
    for (const b of touched) {
      const i = bodies.findIndex((e) => e.body === b);
      if (i < 0) continue;
      const { placed } = bodies[i];
      bodies.splice(i, 1);
      const p = b.getPosition();
      world.destroyBody(b);
      kitten.bonus.add(placed.id);
      kitten.events.push({ type: 'bonus', x: p.x * PPM, y: p.y * PPM, id: placed.id });
    }
    touched.clear();
  };
}

/** The item's outline cut into about `n` convex shards, in the picture's pixels. */
export function shardsOf(item, n = 7) {
  let parts = piecesOf(item).filter((p) => p.length >= 3).map((p) => p.slice());
  if (!parts.length) parts = [[[0, 0], [item.w, 0], [item.w, item.h], [0, item.h]]];
  const size = (p) => Math.abs(areaPx(p));
  for (let tries = 0; parts.length < n && tries < 40; tries++) {
    parts.sort((a, b) => size(b) - size(a));
    const big = parts.shift();
    const c = centroid(big);
    const a = Math.random() * Math.PI;
    const r = Math.sqrt(size(big)) * 0.15;
    const [A, B] = cutPoly(big, [c[0] + (Math.random() - 0.5) * r, c[1] + (Math.random() - 0.5) * r], [Math.cos(a), Math.sin(a)]);
    if (A.length < 3 || B.length < 3 || size(A) < 12 || size(B) < 12 || A.length > 12 || B.length > 12) { parts.push(big); continue; }
    parts.push(A, B);
  }
  return parts;
}
/** A convex polygon cut by the line through p along d: the two sides. */
function cutPoly(poly, p, d) {
  const side = ([x, y]) => (x - p[0]) * d[1] - (y - p[1]) * d[0];
  const A = [];
  const B = [];
  for (let i = 0; i < poly.length; i++) {
    const u = poly[i];
    const v = poly[(i + 1) % poly.length];
    const su = side(u);
    const sv = side(v);
    (su >= 0 ? A : B).push(u);
    if ((su >= 0) !== (sv >= 0)) {
      const t = su / (su - sv);
      const q = [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t];
      A.push(q);
      B.push(q);
    }
  }
  return [A, B];
}
function areaPx(p) {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}
function centroid(p) {
  let x = 0;
  let y = 0;
  for (const q of p) { x += q[0]; y += q[1]; }
  return [x / p.length, y / p.length];
}

/** The stars of a scene: one for each target; `need` of them finish it (all, unless the scene says fewer). */
export function starsOf(scene) {
  const total = goalsOf(scene).length;
  const need = total ? clamp(Math.round(scene.starsToWin ?? total), 1, total) : 0;
  return { total, need };
}

/**
 * The kitten's goals in order: every target (a placed thing that is not a bonus, or a solid), in the order of
 * `scene.goals` (ids); targets not in that list come after, in the order they were made.
 * `scene.goalsInOrder` (on unless false): only the current goal (the first not yet won or lost) gives its star.
 */
export function goalsOf(scene) {
  const all = [
    ...scene.placed.filter((p) => !p.bonus && targetKind(p.target)).map((p) => ({ id: p.id, kind: targetKind(p.target), placed: p })),
    ...(scene.solids || []).filter((s) => s.target).map((s) => ({ id: s.id, kind: 'touch', solid: s })),
  ];
  const order = scene.goals || [];
  const rank = (g) => { const i = order.indexOf(g.id); return i < 0 ? order.length + all.indexOf(g) : i; };
  return all.sort((a, b) => rank(a) - rank(b));
}

/** What a target asks of the kitten: 'touch' (land on it), 'break' (break it), or null. Old scenes saved `true` for touch. */
export function targetKind(t) {
  return t === true || t === 'touch' ? 'touch' : t === 'break' ? 'break' : null;
}

function polyArea(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    s += a.x * b.y - b.x * a.y;
  }
  return Math.abs(s / 2);
}

/** Are all the moving things at rest? */
export function settled(bodies) {
  return bodies.every(({ body }) => !body.isDynamic() || !body.isAwake() || (body.getLinearVelocity().lengthSquared() < 1e-4 && Math.abs(body.getAngularVelocity()) < 1e-2));
}

// ---------------------------------------------------------------- the kitten

/**
 * The kitten: a round body that jumps at an angle, plus what it is doing (its mood) and which drawing fits.
 * Mostly the same as in looks/kitten-physics, but it works in any scene.
 */
export function createKitten(pl, world, scene) {
  const size = scene.kitten?.size || 1;
  const R = KITTEN_R * size;
  const start = { x: scene.kitten?.x ?? 120, y: scene.kitten?.y ?? scene.h - 80 };
  const m = (x, y) => ({ x: x / PPM, y: y / PPM });
  const body = world.createDynamicBody({ position: m(start.x, start.y), fixedRotation: true, bullet: true });
  // weight scales how hard the kitten pushes things it lands on; the jump itself sets the speed
  const weight = scene.kitten?.weight ?? 1;
  const bounce = scene.kitten?.bounce ?? 0.02;
  body.createFixture(new pl.Circle(R / PPM), { density: 1.2 * weight, friction: 0.9, restitution: bounce, filterCategoryBits: KITTEN_BIT });
  body.setUserData({ kind: 'kitten' });

  const NEXT = { crash: ['dizzy', 1.6], dizzy: ['sad', 2.2] };
  const k = {
    R, size, start, body, events: [],
    face: 1, grounded: false, support: null, held: null, stillT: 0, airT: 0, running: false, runDist: 0, idleT: 0,
    emote: null, emoteT: 0, emoteAge: 0, jump: null, settle: 0, bounced: false,
    squash: 0, squashV: 0, score: 0,
    top: start.y / PPM,                 // the highest point since the kitten left the ground (metres, smaller is higher)
  };

  // "jump through from below": a ground line (on by default) or a thing that asks for it lets the kitten through
  // when it comes from underneath, so it can jump up onto it; while they overlap the contact stays off, and once
  // the kitten is above, it stands on it like on any ground
  const passing = new Set();
  world.on('begin-contact', (c) => {
    const a = c.getFixtureA().getBody();
    const b = c.getFixtureB().getBody();
    if (a !== body && b !== body) return;
    if (!(a === body ? b : a).getUserData()?.passBelow) return;
    const wm = c.getWorldManifold(null);
    const ny = a === body ? wm?.normal.y : -wm?.normal.y;   // from the kitten towards the other: up (< 0) is from below
    if (ny < -0.3) passing.add(c);
  });
  world.on('pre-solve', (c) => { if (passing.has(c)) c.setEnabled(false); });
  world.on('end-contact', (c) => { passing.delete(c); });

  const setEmote = (name, seconds) => { k.emote = name; k.emoteT = seconds; k.emoteAge = 0; k.idleT = 0; };
  k.setEmote = setEmote;

  function readSupport() {
    k.support = null;
    k.held = null;                      // something it touches
    // wedged in a V between two things (fallen boxes), no one surface is under the kitten, but together they hold it up
    let lift = 0;
    let best = null;
    let bestY = 0;
    for (let edge = body.getContactList(); edge; edge = edge.next) {
      const c = edge.contact;
      if (!c.isTouching() || passing.has(c)) continue;   // going through from below is not standing on it
      const wm = c.getWorldManifold(null);
      if (!wm) continue;
      const other = edge.other.getUserData() || {};
      if (k.jump && other.kind === 'thing' && !(other.target && k.isCurrent(other.id))) k.jump.hitThing = true;
      const ny = c.getFixtureA().getBody() === body ? wm.normal.y : -wm.normal.y;
      if (ny > 0.5 && !k.support) k.support = other;
      if (ny > 0) lift += ny;
      if (ny > bestY) { bestY = ny; best = other; }
      k.held = other;
    }
    if (!k.support && lift > 0.5) k.support = best;
    k.grounded = !!k.support;
  }

  function finishJump() {
    const p = body.getPosition();
    const j = k.jump;
    const s = k.support;
    k.jump = null;
    const rise = j.y0 - j.apex;
    const far = Math.abs(p.x - j.x0);
    if (s && s.target === 'touch' && k.isCurrent(s.id)) {
      k.win(p.x * PPM, p.y * PPM, s.id);
    } else if (j.won) {
      setEmote('happy', 2.6);
    } else if (!j.hitThing && (rise > 0.6 || far > 1.2) && hasTarget) {
      k.events.push({ type: 'miss', x: p.x * PPM, y: p.y * PPM });   // a miss counts for the events, but only a high fall stuns
    } else if (k.emote !== 'crash' && k.emote !== 'dizzy') {
      setEmote('proud', 1.3);
    }
  }
  /** A target reached: landed on a touch target, or a break target broke. Each target gives its star once. */
  k.won = new Map();                    // target id -> where its star was won
  k.lost = new Map();                   // break goals that broke before their turn (id -> where): their star is gone
  k.bonus = new Set();                  // the bonuses taken
  k.goals = goalsOf(scene).map((g) => g.id);
  k.inOrder = scene.goalsInOrder !== false;
  /** The goal whose turn it is (in order), or null when all are done. */
  k.current = () => k.goals.find((id) => !k.won.has(id) && !k.lost.has(id)) ?? null;
  k.isCurrent = (id) => !k.won.has(id) && !k.lost.has(id) && (!k.inOrder || k.current() === id);
  k.win = (x, y, id) => {
    if (!k.won.has(id) && !k.isCurrent(id)) {
      // a goal broken before its turn: its star is lost
      k.lost.set(id, { x, y });
      k.events.push({ type: 'lost', x, y, id });
      return;
    }
    setEmote('happy', 2.6);
    if (k.jump) k.jump.won = true;
    if (k.won.has(id)) return;
    k.won.set(id, { x, y });
    k.score = k.won.size;
    k.events.push({ type: 'success', x, y, id });
  };
  // without a target in the scene there is nothing to miss: every landing is fine
  const hasTarget = scene.placed.some((p) => p.target) || (scene.solids || []).some((s) => s.target);

  k.step = function step(dt, input = {}) {
    const run = input.run || 0;
    const stunned = k.emote === 'crash' || k.emote === 'dizzy';
    const before = body.getLinearVelocity();
    const vyBefore = before.y;
    k.running = false;
    if (run && k.grounded && !stunned) {
      body.setAwake(true);
      body.setLinearVelocity({ x: run * 3.2 * Math.sqrt(size), y: before.y });
      k.face = run;
      k.running = true;
      k.idleT = 0;
      if (k.emote && k.emote !== 'happy') k.emote = null;
    }
    world.step(dt, 8, 3);
    const was = k.grounded;
    readSupport();
    const p = body.getPosition();
    const v = body.getLinearVelocity();
    // squeezed in a narrow gap, it can hang still between two sides: resting there, it stands, so it can jump out
    k.stillT = !k.grounded && k.held && Math.hypot(v.x, v.y) < 0.15 ? k.stillT + dt : 0;
    if (k.stillT > 0.1) { k.support = k.held; k.grounded = true; }
    if (k.grounded) k.airT = 0; else k.airT += dt;
    if (k.jump) {
      k.jump.age += dt;
      if (!k.grounded) k.jump.left = true;
      if (p.y < k.jump.apex) k.jump.apex = p.y;
    }
    if (k.running) k.runDist += Math.abs(v.x) * dt * PPM;
    if (!k.grounded) k.top = Math.min(k.top, p.y);
    if (!was && k.grounded) {
      const impact = Math.max(0, vyBefore);
      k.squashV += Math.min(impact, 12) * 1.1;
      k.settle = 0;
      if (k.jump && k.jump.left) k.jump.landed = true;
      if (impact > 1.5) k.events.push({ type: 'land', impact, x: p.x * PPM, y: p.y * PPM + R });
      if (p.y - k.top > FALL_STUN) setEmote('crash', 0.45);
    }
    if (k.grounded) k.top = p.y;
    if (was && !k.grounded) k.bounced = (!k.jump || k.jump.landed) && v.y < -2;
    if (k.grounded && k.jump) {
      if (k.jump.left) {
        k.settle += dt;
        if (k.settle > 0.18 && Math.hypot(v.x, v.y) < 0.6) finishJump();
      } else if (k.jump.age > 0.3) {
        k.jump = null;
      }
    }
    if (k.emote) {
      k.emoteT -= dt;
      k.emoteAge += dt;
      if (k.emoteT <= 0) {
        const next = NEXT[k.emote];
        if (next) setEmote(next[0], next[1]); else k.emote = null;
      }
    } else if (k.grounded && !k.running && Math.hypot(v.x, v.y) < 0.3) {
      k.idleT += dt;
    } else {
      k.idleT = 0;
    }
    k.squashV += (-230 * k.squash - 17 * k.squashV) * dt;
    k.squash = clamp(k.squash + k.squashV * dt, -0.5, 0.7);
    // fell out of the scene: back to the start
    if (p.y * PPM > scene.h + 400) k.reset();
  };

  /** Jump at `angle` degrees from the floor (0 = right, 90 = up, 180 = left) with `speed` metres a second. */
  k.jumpAt = function jumpAt(angle, speed) {
    if (!k.grounded || k.emote === 'crash' || k.emote === 'dizzy') return false;
    const a = rad(clamp(angle, 5, 175));
    const p = body.getPosition();
    body.setAwake(true);
    body.setLinearVelocity({ x: Math.cos(a) * speed, y: -Math.sin(a) * speed });
    if (Math.abs(Math.cos(a)) > 0.08) k.face = Math.cos(a) > 0 ? 1 : -1;
    k.jump = { x0: p.x, y0: p.y, apex: p.y, age: 0, left: false, landed: false, hitThing: false };
    k.settle = 0;
    k.bounced = false;
    k.emote = null;
    k.idleT = 0;
    k.squash = -0.3;
    k.squashV = 0;
    k.events.push({ type: 'jump', x: p.x * PPM, y: p.y * PPM + R });
    return true;
  };

  k.pet = function pet() {
    const p = body.getPosition();
    setEmote('happy', 1.8);
    k.events.push({ type: 'pet', x: p.x * PPM, y: p.y * PPM });
  };

  k.reset = function reset() {
    body.setTransform(m(start.x, start.y), 0);
    body.setLinearVelocity({ x: 0, y: 0 });
    body.setAwake(true);
    Object.assign(k, { emote: null, jump: null, idleT: 0, squash: 0, squashV: 0, bounced: false, top: start.y / PPM });
  };

  k.pos = () => { const p = body.getPosition(); return { x: p.x * PPM, y: p.y * PPM }; };
  k.vel = () => body.getLinearVelocity();

  /** Which drawing fits what the body is doing now. */
  k.frame = function frame() {
    const v = body.getLinearVelocity();
    if (!k.grounded && k.airT > 0.05) {
      if (k.bounced && v.y < 0.5) return 'big_surprised';
      if (v.y < -1.6) return k.airT < 0.16 ? 'jump0' : 'jump1';
      if (v.y < 1.8) return 'jump2';
      return 'fall';
    }
    if (k.emote === 'crash') return 'crash';
    if (k.emote === 'dizzy') return 'dizzy';
    if (k.emote === 'sad') return 'sad';
    if (k.emote === 'happy') return ['happy0', 'happy1', 'happy2', 'happy1'][Math.floor(k.emoteAge * 3.2) % 4];
    if (k.emote === 'proud') return 'big_happy';
    if (k.emote === 'surprised') return 'big_surprised';
    if (k.running) return 'run' + (Math.floor(k.runDist / 13) % 4);
    if (k.idleT > 12) return 'big_sleep';
    if (k.idleT > 5 && k.idleT < 6.1) return 'big_wink';
    const c = k.idleT % 6;
    if (c < 2.6) return 'idle1';
    if (c < 2.85) return 'idle0';
    if (c < 4) return 'idle1';
    if (c < 4.9) return 'idle2';
    if (c < 5.75) return 'idle3';
    return 'idle0';
  };

  return k;
}
