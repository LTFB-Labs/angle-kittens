// The physics world for a scene, and the kitten that plays in it. No drawing here: editor.js draws.
// Units: the scene is in pixels; the physics works in metres, PPM pixels to the metre.

import { convexPieces, selfIntersects } from './shapes.js';

export const PPM = 60;
const KITTEN_R = 28;                    // the kitten's body radius in scene pixels at size 1

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const rad = (deg) => (deg * Math.PI) / 180;

export const SIDES = ['top', 'bottom', 'left', 'right'];
/** The sides of an item that stop the kitten (`item.stops`; all four when not set). Through the others it passes in front. */
export const stopsOf = (item) => item.stops || SIDES;
/** The side of a thing a surface normal (pointing out of it, y down) is on: landing on top counts first. */
const sideOf = (n) => (n.y < -0.5 ? 'top' : n.y > 0.3 ? 'bottom' : n.x < 0 ? 'left' : 'right');
/** Does this side of a body (its user data) stop the kitten? */
const stops = (ud, side) => !ud?.stops || ud.stops.includes(side);

/** An item's physics areas: the outline traced from the picture, then the areas added by hand (`item.areas`). */
export function areasOf(item) {
  return [item.outline || [], ...(item.areas || [])];
}

/** Pieces of all the areas, cut once per item shape and remembered. */
const pieceCache = new Map();
export function piecesOf(item) {
  const key = JSON.stringify(areasOf(item));
  if (!pieceCache.has(key)) pieceCache.set(key, areasOf(item).flatMap((a) => convexPieces(a)));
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
 * Only a picture for looks (a rug, a clock on the wall): no shape, so nothing touches it, it does not fall and is not a goal.
 * The item says it for all its copies ("just background"); a copy can say otherwise (interactive true or false).
 */
export function isDecor(placed, item) {
  return placed.interactive === false || (placed.interactive !== true && !!item?.decor);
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
/**
 * player: the playing character's { size (against the kitten's), weight, bounce }; without it the scene's kitten settings.
 * others: more kittens, each { x, y (its middle), size, weight, bounce, friction, npc }: they share the stars and the bonuses
 * (sim.kittens); until moved they stand like things (setPassive). An npc kitten (a character the player does not control)
 * has the same body but is never moved by the player: it wins no stars and takes no bonuses.
 */
export function buildWorld(pl, scene, library, { kitten = true, breaking = kitten, player = null, others = [] } = {}) {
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
    if (s.cloth && s.kind !== 'shape') continue;   // a cloth is built below: it moves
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
    body.setUserData({ kind: 'solid', id: s.id, target: s.target ? 'touch' : null, name: s.name || (closed ? 'shape' : 'ground'), stops: closed || s.passBelow === false ? SIDES : ['top', 'left', 'right'] });
  }
  for (const placed of scene.placed) {
    const item = items.get(placed.item);
    if (!item || isClothPicture(placed)) continue;   // a picture placed as a cloth is built below: it moves
    // a decoration (interaction off, like a clock on the wall): drawn where it is placed, but it has no shape,
    // so the kitten and the other things pass it by, and it does not fall
    if (isDecor(placed, item)) {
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
      : { kind: 'thing', id: placed.id, target: targetKind(placed.target), name: item.name, breakable, strength: item.strength ?? 6, kittenBreaks: !!item.kittenBreaks, stops: stopsOf(item) });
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
  addLifts(pl, world, scene, bodies);
  const cloths = (scene.solids || []).filter((s) => s.cloth && s.kind !== 'shape').map((s, i) => buildCloth(pl, world, s, i, spaced(solidPoints(s), 2, false)));
  for (const placed of scene.placed.filter((p) => isClothPicture(p) && items.has(p.item))) {
    cloths.push(clothOfPicture(pl, world, placed, items.get(placed.item), cloths.length));
  }
  const cat = kitten ? createKitten(pl, world, scene, player) : null;
  const kittens = cat ? [cat, ...others.map((o) => {
    const k = createKitten(pl, world, { ...scene, kitten: { x: o.x, y: o.y } }, o);
    if (o.npc) Object.assign(k, { npc: true, goals: [] });   // no stars of its own, and none taken from the player
    else Object.assign(k, { won: cat.won, lost: cat.lost, bonus: cat.bonus, goals: cat.goals });   // one set of stars for all
    k.setPassive(true, o.friction);
    return k;
  })] : [];
  const bonuses = scene.placed.filter((p) => p.bonus && items.has(p.item)).length;
  // kitten: the one being moved (the editor switches it); kittens: all of them
  const sim = { world, bodies, cloths, kitten: cat, kittens, shards: [], stars: starsOf(scene), bonuses, update: (/** @type {number} */ dt) => {} };
  const steps = [];
  if (breaking) steps.push(addBreaking(pl, sim, scene));
  if (breaking) steps.push(addNails(sim, scene));
  if (cat) steps.push(addBonuses(sim));
  if (cat) addTouches(sim);
  if (cat) steps.push(addKnocks(sim));
  if (cat && cloths.length) steps.push(addClothGrab(pl, sim));
  if (cloths.some((c) => c.drape)) steps.push(addDrapes(sim));
  sim.update = (dt) => { for (const step of steps) step(dt); };
  return sim;
}

// ---------------------------------------------------------------- lift (a pulley)
export const LIFT_MIN = 30;             // scene pixels: the shortest a lift's rope gets (a basket stops under its wheel)

/**
 * The lifts of a scene: two placed baskets with pulley: { with: the other basket's id, top: the wheels' height },
 * each naming the other (a copy of one basket names a basket that does not name it back, so it is no lift).
 */
export function liftPairs(placed) {
  const out = [];
  for (const a of placed) {
    const b = a.pulley && placed.find((p) => p.id === a.pulley.with);
    if (b && b.pulley?.with === a.id && a.id < b.id) out.push([a, b]);
  }
  return out;
}
/** Where a lift basket's rope is tied: the middle of its top edge, in scene pixels. */
export function liftHook(item, placed, x, y) {
  const { ky } = itemScale(item, placed);
  return { x, y: y - (item.h * ky) / 2 };
}
/**
 * A lift: one rope over two wheels, a basket at each end. What goes down on one side pulls the other side up
 * (the kitten landing in a basket lifts what is in the other). The baskets stay level and move gently, and neither
 * comes nearer its wheel than LIFT_MIN.
 */
function addLifts(pl, world, scene, bodies) {
  for (const [a, b] of liftPairs(scene.placed)) {
    const A = bodies.find((x) => x.placed === a);
    const B = bodies.find((x) => x.placed === b);
    if (!A?.body.isDynamic() || !B?.body.isDynamic()) continue;
    const top = a.pulley.top / PPM;
    const hook = (x) => { const p = x.body.getPosition(); const h = liftHook(x.item, x.placed, p.x * PPM, p.y * PPM); return { x: h.x / PPM, y: h.y / PPM }; };
    const ha = hook(A);
    const hb = hook(B);
    const ga = { x: ha.x, y: top };
    const gb = { x: hb.x, y: top };
    const total = ha.y - top + (hb.y - top);
    if (ha.y - top < LIFT_MIN / PPM || hb.y - top < LIFT_MIN / PPM) continue;   // a basket above its wheel: no lift
    for (const x of [A, B]) { x.body.setFixedRotation(true); x.body.setLinearDamping(1.5); }
    world.createJoint(new pl.PulleyJoint({ collideConnected: true }, A.body, B.body, ga, gb, ha, hb, 1));
    const ground = world.createBody();
    for (const [x, g] of [[A, ga], [B, gb]]) {
      const h = x === A ? ha : hb;
      world.createJoint(new pl.RopeJoint({ localAnchorA: g, localAnchorB: x.body.getLocalPoint(h), maxLength: total - LIFT_MIN / PPM, collideConnected: true }, ground, x.body));
      // on a rail: straight up and down under its wheel, not swinging out when the kitten lands
      world.createJoint(new pl.PrismaticJoint({ collideConnected: true }, ground, x.body, h, { x: 0, y: 1 }));
    }
  }
}

// ---------------------------------------------------------------- cloth
export const CLOTH_LINK = 14;           // scene pixels: the length of one piece of a cloth
export const CLOTH_THICK = 5;
const DRAPE_ROW = 12;                   // scene pixels between the rows of a cloth's hanging part
const DRAPE_MIN = 3 * CLOTH_THICK;      // a cloth picture taller than this has a hanging part

/** A thing placed as a cloth (a tablecloth picture): it takes part in the physics, as a cloth. */
export const isClothPicture = (placed) => !!placed.cloth && placed.interactive !== false;

/**
 * A picture placed as a cloth: a straight cloth as long as the picture is wide, along its top edge. The parts that stick
 * out over the table's edges hang down by themselves. Drawn as the picture bent along the cloth.
 */
function clothOfPicture(pl, world, placed, item, n) {
  const { kx, ky } = itemScale(item, placed);
  const w = item.w * Math.abs(kx);
  const thick = item.h * ky;
  const a = rad(placed.angle || 0);
  const dy = -thick / 2 + CLOTH_THICK / 2;          // the cloth's middle line, near the picture's top edge
  const cx = placed.x - dy * Math.sin(a);
  const cy = placed.y + dy * Math.cos(a);
  const ex = (Math.cos(a) * w) / 2;
  const ey = (Math.sin(a) * w) / 2;
  const cloth = buildCloth(pl, world, { id: placed.id, name: item.name, slide: placed.slide }, n, [[cx - ex, cy - ey], [cx + ex, cy + ey]]);
  return Object.assign(cloth, { placed, item, thick, drape: thick > DRAPE_MIN ? makeDrape(cloth, thick) : null });
}

/**
 * A cloth's hanging part (a picture taller than its line): a net of points under the line, a column under each end of
 * its pieces. The top row is the line; the rows under it fall freely and hang, like the cloth in front of a table. The net
 * does not stretch but folds as it likes; it stops on the ground lines and the screen's edges, and passes in front of
 * the things (the table it hangs over).
 */
function makeDrape(cloth, drop) {
  const top = clothPoints(cloth);
  const n = Math.max(2, Math.round(drop / DRAPE_ROW));
  const row = drop / n;
  const gaps = top.slice(1).map(([x, y], i) => Math.hypot(x - top[i][0], y - top[i][1]));
  const rows = Array.from({ length: n + 1 }, (_, r) => top.map(([x, y]) => ({ x, y: y + r * row, px: x, py: y + r * row })));
  return { rows, row, gaps };
}
/** Each tick: the top row follows the line, the others fall and are held by their neighbours, then stop on the ground. */
function addDrapes(sim) {
  const { world } = sim;
  const drapes = sim.cloths.filter((c) => c.drape);
  const DAMP = 0.985;
  // what the hanging part lands on: the ground lines and the screen's edges, not the things (it hangs in front of them)
  const isGround = (f) => {
    const ud = f.getBody().getUserData();
    return ud?.kind === 'wall' || (ud?.kind === 'solid' && f.getType() === 'chain');
  };
  const hold = (a, b, rest, aFixed) => {          // no longer than rest: a cloth folds, it does not push
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const d = Math.hypot(dx, dy);
    if (d <= rest || d < 1e-6) return;
    const k = (d - rest) / d;
    if (aFixed) { b.x -= dx * k; b.y -= dy * k; return; }
    a.x += dx * k * 0.5; a.y += dy * k * 0.5;
    b.x -= dx * k * 0.5; b.y -= dy * k * 0.5;
  };
  return (dt) => {
    const g = world.getGravity();
    const gx = g.x * PPM * dt * dt;
    const gy = g.y * PPM * dt * dt;
    for (const cl of drapes) {
      const { rows, row, gaps } = cl.drape;
      clothPoints(cl).forEach(([x, y], c) => { const p = rows[0][c]; if (p) { p.x = p.px = x; p.y = p.py = y; } });
      for (let r = 1; r < rows.length; r++) {
        for (const p of rows[r]) {
          const vx = (p.x - p.px) * DAMP;
          const vy = (p.y - p.py) * DAMP;
          p.px = p.x; p.py = p.y;
          p.x += vx + gx; p.y += vy + gy;
        }
      }
      for (let it = 0; it < 6; it++) {
        for (let r = 1; r < rows.length; r++) {
          const up = rows[r - 1];
          const here = rows[r];
          for (let c = 0; c < here.length; c++) {
            hold(up[c], here[c], row, r === 1);
            if (c) hold(here[c - 1], here[c], gaps[c - 1], false);
          }
        }
      }
      // the ground: a point that went through a ground line stops on it
      for (let r = 1; r < rows.length; r++) {
        for (const p of rows[r]) {
          if (Math.abs(p.x - p.px) + Math.abs(p.y - p.py) < 0.01) continue;
          let hit = null;
          world.rayCast({ x: p.px / PPM, y: p.py / PPM }, { x: p.x / PPM, y: p.y / PPM }, (f, point, normal, fraction) => {
            if (!isGround(f)) return -1;
            hit = { x: point.x * PPM + normal.x * 0.5, y: point.y * PPM + normal.y * 0.5 };
            return fraction;
          });
          if (hit) { p.x = p.px = hit.x; p.y = p.py = hit.y; }
        }
      }
    }
  };
}

/**
 * A cloth (a tablecloth): a ground line with "cloth" on, or a picture placed as a cloth, becomes a chain of short pieces
 * joined at their ends, laid along the line pts. What stands on it is carried by friction, so pulling the cloth drags
 * those things along, off the table.
 */
function buildCloth(pl, world, s, n, pts) {
  // the line cut into pieces of about CLOTH_LINK pixels
  const nodes = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1];
    const [bx, by] = pts[i];
    const len = Math.hypot(bx - ax, by - ay);
    const steps = Math.max(1, Math.round(len / CLOTH_LINK));
    for (let j = 1; j <= steps; j++) nodes.push([ax + ((bx - ax) * j) / steps, ay + ((by - ay) * j) / steps]);
  }
  // the cloth slides on the table and the floor (slide: 0 like ice, 1 not at all), but holds what stands on it
  const slide = s.slide ?? 0.1;
  world.on('pre-solve', (c) => {
    const A = c.getFixtureA().getBody();
    const B = c.getFixtureB().getBody();
    const mine = A.getUserData()?.id === s.id ? A : B.getUserData()?.id === s.id ? B : null;
    if (!mine) return;
    const other = mine === A ? B : A;
    if (other.isStatic()) c.setFriction(slide);   // the table, the floor, a ground line
  });
  const links = [];
  const group = -(n + 1);               // the pieces of one cloth do not hit each other (it folds through itself)
  for (let i = 1; i < nodes.length; i++) {
    const [ax, ay] = nodes[i - 1];
    const [bx, by] = nodes[i];
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 2) continue;
    const body = world.createDynamicBody({ position: { x: (ax + bx) / 2 / PPM, y: (ay + by) / 2 / PPM }, angle: Math.atan2(by - ay, bx - ax), linearDamping: 0.2, angularDamping: 0.6 });
    body.createFixture(new pl.Box(len / 2 / PPM, CLOTH_THICK / 2 / PPM), { density: s.density ?? 1.5, friction: s.friction ?? 0.9, restitution: 0, filterGroupIndex: group });
    body.setUserData({ kind: 'cloth', id: s.id, name: s.name || 'tablecloth', half: len / 2 });
    const prev = links[links.length - 1];
    if (prev) world.createJoint(new pl.RevoluteJoint({}, prev, body, { x: ax / PPM, y: ay / PPM }));
    links.push(body);
  }
  return { solid: s, links };
}
/** The cloth's middle line in scene pixels (for drawing): the ends of its pieces, in order. */
export function clothPoints(cloth) {
  const out = [];
  cloth.links.forEach((b, i) => {
    const p = b.getPosition();
    const a = b.getAngle();
    const h = b.getUserData().half / PPM;
    if (i === 0) out.push([(p.x - Math.cos(a) * h) * PPM, (p.y - Math.sin(a) * h) * PPM]);
    out.push([(p.x + Math.cos(a) * h) * PPM, (p.y + Math.sin(a) * h) * PPM]);
  });
  return out;
}
/**
 * The kitten jumping into a hanging cloth grabs it with its claws and hangs on; its weight pulls the cloth.
 * It lets go when it stands on something that is not the cloth, when it jumps again, or after a while.
 */
