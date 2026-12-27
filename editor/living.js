// What makes a room feel alive while it is played: the fire burns, the curtains sway, the window has a view that
// stays behind when the camera moves, the sun falls in, soft things sink under the kitten, near things are out of
// focus, and in the evening only the lamps and the fire give light. Drawing only; editor.js says where and when.
//
// An item says what it is in its item.json, in its picture's own pixels:
//   hearth: { x, top, spring, half, bottom }   an opening with a fire: its middle, the top of its arch, where the
//                                              arch starts, half its width, its floor
//   panes: [[[x, y], …], …], view, bush        a window: its panes, the picture seen far behind it, one a little nearer
//   sway: 0.14                                 a curtain: moves below this part of its height (its rod stays)
//   light: { x, y, r }                         a lamp: where it shines from, how far in scene pixels

const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
function sheet(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c;
}
/** Made once for each picture and kept. */
function once(make) {
  const made = new WeakMap();
  return (im, ...rest) => { if (!made.has(im)) made.set(im, make(im, ...rest)); return made.get(im); };
}
/** 0…1, never still: how bright the fire is now. */
const flicker = (t) => 0.5 + 0.22 * Math.sin(t * 9.1) + 0.16 * Math.sin(t * 14.7 + 1) + 0.12 * Math.sin(t * 23.3 + 2);

