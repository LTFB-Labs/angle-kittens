// @ts-check
// Angle Kittens: everything the levels draw, in the style of the first game (game.js): flat shapes, a dark ink
// outline, bright blue walls, orange floors, white furniture. Characters (kittens, the helper cat, the mean kid,
// the dog, the woman), props and platforms, and the backgrounds of the places. All in game units (960 × 540).

// The canvas has the proportions of a phone held sideways (19.5:9). The levels are laid out in a 960 wide world
// in its middle (GW, from OX); the backgrounds reach out to both edges.
export const W = 1170;
export const H = 540;
export const GW = 960;
export const OX = (W - GW) / 2;
export const FLOOR_Y = 478;
export const INK = '#3a2219';

const rad = (deg) => (deg * Math.PI) / 180;
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/** @typedef {{ fur: string, dark: string, belly: string, shades?: boolean, stripes?: boolean }} Look */
/** @type {Record<string, Look>} */
export const LOOKS = {
  ginger: { fur: '#f3a467', dark: '#d9773d', belly: '#ffe6bd', stripes: true },
  grey: { fur: '#93a7ac', dark: '#6d8086', belly: '#c9e2df' },
  black: { fur: '#4a4a55', dark: '#2c2c33', belly: '#666673', shades: true },
  lilac: { fur: '#c4adec', dark: '#9b82cf', belly: '#f0e8ff' },
};

/** @param {CanvasRenderingContext2D} g */
function blob(g, cx, cy, rx, ry, fill, stroke = true) {
  g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  g.fillStyle = fill; g.fill();
  if (stroke) g.stroke();
}

/** @param {CanvasRenderingContext2D} g */
function box(g, x, y, w, h, fill, r = 4) {
  g.beginPath(); g.roundRect(x, y, w, h, r); g.fillStyle = fill; g.fill(); g.stroke();
}

function ink(g, width = 2.2) {
  g.strokeStyle = INK; g.lineWidth = width; g.lineJoin = 'round'; g.lineCap = 'round';
}

/** A soft shadow on the floor. */
export function shadow(g, x, y, w) {
  g.fillStyle = 'rgba(160,50,10,.25)';
  g.beginPath(); g.ellipse(x, y + 3, w / 2, 5, 0, 0, Math.PI * 2); g.fill();
}

// ---------------------------------------------------------------- kittens

/**
 * A kitten: chubby, outlined, light belly, pink ears. (x, y) is the middle of the body.
 * @param {CanvasRenderingContext2D} g
 * @param {Look} look
 * @param {{ pose?: 'sit' | 'ball' | 'hang', mood?: 'calm' | 'fierce' | 'happy' | 'sour' | 'hiss', size?: number, flip?: boolean, rot?: number, binoculars?: boolean, squash?: number }} o
 */
