// Outlines for the physics: trace a picture's edge from its transparency, simplify it, and cut it into convex pieces
// (the physics engine only takes convex polygons of up to 8 points). No browser needed: tools/check.mjs runs it in Node.
// Points are [x, y] in the picture's own pixels.

const EPS = 1e-9;

/** The outer edge of the biggest opaque piece of a picture, as a closed list of points. alpha: one byte per pixel. */
export function traceOutline(alpha, w, h, { threshold = 40, maxSide = 320 } = {}) {
  // work on a smaller grid; a cell is solid if any pixel in it is (thin parts survive)
  const f = Math.max(1, Math.ceil(Math.max(w, h) / maxSide));
  const gw = Math.ceil(w / f);
  const gh = Math.ceil(h / f);
  const solid = new Uint8Array(gw * gh);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (alpha[y * w + x] >= threshold) solid[Math.floor(y / f) * gw + Math.floor(x / f)] = 1;
    }
  }
  // the biggest piece
  const label = new Int32Array(gw * gh);
  let best = 0;
  let bestSize = 0;
  let next = 1;
  const queue = new Int32Array(gw * gh);
  for (let i = 0; i < gw * gh; i++) {
    if (!solid[i] || label[i]) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = i;
    label[i] = next;
    while (head < tail) {
      const c = queue[head++];
      const cx = c % gw;
      const cy = (c - cx) / gw;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
          const n = ny * gw + nx;
          if (solid[n] && !label[n]) { label[n] = next; queue[tail++] = n; }
        }
      }
    }
    if (tail > bestSize) { bestSize = tail; best = next; }
    next++;
  }
  if (!best) return [[0, 0], [w, 0], [w, h], [0, h]];
  const inside = (x, y) => x >= 0 && y >= 0 && x < gw && y < gh && label[y * gw + x] === best;

  // Moore-neighbour tracing, clockwise on screen, from the top-left cell of the piece
  const DIRS = [[-1, 0], [-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1]];
  let start = -1;
  for (let i = 0; i < gw * gh && start < 0; i++) if (label[i] === best) start = i;
  const sx = start % gw;
  const sy = (start - sx) / gw;
  const cells = [[sx, sy]];
  let cx = sx;
  let cy = sy;
  let back = 0;                         // the direction from the current cell to the empty cell we came from
  const limit = gw * gh * 4 + 16;
  for (let step = 0; step < limit; step++) {
    let found = false;
    for (let k = 1; k <= 8; k++) {
      const d = (back + k) % 8;
      const nx = cx + DIRS[d][0];
      const ny = cy + DIRS[d][1];
      if (!inside(nx, ny)) continue;
      const px = cx + DIRS[(d + 7) % 8][0];
      const py = cy + DIRS[(d + 7) % 8][1];
      back = DIRS.findIndex(([ex, ey]) => nx + ex === px && ny + ey === py);
      cx = nx;
      cy = ny;
      found = true;
      break;
    }
    if (!found) break;                  // a single cell
    if (cx === sx && cy === sy) break;
    cells.push([cx, cy]);
  }
  if (cells.length < 3) {
    const x0 = sx * f;
    const y0 = sy * f;
    return [[x0, y0], [x0 + f, y0], [x0 + f, y0 + f], [x0, y0 + f]];
  }
  // cell centres back to picture pixels, pushed half a cell outwards so the outline hugs the edge
  let mx = 0;
  let my = 0;
  for (const [x, y] of cells) { mx += x; my += y; }
  mx /= cells.length;
  my /= cells.length;
  return cells.map(([x, y]) => {
    const dx = x - mx;
    const dy = y - my;
    const d = Math.hypot(dx, dy) || 1;
    return [clamp((x + 0.5 + (dx / d) * 0.5) * f, 0, w), clamp((y + 0.5 + (dy / d) * 0.5) * f, 0, h)];
  });
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Fewer points along the same edge: points closer than `tolerance` pixels to the line are dropped. */
export function simplify(points, tolerance) {
  if (points.length <= 4) return points.slice();
  // split the closed loop at the two points farthest apart, simplify both halves
  let a = 0;
  let b = 0;
  let far = -1;
  for (let i = 0; i < points.length; i++) {
    const d = dist2(points[0], points[i]);
    if (d > far) { far = d; b = i; }
  }
  far = -1;
  for (let i = 0; i < points.length; i++) {
    const d = dist2(points[b], points[i]);
    if (d > far) { far = d; a = i; }
  }
  const [i0, i1] = a < b ? [a, b] : [b, a];
  const first = rdp(points.slice(i0, i1 + 1), tolerance);
  const second = rdp(points.slice(i1).concat(points.slice(0, i0 + 1)), tolerance);
  return cleanup(first.slice(0, -1).concat(second.slice(0, -1)));
}