// ---------------------------------------------------------------- the fire
function arch({ x, top, spring, half, bottom }, grow) {
  const p = new Path2D();
  p.moveTo(x - half - grow, bottom + grow);
  p.lineTo(x - half - grow, spring);
  p.ellipse(x, spring, half + grow, spring - top + grow, 0, Math.PI, TAU);
  p.lineTo(x + half + grow, bottom + grow);
  p.closePath();
  return p;
}
/** The fireplace with its opening cut out (softly), and the bricks behind the fire. Twice the size, so they stay sharp. */
const hearthParts = once((im, it) => {
  const front = sheet(it.w * 2, it.h * 2);
  const f = front.getContext('2d');
  f.scale(2, 2);
  f.drawImage(im, 0, 0, it.w, it.h);
  f.globalCompositeOperation = 'destination-out';
  f.shadowColor = '#000';
  f.shadowBlur = 7;
  f.fill(arch(it.hearth, 1));
  const back = sheet(it.w * 2, it.h * 2);
  const b = back.getContext('2d');
  b.scale(2, 2);
  b.clip(arch(it.hearth, 7));
  const { x, top, bottom, half } = it.hearth;
  const g = b.createRadialGradient(x, bottom - 25, 10, x, bottom - 40, half * 1.75);
  g.addColorStop(0, '#a4521d');
  g.addColorStop(0.5, '#6d3315');
  g.addColorStop(1, '#3d1d0f');
  b.fillStyle = g;
  b.fillRect(0, 0, it.w, it.h);
  b.strokeStyle = 'rgba(38,16,8,.55)';
  b.lineWidth = 1.6;
  b.beginPath();
  for (let r = 0, y = top; y < bottom + 10; r++, y += 15) {
    b.moveTo(x - half - 10, y);
    b.lineTo(x + half + 10, y);
    for (let u = x - half - 10 + (r % 2) * 13; u < x + half + 10; u += 27) { b.moveTo(u, y); b.lineTo(u, y + 15); }
  }
  b.stroke();
  return { front, back };
});
/** The tongues of the fire: where (part of half the opening), how high (part of the opening). */
const TONGUES = [[-0.67, 0.38], [-0.34, 0.6], [0, 0.8], [0.36, 0.56], [0.69, 0.37]];
const HEAT = [[1, '#e4590f', 3.6, 0], [0.8, '#fb8a1c', 4.3, 1.7], [0.56, '#ffc132', 5.1, 3.1], [0.32, '#fff0a6', 5.9, 4.6]];
function flame(c, { x, top, half, bottom }, t, [scale, color, speed, seed]) {
  const base = bottom - 4;
  const wide = half * 0.93 * (0.5 + scale * 0.5);
  const tips = TONGUES.map(([u, v], i) => {
    const n = Math.sin(t * speed + i * 1.9 + seed) * 0.6 + Math.sin(t * speed * 1.73 + i * 3.1 + seed) * 0.4;
    const up = v * (bottom - top) * scale * (1 + n * 0.17);
    return [x + u * half * (0.55 + scale * 0.45) + Math.sin(t * speed * 0.8 + i * 1.3 + seed) * up * 0.07, base - up];
  });
  c.fillStyle = color;
  c.beginPath();
  c.moveTo(x - wide, base);
  let from = [x - wide, base - 6];
  tips.forEach(([tx, ty], i) => {
    const next = tips[i + 1];
    const low = next ? [(tx + next[0]) / 2, base - (base - Math.max(ty, next[1])) * 0.62] : [x + wide, base - 6];
    const lean = Math.sin(t * speed * 0.7 + i * 2.2 + seed) * 3;
    c.bezierCurveTo(from[0] - 5, from[1] - (from[1] - ty) * 0.5, tx - 9, ty + (base - ty) * 0.3, tx + lean - 1.2, ty + 1.5);
    c.quadraticCurveTo(tx + lean, ty - 1, tx + lean + 1.2, ty + 1.5);
    c.bezierCurveTo(tx + 5, ty + (base - ty) * 0.3, low[0] + 5, low[1] - (low[1] - ty) * 0.45, low[0], low[1]);
    from = low;
  });
  c.lineTo(x + wide, base);
  c.closePath();
  c.fill();
}
function drawHearth(c, it, im, t) {
  const { front, back } = hearthParts(im, it);
  const { x, half, bottom } = it.hearth;
  c.drawImage(back, 0, 0, it.w, it.h);
  for (const heat of HEAT) flame(c, it.hearth, t, heat);
  for (let i = 0; i < 6; i++) {      // sparks
    const life = (t * (0.3 + (i % 3) * 0.07) + i * 0.37) % 1;
    c.fillStyle = `rgba(255,${200 - life * 80},90,${(1 - life) * 0.9})`;
    c.beginPath();
    c.arc(x + Math.sin(i * 7.7 + life * 5) * half * 0.45, bottom - 54 - life * 66, 1.5 - life * 0.7, 0, TAU);
    c.fill();
  }
  c.drawImage(front, 0, 0, it.w, it.h);
  c.lineCap = 'round';               // the grate in front of the fire
  const w = half * 0.96;
  for (const [color, width, off] of [['#1f1712', 7.5, 0], ['#5a4b3f', 4, 0], ['#8a7763', 1.2, -1]]) {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.beginPath();
    for (let i = 0; i < 7; i++) { const u = x - w + (i * w) / 3; c.moveTo(u + off, bottom - 39); c.lineTo(u + off, bottom - 1); }
    for (const y of [bottom - 28, bottom - 8]) { c.moveTo(x - w, y + off); c.lineTo(x + w, y + off); }
    c.stroke();
  }
}