export function kitten(g, x, y, look, o = {}) {
  const { pose = 'sit', mood = 'calm', size = 1, flip = false, rot = 0, binoculars = false, squash = 0 } = o;
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  g.scale((flip ? -size : size) * (1 + squash * 0.25), size * (1 - squash * 0.25));
  ink(g);
  const tail = (p) => {
    g.beginPath(); g.moveTo(p[0], p[1]); g.quadraticCurveTo(p[2], p[3], p[4], p[5]);
    g.lineWidth = 8.5; g.strokeStyle = INK; g.stroke();
    g.lineWidth = 5.5; g.strokeStyle = look.fur; g.stroke();
    g.lineWidth = 2.2; g.strokeStyle = INK;
  };
  const ear = (ax, ay, bx, by, cx, cy, flat) => {
    const tipY = flat ? by + 7 : by;
    const tipX = flat ? bx + (bx < 0 ? -5 : 5) : bx;
    g.beginPath(); g.moveTo(ax, ay); g.lineTo(tipX, tipY); g.lineTo(cx, cy); g.closePath();
    g.fillStyle = look.fur; g.fill(); g.stroke();
    g.beginPath(); g.moveTo(ax + (cx - ax) * 0.25, ay + 1); g.lineTo(tipX + (ax + cx) * 0.02, tipY + 5); g.lineTo(cx - (cx - ax) * 0.25, cy + 1); g.closePath();
    g.fillStyle = '#ff9fb0'; g.fill();
  };
  const face = (fx, fy) => {
    const ex = 6;
    g.fillStyle = INK;
    if (mood === 'happy') {
      for (const s of [-1, 1]) { g.beginPath(); g.arc(fx + s * ex, fy + 1, 3, Math.PI * 1.1, Math.PI * 1.9); g.stroke(); }
    } else if (mood === 'sour') {
      g.lineWidth = 2;
      for (const s of [-1, 1]) {
        g.beginPath(); g.moveTo(fx + s * ex - 3.5, fy - 1); g.lineTo(fx + s * ex + 3.5, fy - 1); g.stroke();
        g.beginPath(); g.arc(fx + s * ex, fy + 0.5, 2, 0, Math.PI); g.fill();
      }
    } else {
      for (const s of [-1, 1]) {
        g.beginPath(); g.ellipse(fx + s * ex, fy, 2.3, 2.8, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#fff'; g.beginPath(); g.arc(fx + s * ex + 0.8, fy - 1, 0.9, 0, Math.PI * 2); g.fill(); g.fillStyle = INK;
      }
    }
    if (mood === 'fierce' || mood === 'hiss') {
      g.lineWidth = 2.6;
      for (const s of [-1, 1]) { g.beginPath(); g.moveTo(fx + s * (ex + 4.5), fy - 6.5); g.lineTo(fx + s * (ex - 3), fy - 3.5); g.stroke(); }
    }
    g.lineWidth = 1.6;
    g.fillStyle = '#ff7f95';
    g.beginPath(); g.moveTo(fx - 1.8, fy + 3.2); g.lineTo(fx + 1.8, fy + 3.2); g.lineTo(fx, fy + 5); g.closePath(); g.fill();
    if (mood === 'hiss') {
      g.fillStyle = '#7a1b2b';
      g.beginPath(); g.ellipse(fx, fy + 8.5, 4, 3.4, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    } else if (mood === 'happy') {
      g.fillStyle = '#c2344f';
      g.beginPath(); g.arc(fx, fy + 6, 3.4, 0, Math.PI); g.closePath(); g.fill(); g.stroke();
    } else if (mood === 'sour') {
      g.beginPath(); g.moveTo(fx - 3.5, fy + 8.5); g.quadraticCurveTo(fx, fy + 5.5, fx + 3.5, fy + 8.5); g.stroke();
    } else {
      g.beginPath(); g.arc(fx - 1.8, fy + 5.2, 1.8, 0.1, Math.PI - 0.1); g.stroke();
      g.beginPath(); g.arc(fx + 1.8, fy + 5.2, 1.8, 0.1, Math.PI - 0.1); g.stroke();
    }
    g.fillStyle = 'rgba(255,120,140,.45)';
    for (const s of [-1, 1]) { g.beginPath(); g.ellipse(fx + s * 11, fy + 4, 3.2, 2, 0, 0, Math.PI * 2); g.fill(); }
    g.lineWidth = 1;
    for (const s of [-1, 1]) for (const dy of [-1.5, 2]) { g.beginPath(); g.moveTo(fx + s * 12, fy + 3 + dy * 0.3); g.lineTo(fx + s * 21, fy + 2 + dy); g.stroke(); }
    g.lineWidth = 2.2;
    if (look.shades) {
      g.fillStyle = '#111';
      for (const s of [-1, 1]) { g.beginPath(); g.roundRect(fx + s * ex - 4.5, fy - 3.5, 9, 6.5, 2.5); g.fill(); }
      g.fillRect(fx - 2, fy - 2.5, 4, 1.6);
    }
    if (binoculars) {
      g.fillStyle = '#ff7a3d'; g.fillRect(fx - 3, fy - 2, 6, 3);
      for (const s of [-1, 1]) {
        blob(g, fx + s * ex, fy, 5.6, 5.6, '#ff7a3d');
        blob(g, fx + s * ex, fy, 3.6, 3.6, '#bfeaff', false);
      }
      blob(g, fx - 12, fy + 4, 3.8, 3.2, look.fur);
      blob(g, fx + 12, fy + 4, 3.8, 3.2, look.fur);
    }
  };
  const stripes = (cx, cy) => {
    if (!look.stripes) return;
    g.strokeStyle = look.dark; g.lineWidth = 2.4;
    for (const dx of [-4, 0, 4]) { g.beginPath(); g.moveTo(cx + dx, cy); g.lineTo(cx + dx * 0.8, cy + 5); g.stroke(); }
    g.strokeStyle = INK; g.lineWidth = 2.2;
  };
  if (pose === 'sit') {
    tail([10, 15, 32, 14, 26, -6]);
    blob(g, 2, 4, 14.5, 15.5, look.fur);
    blob(g, -1, 7, 8, 10, look.belly, false);
    blob(g, 12, 17, 6.5, 4, look.fur);
    blob(g, -5, 18.5, 4.5, 3.4, look.fur);
    blob(g, 3, 19, 4.5, 3.4, look.fur);
    ear(-13, -20, -10, -36, -1, -26, mood === 'hiss');
    ear(5, -26, 14, -37, 17, -19, mood === 'hiss');
    blob(g, 2, -16, 16.5, 13.5, look.fur);
    stripes(2, -29);
    face(2, -16);
  } else {
    tail(pose === 'hang' ? [-6, 14, -14, 30, -4, 34] : [-15, 6, -30, 6, -28, -10]);
    ear(-13, -9, -10, -27, -1, -16, mood === 'hiss');
    ear(1, -16, 10, -27, 13, -9, mood === 'hiss');
    blob(g, 0, 0, 18, 17, look.fur);
    blob(g, 0, 8, 10, 7.5, look.belly, false);
    stripes(0, -16);
    if (pose === 'hang') {
      blob(g, 13, -15, 5, 4, look.fur); blob(g, 17, -6, 5, 4, look.fur);
    } else {
      blob(g, -7, 16, 4.5, 3.4, look.fur);
      blob(g, 7, 16, 4.5, 3.4, look.fur);
    }
    face(0, -2);
  }
  g.restore();
}

/** The helper cat (lilac), sitting, with or without binoculars; (x, y) = where it sits. */
export function helperCat(g, x, y, o = {}) {
  kitten(g, x, y - 20, LOOKS.lilac, { flip: true, size: 1.1, ...o });
}

// ---------------------------------------------------------------- people and the dog

/** The woman of the house with the rolling pin; `angry` shakes the pin. (x, floor) = her feet. */
export function woman(g, x, floor, { angry = false, step = 0, t = 0 } = {}) {
  const shake = angry ? Math.sin(t * 22) * 0.35 : 0;
  g.save();
  g.translate(x, floor);
  ink(g, 2.4);
  shadow(g, 0, 0, 68);
  g.fillStyle = '#f2c19b';
  g.beginPath(); g.roundRect(-13 + step, -44, 9, 40, 4); g.fill(); g.stroke();
  g.beginPath(); g.roundRect(4 - step, -44, 9, 40, 4); g.fill(); g.stroke();
  g.fillStyle = '#c9304a';
  blob(g, -11 + step, -4, 10, 5, '#c9304a'); blob(g, 9 - step, -4, 10, 5, '#c9304a');
  g.lineWidth = 11; g.beginPath(); g.moveTo(20, -140); g.lineTo(40, -112); g.lineTo(24, -96); g.stroke();
  g.lineWidth = 7; g.strokeStyle = '#f2c19b'; g.stroke();
  ink(g, 2.4);
  g.fillStyle = '#e84a6f';
  g.beginPath(); g.moveTo(-22, -152); g.lineTo(22, -152); g.lineTo(42, -40); g.lineTo(-42, -40); g.closePath(); g.fill(); g.stroke();
  g.fillStyle = '#fff';
  g.beginPath(); g.moveTo(-17, -120); g.lineTo(17, -120); g.lineTo(26, -50); g.lineTo(-26, -50); g.closePath(); g.fill(); g.stroke();
  g.save();
  g.translate(-20, -142); g.rotate(-0.5 + shake);
  g.lineWidth = 11; g.beginPath(); g.moveTo(0, 0); g.lineTo(-34, -22); g.stroke();
  g.lineWidth = 7; g.strokeStyle = '#f2c19b'; g.stroke();
  ink(g, 2.4);
  g.translate(-36, -24); g.rotate(1.1);
  box(g, -26, -6, 52, 12, '#e9a466', 6);
  box(g, -38, -3, 12, 6, '#c9773a', 3); box(g, 26, -3, 12, 6, '#c9773a', 3);
  g.restore();
  g.fillStyle = '#f2c19b'; g.fillRect(-5, -166, 10, 16);
  blob(g, 0, -214, 11, 11, '#6b3b22');
  blob(g, 0, -186, 22, 22, '#f2c19b');
  g.fillStyle = '#6b3b22';
  g.beginPath(); g.arc(0, -188, 23, Math.PI * 1.02, Math.PI * 1.98); g.quadraticCurveTo(0, -196, -23, -190); g.closePath(); g.fill(); g.stroke();
  g.fillStyle = INK;
  for (const s of [-1, 1]) {
    g.beginPath(); g.arc(s * 8, -184, 2.6, 0, Math.PI * 2); g.fill();
    g.lineWidth = 3; g.beginPath(); g.moveTo(s * 13, angry ? -194 : -191); g.lineTo(s * 4, angry ? -189 : -191); g.stroke();
  }
  g.lineWidth = 2.2;
  g.fillStyle = '#7a1b2b';
  if (angry) { g.beginPath(); g.ellipse(0, -172, 6, 4.5 + Math.abs(shake) * 4, 0, 0, Math.PI * 2); g.fill(); g.stroke(); }
  else { g.beginPath(); g.moveTo(-5, -172); g.lineTo(5, -172); g.stroke(); }
  g.restore();
}

/**
 * The mean kid next door: a cap turned backwards, a striped shirt, a cheeky grin. (x, floor) = his feet.
 * @param {{ mood?: 'grin' | 'angry' | 'scared', flip?: boolean, arms?: 'down' | 'up' | 'hold', step?: number, size?: number }} o
 */
export function kid(g, x, floor, { mood = 'grin', flip = false, arms = 'down', step = 0, size = 1 } = {}) {
  g.save();
  g.translate(x, floor);
  g.scale(flip ? -size : size, size);
  ink(g, 2.4);
  shadow(g, 0, 0, 56);
  // legs, shoes
  box(g, -12 + step, -46, 10, 42, '#3b5bdb', 4);
  box(g, 2 - step, -46, 10, 42, '#3b5bdb', 4);
  blob(g, -9 + step, -4, 10, 5, '#ff5b4a'); blob(g, 9 - step, -4, 10, 5, '#ff5b4a');
  // arms
  const arm = (side, up) => {
    g.lineWidth = 10; g.strokeStyle = INK;
    g.beginPath(); g.moveTo(side * 16, -100);
    if (up) g.lineTo(side * 34, -140); else g.lineTo(side * 28, -62);
    g.stroke(); g.lineWidth = 6; g.strokeStyle = '#f2c19b'; g.stroke(); ink(g, 2.4);
  };
  arm(-1, arms === 'up'); arm(1, arms === 'up' || arms === 'hold');
  // shirt with stripes
  g.fillStyle = '#ffd23f';
  g.beginPath(); g.roundRect(-20, -112, 40, 68, 10); g.fill(); g.stroke();
  g.strokeStyle = '#ff7a3d'; g.lineWidth = 5;
  for (const y of [-98, -82, -66]) { g.beginPath(); g.moveTo(-18, y); g.lineTo(18, y); g.stroke(); }
  ink(g, 2.4);
  g.beginPath(); g.roundRect(-20, -112, 40, 68, 10); g.stroke();
  // head
  g.fillStyle = '#f2c19b'; g.fillRect(-5, -122, 10, 12);
  blob(g, 0, -140, 20, 20, '#f2c19b');
  // cap backwards
  g.fillStyle = '#e8364f';
  g.beginPath(); g.arc(0, -146, 20, Math.PI, 0); g.closePath(); g.fill(); g.stroke();
  box(g, -30, -150, 16, 6, '#e8364f', 3);
  // face
  g.fillStyle = INK;
  for (const s of [-1, 1]) { g.beginPath(); g.arc(s * 7, -138, 2.4, 0, Math.PI * 2); g.fill(); }
  g.lineWidth = 2.6;
  if (mood === 'angry') for (const s of [-1, 1]) { g.beginPath(); g.moveTo(s * 12, -146); g.lineTo(s * 3, -142); g.stroke(); }
  g.lineWidth = 2.2;
  if (mood === 'scared') { g.fillStyle = '#7a1b2b'; g.beginPath(); g.ellipse(0, -128, 4, 5, 0, 0, Math.PI * 2); g.fill(); g.stroke(); }
  else if (mood === 'angry') { g.beginPath(); g.moveTo(-6, -127); g.quadraticCurveTo(0, -131, 6, -127); g.stroke(); }
  else { g.beginPath(); g.moveTo(-7, -130); g.quadraticCurveTo(2, -123, 8, -131); g.stroke(); }
  g.fillStyle = 'rgba(200,120,80,.5)';
  for (const [fx, fy] of [[-11, -132], [-8, -134], [10, -133]]) { g.beginPath(); g.arc(fx, fy, 1.2, 0, Math.PI * 2); g.fill(); }
  g.restore();
}

/** The neighbours' dog; (x, floor) = its paws. */
export function dog(g, x, floor, { awake = false, t = 0, flip = false } = {}) {
  g.save();
  g.translate(x, floor);
  if (flip) g.scale(-1, 1);
  ink(g, 2.4);
  shadow(g, 0, 0, 80);
  const bark = awake ? Math.abs(Math.sin(t * 10)) : 0;
  if (!awake) {
    blob(g, 0, -18, 36, 18, '#c98a4b');
    blob(g, 30, -22, 15, 13, '#c98a4b');
    blob(g, 38, -16, 8, 6, '#e8b07a');
    g.beginPath(); g.moveTo(24, -24); g.lineTo(32, -24); g.stroke();
    blob(g, 22, -30, 6, 10, '#8a5a2b');
    g.font = '800 16px ui-rounded, system-ui, sans-serif'; g.fillStyle = '#fff';
    g.fillText('z', 46, -44 - (t * 10) % 10); g.fillText('z', 54, -56 - (t * 10) % 10);
  } else {
    box(g, -26, -20, 8, 20, '#c98a4b', 3); box(g, 14, -20, 8, 20, '#c98a4b', 3);
    blob(g, -2, -32, 34, 17, '#c98a4b');
    g.lineWidth = 6; g.beginPath(); g.moveTo(-34, -38); g.lineTo(-46, -56 + Math.sin(t * 20) * 4); g.stroke(); ink(g, 2.4);
    blob(g, 34, -50, 17, 15, '#c98a4b');
    blob(g, 46, -44 + bark * 3, 9, 7, '#e8b07a');
    blob(g, 26, -58, 6, 11, '#8a5a2b');
    g.fillStyle = INK; g.beginPath(); g.arc(36, -54, 2.4, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(53, -46 + bark * 3, 2.8, 0, Math.PI * 2); g.fill();
    if (bark > 0.5) { g.font = '800 18px ui-rounded, system-ui, sans-serif'; g.fillStyle = '#fff'; g.strokeStyle = INK; g.lineWidth = 4; g.strokeText('Бау!', 58, -70); g.fillText('Бау!', 58, -70); }
  }
  g.restore();
}

// ---------------------------------------------------------------- small things

/** Things that stand on a platform: (x, bottom). */
export function thing(g, kind, x, bottom, rot = 0) {
  g.save();
  g.translate(x, bottom);
  g.rotate(rot);
  ink(g);
  if (kind === 'cup') {
    g.beginPath(); g.arc(16, -19, 8, -1.3, 1.3); g.lineWidth = 6; g.stroke(); g.strokeStyle = '#fff'; g.lineWidth = 3; g.stroke(); ink(g);
    box(g, -15, -34, 30, 34, '#ffffff', [3, 3, 9, 9]);
    g.fillStyle = '#ff5b4a'; g.beginPath(); g.moveTo(0, -10); g.bezierCurveTo(-10, -16, -6, -26, 0, -20); g.bezierCurveTo(6, -26, 10, -16, 0, -10); g.fill();
  } else if (kind === 'vase') {
    g.strokeStyle = '#3c8a0f'; g.lineWidth = 3;
    for (const [hx, hy] of [[-12, -70], [1, -79], [12, -68]]) { g.beginPath(); g.moveTo(0, -42); g.quadraticCurveTo(hx * 0.3, -56, hx, hy); g.stroke(); }
    ink(g, 1.6);
    for (const [hx, hy, c] of [[-12, -70, '#ff7fb0'], [1, -79, '#ffd23f'], [12, -68, '#ff5b4a']]) blob(g, Number(hx), Number(hy), 6, 6, String(c));
    ink(g);
    g.beginPath(); g.moveTo(-9, -46); g.lineTo(9, -46); g.lineTo(7, -40); g.bezierCurveTo(20, -30, 18, -8, 10, 0);
    g.lineTo(-10, 0); g.bezierCurveTo(-18, -8, -20, -30, -7, -40); g.closePath(); g.fillStyle = '#4fb0ff'; g.fill(); g.stroke();
    g.fillStyle = '#ff7a3d'; g.fillRect(-14, -24, 28, 5);
  } else if (kind === 'jar') {
    box(g, -18, -44, 36, 44, 'rgba(220,240,255,.9)', 8);
    box(g, -20, -52, 40, 10, '#ff7a3d', 4);
    for (const [cx, cy] of [[-7, -14], [6, -22], [-4, -30], [8, -9]]) blob(g, cx, cy, 6, 5, '#c98a4b');
  } else if (kind === 'ball') {
    blob(g, 0, -14, 14, 14, '#ff5b8a');
    g.beginPath(); g.moveTo(-14, -14); g.quadraticCurveTo(0, -4, 14, -14); g.stroke();
  } else if (kind === 'books') {
    box(g, -22, -30, 12, 30, '#ff5b4a', 2); box(g, -10, -36, 12, 36, '#4fb0ff', 2); box(g, 2, -26, 10, 26, '#ffd23f', 2); box(g, 12, -32, 11, 32, '#5bc236', 2);
  } else if (kind === 'plant') {
    g.fillStyle = '#5bc236';
    for (const a of [-0.8, -0.3, 0.3, 0.8]) { g.save(); g.rotate(a); blob(g, 0, -36, 7, 16, '#5bc236'); g.restore(); }
    box(g, -14, -20, 28, 20, '#ff7a3d', 4);
  } else if (kind === 'cage') {
    g.strokeStyle = '#c9a227'; g.lineWidth = 3;
    for (let k = -24; k <= 24; k += 8) { g.beginPath(); g.moveTo(k, -6); g.lineTo(k * 0.7, -62); g.stroke(); }
    ink(g); g.beginPath(); g.arc(0, -62, 17, Math.PI, 0); g.stroke();
    box(g, -28, -8, 56, 8, '#c9a227', 3);
  } else if (kind === 'notebook') {
    box(g, -26, -8, 52, 8, '#ffffff', 2);
    box(g, -26, -14, 52, 7, '#4fb0ff', 2);
  } else if (kind === 'ruler') {
    box(g, -44, -12, 88, 12, '#ffe58a', 2);
    for (let x = -38; x <= 38; x += 8) { g.beginPath(); g.moveTo(x, -12); g.lineTo(x, x % 16 === 2 ? -5 : -8); g.lineWidth = 1.5; g.stroke(); }
  } else if (kind === 'pencil') {
    g.rotate(-0.25);
    box(g, -30, -10, 46, 10, '#ffd23f', 1);
    box(g, -40, -10, 11, 10, '#ff9db5', 3);
    g.fillStyle = '#f2c79a'; g.beginPath(); g.moveTo(16, -10); g.lineTo(30, -5); g.lineTo(16, 0); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = INK; g.beginPath(); g.moveTo(26, -6.5); g.lineTo(30, -5); g.lineTo(26, -3.5); g.closePath(); g.fill();
  } else if (kind === 'calculator') {
    box(g, -18, -44, 36, 44, '#4a5a73', 5);
    box(g, -13, -39, 26, 10, '#dfeccf', 2);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) box(g, -13 + c * 9.5, -25 + r * 7.5, 7, 5, c === 2 ? '#ffd23f' : '#eef3fa', 1.5);
  } else if (kind === 'protractor') {
    g.fillStyle = 'rgba(255,240,150,.9)';
    g.beginPath(); g.arc(0, -2, 22, Math.PI, 0); g.closePath(); g.fill(); g.stroke();
    for (let a = 0; a <= 180; a += 30) { const r = rad(a); g.beginPath(); g.moveTo(-Math.cos(r) * 22, -2 - Math.sin(r) * 22); g.lineTo(-Math.cos(r) * 16, -2 - Math.sin(r) * 16); g.stroke(); }
  }
  g.restore();
}

/** The bonus fish that floats in the air (with a little bob). */
export function fish(g, x, y, t = 0) {
  g.save();
  g.translate(x, y + Math.sin(t * 3) * 3);
  ink(g, 2);
  g.globalAlpha = 0.35; g.fillStyle = '#fff'; g.beginPath(); g.arc(0, 0, 20 + Math.sin(t * 5) * 2, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
  g.fillStyle = '#ff9a2e';
  g.beginPath(); g.moveTo(8, 0); g.lineTo(18, -8); g.lineTo(18, 8); g.closePath(); g.fill(); g.stroke();
  g.beginPath(); g.ellipse(0, 0, 12, 8, 0, 0, Math.PI * 2); g.fill(); g.stroke();
  g.fillStyle = INK; g.beginPath(); g.arc(-5, -2, 1.8, 0, Math.PI * 2); g.fill();
  g.restore();
}

/** A hanging lamp (the obstacle): (x, y) = the shade. */
export function lamp(g, x, y) {
  ink(g);
  g.beginPath(); g.moveTo(x, 0); g.lineTo(x, y - 18); g.stroke();
  g.fillStyle = '#ffd23f';
  g.beginPath(); g.moveTo(x - 24, y + 8); g.lineTo(x - 10, y - 18); g.lineTo(x + 10, y - 18); g.lineTo(x + 24, y + 8); g.closePath(); g.fill(); g.stroke();
  blob(g, x, y + 10, 6, 5, '#fff7c2');
}

// ---------------------------------------------------------------- platforms

/**
 * A platform whose top is at (x, top) and `w` wide. The look comes from the kind of place and the height.
 * @param {'in' | 'out' | 'attic'} theme
 */
/**
 * A perch at an angle (world 2): what the kitten stands on, or hangs under, when it is not on the floor.
 * (x, y) is where the kitten's paws are; `base` is the angle of the surface in degrees (0 flat, up to the right is
 * positive); `hang`: the kitten hangs under it, head down. Kinds: plank, branch, rope, beam, chandelier.
 */
export function perch(g, x, y, base, hang, kind) {
  const a = -rad(base);
  const end = (d) => ({ x: x + Math.cos(a) * d, y: y + Math.sin(a) * d });
  ink(g);
  // what holds it up: ropes and chains go to the ceiling (the top of the screen)
  if (kind === 'rope' || kind === 'chandelier') {
    g.save();
    g.strokeStyle = kind === 'rope' ? '#c9a56b' : '#7a6a58'; g.lineWidth = kind === 'rope' ? 4 : 3;
    if (kind === 'rope') for (const d of [-78, 78]) { const p = end(d); g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x, 0); g.stroke(); }
    else { g.setLineDash([6, 4]); g.beginPath(); g.moveTo(x, y - (hang ? 14 : 0)); g.lineTo(x, 0); g.stroke(); g.setLineDash([]); }
    g.restore();
  }
  g.save();
  g.translate(x, y);
  g.rotate(a);
  ink(g);
  const top = hang ? -1 : 1;   // which side of the line the body of the perch is on: under the paws, or over them when hanging
  if (kind === 'plank') {
    box(g, -62, hang ? -13 : 0, 124, 13, '#ffffff', 5);
    g.fillStyle = 'rgba(20,70,150,.18)'; g.fillRect(-58, hang ? -5 : 8, 116, 3);
  } else if (kind === 'beam') {
    box(g, -80, hang ? -22 : 0, 160, 22, '#b9773d', 4);
    g.fillStyle = INK; for (const d of [-60, 0, 60]) { g.beginPath(); g.arc(d, hang ? -11 : 11, 2.5, 0, Math.PI * 2); g.fill(); }
  } else if (kind === 'branch') {
    g.fillStyle = '#9a5b2e';
    g.beginPath(); g.moveTo(-78, 0); g.lineTo(78, 0); g.lineTo(70, 7 * top); g.lineTo(-78, 14 * top); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#6cc04a';
    for (const [d, r] of [[60, 13], [-40, 10], [8, 9]]) { g.beginPath(); g.ellipse(d, -10 * top, r, r * 0.7, 0, 0, Math.PI * 2); g.fill(); g.stroke(); }
  } else if (kind === 'rope') {
    g.strokeStyle = INK; g.lineWidth = 9; g.lineCap = 'round';
    g.beginPath(); g.moveTo(-80, 3 * top); g.lineTo(80, 3 * top); g.stroke();
    g.strokeStyle = '#e2c084'; g.lineWidth = 5; g.stroke();
  } else {
    // chandelier: a golden bar with little lamps on the far side from the kitten
    box(g, -70, hang ? -12 : 0, 140, 12, '#ffd23f', 6);
    for (const d of [-55, -18, 18, 55]) {
      const ly = hang ? -26 : 26;
      g.fillStyle = '#fff6c2'; g.beginPath(); g.arc(d, ly, 8, 0, Math.PI * 2); g.fill(); g.stroke();
    }
  }
  g.restore();
}

export function platform(g, x, top, w, theme, style = 'auto') {
  const h = FLOOR_Y - top;
  ink(g);
  if (h < 8) {
    // on the floor: a little rug or a patch of grass
    g.fillStyle = theme === 'out' ? '#7fd36b' : '#ffd23f';
    g.beginPath(); g.ellipse(x, FLOOR_Y + 4, w / 2, 7, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    return;
  }
  const kind = style !== 'auto' ? style
    : theme === 'attic' ? 'beam'
      : theme === 'out' ? (h < 70 ? 'crate' : h < 150 ? 'fencepost' : 'branch')
        : (h < 70 ? 'stool' : h < 150 ? 'cabinet' : 'shelf');
  if (kind === 'stool') {
    shadow(g, x, FLOOR_Y, w);
    box(g, x - w / 2 + 8, top + 6, 9, h - 6, '#c9773a', 3); box(g, x + w / 2 - 17, top + 6, 9, h - 6, '#c9773a', 3);
    box(g, x - w / 2, top - 4, w, 12, '#ffd23f', 5);
  } else if (kind === 'cabinet') {
    shadow(g, x, FLOOR_Y, w + 10);
    box(g, x - w / 2, top, w, h, '#ffffff', 8);
    g.fillStyle = '#d9e9fb'; g.fillRect(x - w / 2 + 4, top + h / 2, w - 8, 3);
    box(g, x - 6, top + h * 0.25 - 3, 12, 6, '#ff7a3d', 3); box(g, x - 6, top + h * 0.72 - 3, 12, 6, '#ff7a3d', 3);
  } else if (kind === 'shelf') {
    g.fillStyle = 'rgba(20,70,150,.25)'; g.fillRect(x - w / 2 + 4, top + 12, w, 6);
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(x - w / 4, top + 10); g.lineTo(x + w / 6, top + 10); g.lineTo(x - w / 4, top + 46); g.closePath(); g.fill(); g.stroke();
    box(g, x - w / 2, top - 2, w, 13, '#ffffff', 6);
  } else if (kind === 'fridge') {
    shadow(g, x, FLOOR_Y, w + 10);
    box(g, x - w / 2, top, w, h, '#ffffff', 16);
    g.strokeStyle = '#b8cde4'; g.lineWidth = 3; g.beginPath(); g.moveTo(x - w / 2 + 4, top + 70); g.lineTo(x + w / 2 - 4, top + 70); g.stroke(); ink(g);
    box(g, x - w / 2 + 10, top + 24, 8, 34, '#b8cde4', 4);
  } else if (kind === 'crate') {
    shadow(g, x, FLOOR_Y, w);
    box(g, x - w / 2, top, w, h, '#e9a466', 3);
    g.beginPath(); g.moveTo(x - w / 2, top); g.lineTo(x + w / 2, FLOOR_Y); g.moveTo(x + w / 2, top); g.lineTo(x - w / 2, FLOOR_Y); g.stroke();
  } else if (kind === 'fencepost') {
    box(g, x - 10, top, 20, h, '#ffffff', 3);
    box(g, x - w / 2, top - 6, w, 12, '#e9a466', 4);
  } else if (kind === 'branch') {
    // a trunk from the ground and a branch out to the platform
    const side = x < GW / 2 ? -1 : 1;
    const tx = x + side * (w / 2 + 16);
    box(g, tx - 14, top - 30, 28, FLOOR_Y - top + 30, '#9a5b2e', 6);
    g.fillStyle = '#5bc236'; blob(g, tx, top - 60, 54, 40, '#5bc236'); blob(g, tx - side * 30, top - 40, 34, 26, '#6fd14a');
    box(g, x - w / 2, top - 4, w + 18, 12, '#b56e36', 6);
  } else if (kind === 'beam') {
    g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(x - w / 2 + 4, top + 14, w, 5);
    box(g, x - w / 2, top - 2, w, 16, '#b56e36', 3);
    g.strokeStyle = 'rgba(80,40,10,.4)'; g.beginPath(); g.moveTo(x - w / 2 + 6, top + 6); g.lineTo(x + w / 2 - 6, top + 6); g.stroke();
  } else if (kind === 'roof') {
    g.fillStyle = '#ff5b4a'; g.beginPath(); g.moveTo(x - w / 2 - 14, top + 30); g.lineTo(x, top - 6); g.lineTo(x + w / 2 + 14, top + 30); g.closePath(); g.fill(); g.stroke();
    box(g, x - w / 2 + 8, top + 30, w - 16, FLOOR_Y - top - 30, '#c98a4b', 3);
  } else if (kind === 'treehouse') {
    box(g, x - 10, top + 50, 20, FLOOR_Y - top - 50, '#9a5b2e', 6);
    blob(g, x, top - 30, 110, 60, '#5bc236');
    box(g, x - w / 2, top - 2, w, 14, '#b56e36', 4);
    box(g, x - w / 2 + 6, top - 64, w - 12, 62, '#e9a466', 4);
    g.fillStyle = '#ff5b4a'; g.beginPath(); g.moveTo(x - w / 2 - 6, top - 62); g.lineTo(x, top - 100); g.lineTo(x + w / 2 + 6, top - 62); g.closePath(); g.fill(); g.stroke();
    box(g, x - 14, top - 46, 28, 30, '#5a3a20', 3);
  }
}

// ---------------------------------------------------------------- backgrounds

function cloud(g, x, y, s) {
  const puffs = [[-30, 6, 20], [-8, -8, 26], [20, -2, 22], [40, 8, 16], [4, 10, 22]];
  g.fillStyle = 'rgba(30,90,170,.18)';
  for (const [px, py, r] of puffs) { g.beginPath(); g.arc(x + px * s, y + (py + 6) * s, r * s, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = '#ffffff';
  for (const [px, py, r] of puffs) { g.beginPath(); g.arc(x + px * s, y + py * s, r * s, 0, Math.PI * 2); g.fill(); }
}

function wallTiles(g, top, color = 'rgba(255,255,255,.12)') {
  g.strokeStyle = color; g.lineWidth = 2;
  for (let y = top; y < FLOOR_Y; y += 34) { g.beginPath(); g.moveTo(-OX, y); g.lineTo(W, y); g.stroke(); }
  for (let y = top, k = 0; y < FLOOR_Y; y += 34, k++) for (let x = (k % 2) * 34 - 136; x < W; x += 68) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 34); g.stroke(); }
}

function windowFrame(g, x, y, w, h, night = false) {
  g.fillStyle = 'rgba(20,70,150,.25)'; g.beginPath(); g.roundRect(x + 6, y + 10, w, h, 18); g.fill();
  g.fillStyle = '#fff'; g.beginPath(); g.roundRect(x - 10, y - 10, w + 20, h + 20, 22); g.fill();
  const sky = g.createLinearGradient(0, y, 0, y + h);
  sky.addColorStop(0, night ? '#2b3a8a' : '#9fdcff'); sky.addColorStop(1, night ? '#5b5fc7' : '#d9f2ff');
  g.fillStyle = sky; g.beginPath(); g.roundRect(x, y, w, h, 14); g.fill();
  g.save(); g.beginPath(); g.roundRect(x, y, w, h, 14); g.clip();
  if (!night) { cloud(g, x + w * 0.3, y + h * 0.35, 0.7); cloud(g, x + w * 0.75, y + h * 0.7, 0.55); }
  else { g.fillStyle = '#fff7c2'; g.beginPath(); g.arc(x + w * 0.7, y + h * 0.3, 14, 0, Math.PI * 2); g.fill(); }
  g.restore();
  g.fillStyle = '#fff';
  g.fillRect(x + w / 2 - 4, y, 8, h); g.fillRect(x, y + h / 2 - 4, w, 8);
}

function picture(g, x, y, w, h, fill) {
  g.fillStyle = 'rgba(20,70,150,.25)'; g.fillRect(x + 4, y + 6, w, h);
  g.fillStyle = '#fff'; g.fillRect(x - 6, y - 6, w + 12, h + 12);
  g.fillStyle = fill; g.fillRect(x, y, w, h);
}

function door(g, x, w, h, fill = '#ffffff') {
  const top = FLOOR_Y - h;
  g.fillStyle = 'rgba(20,70,150,.25)'; g.fillRect(x + 6, top + 6, w, h - 6);
  ink(g); box(g, x, top, w, h, fill, 6);
  g.fillStyle = 'rgba(0,0,0,.06)'; g.fillRect(x + 12, top + 16, w - 24, h * 0.35); g.fillRect(x + 12, top + h * 0.5, w - 24, h * 0.4);
  blob(g, x + w - 18, top + h * 0.52, 5, 5, '#ffd23f');
}

function floorBoards(g, colors = ['#ff8a4c', '#f26b2b', '#d8521c']) {
  const floor = g.createLinearGradient(0, FLOOR_Y, 0, H);
  floor.addColorStop(0, colors[0]); floor.addColorStop(0.2, colors[1]); floor.addColorStop(1, colors[2]);
  g.fillStyle = floor; g.fillRect(-OX, FLOOR_Y, W, H - FLOOR_Y);
  g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(-OX, FLOOR_Y, W, 4);
  g.strokeStyle = 'rgba(120,40,10,.25)'; g.lineWidth = 2;
  for (let x = -OX - 60; x < W; x += 70) { g.beginPath(); g.moveTo(x, H); g.lineTo(x + 40, FLOOR_Y + 4); g.stroke(); }
}

function wall(g, top, bottom) {
  const grad = g.createLinearGradient(0, 0, 0, FLOOR_Y);
  grad.addColorStop(0, top); grad.addColorStop(1, bottom);
  g.fillStyle = grad; g.fillRect(-OX, 0, W, FLOOR_Y);
}

function outdoors(g, { dusk = false, fence = false, house = '', grass = '#5bc236' } = {}) {
  const sky = g.createLinearGradient(0, 0, 0, FLOOR_Y);
  sky.addColorStop(0, dusk ? '#ff9f6b' : '#5cbcff'); sky.addColorStop(1, dusk ? '#ffd9a0' : '#cdeeff');
  g.fillStyle = sky; g.fillRect(-OX, 0, W, FLOOR_Y);
  cloud(g, 160, 90, 1); cloud(g, 620, 60, 0.8); cloud(g, 860, 130, 0.6);
  g.fillStyle = dusk ? '#c9a06a' : '#9be07f';
  g.beginPath(); g.ellipse(120, FLOOR_Y + 30, 440, 120, 0, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.ellipse(820, FLOOR_Y + 40, 520, 140, 0, 0, Math.PI * 2); g.fill();
  if (house) {
    ink(g);
    const hx = house === 'left' ? 40 : 640;
    box(g, hx, 230, 280, FLOOR_Y - 230, '#ff8fa3', 4);
    g.fillStyle = '#c9304a'; g.beginPath(); g.moveTo(hx - 20, 236); g.lineTo(hx + 140, 140); g.lineTo(hx + 300, 236); g.closePath(); g.fill(); g.stroke();
    windowFrame(g, hx + 40, 280, 70, 60); windowFrame(g, hx + 170, 280, 70, 60);
  }
  if (fence) {
    ink(g, 2);
    for (let x = 10 - 132; x < W; x += 44) {
      g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(x, FLOOR_Y); g.lineTo(x, 372); g.lineTo(x + 15, 356); g.lineTo(x + 30, 372); g.lineTo(x + 30, FLOOR_Y); g.closePath(); g.fill(); g.stroke();
    }
    g.fillStyle = '#ffffff'; g.fillRect(-OX, 392, W, 12); g.fillRect(-OX, 440, W, 12);
  }
  g.fillStyle = grass; g.fillRect(-OX, FLOOR_Y, W, H - FLOOR_Y);
  g.fillStyle = 'rgba(255,255,255,.3)'; g.fillRect(-OX, FLOOR_Y, W, 4);
  g.strokeStyle = 'rgba(30,110,30,.4)'; g.lineWidth = 2;
  for (let x = 6 - 108; x < W; x += 18) { g.beginPath(); g.moveTo(x, FLOOR_Y + 30); g.lineTo(x + 4, FLOOR_Y + 20); g.stroke(); }
}

/** The places: [name in Bulgarian, theme for the platforms, painter]. */
export const PLACES = {
  kids: { name: 'Детската стая', theme: 'in', paint(g) {
    wall(g, '#a99bff', '#7a6cf0');
    g.fillStyle = 'rgba(255,255,255,.35)';
    for (const [x, y] of [[80, 60], [260, 140], [520, 70], [700, 160], [880, 80], [400, 250], [150, 300], [820, 300]]) {
      g.beginPath(); for (let k = 0; k < 10; k++) { const r = k % 2 ? 4 : 10; g.lineTo(x + Math.cos(k * Math.PI / 5 - Math.PI / 2) * r, y + Math.sin(k * Math.PI / 5 - Math.PI / 2) * r); } g.closePath(); g.fill();
    }
    windowFrame(g, 380, 60, 200, 150);
    floorBoards(g, ['#ffb06b', '#f2934a', '#d8742c']);
  } },
  living: { name: 'Холът', theme: 'in', paint(g) {
    wall(g, '#5cbcff', '#2f8fe8');
    wallTiles(g, 320);
    windowFrame(g, 360, 56, 230, 160);
    picture(g, 120, 90, 90, 64, '#ffd23f');
    picture(g, 760, 110, 70, 90, '#5bc236');
    floorBoards(g);
  } },
  hall: { name: 'Коридорът', theme: 'in', paint(g) {
    wall(g, '#4fd1c5', '#2aa89c');
    wallTiles(g, 330, 'rgba(255,255,255,.14)');
    door(g, 120, 110, 230); door(g, 430, 110, 230, '#ffd23f'); door(g, 740, 110, 230);
    picture(g, 300, 120, 70, 50, '#ff7fb0'); picture(g, 610, 110, 60, 70, '#ffffff');
    floorBoards(g);
  } },
  kitchen: { name: 'Кухнята', theme: 'in', paint(g) {
    wall(g, '#5cbcff', '#2f8fe8');
    wallTiles(g, 300);
    windowFrame(g, 330, 52, 230, 170);
    g.fillStyle = '#ff7a3d'; g.beginPath(); g.roundRect(306, 228, 278, 12, 6); g.fill();
    // a clock
    g.fillStyle = '#ff7a3d'; g.beginPath(); g.arc(240, 170, 38, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.arc(240, 170, 30, 0, Math.PI * 2); g.fill();
    ink(g, 4); g.beginPath(); g.moveTo(240, 170); g.lineTo(240, 150); g.moveTo(240, 170); g.lineTo(258, 170); g.stroke();
    floorBoards(g);
  } },
  front: { name: 'Входната врата', theme: 'in', paint(g) {
    wall(g, '#4fd1c5', '#2aa89c');
    wallTiles(g, 330, 'rgba(255,255,255,.14)');
    door(g, 640, 150, 270, '#c9304a');
    picture(g, 200, 110, 80, 60, '#ffd23f');
    floorBoards(g);
  } },
  garden: { name: 'Градината', theme: 'out', paint(g) { outdoors(g, { house: 'left' }); } },
  fence: { name: 'Оградата', theme: 'out', paint(g) { outdoors(g, { fence: true }); } },
  yard: { name: 'Дворът с кучето', theme: 'out', paint(g) {
    outdoors(g, { house: 'right' });
    ink(g);
    // the doghouse
    box(g, 60, 390, 110, FLOOR_Y - 390, '#ff7a3d', 4);
    g.fillStyle = '#c9304a'; g.beginPath(); g.moveTo(48, 396); g.lineTo(115, 346); g.lineTo(182, 396); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#3a2219'; g.beginPath(); g.arc(115, FLOOR_Y, 26, Math.PI, 0); g.fill();
  } },
  nroom: { name: 'Стаята на хлапето', theme: 'in', paint(g) {
    wall(g, '#ff8fa3', '#e8566f');
    wallTiles(g, 320, 'rgba(255,255,255,.14)');
    windowFrame(g, 600, 70, 200, 140);
    picture(g, 140, 100, 110, 70, '#2b2b2b');
    g.font = '800 26px ui-rounded, system-ui, sans-serif'; g.fillStyle = '#ff5b4a'; g.fillText('НЕ ВЛИЗАЙ!', 128, 146);
    floorBoards(g, ['#c9a06a', '#a9824f', '#8a6638']);
  } },
  nhall: { name: 'Коридорът на съседите', theme: 'in', paint(g) {
    wall(g, '#ffb35c', '#f08a24');
    wallTiles(g, 330, 'rgba(255,255,255,.16)');
    door(g, 100, 110, 230, '#ffffff'); door(g, 720, 110, 230, '#ffffff');
    picture(g, 420, 100, 120, 80, '#4fb0ff');
    floorBoards(g, ['#c9a06a', '#a9824f', '#8a6638']);
  } },
  attic: { name: 'Таванът', theme: 'attic', paint(g) {
    wall(g, '#6b4f9a', '#3d2c63');
    ink(g, 3);
    g.fillStyle = '#8a5a2b';
    // the roof beams: triangles
    for (const [a, b] of [[-OX, 480], [480, GW + OX]]) {
      g.strokeStyle = '#b56e36'; g.lineWidth = 14;
      g.beginPath(); g.moveTo(a, FLOOR_Y); g.lineTo((a + b) / 2, 30); g.lineTo(b, FLOOR_Y); g.stroke();
    }
    g.strokeStyle = 'rgba(255,255,255,.08)'; g.lineWidth = 2;
    for (let x = 30 - 120; x < W; x += 60) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, FLOOR_Y); g.stroke(); }
    windowFrame(g, 440, 60, 80, 70, true);
    floorBoards(g, ['#8a6638', '#6b4f2a', '#4f3a1e']);
  } },
  tree: { name: 'Дървото и стълбът', theme: 'out', paint(g) { outdoors(g, { dusk: true }); } },
  shed: { name: 'Бараката', theme: 'out', paint(g) {
    outdoors(g, { dusk: true, fence: true });
  } },
  treehouse: { name: 'Къщичката на дървото', theme: 'out', paint(g) { outdoors(g, { dusk: true }); } },
};

/** The plumb-free angle mark: an arc from the ground (forward) up to `angle`, a square at 90°. */
export function angleArc(g, x, y, angle, { r = 44, color = '#ffd23f', fill = 'rgba(255,210,63,.4)', ground = 96 } = {}) {
  g.save();
  g.lineCap = 'round';
  g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 2; g.setLineDash([6, 6]);
  g.beginPath(); g.moveTo(x - ground * 0.4, y); g.lineTo(x + ground, y); g.stroke();
  g.setLineDash([]);
  const a = Math.round(angle);
  if (a === 90) {
    g.fillStyle = fill; g.strokeStyle = color; g.lineWidth = 3;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + 24, y); g.lineTo(x + 24, y - 24); g.lineTo(x, y - 24); g.closePath(); g.fill(); g.stroke();
  } else {
    g.fillStyle = fill;
    g.beginPath(); g.moveTo(x, y); g.arc(x, y, r, 0, -rad(a), true); g.closePath(); g.fill();
    g.strokeStyle = color; g.lineWidth = 3.5;
    g.beginPath(); g.arc(x, y, r, 0, -rad(a), true); g.stroke();
  }
  g.strokeStyle = '#fff'; g.lineWidth = 2.5; g.setLineDash([8, 7]);
  g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(rad(a)) * 92, y - Math.sin(rad(a)) * 92); g.stroke();
  g.setLineDash([]);
  g.restore();
}

/** Text with a blue outline, popping in for the first 0.4 s (`t` = seconds since it appeared). */
export function popText(g, text, x, y, size, t = 1, stroke = '#1b5fb0') {
  const pop = 1 + Math.max(0, 0.4 - t) * 1.5;
  g.save();
  g.translate(x, y - Math.min(t, 1) * 14);
  g.scale(pop, pop);
  g.font = `800 ${size}px "Baloo 2", ui-rounded, "Arial Rounded MT Bold", system-ui, sans-serif`;
  g.textAlign = 'center';
  g.lineJoin = 'round';
  g.lineWidth = size / 4; g.strokeStyle = stroke; g.strokeText(text, 0, 0);
  g.fillStyle = '#fff'; g.fillText(text, 0, 0);
  g.restore();
}

export { rad, clamp, ease, box, blob, ink, cloud, windowFrame };