/** Fewer points along an open line (the ends stay). */
export function simplifyLine(points, tolerance) {
  return rdp(points, tolerance);
}

function rdp(pts, tol) {
  if (pts.length < 3) return pts;
  const [ax, ay] = pts[0];
  const [bx, by] = pts[pts.length - 1];
  let worst = 0;
  let at = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = segDist(pts[i][0], pts[i][1], ax, ay, bx, by);
    if (d > worst) { worst = d; at = i; }
  }
  if (worst <= tol) return [pts[0], pts[pts.length - 1]];
  const left = rdp(pts.slice(0, at + 1), tol);
  return left.slice(0, -1).concat(rdp(pts.slice(at), tol));
}

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len ? clamp(((px - ax) * dx + (py - ay) * dy) / len, 0, 1) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

const dist2 = (p, q) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2;
const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/** Signed area: positive for one turning direction, negative for the other. */
export function area(points) {
  let s = 0;
  for (let i = 0; i < points.length; i++) {
    const [x1, y1] = points[i];
    const [x2, y2] = points[(i + 1) % points.length];
    s += x1 * y2 - x2 * y1;
  }
  return s / 2;
}

/** Drops repeated points and points that lie on the line between their neighbours. */
export function cleanup(points) {
  let pts = points.filter((p, i) => dist2(p, points[(i + 1) % points.length]) > 0.25);
  let changed = true;
  while (changed && pts.length > 3) {
    changed = false;
    for (let i = 0; i < pts.length && pts.length > 3; i++) {
      const prev = pts[(i - 1 + pts.length) % pts.length];
      const next = pts[(i + 1) % pts.length];
      if (Math.abs(cross(prev, pts[i], next)) < 0.5) { pts.splice(i, 1); changed = true; i--; }
    }
  }
  return pts;
}

/** Does the outline cross itself? */
export function selfIntersects(points) {
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    for (let j = i + 1; j < n; j++) {
      if (Math.abs(i - j) <= 1 || (i === 0 && j === n - 1)) continue;
      if (segmentsCross(a, b, points[j], points[(j + 1) % n])) return true;
    }
  }
  return false;
}

function segmentsCross(a, b, c, d) {
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  return ((d1 > EPS && d2 < -EPS) || (d1 < -EPS && d2 > EPS)) && ((d3 > EPS && d4 < -EPS) || (d3 < -EPS && d4 > EPS));
}

/** The outline for a picture at a level of detail (in picture pixels): traced, simplified, never crossing itself. */
export function outlineFromAlpha(alpha, w, h, detail) {
  const raw = traceOutline(alpha, w, h);
  for (const tol of [detail, detail * 0.75, detail * 0.5, detail * 0.3, detail * 1.5, detail * 2.5]) {
    const pts = simplify(raw, Math.max(0.5, tol));
    if (pts.length >= 3 && !selfIntersects(pts)) return pts.map(([x, y]) => [round1(x), round1(y)]);
  }
  return convexHull(raw).map(([x, y]) => [round1(x), round1(y)]);
}

const round1 = (v) => Math.round(v * 10) / 10;