// ---------------------------------------------------------------- the window
const windowParts = once((im, it) => {
  const path = new Path2D();
  for (const pane of it.panes) { pane.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y))); path.closePath(); }
  const frame = sheet(it.w * 2, it.h * 2);
  const f = frame.getContext('2d');
  f.scale(2, 2);
  f.drawImage(im, 0, 0, it.w, it.h);
  f.globalCompositeOperation = 'destination-out';
  f.fill(path);
  return { path, frame };
});
/** `shift`: how far the camera is to the right of the window, in the picture's pixels: what is outside follows it. */
function drawWindow(c, it, im, { shift, view, bush, evening }) {
  const { path, frame } = windowParts(im, it);
  c.save();
  c.clip(path);
  c.fillStyle = '#bcdcf0';
  c.fillRect(0, 0, it.w, it.h);
  if (view) {
    const w = it.w * 5.6;
    c.drawImage(view, -w * 0.35 + clamp(shift * 0.42, -w * 0.33, w * 0.33), -8, w, (w * view.naturalHeight) / view.naturalWidth);
    c.fillStyle = 'rgba(226,240,250,.14)';
    c.fillRect(0, 0, it.w, it.h);
  }
  if (bush) {
    const w = it.w * 0.65;
    const hh = (w * bush.naturalHeight) / bush.naturalWidth;
    c.drawImage(bush, it.w * 0.06 + clamp(shift * 0.2, -it.w * 0.5, it.w * 0.6), it.h * 0.94 - hh, w, hh);
  }
  if (evening) {                     // dusk outside: blue above, the last warm light low
    const g = c.createLinearGradient(0, it.h * 0.1, 0, it.h * 0.84);
    g.addColorStop(0, '#5d6a9c');
    g.addColorStop(0.55, '#a98ea6');
    g.addColorStop(1, '#8c7f8e');
    c.globalCompositeOperation = 'multiply';
    c.fillStyle = g;
    c.fillRect(0, 0, it.w, it.h);
    c.globalCompositeOperation = 'source-over';
  }
  c.fillStyle = 'rgba(255,255,255,.16)';               // the light on the glass
  for (const [a, b] of [[0.13, 0.11], [0.3, 0.04], [0.56, 0.09]]) {
    c.beginPath();
    c.moveTo((a + 0.26) * it.w, 0);
    c.lineTo((a + 0.26 + b) * it.w, 0);
    c.lineTo((a - 0.17 + b) * it.w, it.h);
    c.lineTo((a - 0.17) * it.w, it.h);
    c.fill();
  }
  c.strokeStyle = 'rgba(40,24,12,.3)';                 // the frame is thick
  c.lineWidth = 5;
  c.stroke(path);
  c.restore();
  c.drawImage(frame, 0, 0, it.w, it.h);
}
function drawCurtain(c, it, im, t) {
  const n = 120;
  const sh = im.naturalHeight / n;
  const dh = it.h / n;
  const px = it.w / it.size;
  for (let i = 0; i < n; i++) {
    const v = Math.max(0, i / n - it.sway);
    const dx = (Math.sin(t * 1.15 - v * 3.2) * 3.4 + Math.sin(t * 2.3 - v * 6) * 0.9) * v ** 1.4 * px;
    c.drawImage(im, 0, i * sh, im.naturalWidth, sh, dx, i * dh, it.w, dh + 0.5 * px);
  }
}

/** Draws an item that moves by itself, with (0, 0) at the corner of its picture; false: it does not, draw its picture. */
export function drawLively(c, it, im, how) {
  if (it.hearth) drawHearth(c, it, im, how.time);
  else if (it.panes) drawWindow(c, it, im, how);
  else if (it.sway) drawCurtain(c, it, im, how.time);
  else return false;
  return true;
}

// ---------------------------------------------------------------- soft things
const pressedSheets = new Map();
/**
 * The picture of a soft item pressed down under the kitten: at (x, y) in the picture's pixels, by `deep`, over `reach`
 * to each side. What is above the place stretches to follow, what is below is squeezed; the outline stays whole.
 */