function addClothGrab(pl, sim) {
  const { world, kitten: k } = sim;
  let touch = null;                     // { link, at }: the cloth piece the kitten touched in the air
  let grip = null;                      // { joint, t }
  let rest = 0;                         // after letting go, a moment before it can grab again
  world.on('begin-contact', (c) => {
    const a = c.getFixtureA().getBody();
    const b = c.getFixtureB().getBody();
    const other = a === k.body ? b : b === k.body ? a : null;
    if (other?.getUserData()?.kind !== 'cloth') return;
    const wm = c.getWorldManifold(null);
    touch = { link: other, at: wm?.points?.[0] || other.getPosition() };
  });
  const letGo = () => { if (grip) { world.destroyJoint(grip.joint); grip = null; rest = 0.6; } };
  return (dt) => {
    if (grip) {
      grip.t += dt;
      const onGround = k.grounded && k.support?.kind !== 'cloth';
      if ((onGround && grip.t > 0.15) || grip.t > 3) letGo();
    } else if ((rest -= dt) <= 0 && touch && !k.grounded && k.jump) {
      const p = touch.link.getPosition();
      grip = { joint: world.createJoint(new pl.RevoluteJoint({}, k.body, touch.link, touch.at)), t: 0 };
      k.events.push({ type: 'grab', x: p.x * PPM, y: p.y * PPM });
    }
    touch = null;
  };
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
  const isKitten = (b) => sim.kittens.some((k) => k.body === b);
  const nearKitten = new Set();
  let age = 0;
  world.on('post-solve', (contact, impulse) => {
    if (age < 0.3) return;              // the first moment: things find their place without breaking
    const a = contact.getFixtureA().getBody();
    const c = contact.getFixtureB().getBody();
    if (isKitten(a) || isKitten(c)) {
      const other = isKitten(a) ? c : a;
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

/** "The kitten touches": a touch event each time the kitten comes into contact with a thing, a line, a shape or a
 * tablecloth (not again while it stays on it). */
function addTouches(sim) {
  const { world } = sim;
  world.on('begin-contact', (c) => {
    const a = c.getFixtureA().getBody();
    const b = c.getFixtureB().getBody();
    const kitten = sim.kittens.find((k) => k.body === a || k.body === b);
    if (!kitten) return;
    const other = a === kitten.body ? b : a;
    const d = other?.getUserData();
    if (!d?.id || (d.kind !== 'thing' && d.kind !== 'solid' && d.kind !== 'cloth')) return;
    const p = other.getPosition();
    kitten.events.push({ type: 'touch', x: p.x * PPM, y: p.y * PPM, id: d.id });
  });
}
/** A thing that can move is hit (by the kitten, the floor, another thing): a "knock" event with how hard (the
 * change of its speed, m/s), for the sound. Not more often than a few times a second for one thing. */
function addKnocks(sim) {
  const last = new Map();
  let age = 0;
  sim.world.on('post-solve', (contact, impulse) => {
    if (age < 0.3) return;              // the first moment: things find their place
    let push = 0;
    for (const v of impulse.normalImpulses) push = Math.max(push, v);
    for (const b of [contact.getFixtureA().getBody(), contact.getFixtureB().getBody()]) {
      const ud = b.getUserData();
      if (ud?.kind !== 'thing' || !b.isDynamic()) continue;
      const power = push / b.getMass();
      if (power < 1.2 || age - (last.get(b) ?? -1) < 0.15) continue;
      last.set(b, age);
      const p = b.getPosition();
      sim.kitten?.events.push({ type: 'knock', x: p.x * PPM, y: p.y * PPM, id: ud.id, power });
    }
  });
  return (dt) => { age += dt; };
}
/** Bonuses: when the kitten touches one, it is taken (gone from the world) and counted in `kitten.bonus`. */
function addBonuses(sim) {
  const { world, bodies } = sim;
  const touched = new Map();            // a bonus touched -> the kitten that touched it
  world.on('begin-contact', (c) => {
    const a = c.getFixtureA().getBody();
    const b = c.getFixtureB().getBody();
    const kitten = sim.kittens.find((k) => k.body === a || k.body === b);
    if (!kitten || kitten.npc) return;
    const other = a === kitten.body ? b : a;
    if (other?.getUserData()?.kind === 'bonus') touched.set(other, kitten);
  });
  return () => {
    for (const [b, kitten] of touched) {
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
export function createKitten(pl, world, scene, player = null) {
  const size = player?.size ?? (scene.kitten?.size || 1);
  const R = KITTEN_R * size;
  const start = { x: scene.kitten?.x ?? 120, y: scene.kitten?.y ?? scene.h - 80 };
  const m = (x, y) => ({ x: x / PPM, y: y / PPM });
  const body = world.createDynamicBody({ position: m(start.x, start.y), fixedRotation: true, bullet: true });
  // weight scales how hard the kitten pushes things it lands on; the jump itself sets the speed
  const weight = player?.weight ?? scene.kitten?.weight ?? 1;
  const bounce = player?.bounce ?? scene.kitten?.bounce ?? 0.02;
  body.createFixture(new pl.Circle(R / PPM), { density: 1.2 * weight, friction: 0.9, restitution: bounce, filterCategoryBits: KITTEN_BIT });
  body.setUserData({ kind: 'kitten' });

  const NEXT = { crash: ['dizzy', 1.6], dizzy: ['sad', 2.2] };
  // waiting: which idle drawing, for how many seconds (looks around, blinks)
  const IDLE = [[0, 1.4], [1, 0.5], [2, 0.8], [3, 0.1], [4, 0.25], [5, 0.1], [6, 0.6], [7, 1.4]];
  const IDLE_LOOP = IDLE.reduce((s, [, d]) => s + d, 0);
  const k = {
    R, size, start, body, events: [],
    face: 1, grounded: false, support: null, held: null, stillT: 0, airT: 0, running: false, runDist: 0, idleT: 0,
    emote: null, emoteT: 0, emoteAge: 0, jump: null, settle: 0, bounced: false, landT: 0,
    squash: 0, squashV: 0, score: 0,
    top: start.y / PPM,                 // the highest point since the kitten left the ground (metres, smaller is higher)
  };
  /** Not the one being moved: it stands like a thing, on a flat base as wide as its feet (friction: how well it holds). */
  let base = null;
  k.passive = false;
  k.setPassive = (on, friction = 0.9) => {
    if (on && !base) base = body.createFixture(new pl.Box((R * 0.7) / PPM, (R * 0.25) / PPM, pl.Vec2(0, (R * 0.75) / PPM), 0), { density: 0.2 * weight, friction, restitution: bounce, filterCategoryBits: KITTEN_BIT });
    else if (!on && base) { body.destroyFixture(base); base = null; }
    k.passive = on;
  };

  // sides the kitten passes through: a ground line lets it through from below (unless told not to), a thing through
  // the sides it does not stop (item.stops), so it can jump up onto a shelf or past the edge of a box; while they
  // overlap the contact stays off, and once the kitten comes onto a side that stops it, it stands there like on any ground
  const passing = new Set();
  world.on('begin-contact', (c) => {
    const a = c.getFixtureA().getBody();
    const b = c.getFixtureB().getBody();
    if (a !== body && b !== body) return;
    const ud = (a === body ? b : a).getUserData();
    if (!ud?.stops || ud.stops.length === SIDES.length) return;
    const n = c.getWorldManifold(null)?.normal;            // from A to B
    if (!n) return;
    const out = a === body ? { x: -n.x, y: -n.y } : n;      // out of the other thing, towards the kitten
    if (!stops(ud, sideOf(out))) passing.add(c);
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
    if (k.npc) return;                  // a kitten the player does not control wins nothing and loses nothing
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

  /** One tick: input.run -1 or 1 runs that way. stepWorld false: another kitten's step moved the world already. */
  k.step = function step(dt, input = {}, stepWorld = true) {
    const run = input.run || 0;
    const stunned = k.emote === 'crash' || k.emote === 'dizzy';
    const before = body.getLinearVelocity();
    const vyBefore = before.y;
    // let go of the keys: it keeps its run drawing while it still slides, so the stride does not snap to standing
    k.running = !run && k.running && k.grounded && Math.abs(before.x) > 0.6;
    if (run && k.grounded && !stunned) {
      body.setAwake(true);
      body.setLinearVelocity({ x: run * 3.2 * Math.sqrt(size), y: before.y });
      k.face = run;
      k.running = true;
      k.idleT = 0;
      if (k.emote && k.emote !== 'happy') k.emote = null;
    }
    if (stepWorld) world.step(dt, 8, 3);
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
      if (impact > 1.5) {
        k.events.push({ type: 'land', impact, x: p.x * PPM, y: p.y * PPM + R, on: k.support?.id, onKind: k.support?.kind });
        k.landT = 0.16;                 // a moment crouched on landing
      }
      if (p.y - k.top > FALL_STUN) setEmote('crash', 0.45);
    }
    if (k.grounded) k.top = p.y;
    k.landT = k.grounded ? Math.max(0, k.landT - dt) : 0;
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
    k.events.push({ type: 'jump', x: p.x * PPM, y: p.y * PPM + R, power: speed });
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
    Object.assign(k, { emote: null, jump: null, idleT: 0, squash: 0, squashV: 0, bounced: false, landT: 0, top: start.y / PPM });
  };

  k.pos = () => { const p = body.getPosition(); return { x: p.x * PPM, y: p.y * PPM }; };
  k.vel = () => body.getLinearVelocity();

  /** Which drawing fits what the body is doing now. */
  k.frame = function frame() {
    const v = body.getLinearVelocity();
    if (!k.grounded && k.airT > 0.05) {
      if (k.bounced && v.y < 0.5) return 'big_surprised';
      // a long fall: it tumbles over and over
      if (v.y > 1.8 && body.getPosition().y - k.top > FALL_STUN * 0.66) return 'tumble' + (Math.floor(k.airT * 10) % 4);
      if (v.y < -1.6) return k.airT < 0.14 ? 'jump1' : v.y < -3.5 ? 'jump2' : 'jump3';
      if (v.y < 0.6) return 'jump4';
      if (v.y < 1.8) return 'jump5';
      return 'jump6';
    }
    if (k.emote === 'crash') return 'crash' + Math.min(3, Math.floor(k.emoteAge / 0.11));
    if (k.emote === 'dizzy') return 'dizzy' + Math.min(7, Math.floor(k.emoteAge / 0.2));
    if (k.landT > 0) return 'jump7';
    if (k.emote === 'sad') return 'sad';
    if (k.emote === 'happy') return ['happy0', 'happy1', 'happy2', 'happy1'][Math.floor(k.emoteAge * 3.2) % 4];
    if (k.emote === 'proud') return 'big_happy';
    if (k.emote === 'surprised') return 'big_surprised';
    if (k.running) return 'run' + (Math.floor(k.runDist / (R * 0.55)) % 8);   // a frame every ~15 px at size 1: about 12 a second
    if (k.idleT > 12) return 'big_sleep';
    let c = k.idleT % IDLE_LOOP;
    for (const [i, d] of IDLE) {
      if (c < d) return 'idle' + i;
      c -= d;
    }
    return 'idle0';
  };

  return k;
}

/**
 * Where a kitten that has just jumped will land, from its speed now and the gravity, before it gets there. Its body is
 * followed in short steps: three points at the bottom of its circle look for something to stand on from above (bonuses
 * and things it jumps through from below are passed by), and the front of the circle for walls, which stop it going
 * sideways (it slides down them). { x, y } of the feet (scene pixels), t (seconds from now) and what it lands on (that
 * thing's user data); null if it lands on nothing within 4 seconds.
 */
export function predictLanding(sim, k) {
  const { world } = sim;
  const g = world.getGravity();
  const c = k.body.getPosition();
  const v0 = k.body.getLinearVelocity();
  const R = k.R / PPM;
  const pos = { x: c.x, y: c.y };
  const v = { x: v0.x, y: v0.y };
  const dt = 1 / 120;
  const cast = (a, b, keep) => {
    let hit = null;
    world.rayCast(a, b, (fixture, point, normal, fraction) => {
      const body = fixture.getBody();
      if (body === k.body || fixture.isSensor()) return -1;
      const ud = body.getUserData() || {};
      if (ud.kind === 'bonus' || !keep(normal, ud)) return -1;
      hit = { point, normal, fraction, ud };
      return fraction;
    });
    return hit;
  };
  const feet = [[0, R], [-0.7 * R, 0.7 * R], [0.7 * R, 0.7 * R]];
  for (let t = 0; t < 4; t += dt) {
    const nx = pos.x + v.x * dt + 0.5 * g.x * dt * dt;
    const ny = pos.y + v.y * dt + 0.5 * g.y * dt * dt;
    // a wall in front: no more going sideways
    if (v.x) {
      const side = Math.sign(v.x) * R;
      const w = cast({ x: pos.x + side, y: pos.y }, { x: nx + side, y: pos.y }, (n, ud) => Math.abs(n.x) > 0.5 && stops(ud, n.x < 0 ? 'left' : 'right'));
      if (w) v.x = 0;
    }
    if (v.y > 0) {
      let best = null;
      for (const [ox, oy] of feet) {
        const hit = cast({ x: pos.x + ox, y: pos.y + oy }, { x: (v.x ? nx : pos.x) + ox, y: ny + oy }, (n, ud) => n.y < -0.3 && stops(ud, 'top'));
        if (hit && (!best || hit.fraction < best.fraction)) best = { ...hit, ox };
      }
      if (best) {
        return { x: (best.point.x - best.ox) * PPM, y: best.point.y * PPM, t: t + best.fraction * dt, on: best.ud };
      }
    } else if (v.y < 0) {
      // a ceiling stops it going up (things it jumps through from below do not)
      const top = cast({ x: pos.x, y: pos.y - R }, { x: pos.x, y: ny - R }, (n, ud) => n.y > 0.5 && stops(ud, 'bottom'));
      if (top) v.y = 0;
    }
    if (v.x) pos.x = nx;
    pos.y = pos.y + v.y * dt + 0.5 * g.y * dt * dt;
    v.x += g.x * dt;
    v.y += g.y * dt;
  }
  return null;
}