export function convexHull(points) {
  const pts = points.slice().sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  if (pts.length < 3) return pts;
  const lower = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/**
 * Cuts an outline into convex pieces of at most `maxPoints` points: triangles first (ear clipping),
 * then neighbouring pieces are joined while the result stays convex (Hertel–Mehlhorn).
 * Slivers too thin for the physics are left out.
 */
export function convexPieces(outline, maxPoints = 8) {
  let pts = cleanup(outline.map((p) => [p[0], p[1]]));
  if (pts.length < 3) return [];
  if (area(pts) < 0) pts.reverse();
  if (isConvex(pts) && pts.length <= maxPoints) return [pts];

  // ear clipping on indices
  const idx = pts.map((_, i) => i);
  const tris = [];
  let guard = idx.length * idx.length + 10;
  while (idx.length > 3 && guard-- > 0) {
    let cut = -1;
    for (let k = 0; k < idx.length; k++) {
      const a = pts[idx[(k - 1 + idx.length) % idx.length]];
      const b = pts[idx[k]];
      const c = pts[idx[(k + 1) % idx.length]];
      if (cross(a, b, c) <= EPS) continue;               // not a convex corner
      let blocked = false;
      for (const j of idx) {
        const p = pts[j];
        if (p === a || p === b || p === c) continue;
        if (inTriangle(p, a, b, c)) { blocked = true; break; }
      }
      if (!blocked) { cut = k; break; }
    }
    if (cut < 0) {
      // nothing clean to cut (a tangled spot): drop the flattest corner and go on
      let flattest = 0;
      let least = Infinity;
      for (let k = 0; k < idx.length; k++) {
        const v = Math.abs(cross(pts[idx[(k - 1 + idx.length) % idx.length]], pts[idx[k]], pts[idx[(k + 1) % idx.length]]));
        if (v < least) { least = v; flattest = k; }
      }
      idx.splice(flattest, 1);
      continue;
    }
    tris.push([idx[(cut - 1 + idx.length) % idx.length], idx[cut], idx[(cut + 1) % idx.length]]);
    idx.splice(cut, 1);
  }
  if (idx.length === 3) tris.push(idx.slice());

  // join neighbours that share an edge while the join stays convex
  let polys = tris.filter((t) => cross(pts[t[0]], pts[t[1]], pts[t[2]]) > EPS);
  let merged = true;
  while (merged) {
    merged = false;
    outer: for (let i = 0; i < polys.length; i++) {
      for (let j = i + 1; j < polys.length; j++) {
        const joined = join(polys[i], polys[j]);
        if (!joined) continue;
        const shape = joined.map((v) => pts[v]);
        if (joined.length <= maxPoints && isConvex(shape)) {
          polys[i] = joined;
          polys.splice(j, 1);
          merged = true;
          break outer;
        }
      }
    }
  }
  return polys
    .map((p) => cleanup(p.map((v) => pts[v])))
    .filter((p) => p.length >= 3 && thickEnough(p))
    .map((p) => (p.length > maxPoints ? convexHull(p).slice(0, maxPoints) : p));
}

/** Two pieces (lists of point indices, same turning direction) joined along a shared edge, or null. */
function join(p, q) {
  for (let a = 0; a < p.length; a++) {
    const u = p[a];
    const v = p[(a + 1) % p.length];
    for (let b = 0; b < q.length; b++) {
      if (q[b] !== v || q[(b + 1) % q.length] !== u) continue;
      // p from v round to u, then q from u round to v without the two shared points
      const out = [];
      for (let k = 0; k < p.length; k++) out.push(p[(a + 1 + k) % p.length]);
      for (let k = 2; k < q.length; k++) out.push(q[(b + k) % q.length]);
      return out;
    }
  }
  return null;
}

function isConvex(poly) {
  for (let i = 0; i < poly.length; i++) {
    if (cross(poly[i], poly[(i + 1) % poly.length], poly[(i + 2) % poly.length]) < -EPS) return false;
  }
  return true;
}

function inTriangle(p, a, b, c) {
  return cross(a, b, p) >= -EPS && cross(b, c, p) >= -EPS && cross(c, a, p) >= -EPS;
}

/** A piece the physics can take: some area and not a needle. */
function thickEnough(poly) {
  const A = Math.abs(area(poly));
  let longest = 0;
  for (let i = 0; i < poly.length; i++) longest = Math.max(longest, Math.sqrt(dist2(poly[i], poly[(i + 1) % poly.length])));
  return A >= 2 && (2 * A) / longest >= 0.8;
}

/** Is a point inside a closed outline? */
export function pointInPolygon(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi + EPS) + xi) inside = !inside;
  }
  return inside;
}