export function pressedPicture(it, im, x, y, deep, reach) {
  if (!pressedSheets.has(it.id)) pressedSheets.set(it.id, sheet(it.w, it.h));
  const out = pressedSheets.get(it.id);
  if (out.width !== Math.ceil(it.w) || out.height !== Math.ceil(it.h)) { out.width = Math.ceil(it.w); out.height = Math.ceil(it.h); }
  const c = out.getContext('2d');
  c.clearRect(0, 0, out.width, out.height);
  c.drawImage(im, 0, 0, it.w, it.h);
  const kx = im.naturalWidth / it.w;
  const ky = im.naturalHeight / it.h;
  const at = clamp(y, 0, it.h - 4);
  const edge = at < reach * 0.2;                       // on the very top of the picture: nothing above it to stretch
  const from = edge ? 0 : Math.max(0, at - reach);
  const to = Math.min(it.h, at + reach * 1.6);
  const col = 2;
  for (let i = Math.max(0, Math.floor(x - reach)); i < Math.min(it.w, x + reach); i += col) {
    const u = (i - x) / reach;
    const d = Math.min(deep * (1 - u * u) ** 2, (to - at) * 0.6);
    if (Math.abs(d) < 0.2) continue;
    c.clearRect(i, from, col, to - from);
    const slice = (sy, sh, dy, dh) => { if (sh > 0 && dh > 0) c.drawImage(im, i * kx, sy * ky, col * kx, sh * ky, i, dy, col, dh); };
    if (edge) slice(from, at - from, from + d, at - from); else slice(from, at - from, from, at - from + d);
    slice(at, to - at, at + d, to - at - d);
  }
  return out;
}

// ---------------------------------------------------------------- near the camera
/** A picture close to the camera, `w` × `h` scene pixels: darker and out of focus. Its edge is `pad` wider on each side. */
export const outOfFocus = once((im, w, h) => {
  const pad = 20;
  const dark = sheet(w, h);
  const d = dark.getContext('2d');
  d.drawImage(im, 0, 0, w, h);
  d.globalCompositeOperation = 'source-atop';
  d.fillStyle = 'rgba(30,34,16,.45)';
  d.fillRect(0, 0, w, h);
  const out = sheet(w + pad * 2, h + pad * 2);
  const o = out.getContext('2d');
  let n = 0;
  for (let r = 1; r <= 5; r++) for (let a = 0; a < 10; a++) {
    o.globalAlpha = 1 / ++n;         // each copy counts the same in the end
    o.drawImage(dark, pad + Math.cos((a / 10) * TAU + r) * r * 1.1, pad + Math.sin((a / 10) * TAU + r) * r * 1.1);
  }
  return { im: out, pad };
});

// ---------------------------------------------------------------- the sun
const SUN = { w: 620, h: 540, slope: 0.76 };
let sunSheets = null;
/** The shaft in the air and the bright panes on the floor, for a window 158 wide with its panes' top at y 120. */
function sunPictures() {
  if (sunSheets) return sunSheets;
  const air = sheet(SUN.w, SUN.h);
  const a = air.getContext('2d');
  // drawn far to the left, only their blurred shadow falls on the picture
  a.shadowOffsetX = 2000;
  a.shadowBlur = 26;
  a.shadowColor = 'rgba(255,238,196,.55)';
  for (const [l, r] of [[24, 78], [90, 144]]) {
    a.beginPath();
    [[l, 120], [r, 120], [r + 330, 500], [l + 250, 500]].forEach(([x, y], i) => (i ? a.lineTo(x - 2000, y) : a.moveTo(x - 2000, y)));
    a.fill();
  }
  a.shadowColor = 'transparent';
  a.globalCompositeOperation = 'destination-in';
  const g = a.createLinearGradient(60, 110, 330, 500);
  g.addColorStop(0, 'rgba(0,0,0,.75)');
  g.addColorStop(1, 'rgba(0,0,0,.12)');
  a.fillStyle = g;
  a.fillRect(0, 0, SUN.w, SUN.h);
  const floor = sheet(420, 90);
  const f = floor.getContext('2d');
  f.shadowOffsetX = 2000;
  f.shadowBlur = 8;
  f.shadowColor = 'rgba(255,232,176,1)';
  for (const [l, r] of [[20, 118], [140, 238]]) {
    f.beginPath();
    f.moveTo(l - 2000, 12);
    f.lineTo(r - 2000, 12);
    f.lineTo(r - 1940, 62);
    f.lineTo(l - 1940, 62);
    f.fill();
  }
  sunSheets = { air, floor };
  return sunSheets;
}
/** The sun on the floor from a window at x (its middle), before the kittens are drawn; `ground`: the floor's y. */
export function drawSunFloor(c, x, ground) {
  c.save();
  c.globalCompositeOperation = 'soft-light';
  c.globalAlpha = 0.8;
  c.drawImage(sunPictures().floor, x + 150, ground - 11);
  c.restore();
}
/** The shaft of sun in the air and the dust in it, after the kittens; `top`: the window's top. */
export function drawSunAir(c, x, top, ground, t) {
  const k = (ground + 17 - top) / 380;                 // the shaft reaches the floor from any height
  c.save();
  c.translate(x, top);
  c.scale(k, k);
  c.globalCompositeOperation = 'screen';
  c.globalAlpha = 0.17;
  c.drawImage(sunPictures().air, -68, -120);
  c.restore();
  for (let i = 0; i < 26; i++) {
    const u = (i * 0.618 + t * 0.012 * (1 + (i % 3) * 0.4)) % 1;
    const y = top + 20 + u * (ground - top - 20);
    const dx = (y - top) * SUN.slope - 30 + ((i * 97) % 110) + Math.sin(t * 0.5 + i * 2.1) * 12;
    c.fillStyle = `rgba(255,246,218,${0.5 * Math.sin(u * Math.PI) * (0.55 + 0.45 * Math.sin(t * 0.9 + i * 1.7))})`;
    c.beginPath();
    c.arc(x + dx, y, 1 + (i % 3) * 0.45, 0, TAU);
    c.fill();
  }
}

// ---------------------------------------------------------------- light
function glow(c, x, y, r, stops) {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  for (const [at, color] of stops) g.addColorStop(at, color);
  c.fillStyle = g;
  c.fillRect(x - r, y - r, r * 2, r * 2);
}
/** By day a fire only warms what is near it. */
export function drawFireGlow(c, x, y, t) {
  c.save();
  c.globalCompositeOperation = 'soft-light';
  glow(c, x, y, 250, [[0, `rgba(255,170,80,${0.5 + flicker(t) * 0.28})`], [1, 'rgba(255,170,80,0)']]);
  c.restore();
}
const night = sheet(1, 1);
const LIGHT = { lamp: ['255,222,166', 1], fire: ['255,206,146', 1], window: ['196,196,226', 0.5], kitten: ['248,232,218', 0.8] };
/**
 * Evening over what the camera `v` sees: dusky, except near the `lights` ({ kind: lamp, fire, window or kitten, x, y, r }).
 * Drawn a third of the size and stretched: it is only soft light.
 */
export function drawEvening(c, v, lights, t) {
  const w = Math.ceil(v.w / 3);
  const h = Math.ceil(v.h / 3);
  if (night.width !== w || night.height !== h) { night.width = w; night.height = h; }
  const n = /** @type {CanvasRenderingContext2D} */ (night.getContext('2d'));
  n.setTransform(1, 0, 0, 1, 0, 0);
  const g = n.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#4d4a6c');
  g.addColorStop(1, '#6a5f7c');
  n.fillStyle = g;
  n.fillRect(0, 0, w, h);
  n.setTransform(1 / 3, 0, 0, 1 / 3, -v.x / 3, -v.y / 3);
  for (const l of lights) {
    const [color, strong] = LIGHT[l.kind];
    const a = l.kind === 'fire' ? 0.88 + flicker(t) * 0.12 : strong;
    glow(n, l.x, l.y, l.r, [[0, `rgba(${color},${a})`], [0.45, `rgba(${color},${a * 0.55})`], [1, `rgba(${color},0)`]]);
  }
  c.save();
  c.beginPath();
  c.rect(v.x, v.y, v.w, v.h);
  c.clip();
  c.globalCompositeOperation = 'multiply';
  c.drawImage(night, v.x, v.y, v.w, v.h);
  c.globalCompositeOperation = 'screen';
  for (const l of lights) if (l.kind === 'lamp') glow(c, l.x, l.y, 90, [[0, 'rgba(255,214,140,.42)'], [1, 'rgba(255,190,110,0)']]);
  c.restore();
}
