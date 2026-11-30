// The level editor: a scene (background, items with physics, solids drawn over the background, a camera the size of the
// game's screen), the kitten's goals in order, bonuses, and a play mode with the kitten. Everything is saved through
// server.py into ../scenes/.

import * as pl from './vendor/planck.mjs';
import { outlineFromAlpha, pointInPolygon, simplifyLine, convexPieces, selfIntersects } from './shapes.js';
import { PPM, SHARD_LIFE, SHARD_FADE, targetKind, starsOf, goalsOf, buildWorld, piecesOf, itemScale, settled, solidPoints, holdOf, nailOf, NAIL_GRIP, SWING } from './play.js';
import { ICONS } from './vendor/icons.js';
import { SAY, NARRATOR, newFlow, hasDone, sayTime, createRunner } from './flow.js';
import { GUIDE, TOUR } from './help.js';
import { INPUTS, CONDS, angleRange, solveJump, createTaskRunner } from './tasks.js';
import { sfx, startMusic, stopMusic, isMuted, setMuted } from './audio.js';

const CAMERA = { w: 1170, h: 540 };   // the game's screen (app/draw.js)
const DATA = '../scenes/';
const $ = (s, root = document) => /** @type {HTMLElement} */ (root.querySelector(s));
const $$ = (s, root = document) => /** @type {HTMLElement[]} */ ([...root.querySelectorAll(s)]);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;
const round = (v, n = 1) => Math.round(v * 10 ** n) / 10 ** n;
const uid = (p) => p + Math.random().toString(36).slice(2, 8);

/** Puts the Lucide picture into every [data-icon] element that has none yet. */
function icons(root = document) {
  for (const el of $$('[data-icon]', root)) {
    if (el.querySelector('svg')) continue;
    el.insertAdjacentHTML('afterbegin', ICONS[el.dataset.icon || ''] || '');
  }
}
/** A new element with one icon in it. */
const icon = (name) => { const el = document.createElement('span'); el.dataset.icon = name; el.innerHTML = ICONS[name] || ''; return el; };

const stage = $('[data-stage]');
const canvas = /** @type {HTMLCanvasElement} */ ($('[data-canvas]'));
const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
const panel = $('[data-panel]');
const help = $('[data-help]');

// ---------------------------------------------------------------- state
/** @type {{ items: any[], backgrounds: any[] }} */
let library = { items: [], backgrounds: [], characters: [], overlayItems: [] };
let scene = blankScene();
/** @type {{ id: string, name: string }[]} */
let sceneList = [];
/** @type {null | { kind: 'placed' | 'solid' | 'kitten' | 'camera' | 'item' | 'scene', id?: string }} */
let sel = null;
let tool = 'select';
let mode = 'edit';
let space = 'scene';                  // the work place: the scene, or the items
/** @type {null | (() => void)} closes the item being edited, if any */
let closeEditor = null;
const view = { z: 1, x: 0, y: 0, touched: false };    // screen = (world - x) * z; touched: moved by hand
let dirty = false;
const undoStack = [];
const redoStack = [];
const opts = { gravity: true, bodies: false };
try { Object.assign(opts, JSON.parse(localStorage.getItem('ak-editor-opts') || '{}')); } catch { /* defaults */ }

function blankScene() {
  return {
    id: null,
    name: 'Нова сцена',
    description: '',
    w: CAMERA.w,
    h: CAMERA.h,
    color: '#f7f8fc',
    background: null,
    gravity: 14,
    edges: { left: true, right: true, bottom: true, top: false },
    kitten: { x: 140, y: CAMERA.h - 70, size: 1, bounce: 0.02, weight: 1 },
    placed: [],
    solids: [],
    characters: [],                     // { id, character, x, y (the feet), scale, flip, state }
    overlays: [],                       // pictures fixed to the screen (see drawOverlays)
    // camera: { x, y } where the level starts; always the game's screen, 1:1. Without it the start view is around the kitten.
  };
}

/** The camera frame in scene pixels: the game's screen, 1:1, kept inside the scene (centred when the scene is smaller). */
function cameraOf(s = scene) {
  const c = s.camera || {};
  const { w, h } = CAMERA;
  const fit = (pos, len, world) => (world <= len ? (world - len) / 2 : clamp(pos, 0, world - len));
  return { x: fit(c.x ?? s.kitten.x - w / 2, w, s.w), y: fit(c.y ?? s.kitten.y - h / 2, h, s.h), w, h };
}
function setCamera(next) {
  const c = { ...cameraOf(), ...next };
  scene.camera = { x: round(c.x), y: round(c.y) };
}

// ---------------------------------------------------------------- server
/** The published copy (GitHub Pages) has no server: the levels are read from the files publish.sh puts there, and nothing is saved. */
let readOnly = false;
let playerOnly = false;   // opened by a ?play link: only the game, no way back to editing
async function api(method, path, body, type = 'application/json') {
  if (readOnly) {
    if (method !== 'GET') throw new Error('тук само се разглежда и играе, промените не се записват');
    const file = path === 'scenes' || path === 'library' || path === 'levels' ? path + '.json' : path.replace(/^scenes\//, '') + '.json';
    const res = await fetch(DATA + file);
    if (!res.ok) throw new Error(`${file}: ${res.status}`);
    return res.json();
  }
  const res = await fetch('/api/' + path, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': type },
    body: body === undefined ? undefined : type === 'application/json' ? JSON.stringify(body) : body,
  });
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

let libraryTimer = 0;
function saveLibrary() {
  clearTimeout(libraryTimer);
  libraryTimer = setTimeout(async () => {
    try { await api('PUT', 'library', library); flash('Предметите и фоновете са запазени'); } catch (e) { flash('Не се запази: ' + e.message, true); }
  }, 300);
}

// the order the levels are played in (scene ids), kept in scenes/levels.json: "Следващо ниво" after "Браво!" goes along it
/** @type {string[]} */
let levelOrder = [];
/** The levels in order (only scenes that are there). */
const levels = () => levelOrder.filter((id) => sceneList.some((s) => s.id === id));
function saveLevels() {
  levelOrder = levels();
  api('PUT', 'levels', { order: levelOrder }).catch((e) => flash('Редът на нивата не се запази: ' + e.message, true));
  renderSceneList();
  renderPanel();
}
/** A scene saved for the first time goes to the end of the order. */
function addToLevels(id) { if (!levelOrder.includes(id)) { levelOrder.push(id); saveLevels(); } }
/** Moves the open level in the order: ±1 a place, ±Infinity to the start or the end; null takes it out. */
function moveLevel(dir) {
  const list = levels().filter((id) => id !== scene.id);
  if (dir !== null) {
    const i = levels().indexOf(scene.id);
    list.splice(clamp(i < 0 ? list.length : i + dir, 0, list.length), 0, scene.id);
  }
  levelOrder = list;
  saveLevels();
}
async function nextLevel() {
  const next = levels()[levels().indexOf(scene.id) + 1];
  if (!next) return;
  stopPlay();
  await openScene(next);
  if (scene.id === next) startPlay();
}

async function saveScene() {
  const isNew = !scene.id || !sceneList.some((s) => s.id === scene.id);
  if (!scene.id) scene.id = uniqueId(slug(scene.name) || 'scene', [...sceneList.map((s) => s.id), 'library', 'levels']);   // not a scene file
  try {
    await api('PUT', 'scenes/' + scene.id, scene);
    dirty = false;
    sceneList = await api('GET', 'scenes');
    if (isNew) addToLevels(scene.id);
    renderSceneList();
    try { localStorage.setItem('ak-editor-scene', scene.id); } catch { /* fine */ }
    flash('Сцената е запазена');
  } catch (e) {
    flash('Не се запази: ' + e.message, true);
  }
}

const PICTURES = 'image/png,image/jpeg,image/webp';
const isPicture = (f) => PICTURES.split(',').includes(f.type) || /\.(png|jpe?g|webp)$/i.test(f.name);
/** Uploads a picture; a JPG or WebP is turned into a PNG first, the server keeps only PNGs. */
async function uploadPng(file) {
  let bytes = await file.arrayBuffer();
  const sig = new Uint8Array(bytes, 0, 4);
  if (!(sig[0] === 0x89 && sig[1] === 0x50 && sig[2] === 0x4e && sig[3] === 0x47)) {
    const bmp = await createImageBitmap(file);
    const c = document.createElement('canvas');
    c.width = bmp.width;
    c.height = bmp.height;
    c.getContext('2d').drawImage(bmp, 0, 0);
    const png = await new Promise((res) => c.toBlob(res, 'image/png'));
    if (!png) throw new Error('картинката не се отвори');
    bytes = await png.arrayBuffer();
  }
  const name = file.name.replace(/\.(jpe?g|webp)$/i, '.png');
  const { path } = await api('POST', 'images?name=' + encodeURIComponent(name), bytes, 'image/png');
  return path;
}

// ---------------------------------------------------------------- a level as a folder (.zip): <name>/level.json, library.json (what it uses), images/
const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
/** A .zip with the files stored as they are (the PNGs are compressed already). files: [path, bytes][] */
function zip(files) {
  const d = new Date();
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  const parts = [];
  const dir = [];
  let off = 0;
  for (const [path, data] of files) {
    const name = new TextEncoder().encode(path);
    const crc = crc32(data);
    // the fields both headers share: version 2.0, UTF-8 names, stored, time, date, crc, sizes, name length
    const common = (v, at) => { v.setUint16(at, 20, true); v.setUint16(at + 2, 0x0800, true); v.setUint16(at + 6, time, true); v.setUint16(at + 8, date, true); v.setUint32(at + 10, crc, true); v.setUint32(at + 14, data.length, true); v.setUint32(at + 18, data.length, true); v.setUint16(at + 22, name.length, true); };
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    common(local, 4);
    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    common(central, 6);
    central.setUint32(42, off, true);
    parts.push(local, name, data);
    dir.push(central, name);
    off += 30 + name.length + data.length;
  }
  const size = dir.reduce((s, x) => s + x.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, off, true);
  return new Blob([...parts, ...dir, end], { type: 'application/zip' });
}
/** The files in a .zip (ours, or one made by Finder, which compresses): path → bytes. */
async function unzip(buf) {
  const v = new DataView(buf);
  const u8 = new Uint8Array(buf);
  let e = buf.byteLength - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('това не е .zip');
  const out = new Map();
  let p = v.getUint32(e + 16, true);
  for (let i = v.getUint16(e + 10, true); i > 0; i--) {
    const method = v.getUint16(p + 10, true);
    const size = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true);
    const at = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    if (name.endsWith('/') || name.startsWith('__MACOSX/')) continue;
    const start = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true);
    const raw = u8.subarray(start, start + size);
    if (method === 0) out.set(name, raw);
    else if (method === 8) out.set(name, new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()));
    else throw new Error('не мога да разкомпресирам ' + name);
  }
  return out;
}
const LIBRARY_KINDS = ['items', 'backgrounds', 'characters', 'overlayItems'];
/** The library entries a level names (placed things, background, characters, overlays, events), only those. */
function usedLibrary(sc) {
  const named = new Set();
  JSON.stringify(sc, (k, v) => { if (typeof v === 'string') named.add(v); return v; });
  return Object.fromEntries(LIBRARY_KINDS.map((kind) => [kind, (library[kind] || []).filter((x) => named.has(x.id))]));
}
const picturesIn = (data) => [...new Set(JSON.stringify(data).match(/images\/[^"]+?\.png/g) || [])];
/** Downloads the level as it is now (saved or not) as a folder in a .zip, with the pictures it needs. */
async function exportLevel() {
  const folder = scene.id || slug(scene.name) || 'level';
  const lib = usedLibrary(scene);
  const text = (data) => new TextEncoder().encode(JSON.stringify(data, null, 2));
  const files = [[`${folder}/level.json`, text(scene)], [`${folder}/library.json`, text(lib)]];
  for (const path of picturesIn(lib)) {
    const res = await fetch(DATA + path);
    if (!res.ok) throw new Error(`${path}: ${res.status}`);
    files.push([`${folder}/${path}`, new Uint8Array(await res.arrayBuffer())]);
  }
  const a = h('a', { href: URL.createObjectURL(zip(files)), download: folder + '.zip' });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  flash(`Изтеглено: ${folder}.zip (${files.length - 2} картинки)`);
}
/** Opens a level from such a .zip as a new scene. What the library has already (the same id) stays as it is; the rest is added with its pictures. */
async function importLevel(file) {
  if (readOnly) throw new Error('тук нищо не се записва, отвори го в редактора на компютъра');
  if (dirty && !confirm('Има незапазени промени в тази сцена. Да ги загубя ли?')) return;
  const files = await unzip(await file.arrayBuffer());
  const levelPath = [...files.keys()].find((n) => /(^|\/)level\.json$/.test(n));
  if (!levelPath) throw new Error('в папката няма level.json');
  const base = levelPath.slice(0, -'level.json'.length);
  const read = (n) => JSON.parse(new TextDecoder().decode(files.get(base + n)));
  const level = read('level.json');
  const lib = files.has(base + 'library.json') ? read('library.json') : {};
  const moved = new Map();                               // picture path in the folder → its path here (the server may rename it)
  let added = 0;
  for (const kind of LIBRARY_KINDS) {
    for (const x of lib[kind] || []) {
      if ((library[kind] ||= []).some((y) => y.id === x.id)) continue;
      for (const path of picturesIn(x)) {
        const bytes = files.get(base + path);
        if (bytes && !moved.has(path)) moved.set(path, await uploadPng(new File([bytes], path.split('/').pop(), { type: 'image/png' })));
      }
      library[kind].push(JSON.parse(JSON.stringify(x).replace(/images\/[^"]+?\.png/g, (path) => moved.get(path) || path)));
      added++;
    }
  }
  if (added) saveLibrary();
  // always a new scene, never over one that is there
  const id = uniqueId(slug(level.name) || 'scene', [...sceneList.map((s) => s.id), 'library', 'levels']);
  await api('PUT', 'scenes/' + id, { ...level, id });
  sceneList = await api('GET', 'scenes');
  addToLevels(id);
  dirty = false;
  await openScene(id);
  flash(`Отворено: „${level.name}“` + (added ? ` (${added} нови в библиотеката)` : ''));
}
function pickLevel() {
  const input = h('input', { type: 'file', accept: '.zip,application/zip', hidden: true });
  input.addEventListener('change', () => { const f = input.files?.[0]; input.remove(); if (f) importLevel(f).catch((e) => flash('Не се отвори: ' + e.message, true)); });
  document.body.append(input);
  input.click();
}

const TR = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sht', ъ: 'a', ь: 'y', ю: 'yu', я: 'ya' };
function slug(text) {
  return [...String(text).toLowerCase()].map((c) => TR[c] ?? c).join('').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
}
function uniqueId(base, taken) {
  let id = base || 'x';
  for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`;
  return id;
}

// ---------------------------------------------------------------- pictures
const images = new Map();
function img(path) {
  if (!path) return null;
  if (!images.has(path)) {
    const im = new Image();
    im.src = DATA + path;
    im.onload = () => { renderLibrary(); };
    images.set(path, im);
  }
  const im = images.get(path);
  return im.complete && im.naturalWidth ? im : null;
}
async function loadImage(path) {
  img(path);
  const im = images.get(path);
  if (!im.complete || !im.naturalWidth) await im.decode();
  return im;
}
const alphaCache = new Map();
async function alphaOf(path) {
  if (alphaCache.has(path)) return alphaCache.get(path);
  const im = await loadImage(path);
  const w = im.naturalWidth;
  const h = im.naturalHeight;
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
  const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d', { willReadFrequently: true }));
  g.drawImage(im, 0, 0);
  const data = g.getImageData(0, 0, w, h).data;
  const alpha = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) alpha[i] = data[i * 4 + 3];
  const out = { alpha, w, h };
  alphaCache.set(path, out);
  return out;
}

const kitten = { atlas: new Image(), frames: /** @type {Record<string, any>} */ ({}) };
kitten.atlas.src = 'kitten/sprites.png';
fetch('kitten/sprites.json').then((r) => r.json()).then((f) => { kitten.frames = f; });

// ---------------------------------------------------------------- undo and changes
function snapshot() { return JSON.stringify(scene); }
/** What a press had before it pushed its undo step, so a press that changed nothing can give it back. */
let undoMark = null;
function pushUndo() {
  undoMark = { redo: redoStack.slice(), dirty };
  undoStack.push(snapshot());
  if (undoStack.length > 200) undoStack.shift();
  redoStack.length = 0;
  markDirty();
}
/** A press that changed nothing (a click that only selects) leaves no undo step and keeps redo and the saved state. */
function dropEmptyUndo() {
  if (!undoMark || undoStack.at(-1) !== snapshot()) return;
  undoStack.pop();
  redoStack.push(...undoMark.redo);
  dirty = undoMark.dirty;
  undoMark = null;
  renderStatus();
}
let lastChange = { key: '', t: 0 };
/** A change from a field: typing in the same field within a moment is one undo step. */
function change(key, fn) {
  const now = performance.now();
  if (lastChange.key !== key || now - lastChange.t > 1500) pushUndo();
  lastChange = { key, t: now };
  fn();
  markDirty();
  startSettle();
}
function markDirty() { dirty = true; renderStatus(); }
function undo() {
  if (!undoStack.length) return;
  stopSettle();
  redoStack.push(snapshot());
  scene = JSON.parse(/** @type {string} */ (undoStack.pop()));
  afterRestore();
}
function redo() {
  if (!redoStack.length) return;
  stopSettle();
  undoStack.push(snapshot());
  scene = JSON.parse(/** @type {string} */ (redoStack.pop()));
  afterRestore();
}
function afterRestore() {
  if (sel && !selected()) sel = null;
  lastChange = { key: '', t: 0 };
  markDirty();
  renderPanel();
  renderFlowView?.();
}

function selected() {
  if (!sel) return null;
  if (sel.kind === 'placed') return scene.placed.find((p) => p.id === sel.id) || null;
  if (sel.kind === 'solid') return scene.solids.find((s) => s.id === sel.id) || null;
  if (sel.kind === 'kitten') return scene.kitten;
  if (sel.kind === 'camera') return cameraOf();
  if (sel.kind === 'item') return library.items.find((i) => i.id === sel.id) || null;
  if (sel.kind === 'actor') return scene.characters.find((a) => a.id === sel.id) || null;
  if (sel.kind === 'character') return library.characters.find((c) => c.id === sel.id) || null;
  if (sel.kind === 'overlay') return overlayOf(sel.id);
  if (sel.kind === 'place') return placeOf(sel.id);
  if (sel.kind === 'scene') return scene;
  return null;
}
function select(next) {
  sel = next;
  renderPanel();
  renderLibrary();
}
const itemOf = (placed) => library.items.find((i) => i.id === placed.item);

let statusTimer = 0;
function flash(text, bad = false) {
  const el = $('[data-status]');
  el.textContent = text;
  el.style.color = bad ? 'var(--danger)' : '';
  clearTimeout(statusTimer);
  statusTimer = setTimeout(renderStatus, bad ? 6000 : 1800);
}
function renderStatus() {
  const el = $('[data-status]');
  el.style.color = '';
  el.textContent = dirty ? '● незапазени промени' : readOnly ? 'само за разглеждане и игра' : scene.id ? 'запазено' : '';
  el.classList.toggle('dirty', dirty);
}

// ---------------------------------------------------------------- the File menu
const menu = $('[data-menu]');
const menuBtn = $('[data-menu-btn]');
function openMenu(open) {
  menu.hidden = !open;
  menuBtn.setAttribute('aria-expanded', String(open));
  if (open) renderMenu();
}
menuBtn.addEventListener('click', (e) => { e.stopPropagation(); openMenu(menu.hidden); });
document.addEventListener('pointerdown', (e) => { if (!menu.hidden && !menu.contains(/** @type {Node} */ (e.target)) && e.target !== menuBtn && !menuBtn.contains(/** @type {Node} */ (e.target))) openMenu(false); });

function pickFiles(kind) {
  const input = h('input', { type: 'file', accept: PICTURES, multiple: true, hidden: true });
  input.addEventListener('change', () => { addPictures(input.files || [], kind); input.remove(); });
  document.body.append(input);
  input.click();
}

function renderMenu() {
  const entry = (iconName, text, fn, { key = '', cls = '' } = {}) => h('button', { type: 'button', class: cls, role: 'menuitem', onclick: () => { openMenu(false); fn(); } }, icon(iconName), text, key ? h('span', { class: 'key' }, key) : null);
  menu.innerHTML = '';
  menu.append(
    entry('plus', 'Нова сцена', () => newScene(false)),
    entry('copy', 'Копие на сцената', () => newScene(true)),
    entry('save', 'Запази', saveScene, { key: '⌘S' }),
    entry('arrow-down-to-line', 'Изтегли като папка (.zip)', () => exportLevel().catch((e) => flash('Не се изтегли: ' + e.message, true))),
    entry('upload', 'Отвори от папка (.zip)…', pickLevel),
    entry('clapperboard', 'Настройки на сцената', () => showTab('scene')),
    entry('git-branch', 'Събития…', () => openFlowEditor()),
    h('div', { class: 'menu-sep' }),
    h('div', { class: 'menu-title' }, 'Отвори'),
    // the levels in their order, numbered, then the scenes that are not in it
    ...(sceneList.length
      ? [...levels(), ...sceneList.map((s) => s.id).filter((id) => !levels().includes(id))].map((id) => {
        const n = levels().indexOf(id);
        return entry('chevron-right', (n < 0 ? '' : `${n + 1}. `) + sceneList.find((s) => s.id === id)?.name, () => openScene(id), { cls: id === scene.id ? 'on' : '' });
      })
      : [h('div', { class: 'menu-title' }, '(няма запазени сцени)')]),
    h('div', { class: 'menu-sep' }),
    entry('box', 'Нов предмет (PNG)…', () => pickFiles('item')),
    entry('image', 'Нов фон (PNG)…', () => pickFiles('background')),
    h('div', { class: 'menu-sep' }),
    entry('trash-2', 'Изтрий сцената…', deleteScene, { cls: 'danger' }),
  );
}
/** Kept for the places that used to refresh the list of scenes: the menu and the label show the scene's name. */
function renderSceneList() {
  if (!menu.hidden) renderMenu();
  $('[data-scene-name]').textContent = scene.name + (sceneList.some((x) => x.id === scene.id) ? '' : ' (незапазена)');
}
const sceneLabel = $('[data-scene-label]');
sceneLabel.addEventListener('click', () => showTab('scene'));

// ---------------------------------------------------------------- the items on the right
/** While an item is dragged, the pointer carries just the item, as big as it will be in the scene now. */
function dragLook(e, it, im) {
  if (!im?.naturalWidth || !e.dataTransfer) return;
  const w = Math.max(8, Math.round(it.size * view.z));
  const hh = Math.max(8, Math.round((it.size * it.h / it.w) * view.z));
  const c = Object.assign(document.createElement('canvas'), { width: w, height: hh });
  /** @type {CanvasRenderingContext2D} */ (c.getContext('2d')).drawImage(im, 0, 0, w, hh);
  Object.assign(c.style, { position: 'fixed', left: '-10000px', top: '0' });
  document.body.append(c);                                // the browser draws the drag look from an element on the page
  e.dataTransfer.setDragImage(c, w / 2, hh / 2);
  setTimeout(() => c.remove(), 0);
}
function renderLibrary() {
  const box = $('[data-items]');
  box.innerHTML = '';
  for (const it of library.items) {
    // only the picture; the name shows on hover
    const card = h('div', { class: 'pal pic' + (sel?.kind === 'item' && sel.id === it.id ? ' on' : ''), draggable: 'true', title: it.name },
      h('img', { src: DATA + it.image, alt: it.name }));
    card.addEventListener('dragstart', (e) => {
      e.dataTransfer?.setData('text/x-item', it.id);
      dragLook(e, it, /** @type {HTMLImageElement} */ (card.querySelector('img')));
    });
    card.addEventListener('click', () => select({ kind: 'item', id: it.id }));
    card.addEventListener('dblclick', () => openItemEditor(it));
    box.append(card);
  }
  box.append(h('div', { class: 'pal add', onclick: () => pickFiles('item') }, icon('upload'), library.items.length ? 'Нов предмет' : 'Първият предмет: избери PNG'));
  const cast = $('[data-characters]');
  cast.innerHTML = '';
  for (const ch of library.characters) {
    const first = stateOf(ch, ch.defaultState)?.frames[0];
    const card = h('div', { class: 'pal' + (sel?.kind === 'character' && sel.id === ch.id ? ' on' : ''), draggable: 'true', title: ch.description || ch.name },
      first ? h('img', { src: DATA + first, alt: '' }) : h('div', { class: 'pal-empty' }, icon('cat')),
      h('span', {}, ch.name));
    card.addEventListener('dragstart', (e) => { e.dataTransfer?.setData('text/x-character', ch.id); });
    card.addEventListener('click', () => select({ kind: 'character', id: ch.id }));
    card.addEventListener('dblclick', () => openCharacterEditor(ch));
    cast.append(card);
  }
  cast.append(h('div', { class: 'pal add', onclick: () => openCharacterEditor(null) }, icon('plus'), 'Нов герой'));
}

async function addPictures(files, kind, dropAt = null) {
  const pngs = [...files].filter(isPicture);
  if (!pngs.length) { flash('Само картинки: PNG, JPG или WebP', true); return; }
  for (const file of pngs) {
    try {
      const path = await uploadPng(file);
      const im = await loadImage(path);
      const name = file.name.replace(/\.(png|jpe?g|webp)$/i, '').replace(/[-_]+/g, ' ');
      const w = im.naturalWidth;
      const h = im.naturalHeight;
      if (kind === 'background') {
        const b = { id: uniqueId(slug(name) || 'bg', library.backgrounds.map((x) => x.id)), name, image: path, w, h, fit: 'cover', alignX: 0.5, alignY: 0.5 };
        library.backgrounds.push(b);
        change('background', () => { scene.background = b.id; });
        showTab('scene');
      } else {
        const detail = round(Math.max(1.5, Math.hypot(w, h) / 90), 1);
        const { alpha } = await alphaOf(path);
        const it = {
          id: uniqueId(slug(name) || 'item', library.items.map((x) => x.id)),
          name, description: '', image: path, w, h,
          size: Math.round(Math.min(w, 220)),
          body: 'dynamic', friction: 0.6, bounce: 0.1, density: 1,
          detail, outline: outlineFromAlpha(alpha, w, h, detail),
        };
        library.items.push(it);
        if (dropAt) placeItem(it, dropAt.x, dropAt.y);
        else select({ kind: 'item', id: it.id });
        if (pngs.length === 1 && !dropAt) openItemEditor(it);
      }
      saveLibrary();
    } catch (e) {
      flash(`${file.name}: ${e.message}`, true);
    }
  }
  renderLibrary();
}

for (const input of $$('[data-add]')) {
  input.addEventListener('change', () => {
    const el = /** @type {HTMLInputElement} */ (input);
    addPictures(el.files || [], el.dataset.add);
    el.value = '';
  });
}
{
  const box = $('[data-items-panel]');
  box.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); box.classList.add('drop'); } });
  box.addEventListener('dragleave', () => box.classList.remove('drop'));
  box.addEventListener('drop', (e) => {
    box.classList.remove('drop');
    if (!e.dataTransfer?.files.length) return;
    e.preventDefault();
    addPictures(e.dataTransfer.files, 'item');
  });
}

// ---------------------------------------------------------------- the right panel's tabs: the scene, the items, the goals
let rightTab = 'items';
try { rightTab = localStorage.getItem('ak-editor-tab') || 'items'; } catch { /* default */ }
function showTab(name) {
  rightTab = name;
  try { localStorage.setItem('ak-editor-tab', name); } catch { /* fine */ }
  for (const b of $$('[data-tab]')) b.classList.toggle('on', b.dataset.tab === name);
  for (const el of $$('[data-tab-body]')) el.hidden = el.dataset.tabBody !== name;
  sceneLabel.classList.toggle('on', name === 'scene');
  renderRight();
}
for (const b of $$('[data-tab]')) b.addEventListener('click', () => showTab(/** @type {string} */ (b.dataset.tab)));
/** The scene and goals tabs are drawn again after every change; the items tab by renderLibrary. */
function renderRight() {
  const box = $(`[data-tab-body=${rightTab}]`);
  if (!box || rightTab === 'items' || rightTab === 'characters') return;
  box.innerHTML = '';
  if (rightTab === 'scene') scenePanel(box);
  else if (rightTab === 'overlays') overlaysTab(box);
  else if (rightTab === 'tasks') tasksPanel(box);
  else goalsPanel(box);
  icons(box);
}

// ---------------------------------------------------------------- the right side: properties
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false && kid !== '') el.append(kid);
  return el;
}
/** A labelled field. kind: text, area, number, range, check, select; tip: what it means, shown when the label is pointed at. */
function field(label, value, onInput, { kind = 'number', min, max, step, options, suffix = '', tip = '' } = {}) {
  if (kind === 'check') {
    const box = h('input', { type: 'checkbox' });
    box.checked = !!value;
    box.addEventListener('change', () => onInput(box.checked));
    return h('label', {}, box, label);
  }
  const out = h('b', {}, kind === 'range' ? `${value}${suffix}` : '');
  let input;
  if (kind === 'area') input = h('textarea', {}, value || '');
  else if (kind === 'select') {
    input = h('select');
    for (const [v, text] of options) input.append(new Option(text, v));
    input.value = value ?? '';
  } else input = h('input', { type: kind, min, max, step, value: value ?? '' });
  const ev = kind === 'select' ? 'change' : 'input';
  input.addEventListener(ev, () => {
    const raw = input.value;
    const v = kind === 'number' || kind === 'range' ? Number(raw) : raw;
    if ((kind === 'number' || kind === 'range') && !Number.isFinite(v)) return;
    if (kind === 'range') out.textContent = `${v}${suffix}`;
    onInput(v);
  });
  return h('div', { class: 'field' }, h('span', tip ? { 'data-tip': tip } : {}, tip ? h('span', {}, label, h('i', { class: 'tip-mark' }, '?')) : label, out), input);
}

const inspector = $('[data-inspector]');
function renderPanel() {
  renderRight();
  renderFlowView?.();
  panel.innerHTML = '';
  const thing = selected();
  inspector.hidden = !sel || !thing || sel.kind === 'scene';
  if (!sel || !thing) return;
  if (sel.kind === 'placed') placedPanel(thing);
  else if (sel.kind === 'solid') solidPanel(thing);
  else if (sel.kind === 'kitten') kittenPanel();
  else if (sel.kind === 'camera') cameraPanel();
  else if (sel.kind === 'item') itemPanel(thing);
  else if (sel.kind === 'actor') actorPanel(thing);
  else if (sel.kind === 'character') characterPanel(thing);
  else if (sel.kind === 'overlay') overlayPanel(thing);
  else if (sel.kind === 'place') placePanel(thing);
  icons(panel);
}

function scenePanel(box) {
  const s = scene;
  box.append(
    h('h3', {}, 'Сцена'),
    field('Име', s.name, (v) => change('name', () => { s.name = v; renderSceneList(); }), { kind: 'text' }),
    field('Описание', s.description, (v) => change('description', () => { s.description = v; }), { kind: 'area' }),
    h('div', { class: 'pair' },
      field('Ширина', s.w, (v) => change('w', () => { s.w = clamp(Math.round(v), 200, 20000); }), { min: 200, max: 20000, step: 10 }),
      field('Височина', s.h, (v) => change('h', () => { s.h = clamp(Math.round(v), 200, 20000); }), { min: 200, max: 20000, step: 10 })),
    h('p', { class: 'hint' }, `Сцената е платното: дърпай краищата и ъглите ѝ, за да я смениш. Камерата е винаги екранът на играта, ${CAMERA.w}×${CAMERA.h}, едно към едно: рамката „Камера“ казва откъде започва нивото, после следва котето.`),
    h('hr'),
    ...backgroundSection(),
    field('Цвят зад фона', s.color, (v) => change('color', () => { s.color = v; }), { kind: 'text' }),
    h('hr'),
    h('h4', {}, 'Физика'),
    field('Гравитация', s.gravity, (v) => change('gravity', () => { s.gravity = v; }), { tip: 'Колко силно пада всичко в тази сцена. 14 е обичайното; по-малко: всичко пада бавно и котето скача по-високо; повече: всичко пада тежко и бързо.', kind: 'range', min: 2, max: 30, step: 0.5, suffix: ' m/s²' }),
    h('div', { class: 'field' }, h('span', {}, 'Твърди краища на сцената'),
      h('div', { class: 'checks two' },
        field('ляво', s.edges.left, (v) => change('edges', () => { s.edges.left = v; }), { kind: 'check' }),
        field('дясно', s.edges.right, (v) => change('edges', () => { s.edges.right = v; }), { kind: 'check' }),
        field('долу', s.edges.bottom, (v) => change('edges', () => { s.edges.bottom = v; }), { kind: 'check' }),
        field('горе', s.edges.top, (v) => change('edges', () => { s.edges.top = v; }), { kind: 'check' }))),
    h('hr'),
    h('h4', {}, 'Котето'),
    field('Сила на скока', s.jumpSpeed ?? 9, (v) => change('jump-speed', () => { s.jumpSpeed = v; }), { tip: 'С каква скорост тръгва котето при скок: по-голяма, скача по-високо и по-далеч. 9 е обичайното.', kind: 'range', min: 3, max: 17, step: 0.5, suffix: ' m/s' }),
    field('Размер на котето', s.kitten.size, (v) => change('kitten-size', () => { s.kitten.size = v; }), { tip: 'Колко голямо е котето в тази сцена: 1 е обичайният размер.', kind: 'range', min: 0.5, max: 2.5, step: 0.05, suffix: '×' }),
    h('hr'),
    levelSection(),
    h('hr'),
    h('p', { class: 'hint' }, `${s.placed.length} предмета, ${s.solids.length} твърди линии и форми.`),
  );
}
/** Where this level is in the order of the levels, buttons to move it, and the whole order (a click opens a level). */
function levelSection() {
  const list = levels();
  const i = list.indexOf(scene.id);
  const n = list.length;
  const saved = sceneList.some((x) => x.id === scene.id);
  const btn = (name, tip, dir, off) => h('button', { type: 'button', class: 'icon-only', title: tip, disabled: off, onclick: () => moveLevel(dir) }, icon(name));
  return h('div', { class: 'levels' },
    h('div', { class: 'field layer' },
      h('span', {}, 'Ред на нивата', h('b', {}, i < 0 ? 'не е в реда' : `ниво ${i + 1} от ${n}`)),
      !saved ? h('p', { class: 'hint' }, 'Запази сцената: тогава влиза в края на реда.')
        : i < 0 ? h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => moveLevel(Infinity) }, 'Добави в края'))
          : h('div', { class: 'row' },
            btn('arrow-up-to-line', 'Най-напред', -Infinity, i === 0),
            btn('arrow-up', 'По-напред', -1, i === 0),
            btn('arrow-down', 'По-назад', 1, i === n - 1),
            btn('arrow-down-to-line', 'Най-накрая', Infinity, i === n - 1),
            h('button', { type: 'button', title: 'Махни я от реда (сцената остава)', onclick: () => moveLevel(null) }, 'Махни'))),
    n ? h('ol', { class: 'level-list' }, ...list.map((id) => h('li', { class: id === scene.id ? 'on' : '' },
      h('button', { type: 'button', class: 'link', onclick: () => id !== scene.id && openScene(id) }, sceneList.find((x) => x.id === id)?.name)))) : null,
    h('p', { class: 'hint' }, 'След „Браво!“ бутонът „Следващо ниво“ отваря и пуска следващото по този ред.'));
}

function placedPanel(p) {
  const item = itemOf(p);
  panel.append(
    h('h3', {}, item ? item.name : '(липсващ предмет)'),
    h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => item && openItemEditor(item) }, 'Предметът…')),
    h('hr'),
    h('div', { class: 'pair' },
      field('X', round(p.x), (v) => change('x' + p.id, () => { p.x = v; })),
      field('Y', round(p.y), (v) => change('y' + p.id, () => { p.y = v; }))),
    field('Ъгъл', round(p.angle), (v) => change('a' + p.id, () => { p.angle = v; }), { tip: 'Завъртане на предмета в градуси: 0 е както е нарисуван.', kind: 'range', min: -180, max: 180, step: 1, suffix: '°' }),
    field('Размер', p.scale, (v) => change('s' + p.id, () => { p.scale = v; }), { tip: 'Колко голям е този предмет спрямо ширината му в предмета („Ширина в сцената“): 1 е същият.', kind: 'range', min: 0.1, max: 4, step: 0.05, suffix: '×' }),
    h('div', { class: 'checks' },
      field('взаимодейства', p.interactive !== false, (v) => {
        // off: only a decoration, so it cannot be a goal or a bonus either
        change('int' + p.id, () => { if (v) delete p.interactive; else Object.assign(p, { interactive: false, target: false, bonus: false }); });
        renderPanel();
      }, { kind: 'check' }),
      field('огледално', p.flip, (v) => change('f' + p.id, () => { p.flip = v; }), { kind: 'check' }),
      ...(p.interactive === false ? [] : [
        field('закован тук', p.pinned, (v) => change('pin' + p.id, () => { p.pinned = v; }), { kind: 'check' }),
        field('бонус', !!p.bonus, (v) => { change('bonus' + p.id, () => { p.bonus = v; if (v) p.target = false; }); renderPanel(); }, { kind: 'check' })]),
      field('скрит в началото', !!p.hidden, (v) => change('hid' + p.id, () => { p.hidden = v; }), { kind: 'check' })),
    ...(p.interactive === false ? [h('p', { class: 'hint' }, 'Само украса: котето и другите предмети минават през него, не пада и не е цел.')] : p.bonus ? [h('p', { class: 'hint' }, 'Бонус: виси във въздуха, котето минава през него и го взима. Не пада и не бута нищо.')] : [
    field('Цел за котето', targetKind(p.target) || '', (v) => { change('t' + p.id, () => { p.target = v || false; }); renderPanel(); },
      { kind: 'select', options: [['', 'не е цел'], ['touch', 'докосване: котето каца на него'], ['break', 'счупване: предметът трябва да се счупи']] }),
    ...(targetKind(p.target) === 'break' && !(item?.breakable && holdOf(p, item) !== 'static')
      ? [h('p', { class: 'hint warn' }, 'Този предмет не може да се счупи: в предмета включи „Чупи се“, а тук „Как стои“ да не е „неподвижен“.')]
      : [])]),
    ...(p.interactive === false ? [] : [h('p', { class: 'hint' }, {
      static: p.pinned ? 'Закован тук: не мърда в тази сцена.' : 'Неподвижен предмет.',
      dynamic: 'Пада и се бута; „закован тук“ го държи на място само в тази сцена.',
      hang: 'Виси на пирона си (точката се избира в предмета, двоен клик): люлее се, когато го бутнат, силен удар го сваля. „Закован тук“ го държи неподвижен.',
    }[holdOf(p, item)])]),
    layerRow('placed', p),
    h('div', { class: 'row' },
      h('button', { type: 'button', onclick: duplicate }, 'Копие'),
      h('button', { type: 'button', class: 'danger', onclick: removeSelected }, 'Махни')),
  );
}

function solidPanel(s) {
  const closed = s.kind === 'shape';
  panel.append(
    h('h3', {}, closed ? 'Твърда форма' : 'Земя (линия)'),
    field('Име', s.name || '', (v) => change('n' + s.id, () => { s.name = v; }), { kind: 'text' }),
    h('div', { class: 'checks' },
      field('гладка (вълни)', s.smooth, (v) => change('sm' + s.id, () => { s.smooth = v; }), { kind: 'check' }),
      field('цел за котето', s.target, (v) => change('t' + s.id, () => { s.target = v; }), { kind: 'check' }),
      ...(closed ? [] : [field('котето скача през нея отдолу', s.passBelow !== false, (v) => change('pb' + s.id, () => { if (v) delete s.passBelow; else s.passBelow = false; }), { kind: 'check' })])),
    ...(closed ? [] : [h('p', { class: 'hint' }, 'Включено: котето минава през линията, като скача отдолу, и стъпва отгоре ѝ. Отгоре е твърда земя. Предметите не минават през нея.')]),
    field('Триене', s.friction, (v) => change('fr' + s.id, () => { s.friction = v; }), { tip: 'Колко хлъзгава е тази земя: 0 е като лед и всичко се плъзга, 1 е грапава и всичко спира.', kind: 'range', min: 0, max: 1, step: 0.05 }),
    field('Отскок', s.bounce, (v) => change('b' + s.id, () => { s.bounce = v; }), { tip: 'Колко отскача падналото върху тази земя: 0 не отскача, 1 подскача почти до същата височина.', kind: 'range', min: 0, max: 1, step: 0.05 }),
    h('p', { class: 'hint' }, `${s.points.length} точки. Влачи точка, за да я местиш; двоен клик върху линията добавя точка; десен клик (или Alt + клик) върху точка я маха. Влачи линията, за да местиш цялата.`),
    h('div', { class: 'row' },
      h('button', { type: 'button', onclick: duplicate }, 'Копие'),
      h('button', { type: 'button', class: 'danger', onclick: removeSelected }, 'Махни')),
  );
}

function kittenPanel() {
  const k = scene.kitten;
  panel.append(
    h('h3', {}, 'Котето: начало'),
    h('div', { class: 'pair' },
      field('X', round(k.x), (v) => change('kx', () => { k.x = v; })),
      field('Y', round(k.y), (v) => change('ky', () => { k.y = v; }))),
    field('Размер', k.size, (v) => change('kitten-size', () => { k.size = v; }), { tip: 'Колко голямо е котето в тази сцена: 1 е обичайният размер.', kind: 'range', min: 0.5, max: 2.5, step: 0.05, suffix: '×' }),
    field('Отскок', k.bounce, (v) => change('kitten-bounce', () => { k.bounce = v; }), { tip: 'Колко подскача котето, като кацне: 0 каца меко, 1 подскача като топка.', kind: 'range', min: 0, max: 1, step: 0.05 }),
    field('Тежест', k.weight, (v) => change('kitten-weight', () => { k.weight = v; }), { tip: 'Колко силно котето натиска предметите, върху които каца: 1 е обичайното, повече бута и чупи по-лесно. Скокът не зависи от нея.', kind: 'range', min: 0.2, max: 5, step: 0.1, suffix: '×' }),
    h('p', { class: 'hint' }, 'Оттук започва котето, когато се играе. Камерата тръгва от него. Отскок: колко отскача при кацане. Тежест: колко силно бута предметите, на които скочи.'),
  );
}

/** When the level is done: at how many of the scene's stars (one for each target). */
function goalFields(s) {
  const { total } = starsOf(s);
  if (!total) return [h('p', { class: 'hint' }, 'Нивото е готово, когато котето вземе звездичките. Сложи „цел за котето“ на предмет, линия или форма, за да има звездички.')];
  const options = [['all', `всички ${total}`], ...Array.from({ length: total - 1 }, (_, i) => [String(i + 1), `${i + 1} от ${total}`])];
  const value = s.starsToWin && s.starsToWin < total ? String(s.starsToWin) : 'all';
  return [field('Нивото е готово при звездички', value, (v) => change('stars', () => { if (v === 'all') delete s.starsToWin; else s.starsToWin = Number(v); }), { kind: 'select', options })];
}

/** How many boxes a flow has (with its start). */
function countBoxes(n) {
  if (!n) return 0;
  if (n.type === 'wait') return 1 + n.branches.reduce((sum, b) => sum + countBoxes(b.next), 0);
  if (n.type === 'if') return 1 + countBoxes(n.yes) + countBoxes(n.no);
  return 1 + countBoxes(n.next);
}
/** The goals tab: the kitten's targets in order, each with its kind; reorder with the arrows. */
let hoverGoal = null;
function goalsPanel(box) {
  const s = scene;
  const goals = goalsOf(s);
  const inOrder = s.goalsInOrder !== false;
  const move = (i, d) => {
    const ids = goals.map((g) => g.id);
    const j = i + d;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    change('goals', () => { s.goals = ids; });
    renderRight();
  };
  const unset = (g) => { change('goal-off', () => { if (g.placed) g.placed.target = false; else g.solid.target = false; }); renderPanel(); };
  const rows = goals.map((g, i) => {
    const it = g.placed ? itemOf(g.placed) : null;
    const name = it ? it.name : g.solid.name || (g.solid.kind === 'shape' ? 'форма' : 'земя');
    const kind = g.placed
      ? field('', g.kind, (v) => { change('t' + g.id, () => { g.placed.target = v; }); renderPanel(); }, { kind: 'select', options: [['touch', 'докосване'], ['break', 'счупване']] })
      : h('span', { class: 'goal-kind' }, 'докосване');
    const row = h('div', { class: 'goal-row' + (g.kind === 'break' ? ' break' : '') },
      h('span', { class: 'goal-num' }, inOrder ? String(i + 1) : '★'),
      it ? h('img', { src: DATA + it.image, alt: '' }) : h('span', { class: 'goal-solid', 'data-icon': g.solid.kind === 'shape' ? 'pentagon' : 'spline' }),
      h('button', { type: 'button', class: 'goal-name', title: 'Избери в сцената', onclick: () => select(g.placed ? { kind: 'placed', id: g.id } : { kind: 'solid', id: g.id }) }, name),
      kind,
      h('span', { class: 'goal-moves' },
        h('button', { type: 'button', title: 'По-рано', disabled: i === 0, onclick: () => move(i, -1) }, '↑'),
        h('button', { type: 'button', title: 'По-късно', disabled: i === goals.length - 1, onclick: () => move(i, 1) }, '↓'),
        h('button', { type: 'button', title: 'Да не е цел', onclick: () => unset(g) }, icon('x'))));
    row.addEventListener('mouseenter', () => { hoverGoal = g.id; });
    row.addEventListener('mouseleave', () => { if (hoverGoal === g.id) hoverGoal = null; });
    return row;
  });
  const boxes = countBoxes(s.flow) - 1;
  box.append(
    h('div', { class: 'flow-card' },
      h('div', {}, h('b', {}, 'Събития'), h('small', {}, boxes > 0 ? `${boxes} ${boxes === 1 ? 'кутия' : 'кутии'}${hasDone(s.flow) ? ' · нивото свършва от тях' : ''}` : 'какво казват и правят героите')),
      h('button', { type: 'button', class: 'primary', onclick: () => openFlowEditor() }, icon('git-branch'), 'Събития…')),
    h('h3', {}, 'Цели на котето'),
    field('по ред', inOrder, (v) => { change('goals-order', () => { s.goalsInOrder = v; }); renderRight(); }, { kind: 'check' }),
    ...(inOrder ? [
      field('да се чупят само по ред', !!s.breakInOrder, (v) => { change('break-order', () => { s.breakInOrder = v; }); renderRight(); }, { kind: 'check' }),
      field('показвай само текущата цел', !!s.onlyCurrentGoal, (v) => { change('only-current', () => { s.onlyCurrentGoal = v; }); renderRight(); }, { kind: 'check' }),
    ] : []),
    h('p', { class: 'hint' }, !inOrder
      ? 'Котето взима целите в какъв да е ред.'
      : 'Котето взима целите една след друга: звездичка дава само целта, на която е редът; следващите са по-малки и бледи. '
        + (s.breakInOrder
          ? 'Целите за счупване не могат да се счупят, преди да им дойде редът.'
          : 'Цел за счупване, счупена преди реда си, губи звездичката си.')
        + (s.onlyCurrentGoal ? ' В игра звездичка има само текущата цел.' : '')),
    ...(goals.length ? [h('div', { class: 'goal-list' }, rows), ...goalFields(s)] : []),
    h('p', { class: 'hint' }, goals.length
      ? 'Нова цел: избери предмет, линия или форма в сцената и в свойствата му сложи „Цел за котето“.'
      : 'Още няма цели. Избери предмет, линия или форма в сцената и в свойствата му сложи „Цел за котето“.'),
  );
}

// ---------------------------------------------------------------- game tasks (tasks.js): a helper asks for an angle, a right one sends the kitten to a place
/** Places and jump paths are shown and edited only while the tasks tab is open. */
const tasksEditable = () => mode !== 'play' && rightTab === 'tasks';
/** The step whose jump is drawn bold: the card last touched in the tab. */
let taskFocus = 0;
const placeOf = (id) => (scene.places || []).find((p) => p.id === id) || null;
const placeName = (spot) => `Място ${(scene.places || []).indexOf(spot) + 1}`;
const kittenR = () => 28 * (scene.kitten.size || 1);
/** Does the events have a "tasks" box? Without one the tasks start with the level. */
function hasTasksBox(n) {
  if (!n) return false;
  if (n.type === 'tasks') return true;
  if (n.type === 'wait') return n.branches.some((b) => hasTasksBox(b.next));
  if (n.type === 'if') return hasTasksBox(n.yes) || hasTasksBox(n.no);
  return hasTasksBox(n.next);
}
/** A new place where the kitten can be sent: in the middle of what the editor shows, or at (x, y). */
function addPlace(at = null) {
  const c = at || toWorld(canvas.clientWidth / 2, canvas.clientHeight / 2);
  // a new one beside the others that stand there already
  let x = c.x;
  while ((scene.places || []).some((p) => Math.abs(p.x - x) < 40 && Math.abs(p.y - c.y) < 40)) x += 80;
  const spot = { id: uid('pl'), x: Math.round(clamp(x, 0, scene.w)), y: Math.round(clamp(c.y, 0, scene.h)) };
  change('place-add', () => { (scene.places ||= []).push(spot); });
  return spot;
}
function removePlace(id) {
  change('place-del', () => {
    scene.places = (scene.places || []).filter((p) => p.id !== id);
    for (const t of scene.tasks || []) if (t.yes?.place === id) t.yes.place = '';
  });
}
/** A representative angle for a condition: what the path in the editor is drawn with. */
function sampleAngle(cond) {
  const c = cond || { kind: 'acute' };
  if (c.kind === 'acute') return 45;
  if (c.kind === 'obtuse') return 135;
  if (c.kind === 'right') return 90;
  if (c.kind === 'range') return ((c.min ?? 0) + (c.max ?? 180)) / 2;
  return c.value ?? 45;
}
/** Where the kitten stands (its centre) before step i: the last place an earlier step sent it to, else its start. */
function taskStart(i) {
  for (let j = i - 1; j >= 0; j--) {
    const spot = placeOf(scene.tasks?.[j]?.yes?.place);
    if (spot) return { x: spot.x, y: spot.y - kittenR() };
  }
  return { x: scene.kitten.x, y: scene.kitten.y };
}
/** The jump of step i at this angle (the one the game would take): { from, to, angle, speed, own } or null. */
function taskJump(i, angle) {
  const t = scene.tasks?.[i];
  const spot = placeOf(t?.yes?.place);
  if (!spot) return null;
  const from = taskStart(i);
  const to = { x: spot.x, y: spot.y - kittenR() };
  const j = solveJump(angle, (to.x - from.x) / PPM, (from.y - to.y) / PPM, scene.gravity ?? 14, angleRange(t.cond));
  return j && { ...j, from, to };
}

function newTask() {
  const who = defaultSpeaker();
  return { id: uid('t'), input: 'angle', ask: { who, text: '' }, cond: { kind: 'acute' }, yes: { who, state: SAY, text: 'Браво!', place: '' }, no: { who, state: SAY, text: 'Опитай пак.' } };
}
/** The tasks tab: the places, then the steps in order. */
function tasksPanel(box) {
  const s = scene;
  const tasks = s.tasks || [];
  const places = s.places || [];
  const names = flowNames();
  const edit = (key, fn, redraw = false) => { change('task-' + key, fn); if (redraw) renderRight(); };
  const move = (i, d) => {
    const j = i + d;
    if (j < 0 || j >= tasks.length) return;
    edit('move', () => { [tasks[i], tasks[j]] = [tasks[j], tasks[i]]; }, true);
    taskFocus = j;
  };
  /** who + state (+ text or seconds) of a response; `ask` only says */
  const doer = (r, key, ask = false) => {
    const a = r.who === NARRATOR ? null : speakerById(r.who);
    const ch = a && charOf(a);
    const states = [[SAY, 'казва'], ...(ch ? ch.states.map((st) => [st.id, st.name]) : [])];
    const whoSel = field('', r.who, (v) => edit(key + 'who', () => { r.who = v; if (v === NARRATOR) r.state = SAY; }, true), { kind: 'select', options: names.who });
    const row = [whoSel];
    if (!ask) row.push(field('', r.state || SAY, (v) => edit(key + 'st', () => { r.state = v; }, true), { kind: 'select', options: states }));
    const out = [h('div', { class: 'pair' }, ...row)];
    if (ask || (r.state || SAY) === SAY) {
      const t = h('textarea', { rows: 2, placeholder: ask ? 'какво иска, напр. „Направи остър ъгъл“' : 'какво казва' }, r.text || '');
      t.addEventListener('input', () => edit(key + 'text', () => { r.text = t.value; }));
      out.push(t);
    } else {
      out.push(field('за секунди (0 = остава така)', r.seconds || 0, (v) => edit(key + 'sec', () => { r.seconds = Math.max(0, v); }), { min: 0, step: 0.5 }));
    }
    return out;
  };
  const condFields = (t) => {
    const c = t.cond || (t.cond = { kind: 'acute' });
    const out = [field('Условие', c.kind, (v) => edit('cond', () => {
      t.cond = v === 'range' ? { kind: v, min: 30, max: 60 } : v === 'exact' ? { kind: v, value: 45, tol: 3 } : v === 'right' ? { kind: v, tol: 1 } : { kind: v };
    }, true), { kind: 'select', options: CONDS })];
    if (c.kind === 'range') out.push(h('div', { class: 'pair' },
      field('от', c.min ?? 0, (v) => edit('cmin', () => { c.min = clamp(v, 0, 180); }), { min: 0, max: 180, step: 1, suffix: '°' }),
      field('до', c.max ?? 180, (v) => edit('cmax', () => { c.max = clamp(v, 0, 180); }), { min: 0, max: 180, step: 1, suffix: '°' })));
    if (c.kind === 'exact') out.push(h('div', { class: 'pair' },
      field('ъгъл', c.value ?? 45, (v) => edit('cval', () => { c.value = clamp(v, 0, 180); }), { min: 0, max: 180, step: 1 }),
      field('± допуск', c.tol ?? 3, (v) => edit('ctol', () => { c.tol = clamp(v, 0, 45); }), { min: 0, max: 45, step: 1 })));
    if (c.kind === 'right') out.push(field('± допуск', c.tol ?? 1, (v) => edit('ctol', () => { c.tol = clamp(v, 0, 20); }), { min: 0, max: 20, step: 1 }));
    return out;
  };
  const placeOptions = [['', 'остава на място'], ...places.map((spot) => [spot.id, placeName(spot)]), ['+', '+ ново място…']];
  const cards = tasks.map((t, i) => {
    const j = taskJump(i, sampleAngle(t.cond));
    const where = !t.yes?.place ? '' : !placeOf(t.yes.place) ? 'мястото го няма' : j ? `скача под ${Math.round(j.angle)}°${j.own ? '' : ' (най-близкият ъгъл, който стига дотам)'}` : 'не може да стигне дотам';
    const card = h('div', { class: 'task-card' + (i === taskFocus ? ' on' : '') },
      h('div', { class: 'task-head' },
        h('span', { class: 'goal-num' }, String(i + 1)),
        h('b', {}, 'Задача'),
        h('span', { class: 'goal-moves' },
          h('button', { type: 'button', title: 'По-рано', disabled: i === 0, onclick: () => move(i, -1) }, '↑'),
          h('button', { type: 'button', title: 'По-късно', disabled: i === tasks.length - 1, onclick: () => move(i, 1) }, '↓'),
          h('button', { type: 'button', title: 'Махни задачата', onclick: () => { edit('del', () => { tasks.splice(i, 1); }, true); taskFocus = Math.max(0, Math.min(taskFocus, tasks.length - 1)); } }, icon('x')))),
      h('div', { class: 'task-sec' }, h('small', {}, 'Иска от играча'), ...doer(t.ask || (t.ask = { who: defaultSpeaker(), text: '' }), 'ask', true)),
      h('div', { class: 'task-sec' },
        field('Играчът дава', t.input || 'angle', (v) => edit('input', () => { t.input = v; }), { kind: 'select', options: INPUTS }),
        ...condFields(t)),
      h('div', { class: 'task-sec yes' }, h('small', {}, 'Ако да'), ...doer(t.yes || (t.yes = { who: defaultSpeaker(), state: SAY, text: '' }), 'yes'),
        field('Котето скача до', t.yes.place || '', (v) => {
          if (v === '+') { const spot = addPlace(); t.yes.place = spot.id; renderRight(); return; }
          edit('place', () => { t.yes.place = v; }, true);
        }, { kind: 'select', options: placeOptions }),
        where ? h('p', { class: 'hint' }, where) : null),
      h('div', { class: 'task-sec no' }, h('small', {}, 'Ако не'), ...doer(t.no || (t.no = { who: defaultSpeaker(), state: SAY, text: '' }), 'no')));
    // the card being filled in is the one whose jump is drawn bold
    card.addEventListener('pointerdown', () => { if (taskFocus !== i) { taskFocus = i; for (const el of box.querySelectorAll('.task-card')) el.classList.toggle('on', el === card); } }, true);
    card.addEventListener('focusin', () => { taskFocus = i; for (const el of box.querySelectorAll('.task-card')) el.classList.toggle('on', el === card); });
    return card;
  });
  const starts = hasTasksBox(s.flow) ? 'Задачите тръгват, когато събитията стигнат кутията „Задачите“, и след последната събитията продължават.' : 'Задачите тръгват с нивото (в събитията няма кутия „Задачите“).';
  box.append(
    h('h3', {}, 'Задачи'),
    h('p', { class: 'hint' }, 'Помощникът иска нещо от играча (ъгъл с лапичката). Ако е вярно, той казва нещо и котето скача до избраното място; ако не, казва друго и чака нов опит. След последната задача играчът управлява котето сам. ' + starts),
    h('h3', {}, 'Места'),
    places.length
      ? h('div', { class: 'place-list' }, places.map((spot) => h('div', { class: 'place-row' + (sel?.kind === 'place' && sel.id === spot.id ? ' on' : '') },
        h('button', { type: 'button', class: 'goal-name', title: 'Избери в сцената', onclick: () => select({ kind: 'place', id: spot.id }) }, placeName(spot)),
        h('small', {}, `${spot.x}, ${spot.y}`),
        h('button', { type: 'button', title: 'Махни мястото', onclick: () => { removePlace(spot.id); if (sel?.kind === 'place' && sel.id === spot.id) select(null); else renderRight(); } }, icon('x')))))
      : h('p', { class: 'hint' }, 'Място е точка, където котето застава след верен отговор. Влачи го в сцената.'),
    h('button', { type: 'button', class: 'wide', onclick: () => { const spot = addPlace(); select({ kind: 'place', id: spot.id }); } }, icon('map'), 'Място'),
    h('h3', {}, 'Стъпки'),
    ...cards,
    h('button', { type: 'button', class: 'wide primary', onclick: () => { edit('add', () => { (s.tasks ||= []).push(newTask()); }); taskFocus = (s.tasks || []).length - 1; renderRight(); } }, icon('plus'), 'Задача'),
  );
}
/** A place in the inspector: where it is. */
function placePanel(spot) {
  panel.append(
    h('h3', {}, placeName(spot)),
    h('div', { class: 'pair' },
      field('X', spot.x, (v) => change('plx', () => { spot.x = Math.round(v); })),
      field('Y', spot.y, (v) => change('ply', () => { spot.y = Math.round(v); }))),
    h('p', { class: 'hint' }, 'Тук застава котето (точката е под краката му), когато задача го прати. Влачи го в сцената.'),
  );
}

/** Places and the steps' jumps (edit mode, tasks tab): every step faint, the one being filled in bold with the spread of its angles. */
function drawTaskPaths() {
  const R = kittenR();
  const g = scene.gravity ?? 14;
  const path = (j) => {
    const a = (j.angle * Math.PI) / 180;
    const vx = Math.cos(a) * j.speed;
    const vy = Math.sin(a) * j.speed;
    const dx = (j.to.x - j.from.x) / PPM;
    const tEnd = Math.abs(dx) < 0.03 ? vy / g : dx / vx;
    const pts = [];
    for (let i = 0; i <= 40; i++) {
      const t = (tEnd * i) / 40;
      pts.push([j.from.x + vx * t * PPM, j.from.y - (vy * t - (g * t * t) / 2) * PPM]);
    }
    return pts;
  };
  const stroke = (pts, width, color, dash = []) => {
    ctx.setLineDash(dash);
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
  };
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  (scene.tasks || []).forEach((t, i) => {
    const on = i === taskFocus;
    const j = taskJump(i, sampleAngle(t.cond));
    if (!j) return;
    if (on) {
      // the band the kitten's body sweeps: what it can knock over on the way
      stroke(path(j), 2 * R, 'rgba(255,138,61,.16)');
      // the spread: the paths at the ends of the angles the step accepts
      const [lo, hi] = angleRange(t.cond);
      for (const a of [lo, hi]) { const e = taskJump(i, a); if (e && Math.abs(e.angle - j.angle) > 0.5) stroke(path(e), 1.5 / T.z, 'rgba(240,102,28,.55)', [4 / T.z, 4 / T.z]); }
    }
    stroke(path(j), (on ? 3 : 1.5) / T.z, on ? '#f0661c' : 'rgba(240,102,28,.4)', on ? [] : [6 / T.z, 5 / T.z]);
    // the angle it leaves at, beside where it starts
    ctx.setLineDash([]);
    ctx.font = `600 ${12 / T.z}px system-ui, sans-serif`;
    ctx.fillStyle = on ? '#c2410c' : 'rgba(194,65,12,.6)';
    ctx.fillText(`${i + 1}: ${Math.round(j.angle)}°`, j.from.x + 10 / T.z, j.from.y - R - 6 / T.z);
  });
  // the places: a pin at the feet and the kitten's outline where it will stand
  (scene.places || []).forEach((spot, i) => {
    const on = sel?.kind === 'place' && sel.id === spot.id;
    ctx.setLineDash([4 / T.z, 3 / T.z]);
    ctx.lineWidth = (on ? 2 : 1.2) / T.z;
    ctx.strokeStyle = on ? '#4b32ff' : 'rgba(75,50,255,.5)';
    ctx.beginPath();
    ctx.arc(spot.x, spot.y - R, R, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    const r = 11 / T.z;
    ctx.beginPath();
    ctx.arc(spot.x, spot.y, r, 0, Math.PI * 2);
    ctx.fillStyle = on ? '#4b32ff' : '#7b68ff';
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = `700 ${12 / T.z}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(i + 1), spot.x, spot.y + 0.5 / T.z);
    ctx.textAlign = 'start';
    ctx.textBaseline = 'alphabetic';
  });
  ctx.restore();
}
/** The place under the point (its pin or its kitten outline). */
function placeHit(pt, tol) {
  const R = kittenR();
  const all = scene.places || [];
  for (let i = all.length - 1; i >= 0; i--) {
    const spot = all[i];
    if (Math.hypot(pt.x - spot.x, pt.y - spot.y) < 11 / T.z + tol || Math.hypot(pt.x - spot.x, pt.y - (spot.y - R)) < R) return spot;
  }
  return null;
}

// ---------------------------------------------------------------- characters: a library of animated characters with states
/** The state with this id, else the character's default state, else its first. */
function stateOf(ch, id) {
  return ch.states.find((st) => st.id === id) || ch.states.find((st) => st.id === ch.defaultState) || ch.states[0] || null;
}
const charOf = (a) => library.characters.find((c) => c.id === a.character);
/** Scene pixels per frame pixel: the default state's first frame is `size` wide (all frames share one pixel scale). */
function charScale(ch, scale = 1) {
  const base = img(stateOf(ch, ch.defaultState)?.frames[0]);
  return base ? (ch.size / base.naturalWidth) * scale : 0;
}
/** The frame to show at time t: looping states go round, the others stop on their last frame. */
function frameAt(st, t) {
  const n = st?.frames.length || 0;
  if (!n) return null;
  const i = Math.max(0, Math.floor(t * (st.fps || 6)));
  return st.frames[st.loop === false ? Math.min(i, n - 1) : i % n];
}
/** Draws a character standing at (x, y) (its feet), in a state, at time t. */
function drawCharacter(ch, x, y, stateId, t, { scale = 1, flip = false, alpha = 1, g = ctx } = {}) {
  const im = img(frameAt(stateOf(ch, stateId), t));
  const k = charScale(ch, scale);
  if (!im || !k) return;
  const w = im.naturalWidth * k;
  const hh = im.naturalHeight * k;
  g.save();
  g.globalAlpha *= alpha;                 // an overlay drawn pale keeps its character pale
  g.translate(x, y);
  g.scale(flip ? -1 : 1, 1);
  g.drawImage(im, -w / 2, -hh, w, hh);
  g.restore();
}
/** A placed character's box in the scene (from its default frame), for picking and the selection. */
function actorBox(a) {
  const ch = charOf(a);
  const im = ch && img(stateOf(ch, a.state)?.frames[0]);
  const k = ch ? charScale(ch, a.scale || 1) : 0;
  if (!im || !k) return null;
  const w = im.naturalWidth * k;
  const hh = im.naturalHeight * k;
  return { x0: a.x - w / 2, x1: a.x + w / 2, y0: a.y - hh, y1: a.y };
}
function drawActors() {
  for (const a of scene.characters) {
    const ch = charOf(a);
    if (!ch) continue;
    if (mode === 'play' && hiddenIds.has(a.id)) continue;
    const ps = playStateOf(a);
    drawCharacter(ch, a.x, a.y, ps.state, ps.t, { scale: a.scale || 1, flip: a.flip, alpha: mode !== 'play' && a.hidden ? 0.4 : 1 });
    if (mode !== 'play' && sel?.kind === 'actor' && sel.id === a.id) {
      const b = actorBox(a);
      if (!b) continue;
      ctx.setLineDash([5 / T.z, 4 / T.z]);
      ctx.lineWidth = 1.5 / T.z;
      ctx.strokeStyle = '#4b32ff';
      ctx.strokeRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
      ctx.setLineDash([]);
    }
  }
}
function placeCharacter(ch, x, y) {
  pushUndo();
  const a = { id: uid('a'), character: ch.id, x: round(x), y: round(y), scale: 1, flip: false, state: ch.defaultState };
  scene.characters.push(a);
  select({ kind: 'actor', id: a.id });
}
function actorPanel(a) {
  const ch = charOf(a);
  panel.append(
    h('h3', {}, ch?.name || 'Герой'),
    h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => ch && openCharacterEditor(ch) }, 'Героят…')),
    h('hr'),
    h('div', { class: 'pair' },
      field('X', round(a.x), (v) => change('ax' + a.id, () => { a.x = v; })),
      field('Y', round(a.y), (v) => change('ay' + a.id, () => { a.y = v; }))),
    field('Размер', a.scale || 1, (v) => change('as' + a.id, () => { a.scale = v; }), { tip: 'Колко голям е героят в сцената: 1 е размерът му в библиотеката.', kind: 'range', min: 0.2, max: 4, step: 0.05, suffix: '×' }),
    h('div', { class: 'checks' },
      field('огледален', !!a.flip, (v) => change('af' + a.id, () => { a.flip = v; }), { kind: 'check' }),
      field('скрит в началото', !!a.hidden, (v) => change('ahid' + a.id, () => { a.hidden = v; }), { kind: 'check' })),
    ...(ch ? [field('Състояние в началото', stateOf(ch, a.state)?.id || '', (v) => change('ast' + a.id, () => { a.state = v; }), { kind: 'select', options: ch.states.map((st) => [st.id, st.name]) })] : []),
    layerRow('actor', a),
    h('p', { class: 'hint' }, (ch?.controllable ? 'Управляем герой. ' : 'Неуправляем герой: играчът не го движи. ') + 'Мястото е при краката му. Delete го маха от сцената.'),
    h('div', { class: 'row' }, h('button', { type: 'button', class: 'danger', onclick: () => removeSelected() }, icon('trash-2'), 'Махни')),
  );
}
function characterPanel(ch) {
  const used = scene.characters.filter((a) => a.character === ch.id).length;
  const first = stateOf(ch, ch.defaultState)?.frames[0];
  panel.append(
    h('h3', {}, ch.name),
    first ? h('img', { class: 'thumb', src: DATA + first, alt: '' }) : null,
    h('p', { class: 'hint' }, ch.description || 'Без описание.'),
    h('p', { class: 'hint' }, `${ch.controllable ? 'Управляем' : 'Неуправляем'} · ширина ${ch.size} px · състояния: ${ch.states.map((st) => st.name).join(', ') || 'няма'}`),
    h('p', { class: 'hint' }, used ? `В тази сцена: ${used}.` : 'Провлачи го в сцената.'),
    h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => openCharacterEditor(ch) }, icon('pencil'), 'Промени')),
  );
}

// ---------------------------------------------------------------- overlays: pictures over the game's screen, outside the scene
// Overlays are pictures fixed to the screen (1170×540, screen pixels): they do not move with the scene and have no
// physics. Frames for the camera are overlays too (a frame open in the middle, a panel, a sign).
//   { id, kind: 'item', item, x, y (centre), scale, flip, character, u, state, charFlip, charScale, hidden }
// The picture's surface (in the overlay picture) is where one stands; a character can have its place on it (u: 0..1 along it).
// That character is always seen, wherever the kitten goes.
const overlayOf = (id) => (scene.overlays || []).find((e) => e.id === id) || null;
/** Overlay pictures are their own (library.overlayItems: { id, name, image, w, h, size, surface }), not the scene's items. */
const overlayItemOf = (e) => library.overlayItems.find((i) => i.id === e.item) || null;
/** Overlays are picked and moved only while their tab is open; otherwise it is drawn pale and clicks go to the scene. */
const overlaysEditable = () => mode !== 'play' && rightTab === 'overlays';

/** The element's box in screen pixels. */
function overlayBox(e) {
  if (e.kind === 'item') {
    const it = overlayItemOf(e);
    if (!it) return null;
    // scale grows it evenly; sx and sy stretch it (a beam made as long as the screen)
    const k = (it.size / it.w) * (e.scale || 1);
    const w = it.w * k * (e.sx || 1);
    const h = it.h * k * (e.sy || 1);
    return { x: e.x - w / 2, y: e.y - h / 2, w, h };
  }
  return null;
}
/** Where one stands on a new overlay picture: across its top, from the first row with ink in its middle (fractions). */
async function surfaceFromPicture(path) {
  const { alpha, w, h } = await alphaOf(path);
  let top = 0;
  for (let y = 0; y < h; y++) {
    let ink = false;
    for (let x = Math.floor(w * 0.3); x < w * 0.7 && !ink; x++) ink = alpha[y * w + x] > 60;
    if (ink) { top = y; break; }
  }
  const v = round(Math.min(1, top / h + 0.02), 3);
  return [[0.12, v], [0.88, v]];
}
/** A point turned with the overlay around its middle (sign -1 turns it back: from the screen into the picture). */
function spin(e, p, sign = 1) {
  const a = rad((e.angle || 0) * sign);
  if (!a) return p;
  const c = Math.cos(a);
  const sn = Math.sin(a);
  const dx = p.x - e.x;
  const dy = p.y - e.y;
  return { x: e.x + dx * c - dy * sn, y: e.y + dx * sn + dy * c };
}
/** Where one stands on the element: two points in screen pixels (turned with it). */
function overlaySurface(e) {
  const b = overlayBox(e);
  if (!b) return null;
  const it = overlayItemOf(e);
  const f = it?.surface || [[0.1, 0.1], [0.9, 0.1]];
  const fx = (v) => (e.flip ? 1 - v : v);
  return f.map(([u, v]) => { const p = spin(e, { x: b.x + fx(u) * b.w, y: b.y + v * b.h }); return [p.x, p.y]; });
}
/** The round handle that turns the overlay: above the middle of its top. */
const turnHandle = (e, b, z) => spin(e, { x: e.x, y: b.y - 28 / z });
/** The character's feet: its place on the surface. */
function overlayFeet(e) {
  const s = overlaySurface(e);
  if (!s) return null;
  const u = e.u ?? 0.5;
  return { x: s[0][0] + (s[1][0] - s[0][0]) * u, y: s[0][1] + (s[1][1] - s[0][1]) * u };
}
/** The character's box on the element, in screen pixels. */
function overlayCharBox(e) {
  const ch = e.character && charOf(e);
  const feet = ch && overlayFeet(e);
  const im = ch && img(stateOf(ch, e.state)?.frames[0]);
  const k = ch ? charScale(ch, e.charScale || 1) : 0;
  if (!feet || !im || !k) return null;
  const w = im.naturalWidth * k;
  const hh = im.naturalHeight * k;
  return { x: feet.x - w / 2, y: feet.y - hh, w, h: hh };
}
function dot(x, y, r, fill) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 1.5 / T.z;
  ctx.strokeStyle = '#fff';
  ctx.stroke();
}
/** Draws the overlays with the screen's top left at (ox, oy) in scene pixels. */
function drawOverlays(ox, oy) {
  const edit = mode !== 'play';
  for (const e of scene.overlays || []) {
    if (!edit && hiddenIds.has(e.id)) continue;
    const b = overlayBox(e);
    if (!b) continue;
    ctx.save();
    ctx.globalAlpha = edit && (!overlaysEditable() || e.hidden) ? 0.45 : 1;
    const it = overlayItemOf(e);
    const pic = it && img(it.image);
    // the picture's own frame: turned around its middle, flipped inside it
    const inFrame = () => {
      ctx.translate(ox + e.x, oy + e.y);
      ctx.rotate(rad(e.angle || 0));
      ctx.translate(-b.w / 2, -b.h / 2);
    };
    if (pic) {
      ctx.save();
      inFrame();
      if (e.flip) { ctx.translate(b.w, 0); ctx.scale(-1, 1); }
      ctx.drawImage(pic, 0, 0, b.w, b.h);
      ctx.restore();
    }
    const ch = e.character && charOf(e);
    const feet = ch && overlayFeet(e);
    if (ch && feet) {
      const ps = playStateOf(e);
      drawCharacter(ch, ox + feet.x, oy + feet.y, ps.state, ps.t, { scale: e.charScale || 1, flip: e.charFlip });
    }
    if (edit && overlaysEditable() && sel?.kind === 'overlay' && sel.id === e.id) {
      ctx.globalAlpha = 1;
      ctx.save();
      inFrame();
      ctx.setLineDash([6 / T.z, 4 / T.z]);
      ctx.lineWidth = 1.5 / T.z;
      ctx.strokeStyle = '#4b32ff';
      ctx.strokeRect(0, 0, b.w, b.h);
      ctx.setLineDash([]);
      // the size at the bottom right, the turn handle above the middle
      const sz = 9 / T.z;
      ctx.fillStyle = '#fff';
      ctx.fillRect(b.w - sz / 2, b.h - sz / 2, sz, sz);
      ctx.strokeRect(b.w - sz / 2, b.h - sz / 2, sz, sz);
      ctx.beginPath();
      ctx.moveTo(b.w / 2, 0);
      ctx.lineTo(b.w / 2, -28 / T.z);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(b.w / 2, -28 / T.z, 6 / T.z, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      // the surface: a green line with its two ends to drag
      const s = /** @type {number[][]} */ (overlaySurface(e));
      ctx.lineWidth = 4 / T.z;
      ctx.strokeStyle = 'rgba(30,180,100,.85)';
      ctx.beginPath();
      ctx.moveTo(ox + s[0][0], oy + s[0][1]);
      ctx.lineTo(ox + s[1][0], oy + s[1][1]);
      ctx.stroke();
      for (const [px, py] of s) dot(ox + px, oy + py, 6 / T.z, '#1eb464');
      // the character's place on it
      if (feet) dot(ox + feet.x, oy + feet.y, 6 / T.z, '#ff7a1a');
    }
    ctx.restore();
  }
}
/** What of the overlays is under a point (screen pixels): a handle of the selected element, a character, an element. */
function overlayHit(q, tol) {
  const list = scene.overlays || [];
  const cur = sel?.kind === 'overlay' ? overlayOf(sel.id) : null;
  const near = (x, y) => Math.hypot(q.x - x, q.y - y) < tol * 1.3;
  if (cur) {
    const b = overlayBox(cur);
    const s = overlaySurface(cur);
    if (s) { const i = s.findIndex(([x, y]) => near(x, y)); if (i >= 0) return { e: cur, part: 'point', i }; }
    const feet = cur.character && overlayFeet(cur);
    if (feet && near(feet.x, feet.y)) return { e: cur, part: 'char' };
    if (b) {
      const corner = spin(cur, { x: b.x + b.w, y: b.y + b.h });
      if (near(corner.x, corner.y)) return { e: cur, part: 'size' };
      const t = turnHandle(cur, b, view.z);
      if (near(t.x, t.y)) return { e: cur, part: 'turn' };
    }
  }
  const inBox = (b) => b && q.x >= b.x && q.x <= b.x + b.w && q.y >= b.y && q.y <= b.y + b.h;
  // a picture is picked where it is drawn, not in its see-through parts (a frame open in the middle lets clicks through)
  const onInk = (e, l) => {
    const b = /** @type {any} */ (overlayBox(e));
    const it = overlayItemOf(e);
    const a = it && alphaCache.get(it.image);
    if (!a) { if (it) alphaOf(it.image); return true; }
    let fx = (l.x - b.x) / b.w;
    if (e.flip) fx = 1 - fx;
    const px = Math.floor(fx * a.w);
    const py = Math.floor(((l.y - b.y) / b.h) * a.h);
    return a.alpha[py * a.w + px] > 20;
  };
  for (let i = list.length - 1; i >= 0; i--) {
    const e = list[i];
    if (inBox(overlayCharBox(e))) return { e, part: 'char' };
    const l = spin(e, q, -1);                             // the point in the picture's own (unturned) frame
    const b = overlayBox(e);
    if (b && l.x >= b.x && l.x <= b.x + b.w && l.y >= b.y && l.y <= b.y + b.h && onInk(e, l)) return { e, part: 'move' };
  }
  return null;
}
/** Drags an overlay handle to the point q (screen pixels). */
function overlayDrag(d, q) {
  const e = d.e;
  if (d.part === 'move') {
    e.x = round(d.x0 + q.x - d.qx);
    e.y = round(d.y0 + q.y - d.qy);
    d.moved = true;
  } else if (d.part === 'size') {
    // the corner stretches it, its top left stays; with Shift it keeps its proportions
    const it = overlayItemOf(e);
    if (!it) return;
    // in the picture's own frame as it was when the drag began
    const c0 = { x: d.x0, y: d.y0, angle: e.angle };
    const l = spin(c0, q, -1);
    const k = (it.size / it.w) * (e.scale || 1);
    let w = Math.max(10, l.x - d.bx);
    let hh = Math.max(10, l.y - d.by);
    if (d.shift) { const r = Math.max(w / d.bw, hh / d.bh); w = d.bw * r; hh = d.bh * r; }
    e.sx = round(w / (it.w * k), 3);
    e.sy = round(hh / (it.h * k), 3);
    const mid = spin(c0, { x: d.bx + w / 2, y: d.by + hh / 2 });
    e.x = round(mid.x);
    e.y = round(mid.y);
  } else if (d.part === 'turn') {
    let a = deg(Math.atan2(q.x - e.x, -(q.y - e.y)));
    if (d.shift) a = Math.round(a / 15) * 15;
    e.angle = round(((a + 540) % 360) - 180);
  } else if (d.part === 'point') {
    const b = /** @type {any} */ (overlayBox(e));
    const l = spin(e, q, -1);
    let fx = clamp((l.x - b.x) / b.w, -0.2, 1.2);
    if (e.flip) fx = 1 - fx;
    const it = overlayItemOf(e);
    if (!it) return;
    it.surface ||= [[0.12, 0.1], [0.88, 0.1]];
    it.surface[d.i] = [round(fx, 3), round(clamp((l.y - b.y) / b.h, -0.2, 1.2), 3)];
    d.library = true;
  } else if (d.part === 'char') {
    const s = /** @type {number[][]} */ (overlaySurface(e));
    const dx = s[1][0] - s[0][0];
    const dy = s[1][1] - s[0][1];
    const len = dx * dx + dy * dy || 1;
    e.u = round(clamp(((q.x - s[0][0]) * dx + (q.y - s[0][1]) * dy) / len, 0, 1), 3);
  }
}
function addOverlay(it) {
  pushUndo();
  scene.overlays ||= [];
  const n = scene.overlays.length;
  // a picture as wide as the screen (a frame for the camera) goes in the middle; others near the bottom left
  const wide = it.size >= CAMERA.w * 0.8;
  const e = { id: uid('h'), kind: 'item', item: it.id, x: wide ? CAMERA.w / 2 : 130 + n * 20, y: wide ? CAMERA.h / 2 : CAMERA.h - 90 - n * 20, scale: 1, flip: false, character: null, u: 0.5, state: null, charFlip: false, charScale: 1 };
  scene.overlays.push(e);
  select({ kind: 'overlay', id: e.id });
}
const overlayName = (e) => overlayItemOf(e)?.name || 'картинка';
/** A new overlay picture: uploaded in the Overlays tab, with its surface found across its top; placed on the screen at once. */
async function addOverlayPictures(files) {
  for (const file of [...files].filter(isPicture)) {
    try {
      const path = await uploadPng(file);
      const im = await loadImage(path);
      const name = file.name.replace(/\.(png|jpe?g|webp)$/i, '').replace(/[-_]+/g, ' ');
      const it = { id: uniqueId(slug(name) || 'overlay', library.overlayItems.map((x) => x.id)), name, image: path, w: im.naturalWidth, h: im.naturalHeight,
        size: Math.min(im.naturalWidth, CAMERA.w), surface: await surfaceFromPicture(path) };   // overlays are in screen pixels: real size
      library.overlayItems.push(it);
      saveLibrary();
      addOverlay(it);
    } catch (e) { flash(`${file.name}: ${e.message}`, true); }
  }
}
function deleteOverlayItem(it) {
  const used = (scene.overlays || []).some((e) => e.item === it.id);
  if (!confirm(`Да изтрия ли картинката „${it.name}“?${used ? ' Махам я и от overlays на тази сцена.' : ''}`)) return;
  library.overlayItems = library.overlayItems.filter((x) => x !== it);
  if (used) change('del-overlay-item', () => { scene.overlays = scene.overlays.filter((e) => e.item !== it.id); });
  removeImageIfUnused(it.image);
  saveLibrary();
  select(null);
}
function overlaysTab(box) {
  const list = scene.overlays || [];
  box.append(
    h('h3', {}, 'Overlays'),
    h('p', { class: 'hint' }, 'Слой над играта, закачен за екрана: не се мести със сцената и няма физика. Тук слагаш предмети (например рафт в единия край), отбелязваш на коя част от тях се стъпва и слагаш там герой. Той се вижда винаги, където и да отиде котето. Героите по подразбиране са в сцената; в overlays са само тези, сложени тук.'),
    h('h4', {}, 'Картинки'),
    h('p', { class: 'hint' }, 'Свои картинки, не предметите от сцената. Клик слага предмета на екрана.'),
    h('div', { class: 'overlay-items' },
      library.overlayItems.map((it) => h('button', { type: 'button', class: 'overlay-pick', title: it.name, onclick: () => addOverlay(it) }, h('img', { src: DATA + it.image, alt: '' }), h('span', {}, it.name))),
      h('label', { class: 'overlay-pick add' }, icon('upload'), h('span', {}, 'Нов (PNG)'),
        h('input', { type: 'file', accept: PICTURES, multiple: true, hidden: true, onchange: (ev) => { addOverlayPictures(ev.target.files || []); ev.target.value = ''; } }))),
    list.length
      ? h('div', { class: 'overlay-list' }, list.map((e) => {
        const ch = e.character && charOf(e);
        return h('button', { type: 'button', class: 'overlay-row' + (sel?.kind === 'overlay' && sel.id === e.id ? ' on' : ''), onclick: () => select({ kind: 'overlay', id: e.id }) },
          overlayItemOf(e) ? h('img', { src: DATA + overlayItemOf(e)?.image, alt: '' }) : icon('square'),
          h('span', {}, overlayName(e) + (ch ? ' + ' + ch.name : '')),
          h('small', {}, e.hidden ? 'скрит' : ''));
      }))
      : h('p', { class: 'hint' }, 'Още няма нищо в overlays.'),
    h('p', { class: 'hint' }, 'Докато този таб е отворен, overlays се избират и мести в рамката на камерата: зелената линия е повърхността (дърпай краищата ѝ), оранжевата точка е мястото на героя по нея, квадратчето долу вдясно ги разтяга (със Shift в пропорция). Иначе са бледи и не пречат.'),
  );
}
function overlayPanel(e) {
  const ch = e.character && charOf(e);
  const it = overlayItemOf(e);
  const box = overlayBox(e);
  const k = () => (it.size / it.w) * (e.scale || 1);   // read when typed: "Размер" may have changed since
  const looks = [
    field('Размер', e.scale || 1, (v) => change('hs' + e.id, () => { e.scale = v; }), { tip: 'Колко голяма е картинката на екрана: 1 е размерът ѝ в библиотеката.', kind: 'range', min: 0.1, max: 4, step: 0.05, suffix: '×' }),
    field('Ъгъл', round(e.angle || 0), (v) => change('ha' + e.id, () => { e.angle = v; }), { tip: 'Завъртане на картинката в градуси: 0 е както е нарисувана.', kind: 'range', min: -180, max: 180, step: 1, suffix: '°' }),
    ...(it && box ? [
      h('div', { class: 'pair' },
        field('Ширина', round(box.w), (v) => { if (v > 4) change('hsx' + e.id, () => { e.sx = round(v / (it.w * k()), 3); }); }),
        field('Височина', round(box.h), (v) => { if (v > 4) change('hsy' + e.id, () => { e.sy = round(v / (it.h * k()), 3); }); })),
      ...((e.sx && e.sx !== 1) || (e.sy && e.sy !== 1)
        ? [h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => { change('hs1' + e.id, () => { delete e.sx; delete e.sy; }); renderPanel(); } }, 'Без разтягане'))]
        : []),
      h('p', { class: 'hint' }, 'Квадратчето долу вдясно го разтяга (със Shift запазва пропорцията), кръгчето отгоре го завърта (със Shift през 15°).'),
    ] : []),
    h('div', { class: 'checks' }, field('огледален', !!e.flip, (v) => change('hfl' + e.id, () => { e.flip = v; }), { kind: 'check' })),
    layerRow('overlay', e),
    ...(it ? [
      h('h4', {}, 'Картинката (за всички сцени)'),
      field('Име', it.name, (v) => { it.name = v; saveLibrary(); }, { kind: 'text' }),
      field('Ширина', it.size, (v) => { if (v > 4) { it.size = v; saveLibrary(); } }),
      h('p', { class: 'hint' }, 'Повърхност: зелената линия, на нея стои героят. Дърпай двата ѝ края в рамката на камерата; пази се в картинката.'),
      h('div', { class: 'row' },
        h('button', { type: 'button', onclick: async () => { it.surface = await surfaceFromPicture(it.image); saveLibrary(); renderPanel(); } }, 'Повърхността отгоре'),
        h('button', { type: 'button', class: 'danger', onclick: () => deleteOverlayItem(it) }, 'Изтрий картинката')),
    ] : []),
  ];
  panel.append(
    h('h3', {}, 'Overlay · ' + overlayName(e)),
    h('div', { class: 'pair' },
      field('X', round(e.x), (v) => change('hx' + e.id, () => { e.x = v; })),
      field('Y', round(e.y), (v) => change('hy' + e.id, () => { e.y = v; }))),
    ...looks,
    h('h4', {}, 'Място за герой'),
    field('Герой', e.character || '', (v) => { change('hch' + e.id, () => { e.character = v || null; e.state = (v && library.characters.find((c) => c.id === v)?.defaultState) || null; }); renderPanel(); },
      { kind: 'select', options: [['', 'няма'], ...library.characters.map((c) => [c.id, c.name])] }),
    ...(ch ? [
      field('Място по повърхността', e.u ?? 0.5, (v) => change('hu' + e.id, () => { e.u = v; }), { tip: 'Къде по картинката стои героят: 0 е в левия край, 0.5 в средата, 1 в десния.', kind: 'range', min: 0, max: 1, step: 0.01 }),
      field('Размер на героя', e.charScale || 1, (v) => change('hcs' + e.id, () => { e.charScale = v; }), { tip: 'Колко голям е героят върху картинката: 1 е размерът му в библиотеката.', kind: 'range', min: 0.2, max: 4, step: 0.05, suffix: '×' }),
      field('Състояние в началото', stateOf(ch, e.state)?.id || '', (v) => change('hst' + e.id, () => { e.state = v; }), { kind: 'select', options: ch.states.map((st) => [st.id, st.name]) }),
      h('div', { class: 'checks' }, field('героят е огледален', !!e.charFlip, (v) => change('hcf' + e.id, () => { e.charFlip = v; }), { kind: 'check' })),
    ] : []),
    h('div', { class: 'checks' }, field('скрит в началото', !!e.hidden, (v) => change('hhid' + e.id, () => { e.hidden = v; }), { kind: 'check' })),
    h('p', { class: 'hint' }, 'Закачено за екрана на играта, не за сцената. Събитията могат да го покажат или скрият, а героят тук говори и сменя състояния като героите в сцената.'),
    h('div', { class: 'row' }, h('button', { type: 'button', class: 'danger', onclick: () => removeSelected() }, icon('trash-2'), 'Махни')),
  );
}

/** Splits a text into lines no wider than `max` in the current font. */
function wrapText(text, max) {
  const lines = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    const next = line ? line + ' ' + word : word;
    if (line && ctx.measureText(next).width > max) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}
/** The lines being said: a bubble over the speaker's head (in the scene or the overlays), the narrator's at the top. */
function drawBubbles(ox, oy, sw, sh) {
  const pad = 14;
  const lh = 27;
  for (const b of bubbles) {
    const a = b.who === NARRATOR ? null : speakerById(b.who);
    const inOverlays = !!a && (scene.overlays || []).includes(a);
    let top = null;                                       // the point over the speaker's head
    let bottom = null;                                    // ... and under its feet, if there is no room above
    if (a && !hiddenIds.has(a.id)) {
      if (inOverlays) { const cb = overlayCharBox(a); if (cb) { top = { x: ox + cb.x + cb.w / 2, y: oy + cb.y }; bottom = { x: top.x, y: oy + cb.y + cb.h }; } }
      else { const box = actorBox(a); if (box) { top = { x: a.x, y: box.y0 }; bottom = { x: a.x, y: box.y1 }; } }
    }
    ctx.save();
    ctx.font = '600 21px Inter, system-ui, sans-serif';
    const lines = wrapText(b.text, 340);
    const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + pad * 2;
    const hh = lines.length * lh + pad * 2 - 6;
    let x;
    let y;
    let tail = 0;                                         // 1: tail down to the head, -1: tail up to the feet
    if (!top) { x = ox + sw / 2 - w / 2; y = oy + 64; }
    else if (top.y - 18 - hh >= oy + 8) { x = top.x - w / 2; y = top.y - 18 - hh; tail = 1; }
    else { x = bottom.x - w / 2; y = bottom.y + 18; tail = -1; }
    x = clamp(x, ox + 8, ox + sw - 8 - w);
    y = clamp(y, oy + 8, oy + sh - 8 - hh);
    b.box = { x, y, w, h: hh };                          // where it is, for a click that hides it
    ctx.fillStyle = top ? '#ffffff' : '#fff6d8';
    ctx.strokeStyle = top ? '#2b2050' : '#c99a2e';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(x, y, w, hh, 16);
    ctx.fill();
    ctx.stroke();
    if (tail) {
      const tx = clamp((tail > 0 ? top : bottom).x, x + 20, x + w - 20);
      const ty = tail > 0 ? y + hh : y;
      ctx.beginPath();
      ctx.moveTo(tx - 10, ty);
      ctx.lineTo(tx, ty + tail * 14);
      ctx.lineTo(tx + 10, ty);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(tx - 10, ty);
      ctx.lineTo(tx, ty + tail * 14);
      ctx.lineTo(tx + 10, ty);
      ctx.stroke();
    }
    ctx.fillStyle = '#2b2050';
    ctx.textBaseline = 'top';
    lines.forEach((l, i) => ctx.fillText(l, x + pad, y + pad + i * lh));
    ctx.restore();
  }
}
function cameraPanel() {
  const c = cameraOf();
  const vig = vignetteOf();
  const glow = kittenLightOf();
  panel.append(
    h('h3', {}, 'Камера'),
    h('div', { class: 'pair' },
      field('X', round(c.x), (v) => change('cam-x', () => setCamera({ x: v }))),
      field('Y', round(c.y), (v) => change('cam-y', () => setCamera({ y: v })))),
    h('p', { class: 'hint' }, `Какво вижда детето, когато нивото започне: екранът на играта, ${c.w}×${c.h}, едно към едно. Щом котето тръгне, камерата го следва. Местиш я за етикета.`),
    scene.camera
      ? h('button', { type: 'button', class: 'pill-btn', onclick: () => change('cam-auto', () => { delete scene.camera; renderPanel(); }) }, 'Около котето')
      : h('p', { class: 'hint' }, 'Сега рамката стои около котето.'),
    h('hr'),
    h('h4', {}, 'Тъмни краища'),
    field('Сила', vig.strength, (v) => change('vig-s', () => setVignette({ strength: v })),
      { tip: 'Колко потъмняват краищата на екрана, за да гледа окото към средата: 0 никак.', kind: 'range', min: 0, max: 1, step: 0.05 }),
    field('Радиус', vig.radius, (v) => change('vig-r', () => setVignette({ radius: v })),
      { tip: 'Колко голяма е светлата среда: малко потъмнява почти целия екран, много само самите краища.', kind: 'range', min: 0.05, max: 0.95, step: 0.05 }),
    h('h4', {}, 'Светлина около котето'),
    field('Сила', glow.strength, (v) => change('kl-s', () => setKittenLight({ strength: v })),
      { tip: 'Колко светло е около котето, където и да отиде: 0 никак.', kind: 'range', min: 0, max: 1, step: 0.05 }),
    field('Размер', glow.size, (v) => change('kl-r', () => setKittenLight({ size: v })),
      { tip: 'Колко далеч от котето стига светлината, в пиксели на сцената.', kind: 'range', min: 40, max: 500, step: 10, suffix: ' px' }),
  );
}
/** Light around the kitten: strength 0 (none) to 1, size = how far it reaches (scene pixels). */
const KITTEN_LIGHT = { strength: 0, size: 160 };
const kittenLightOf = () => ({ ...KITTEN_LIGHT, ...(scene.kittenLight || {}) });
function setKittenLight(next) {
  const v = { ...kittenLightOf(), ...next };
  if (!v.strength) delete scene.kittenLight; else scene.kittenLight = v;
}
/** Draws the light around the kitten (at x, y), inside the camera's view c. */
function drawKittenLight(x, y, c) {
  const { strength, size } = kittenLightOf();
  if (!strength) return;
  const g = ctx.createRadialGradient(x, y, 0, x, y, size);
  g.addColorStop(0, `rgba(255,244,214,${strength * 0.9})`);
  g.addColorStop(0.45, `rgba(255,236,190,${strength * 0.45})`);
  g.addColorStop(1, 'rgba(255,236,190,0)');
  ctx.save();
  ctx.beginPath();
  ctx.rect(c.x, c.y, c.w, c.h);
  ctx.clip();
  ctx.globalCompositeOperation = 'screen';
  ctx.fillStyle = g;
  ctx.fillRect(x - size, y - size, size * 2, size * 2);
  ctx.restore();
}
/** Dark edges over what the camera sees: strength 0 (none) to 1, radius = how far out the light middle reaches. */
const VIGNETTE = { strength: 0, radius: 0.4 };
const vignetteOf = () => ({ ...VIGNETTE, ...(scene.vignette || {}) });
function setVignette(next) {
  const v = { ...vignetteOf(), ...next };
  if (!v.strength) delete scene.vignette; else scene.vignette = v;
}
/** Draws the dark edges over the camera's view c (scene pixels). */
function drawVignette(c) {
  const { strength, radius } = vignetteOf();
  if (!strength) return;
  const cx = c.x + c.w / 2;
  const cy = c.y + c.h / 2;
  const r = Math.hypot(c.w, c.h) / 2;
  const g = ctx.createRadialGradient(cx, cy, r * radius, cx, cy, r);
  g.addColorStop(0, 'rgba(15,10,25,0)');
  g.addColorStop(1, `rgba(15,10,25,${strength * 0.85})`);
  ctx.save();
  ctx.fillStyle = g;
  ctx.fillRect(c.x, c.y, c.w, c.h);
  ctx.restore();
}

function itemPanel(it) {
  const usedHere = scene.placed.filter((p) => p.item === it.id).length;
  panel.append(
    h('h3', {}, it.name),
    h('img', { class: 'thumb', src: DATA + it.image, alt: '' }),
    h('p', { class: 'hint' }, it.description || 'Без описание.'),
    h('p', { class: 'hint' }, `${it.body === 'dynamic' ? 'Пада и се бута' : 'Неподвижен'} · триене ${it.friction} · отскок ${it.bounce} · тегло ${it.density}${it.breakable ? ` · чупи се (здравина ${it.strength ?? 6})` : ''} · ширина ${it.size} px · ${piecesOf(it).length} части`),
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'primary', onclick: () => placeItem(it, view.x + canvasW() / 2 / view.z, view.y + canvasH() / 2 / view.z) }, 'Сложи в сцената'),
      h('button', { type: 'button', onclick: () => openItemEditor(it) }, 'Промени…')),
    h('p', { class: 'hint' }, `В тази сцена: ${usedHere}.`),
  );
}

/** The scene's background: pick one, add one, and the chosen one's settings. */
function backgroundSection() {
  const setBg = (id) => { change('background', () => { scene.background = id; }); renderPanel(); };
  const tiles = h('div', { class: 'bg-grid' },
    h('button', { type: 'button', class: 'bg-tile none' + (scene.background ? '' : ' on'), onclick: () => setBg(null) }, 'без фон'),
    ...library.backgrounds.map((b) => h('button', { type: 'button', class: 'bg-tile' + (scene.background === b.id ? ' on' : ''), title: b.name, onclick: () => setBg(b.id) },
      h('img', { src: DATA + b.image, alt: '' }), h('span', {}, b.name))),
    h('button', { type: 'button', class: 'bg-tile add', onclick: () => pickFiles('background') }, icon('plus'), 'PNG'));
  const out = [h('h4', {}, 'Фон'), tiles];
  const b = library.backgrounds.find((x) => x.id === scene.background);
  if (!b) return out;
  const edit = (fn) => { fn(); saveLibrary(); };
  out.push(
    field('Име на фона', b.name, (v) => edit(() => { b.name = v; }), { kind: 'text' }),
    field('Как стои', b.fit, (v) => edit(() => { b.fit = v; }), { kind: 'select', options: [['cover', 'покрива сцената'], ['stretch', 'разтегнат по сцената'], ['tile', 'повтаря се хоризонтално'], ['natural', 'истински размер']] }),
    field('Отместване хоризонтално', b.alignX, (v) => edit(() => { b.alignX = v; }), { tip: 'Коя част от фона се вижда, когато е по-широк от сцената: 0 левият край, 0.5 средата, 1 десният.', kind: 'range', min: 0, max: 1, step: 0.01 }),
    field('Отместване вертикално', b.alignY, (v) => edit(() => { b.alignY = v; }), { tip: 'Коя част от фона се вижда, когато е по-висок от сцената: 0 горният край, 0.5 средата, 1 долният.', kind: 'range', min: 0, max: 1, step: 0.01 }),
    h('p', { class: 'hint' }, `${b.w}×${b.h} px. Фонът е общ: промените тук важат за всички сцени с него.`),
    h('div', { class: 'row' },
      h('label', { class: 'add' }, 'Смени картинката', h('input', { type: 'file', accept: PICTURES, hidden: true, onchange: async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const path = await uploadPng(file);
        const im = await loadImage(path);
        edit(() => { b.image = path; b.w = im.naturalWidth; b.h = im.naturalHeight; });
        renderPanel();
      } })),
      h('span', { style: 'flex:1' }),
      h('button', { type: 'button', class: 'danger', onclick: () => deleteBackground(b) }, 'Изтрий фона')),
  );
  return out;
}

function deleteBackground(b) {
  if (!confirm(`Да изтрия ли фона „${b.name}“? Сцените, които го ползват, остават без фон.`)) return;
  library.backgrounds = library.backgrounds.filter((x) => x !== b);
  if (scene.background === b.id) change('background', () => { scene.background = null; });
  removeImageIfUnused(b.image);
  saveLibrary();
  renderPanel();
}
function deleteItem(it) {
  if (!confirm(`Да изтрия ли предмета „${it.name}“? Махам го и от тази сцена; в други сцени просто няма да се показва.`)) return false;
  library.items = library.items.filter((x) => x !== it);
  if (scene.placed.some((p) => p.item === it.id)) change('del-item', () => { scene.placed = scene.placed.filter((p) => p.item !== it.id); });
  removeImageIfUnused(it.image);
  saveLibrary();
  select(null);
  return true;
}
function removeImageIfUnused(path) {
  const used = library.items.some((x) => x.image === path) || library.backgrounds.some((x) => x.image === path)
    || library.overlayItems.some((x) => x.image === path) || (scene.overlays || []).some((e) => e.image === path)
    || library.characters.some((c) => c.states.some((st) => st.frames.includes(path)));
  if (!used) api('DELETE', 'images/' + path.split('/').pop()).catch(() => {});
}

// ---------------------------------------------------------------- scene actions
function placeItem(it, x, y) {
  stopSettle();
  pushUndo();
  const p = { id: uid('p'), item: it.id, x: round(x), y: round(y), angle: 0, scale: 1, flip: false, pinned: false, target: false };
  scene.placed.push(p);
  select({ kind: 'placed', id: p.id });
  startSettle();
}
// ---------------------------------------------------------------- layers: what is drawn over what
// Items, characters and overlays each have their own stack (the list's order: the last one is on top).
const stackOf = (kind) => (kind === 'placed' ? scene.placed : kind === 'actor' ? scene.characters : kind === 'overlay' ? scene.overlays : null);
/** Moves the selected thing in its stack: +1 / -1 one step, Infinity / -Infinity to the top / bottom. */
function restack(dir) {
  const list = sel && stackOf(sel.kind);
  const thing = selected();
  const i = list ? list.indexOf(thing) : -1;
  if (!list || i < 0) return;
  const j = dir === Infinity ? list.length - 1 : dir === -Infinity ? 0 : clamp(i + dir, 0, list.length - 1);
  if (i === j) return;
  change('layer-' + sel.id, () => { list.splice(i, 1); list.splice(j, 0, thing); });
  renderPanel();
}
/** The layer buttons for the inspector: where it is in its stack, and top / up / down / bottom. */
function layerRow(kind, thing) {
  const list = stackOf(kind) || [];
  const i = list.indexOf(thing);
  const n = list.length;
  const btn = (name, tip, dir, off) => h('button', { type: 'button', class: 'icon-only', title: tip, disabled: off, onclick: () => restack(dir) }, icon(name));
  return h('div', { class: 'field layer' },
    h('span', {}, 'Слой', h('b', {}, `${i + 1} от ${n}`)),
    h('div', { class: 'row' },
      btn('arrow-up-to-line', 'Най-отгоре (⇧⌘])', Infinity, i === n - 1),
      btn('arrow-up', 'Нагоре (⌘])', 1, i === n - 1),
      btn('arrow-down', 'Надолу (⌘[)', -1, i === 0),
      btn('arrow-down-to-line', 'Най-отдолу (⇧⌘[)', -Infinity, i === 0)));
}
function duplicate() {
  const thing = selected();
  if (!thing || !sel) return;
  pushUndo();
  if (sel.kind === 'placed') {
    const p = { ...thing, id: uid('p'), x: thing.x + 30, y: thing.y - 30 };
    scene.placed.push(p);
    select({ kind: 'placed', id: p.id });
    startSettle();
  } else if (sel.kind === 'solid') {
    const s = { ...thing, id: uid('s'), points: thing.points.map(([x, y]) => [x + 30, y - 30]) };
    scene.solids.push(s);
    select({ kind: 'solid', id: s.id });
  }
}
function removeSelected() {
  if (!sel) return;
  if (sel.kind === 'item') { const it = selected(); if (it) deleteItem(it); return; }
  if (sel.kind === 'place') { removePlace(sel.id); select(null); return; }
  if (sel.kind !== 'placed' && sel.kind !== 'solid' && sel.kind !== 'actor' && sel.kind !== 'overlay') return;
  pushUndo();
  if (sel.kind === 'overlay') scene.overlays = scene.overlays.filter((e) => e.id !== sel?.id);
  else if (sel.kind === 'actor') scene.characters = scene.characters.filter((a) => a.id !== sel?.id);
  else if (sel.kind === 'placed') scene.placed = scene.placed.filter((p) => p.id !== sel?.id);
  else scene.solids = scene.solids.filter((s) => s.id !== sel?.id);
  select(null);
  startSettle();
}

async function openScene(id) {
  if (dirty && !confirm('Има незапазени промени в тази сцена. Да ги загубя ли?')) return;
  stopPlay();
  stopSettle();
  try {
    const data = await api('GET', 'scenes/' + id);
    scene = { ...blankScene(), ...data, edges: { ...blankScene().edges, ...(data.edges || {}) }, kitten: { ...blankScene().kitten, ...(data.kitten || {}) } };
    scene.placed ||= [];
    scene.characters ||= [];
    scene.overlays = (scene.overlays || []).filter((e) => e.kind === 'item');   // overlays are pictures only
    scene.solids ||= [];
    undoStack.length = 0;
    redoStack.length = 0;
    dirty = false;
    sel = null;
    try { localStorage.setItem('ak-editor-scene', id); } catch { /* fine */ }
    fitView();
    renderAll();
  } catch (e) {
    flash('Не се отвори: ' + e.message, true);
  }
}
function newScene(copy = false) {
  if (dirty && !confirm('Има незапазени промени в тази сцена. Да ги загубя ли?')) return;
  stopPlay();
  stopSettle();
  const next = copy ? { ...JSON.parse(snapshot()), id: null, name: scene.name + ' (копие)' } : blankScene();
  if (!copy && library.backgrounds.length) next.background = library.backgrounds[library.backgrounds.length - 1].id;
  scene = next;
  undoStack.length = 0;
  redoStack.length = 0;
  dirty = copy;
  sel = null;
  fitView();
  renderAll();
}
async function deleteScene() {
  if (!scene.id) { newScene(); return; }
  if (!confirm(`Да изтрия ли сцената „${scene.name}“? Това не може да се върне.`)) return;
  await api('DELETE', 'scenes/' + scene.id);
  sceneList = await api('GET', 'scenes');
  if (levelOrder.includes(scene.id)) saveLevels();      // levels() leaves the deleted one out
  dirty = false;
  if (sceneList.length) await openScene(sceneList[0].id); else newScene();
}

// ---------------------------------------------------------------- view
function canvasW() { return canvas.clientWidth; }
function canvasH() { return canvas.clientHeight; }
function fitView() {
  const cw = canvasW() || 800;
  const ch = canvasH() || 500;
  const top = 84;
  const bottom = 58;
  view.z = Math.min((cw - 48) / scene.w, (ch - top - bottom) / scene.h);
  view.x = scene.w / 2 - cw / 2 / view.z;
  view.y = scene.h / 2 - (top + (ch - top - bottom) / 2) / view.z;
  view.touched = false;
}
function zoomAt(sx, sy, factor) {
  const wx = view.x + sx / view.z;
  const wy = view.y + sy / view.z;
  view.z = clamp(view.z * factor, 0.05, 8);
  view.touched = true;
  view.x = wx - sx / view.z;
  view.y = wy - sy / view.z;
}
const toWorld = (sx, sy) => ({ x: T.x + sx / T.z, y: T.y + sy / T.z });
/** The transform in use this frame (the editor's view, or the camera while playing). */
const T = { z: 1, x: 0, y: 0 };

// ---------------------------------------------------------------- geometry of things in the scene
function placedLocal(p, it, wx, wy) {
  const { kx, ky } = itemScale(it, p);
  const a = -rad(p.angle);
  const dx = wx - p.x;
  const dy = wy - p.y;
  const rx = dx * Math.cos(a) - dy * Math.sin(a);
  const ry = dx * Math.sin(a) + dy * Math.cos(a);
  return { ix: rx / kx + it.w / 2, iy: ry / ky + it.h / 2 };
}
function placedToWorld(p, it, ix, iy) {
  const { kx, ky } = itemScale(it, p);
  const a = rad(p.angle);
  const lx = (ix - it.w / 2) * kx;
  const ly = (iy - it.h / 2) * ky;
  return { x: p.x + lx * Math.cos(a) - ly * Math.sin(a), y: p.y + lx * Math.sin(a) + ly * Math.cos(a) };
}
function hitPlaced(p, wx, wy) {
  const it = itemOf(p);
  if (!it) return false;
  const { ix, iy } = placedLocal(p, it, wx, wy);
  if (it.outline?.length >= 3) return pointInPolygon(ix, iy, it.outline);
  return ix >= 0 && iy >= 0 && ix <= it.w && iy <= it.h;
}
function distToSegment(px, py, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = dx * dx + dy * dy;
  const t = len ? clamp(((px - a[0]) * dx + (py - a[1]) * dy) / len, 0, 1) : 0;
  return { d: Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy), t };
}
function hitSolid(s, wx, wy, tol) {
  const pts = solidPoints(s);
  const closed = s.kind === 'shape';
  if (closed && pts.length >= 3 && pointInPolygon(wx, wy, pts)) return true;
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) if (distToSegment(wx, wy, pts[i], pts[(i + 1) % pts.length]).d < tol) return true;
  return false;
}
/** The selected placed item's handles, in world coordinates. */
function handlesOf(p) {
  const it = itemOf(p);
  if (!it) return null;
  const { ky } = itemScale(it, p);
  const a = rad(p.angle);
  const corner = placedToWorld(p, it, p.flip ? 0 : it.w, it.h);
  const topMid = placedToWorld(p, it, it.w / 2, 0);
  const up = { x: Math.sin(a), y: -Math.cos(a) };
  const reach = 28 / T.z;
  return { scale: corner, rotate: { x: topMid.x + up.x * reach, y: topMid.y + up.y * reach }, topMid, ky };
}

// ---------------------------------------------------------------- pointer: editing
/** @type {null | { type: string, [k: string]: any }} */
let drag = null;
/** @type {null | { kind: 'line', points: number[][], down: boolean, last: { x: number, y: number } | null, free: boolean }} */
let draft = null;
let spaceDown = false;
let pointer = { x: 0, y: 0, sx: 0, sy: 0 };

function setTool(t) {
  if (draft) finishDraft();
  tool = t;
  draft = null;
  for (const b of $$('[data-tool]')) b.classList.toggle('on', b.dataset.tool === t);
  const tips = {
    select: 'Клик избира, влаченето мести. Влачи празно място, за да местиш изгледа; колелцето или два пръста също местят, ⌘ + колелце (или щипване) увеличава.',
    line: 'Земя: клик слага точка, влаченето рисува свободно. Двоен клик или Enter завършва, Backspace маха последната точка, Esc отказва.',
  };
  help.textContent = tips[t];
}
for (const b of $$('[data-tool]')) b.addEventListener('click', () => setTool(/** @type {string} */ (b.dataset.tool)));

function finishDraft() {
  if (!draft) return;
  let pts = draft.points;
  // a double click puts the same point twice
  while (pts.length > 1 && Math.hypot(pts[pts.length - 1][0] - pts[pts.length - 2][0], pts[pts.length - 1][1] - pts[pts.length - 2][1]) < 3 / view.z) pts.pop();
  if (draft.free) pts = simplifyLine(pts, 2.5 / view.z);
  if (pts.length >= 2) {
    pushUndo();
    const s = { id: uid('s'), kind: draft.kind, name: '', points: pts.map(([x, y]) => [round(x), round(y)]), smooth: false, friction: 0.8, bounce: 0, target: false };
    scene.solids.push(s);
    draft = null;
    setTool('select');
    select({ kind: 'solid', id: s.id });
    startSettle();
  } else {
    draft = null;
  }
}

function stagePoint(e) {
  const r = canvas.getBoundingClientRect();
  const sx = e.clientX - r.left;
  const sy = e.clientY - r.top;
  const w = toWorld(sx, sy);
  return { sx, sy, x: w.x, y: w.y };
}

canvas.addEventListener('pointerdown', (e) => {
  if (mode === 'play') return playPointerDown(e);
  stopSettle();
  undoMark = null;                                     // only this press's own undo step may be given back
  const pt = stagePoint(e);
  pointer = pt;
  canvas.setPointerCapture(e.pointerId);
  if (e.button === 1 || spaceDown) { drag = { type: 'pan', sx: pt.sx, sy: pt.sy, vx: view.x, vy: view.y }; return; }
  if (e.button === 2) return;
  const tol = 8 / view.z;

  if (tool === 'line') {
    if (!draft) draft = { kind: 'line', points: [], down: false, last: null, free: false };
    draft.points.push([pt.x, pt.y]);
    draft.down = true;
    draft.last = { x: pt.sx, y: pt.sy };
    return;
  }

  // select tool: handles of the selected thing first
  const cur = selected();
  if (sel?.kind === 'placed' && cur) {
    const hd = handlesOf(cur);
    if (hd && Math.hypot(pt.x - hd.rotate.x, pt.y - hd.rotate.y) < tol * 1.3) { pushUndo(); drag = { type: 'rotate', p: cur }; return; }
    if (hd && Math.hypot(pt.x - hd.scale.x, pt.y - hd.scale.y) < tol * 1.3) { pushUndo(); drag = { type: 'scale', p: cur, s0: cur.scale, d0: Math.hypot(pt.x - cur.x, pt.y - cur.y) || 1 }; return; }
  }
  if (sel?.kind === 'solid' && cur) {
    const i = cur.points.findIndex(([x, y]) => Math.hypot(pt.x - x, pt.y - y) < tol);
    if (i >= 0) {
      if (e.altKey) { deletePoint(cur, i); return; }
      pushUndo();
      drag = { type: 'point', s: cur, i };
      return;
    }
  }
  // the places of the tasks (only while their tab is open)
  const spot = tasksEditable() ? placeHit(pt, tol) : null;
  if (spot) {
    if (sel?.kind !== 'place' || sel.id !== spot.id) select({ kind: 'place', id: spot.id });
    pushUndo();
    drag = { type: 'place', spot, dx: pt.x - spot.x, dy: pt.y - spot.y };
    return;
  }
  // the overlays lie over everything (only while its tab is open)
  const c0 = cameraOf();
  const q = { x: pt.x - c0.x, y: pt.y - c0.y };     // the point on the game's screen
  const hh = overlaysEditable() ? overlayHit(q, tol) : null;
  if (hh) {
    if (sel?.kind !== 'overlay' || sel.id !== hh.e.id) select({ kind: 'overlay', id: hh.e.id });
    pushUndo();
    const e = hh.e;
    const b0 = /** @type {any} */ (overlayBox(e));
    drag = { type: 'overlay', part: hh.part, i: hh.i, e, qx: q.x, qy: q.y, x0: e.x, y0: e.y, bx: b0.x, by: b0.y, bw: b0.w, bh: b0.h, shift: false, moved: hh.part !== 'move' };
    return;
  }
  // the camera, by its label
  const c = cameraOf();
  if (cameraHit(c, pt)) {
    select({ kind: 'camera' });
    pushUndo();
    drag = { type: 'camera-move', dx: pt.x - c.x, dy: pt.y - c.y };
    return;
  }
  // the scene's edges and corners resize it
  const edge = sceneEdgeHit(pt, tol);
  if (edge) {
    pushUndo();
    drag = { type: 'scene-size', edge, sx: pt.sx, sy: pt.sy, w0: scene.w, h0: scene.h, vx: view.x, vy: view.y, orig: JSON.parse(snapshot()) };
    return;
  }
  // the kitten's start
  const k = scene.kitten;
  if (Math.hypot(pt.x - k.x, pt.y - k.y) < 30 * k.size + tol) {
    select({ kind: 'kitten' });
    pushUndo();
    drag = { type: 'kitten', dx: pt.x - k.x, dy: pt.y - k.y };
    return;
  }
  // characters, the topmost first
  for (let i = scene.characters.length - 1; i >= 0; i--) {
    const a = scene.characters[i];
    const b = actorBox(a);
    if (!b || pt.x < b.x0 || pt.x > b.x1 || pt.y < b.y0 || pt.y > b.y1) continue;
    if (sel?.kind !== 'actor' || sel.id !== a.id) select({ kind: 'actor', id: a.id });
    pushUndo();
    drag = { type: 'actor-move', a, dx: pt.x - a.x, dy: pt.y - a.y, moved: false };
    return;
  }
  // things, the topmost first
  for (let i = scene.placed.length - 1; i >= 0; i--) {
    const p = scene.placed[i];
    if (!hitPlaced(p, pt.x, pt.y)) continue;
    if (sel?.kind !== 'placed' || sel.id !== p.id) select({ kind: 'placed', id: p.id });
    pushUndo();
    drag = { type: 'move', p, dx: pt.x - p.x, dy: pt.y - p.y, moved: false };
    return;
  }
  for (let i = scene.solids.length - 1; i >= 0; i--) {
    const s = scene.solids[i];
    if (!hitSolid(s, pt.x, pt.y, tol)) continue;
    if (sel?.kind !== 'solid' || sel.id !== s.id) select({ kind: 'solid', id: s.id });
    pushUndo();
    drag = { type: 'move-solid', s, x: pt.x, y: pt.y, orig: s.points.map((q) => q.slice()) };
    return;
  }
  // empty: move the view; a click without moving deselects
  drag = { type: 'pan', sx: pt.sx, sy: pt.sy, vx: view.x, vy: view.y, clear: true };
});

canvas.addEventListener('pointermove', (e) => {
  if (mode === 'play') return playPointerMove(e);
  const pt = stagePoint(e);
  pointer = pt;
  if (draft?.down && draft.last && Math.hypot(pt.sx - draft.last.x, pt.sy - draft.last.y) > 7) {
    draft.points.push([pt.x, pt.y]);
    draft.last = { x: pt.sx, y: pt.sy };
    draft.free = true;
  }
  if (!drag) { setCursor(pt); return; }
  if (drag.type === 'pan') {
    view.x = drag.vx - (pt.sx - drag.sx) / view.z;
    view.y = drag.vy - (pt.sy - drag.sy) / view.z;
    view.touched = true;
    if (Math.hypot(pt.sx - drag.sx, pt.sy - drag.sy) > 3) drag.clear = false;
  } else if (drag.type === 'move') {
    drag.p.x = round(pt.x - drag.dx);
    drag.p.y = round(pt.y - drag.dy);
    drag.moved = true;
  } else if (drag.type === 'rotate') {
    let a = deg(Math.atan2(pt.x - drag.p.x, -(pt.y - drag.p.y)));
    if (e.shiftKey) a = Math.round(a / 15) * 15;
    drag.p.angle = round(((a + 540) % 360) - 180);
  } else if (drag.type === 'scale') {
    drag.p.scale = round(clamp((drag.s0 * Math.hypot(pt.x - drag.p.x, pt.y - drag.p.y)) / drag.d0, 0.05, 8), 2);
  } else if (drag.type === 'point') {
    drag.s.points[drag.i] = [round(pt.x), round(pt.y)];
  } else if (drag.type === 'move-solid') {
    const dx = pt.x - drag.x;
    const dy = pt.y - drag.y;
    drag.s.points = drag.orig.map(([x, y]) => [round(x + dx), round(y + dy)]);
  } else if (drag.type === 'kitten') {
    scene.kitten.x = round(pt.x - drag.dx);
    scene.kitten.y = round(pt.y - drag.dy);
  } else if (drag.type === 'actor-move') {
    drag.a.x = round(pt.x - drag.dx);
    drag.a.y = round(pt.y - drag.dy);
    drag.moved = true;
  } else if (drag.type === 'overlay') {
    const c0 = cameraOf();
    drag.shift = e.shiftKey;
    overlayDrag(drag, { x: pt.x - c0.x, y: pt.y - c0.y });
  } else if (drag.type === 'camera-move') {
    setCamera({ x: pt.x - drag.dx, y: pt.y - drag.dy });
  } else if (drag.type === 'place') {
    drag.spot.x = Math.round(clamp(pt.x - drag.dx, 0, scene.w));
    drag.spot.y = Math.round(clamp(pt.y - drag.dy, 0, scene.h));
  } else if (drag.type === 'scene-size') {
    resizeScene(drag, pt);
  }
});

canvas.addEventListener('pointerup', (e) => {
  if (mode === 'play') return playPointerUp(e);
  if (draft) draft.down = false;
  if (!drag) return;
  const d = drag;
  drag = null;
  if (d.type === 'pan') { if (d.clear) select(null); return; }
  dropEmptyUndo();
  if (d.type === 'overlay' && d.library) saveLibrary();
  renderPanel();
  if (d.type === 'camera-move' || d.type === 'overlay' || d.type === 'place') return;
  startSettle();
});

canvas.addEventListener('dblclick', (e) => {
  if (mode === 'play') return;
  if (draft) { finishDraft(); return; }
  const pt = stagePoint(e);
  const s = selected();
  if (sel?.kind === 'placed' && s) { const it = itemOf(s); if (it) openItemEditor(it); return; }
  if (sel?.kind !== 'solid' || !s) return;
  // add a point on the nearest edge of the selected solid's drawn points
  const n = s.kind === 'shape' ? s.points.length : s.points.length - 1;
  let best = -1;
  let bestD = 12 / view.z;
  for (let i = 0; i < n; i++) {
    const { d } = distToSegment(pt.x, pt.y, s.points[i], s.points[(i + 1) % s.points.length]);
    if (d < bestD) { bestD = d; best = i; }
  }
  if (best < 0 && s.smooth) best = nearestSpan(s, pt);
  if (best < 0) return;
  pushUndo();
  s.points.splice(best + 1, 0, [round(pt.x), round(pt.y)]);
  renderPanel();
});
function nearestSpan(s, pt) {
  let best = -1;
  let bestD = Infinity;
  const n = s.kind === 'shape' ? s.points.length : s.points.length - 1;
  for (let i = 0; i < n; i++) {
    const { d } = distToSegment(pt.x, pt.y, s.points[i], s.points[(i + 1) % s.points.length]);
    if (d < bestD) { bestD = d; best = i; }
  }
  return bestD < 40 / view.z ? best : -1;
}
function deletePoint(s, i) {
  const min = s.kind === 'shape' ? 3 : 2;
  if (s.points.length <= min) { flash(`Нужни са поне ${min} точки`, true); return; }
  pushUndo();
  s.points.splice(i, 1);
  renderPanel();
}
canvas.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  if (mode === 'play') return;
  const pt = stagePoint(e);
  const s = selected();
  if (sel?.kind !== 'solid' || !s) return;
  const i = s.points.findIndex(([x, y]) => Math.hypot(pt.x - x, pt.y - y) < 8 / view.z);
  if (i >= 0) deletePoint(s, i);
});

canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (mode === 'play') return;
  const pt = stagePoint(e);
  if (e.ctrlKey || e.metaKey) zoomAt(pt.sx, pt.sy, Math.exp(-e.deltaY * 0.01));
  else { view.x += e.deltaX / view.z; view.y += e.deltaY / view.z; view.touched = true; }
}, { passive: false });

stage.addEventListener('dragover', (e) => { if (mode === 'edit') e.preventDefault(); });
stage.addEventListener('drop', (e) => {
  if (mode !== 'edit') return;
  e.preventDefault();
  const pt = stagePoint(e);
  const cid = e.dataTransfer?.getData('text/x-character');
  if (cid) { const ch = library.characters.find((x) => x.id === cid); if (ch) placeCharacter(ch, pt.x, pt.y); return; }
  const id = e.dataTransfer?.getData('text/x-item');
  if (id) { const it = library.items.find((x) => x.id === id); if (it) placeItem(it, pt.x, pt.y); return; }
  if (e.dataTransfer?.files.length) addPictures(e.dataTransfer.files, 'item', { x: pt.x, y: pt.y });
});

// ---------------------------------------------------------------- settling: placed things fall by themselves
/** @type {null | ReturnType<typeof buildWorld>} */
let settleSim = null;
let settleT = 0;
let settleMoved = false;
let settleQuiet = 0;
function startSettle() {
  if (!opts.gravity || mode !== 'edit') return;
  if (!scene.placed.some((p) => p.interactive !== false && !p.bonus && holdOf(p, itemOf(p)) !== 'static')) return;
  try { settleSim = buildWorld(pl, scene, library, { kitten: false }); settleT = 0; settleQuiet = 0; settleMoved = false; } catch (e) { flash('Физиката не тръгна: ' + e.message, true); return; }
  // as at the start of play: things hidden at the start are not there, so nothing comes to rest on them
  for (const { body, placed } of settleSim.bodies) if (placed.hidden) body.setActive(false);
}
function stopSettle() { settleSim = null; }
function stepSettle(dt) {
  if (!settleSim) return;
  for (let i = 0; i < 2; i++) settleSim.world.step(1 / 120, 8, 3);
  settleT += dt;
  for (const { body, placed } of settleSim.bodies) {
    if (!body.isDynamic()) continue;
    const p = body.getPosition();
    const x = round(p.x * PPM);
    const y = round(p.y * PPM);
    const angle = round(((deg(body.getAngle()) + 540) % 360) - 180);
    // a stack creeps by a tenth of a pixel on every settle: that is not a change
    if (Math.abs(x - placed.x) >= 1 || Math.abs(y - placed.y) >= 1 || Math.abs(angle - placed.angle) >= 1) settleMoved = true;
    Object.assign(placed, { x, y, angle });
  }
  // still for a moment, not just at the turn of a swing (a hanging thing stops there for one frame)
  settleQuiet = settled(settleSim.bodies) ? settleQuiet + dt : 0;
  if (settleQuiet > 0.3 || settleT > 6) {
    settleSim = null;
    if (settleMoved) markDirty();                      // things already at rest change nothing
    // not while typing or dragging a slider: the field would be replaced and the next keys would reach the shortcuts (Delete!)
    if (sel?.kind === 'placed' && !document.activeElement?.matches('input, textarea, select')) renderPanel();
  }
}

// ---------------------------------------------------------------- play
/** @type {null | ReturnType<typeof buildWorld>} */
let sim = null;
const cam = { x: 0, y: 0, w: CAMERA.w, h: CAMERA.h, follow: false, free: false };   // free: moved by hand while playing
/** @type {null | { x: number, y: number }} */
let aim = null;
/** @type {any[]} */
let bits = [];
let playTime = 0;

// the level's events while playing: what the characters do, what they say, what is hidden
/** @type {null | ReturnType<typeof createRunner>} */
let flow = null;
/** actor id → its state in play: { state, t0, until, then } (until: a talking state goes back to `then`) */
let playStates = new Map();
/** @type {{ who: string, text: string, box?: { x: number, y: number, w: number, h: number } }[]} */
let bubbles = [];
/** who → the last line it said (a click on the character shows it again) */
let lastSaid = new Map();
/** ids of things and characters hidden in play */
let hiddenIds = new Set();
/** The game tasks while they run (null before and after), and the jump a right answer is waiting on. */
/** @type {null | ReturnType<typeof createTaskRunner>} */
let taskRun = null;
/** @type {null | { place: string, angle: number, range: number[], at: number, started: boolean }} */
let taskJumpNow = null;

/** Every character the events can talk to: the ones in the scene and the ones in the overlays. */
function speakers() {
  return [...scene.characters, ...(scene.overlays || []).filter((e) => e.character)];
}
/** Who a box means: a placed character by its id, or a character by its library id (its first place: the overlays first). */
function speakerById(id) {
  const all = speakers();
  return all.find((a) => a.id === id) || [...(scene.overlays || []).filter((e) => e.character), ...scene.characters].find((a) => a.character === id) || null;
}
/** The character a new "character → state" box starts with: the first one the player does not control. */
function defaultSpeaker() {
  const a = [...(scene.overlays || []).filter((e) => e.character), ...scene.characters].find((x) => charOf(x) && !charOf(x)?.controllable);
  return a ? a.character : NARRATOR;
}

function startFlow() {
  playStates = new Map();
  bubbles = [];
  lastSaid = new Map();
  hiddenIds = new Set([...scene.placed, ...speakers(), ...(scene.overlays || [])].filter((x) => x.hidden).map((x) => x.id));
  for (const e of sim?.bodies || []) if (hiddenIds.has(e.placed.id)) e.body.setActive(false);
  const s = sim;
  flow = createRunner(scene.flow || newFlow(), {
    stars: () => s?.kitten?.won.size || 0,
    bonuses: () => s?.kitten?.bonus.size || 0,
    bonusTotal: s?.bonuses || 0,
    won: (id) => !!s?.kitten?.won.has(id),
  });
  taskRun = null;
  taskJumpNow = null;
  flow.start();
  runFlow();
  // without a "tasks" box in the events, the tasks start with the level
  if (!taskRun && scene.tasks?.length && !hasTasksBox(scene.flow)) startTasks();
}
function startTasks() {
  taskRun = createTaskRunner(scene.tasks || []);
  taskRun.start();
  runTasks();
}
/** Does what the tasks asked for: lines and states, the kitten's jump to a place, and the end (the events go on). */
function runTasks() {
  if (!taskRun) return;
  const outs = taskRun.out.splice(0);
  if (outs.some((o) => o.type === 'act')) bubbles = [];
  for (const o of outs) {
    if (o.type === 'act') act(o.who, o.state, o.args);
    else if (o.type === 'jump') taskJumpNow = { place: o.place, angle: o.angle, range: o.range, at: playTime + 0.6, started: false };
    else if (o.type === 'done') { taskRun = null; flow?.handle({ type: 'tasksDone' }); runFlow(); return; }
  }
}
/** A right answer's jump: a moment after the line, from where the kitten is to the place; then the next task. */
function stepTasks() {
  const k = sim?.kitten;
  const tj = taskJumpNow;
  if (!tj || !k || !taskRun) return;
  const next = () => { taskJumpNow = null; taskRun?.landed(); runTasks(); };
  if (tj.started) { if (!k.jump) next(); return; }
  if (playTime < tj.at) return;
  const spot = placeOf(tj.place);
  const p = k.pos();
  const j = spot && solveJump(tj.angle, (spot.x - p.x) / PPM, (p.y - (spot.y - k.R)) / PPM, scene.gravity ?? 14, tj.range);
  if (!j) { next(); return; }                         // no place, or no jump gets there: on to the next task
  if (k.jumpAt(j.angle, j.speed)) tj.started = true;  // not standing yet: tried again next frame
}
/** Does what the flow asked for. */
function runFlow() {
  if (!flow) return;
  const outs = flow.out.splice(0);
  // what was said stays until the events go on: the next step clears it (lines of this same step stay)
  if (outs.length) bubbles = [];
  for (const o of outs) {
    if (o.type === 'act') act(o.who, o.state, o.args);
    else if (o.type === 'show') setShown(o.target, o.visible);
    else if (o.type === 'tasks') startTasks();
    else if (o.type === 'done') finishLevel();
  }
}
function act(whoId, state, args) {
  const a = whoId === NARRATOR ? null : speakerById(whoId);
  const who = a ? a.id : NARRATOR;                    // the placed character it means (or the narrator)
  if (state !== SAY) {
    if (!a) return;
    // with seconds the state lasts that long and the character goes back to what it did before
    const secs = Number(args?.seconds) || 0;
    const now = playStates.get(who);
    // after a line or a timed state, what it goes back to is what it did before that one
    const before = now ? (now.until ? now.then ?? a.state : now.state) : a.state;
    playStates.set(who, { state, t0: time, until: secs ? playTime + secs : 0, then: secs ? before : null });
    return;
  }
  const text = String(args?.text || '').trim();
  if (!text) return;
  const secs = sayTime(text);
  bubbles = bubbles.filter((b) => b.who !== who);
  bubbles.push({ who, text });
  lastSaid.set(who, text);
  sfx('say');
  const ch = a && charOf(a);
  if (ch?.talkState) {
    const now = playStates.get(who);
    playStates.set(who, { state: ch.talkState, t0: time, until: playTime + secs, then: now ? (now.until ? now.then : now.state) : null });
  }
}
function setShown(id, visible) {
  if (visible) hiddenIds.delete(id); else hiddenIds.add(id);
  const e = sim?.bodies.find((x) => x.placed.id === id);
  if (e) { e.body.setActive(visible); if (visible) e.body.setAwake(true); }
}
/** The state a character shows now: the one the events gave it, else the one it starts in. */
function playStateOf(a) {
  if (mode !== 'play') return { state: a.state, t: time };
  const ps = playStates.get(a.id);
  return ps ? { state: ps.state, t: time - ps.t0 } : { state: a.state, t: time };
}
function finishLevel() {
  if (!sim || sim.done) return;
  sim.done = true;
  setTimeout(() => sim?.done && showDone(), 900);
}
/** The flow hears about the level: goals, misses, breaks, bonuses; and its time goes on. */
function stepFlow(dt, events) {
  if (!flow) return;
  for (const ev of events) {
    if (ev.type === 'success') flow.handle({ type: 'goal', id: ev.id });
    else if (ev.type === 'break') flow.handle({ type: 'break', id: ev.id, item: scene.placed.find((p) => p.id === ev.id)?.item });
    else if ((ev.type === 'miss' && !taskRun) || ev.type === 'bonus') flow.handle({ type: ev.type, id: ev.id });   // the tasks' own jumps are not misses
  }
  flow.tick(dt);
  runFlow();
  for (const [id, ps] of playStates) {
    if (!ps.until || ps.until > playTime) continue;
    if (ps.then) playStates.set(id, { state: ps.then, t0: time, until: 0, then: null }); else playStates.delete(id);
  }
}

function startPlay() {
  if (mode === 'play') return;
  if (space !== 'scene') showSpace('scene');
  stopSettle();
  if (draft) finishDraft();
  if (!buildLevel()) return;
  mode = 'play';
  $('[data-app]').classList.add('playing');
  renderSoundButton();
  startMusic();
  setPlayButton(true);
  help.textContent = 'Играеш: дърпай лапичката по дъгата вляво (горе са големите ъгли, долу малките) и я пусни: котето скача. Клик върху котето го гали. P или Esc спира.';
}
function stopPlay() {
  if (mode !== 'play') return;
  sim = null;
  taskRun = null;
  taskJumpNow = null;
  playPan = null;
  stopMusic();
  $('[data-done]').hidden = true;
  $('[data-stats]').hidden = true;
  mode = 'edit';
  $('[data-app]').classList.remove('playing');
  setPlayButton(false);
  setTool(tool);
}
function setPlayButton(on) {
  const b = $('[data-act=play]');
  b.classList.toggle('on', on);
  b.dataset.tip = on ? 'Спри (P или Esc)' : 'Играй с котето (P)';
  b.innerHTML = ICONS[on ? 'square' : 'play'];
}
/** The level from the start: the world built again (broken things whole, stars not won), the camera on its frame. */
function buildLevel() {
  try { sim = buildWorld(pl, scene, library); } catch (e) { flash('Физиката не тръгна: ' + e.message, true); return false; }
  bits = [];
  aim = null;
  Object.assign(cam, cameraOf(), { follow: false, free: false });
  $('[data-done]').hidden = true;
  startFlow();
  renderStars();
  return true;
}
function restartKitten() {
  if (mode === 'play') buildLevel();
}
/** The level's stats at the top while playing: the stars won out of all (★★☆) and how many finish it. */
function renderStars() {
  const { total, need } = sim?.stars || { total: 0, need: 0 };
  const bonuses = sim?.bonuses || 0;
  $('[data-stats]').hidden = !total && !bonuses;
  $('[data-stats-bonus]').hidden = !bonuses;
  $('[data-stats-bonus-text]').textContent = `${sim?.kitten?.bonus.size || 0} / ${bonuses}`;
  $('[data-stats-main]').hidden = !total;
  if (!total) return;
  const k = sim.kitten;
  const won = k.won.size;
  const cur = k.current();
  const box = $('[data-stats-stars]');
  box.innerHTML = '';
  // in order: each star is its goal (won, lost, now, later); in any order: won ones first
  const states = k.inOrder
    ? k.goals.map((id) => (k.won.has(id) ? ' on' : k.lost.has(id) ? ' lost' : id === cur ? ' now' : ''))
    : k.goals.map((_, i) => (i < won ? ' on' : ''));
  states.forEach((st, i) => box.append(h('span', { class: 'st' + st + (i === need - 1 && need < total ? ' need' : '') }, '★')));
  $('[data-stars]').textContent = `${won} / ${total}` + (need < total ? ` · нужни ${need}` : '');
}
function showDone() {
  sfx('win');
  const { total } = sim.stars;
  const won = sim.kitten.won.size;
  $('[data-done-stars]').textContent = '★'.repeat(won) + '☆'.repeat(Math.max(0, total - won));
  $('[data-done-bonus]').textContent = sim.bonuses ? `◆ ${sim.kitten.bonus.size} от ${sim.bonuses} бонуса` : '';
  const next = levels()[levels().indexOf(scene.id) + 1];
  const nextBtn = $('[data-act=next]');
  nextBtn.hidden = !next;
  if (next) nextBtn.title = sceneList.find((s) => s.id === next)?.name || '';
  $('[data-done]').hidden = false;
}
function clampCam() {
  const fit = (pos, size, world) => (world <= size ? (world - size) / 2 : clamp(pos, 0, world - size));
  cam.x = fit(cam.x, cam.w, scene.w);
  cam.y = fit(cam.y, cam.h, scene.h);
}
// ---------------------------------------------------------------- the paw: a half-circle at the left edge of the phone sets the jump's angle
/** In phone points: the arc runs from the top of the screen to the bottom and bulges this far in (flat, so it takes little of the
 * screen), the whole control moved right by `shift`; the paw travels this far up and down from the middle (inside the round
 * corners); the paw's radius. */
const PAW = { reach: 40, shift: 20, travel: 150, knob: 39, thin: 6, thick: 36 };
/** Where the paw stays between jumps (degrees). */
let pawAngle = 45;
/** How fast the kitten jumps (m/s): the player sets only the angle, the level sets the strength. */
function jumpSpeed() { return scene.jumpSpeed ?? 9; }
/** The arc in canvas CSS pixels: its centre and radius, the largest turn either way (radians) and CSS pixels per phone point. */
function pawArc() {
  const k = (cam.h * T.z) / PHONE.h;
  const half = PHONE.h / 2;
  const R = (half * half + PAW.reach * PAW.reach) / (2 * PAW.reach);
  return { cx: (cam.x - T.x) * T.z + (PAW.shift + PAW.reach - R) * k, cy: (cam.y - T.y) * T.z + half * k, r: R * k, max: Math.asin(PAW.travel / R), edge: Math.asin(half / R), k };
}
/** Where the paw is for an angle: 0° at the bottom of the arc, 90° in the middle, 180° at the top. */
function pawAt(angle) {
  const a = pawArc();
  const phi = (angle / 90 - 1) * a.max;
  return { ...a, x: a.cx + a.r * Math.cos(phi), y: a.cy - a.r * Math.sin(phi) };
}
/** The angle for a point on the stage (CSS pixels): the nearest place on the arc. */
function angleAt(sx, sy) {
  const a = pawArc();
  return Math.round((clamp(Math.atan2(a.cy - sy, sx - a.cx), -a.max, a.max) / a.max + 1) * 90);
}
/** The arc and the paw on it (drawn before the phone, which hides the arc's ends). */
function drawPaw(dpr) {
  const p = pawAt(aim ? aim.angle : pawAngle);
  const s = (v) => v * dpr;
  const x = s(p.x);
  const y = s(p.y);
  const r = s(PAW.knob * p.k * (aim ? 1.08 : 1));    // held: a little bigger
  const k = s(p.k);
  ctx.save();
  // the line: thin and clear in the middle, wider and fading towards the top and the bottom
  ctx.shadowColor = 'rgba(60,30,50,.3)';
  ctx.shadowBlur = 5 * k;
  const end = p.edge + 0.05;
  const width = (phi) => (PAW.thin + (PAW.thick - PAW.thin) * (Math.abs(phi) / end) ** 1.6) * k;
  const side = (sign) => {
    const pts = [];
    for (let i = 0; i <= 48; i++) {
      const phi = -end + (2 * end * i) / 48;
      const rr = s(p.r) + (sign * width(phi)) / 2;
      pts.push([s(p.cx) + rr * Math.cos(phi), s(p.cy) + rr * Math.sin(phi)]);
    }
    return pts;
  };
  ctx.beginPath();
  for (const [i, [px, py]] of [...side(1), ...side(-1).reverse()].entries()) (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py));
  ctx.closePath();
  const reachY = s(p.r) * Math.sin(end);
  const fade = ctx.createLinearGradient(0, s(p.cy) - reachY, 0, s(p.cy) + reachY);
  fade.addColorStop(0, 'rgba(255,255,255,.06)');
  fade.addColorStop(0.5, 'rgba(255,255,255,.92)');
  fade.addColorStop(1, 'rgba(255,255,255,.06)');
  ctx.fillStyle = fade;
  ctx.fill();
  // the button floats over the scene: a soft dark spot under it and a drop shadow
  ctx.save();
  ctx.filter = `blur(${5 * k}px)`;
  ctx.beginPath();
  ctx.ellipse(x + 2 * k, y + r * 0.8, r * 0.9, r * 0.38, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(30,15,25,.12)';
  ctx.fill();
  ctx.restore();
  // the button: light from the top left, an orange rim with a thin light ring inside
  ctx.shadowColor = 'rgba(30,15,25,.2)';
  ctx.shadowBlur = 10 * k;
  ctx.shadowOffsetX = 1.5 * k;
  ctx.shadowOffsetY = 5 * k;
  const face = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  face.addColorStop(0, '#ffffff');
  face.addColorStop(0.7, '#fff3e6');
  face.addColorStop(1, '#ffdcbc');
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = face;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.lineWidth = 3.5 * k;
  ctx.strokeStyle = aim ? '#f0661c' : '#ff8a3d';
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, r - 4 * k, 0, Math.PI * 2);
  ctx.lineWidth = 1.2 * k;
  ctx.strokeStyle = 'rgba(255,255,255,.9)';
  ctx.stroke();
  // the paw print: a pad and four toes, orange going darker downwards, with a small light spot on each
  const u = r / 27;
  const ink = ctx.createLinearGradient(x, y - 15 * u, x, y + 13 * u);
  ink.addColorStop(0, '#ffa25a');
  ink.addColorStop(1, '#ee6a22');
  const blob = (bx, by, rx, ry, turn) => {
    ctx.beginPath();
    ctx.ellipse(bx, by, rx, ry, turn, 0, Math.PI * 2);
    ctx.fillStyle = ink;
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(bx - rx * 0.3, by - ry * 0.35, rx * 0.32, ry * 0.25, turn, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,.45)';
    ctx.fill();
  };
  blob(x, y + 5 * u, 9.5 * u, 7.8 * u, 0);
  for (const [dx, dy] of [[-11, -4], [-4.2, -11.5], [4.2, -11.5], [11, -4]]) blob(x + dx * u, y + dy * u, 3.7 * u, 4.6 * u, dx / 30);
  ctx.restore();
}
/** A drag on the scene while playing moves the camera; a press without moving is a click (pets the kitten). */
/** @type {null | { sx: number, sy: number, cx: number, cy: number, moved: boolean, pt: any }} */
let playPan = null;
function playPointerDown(e) {
  const k = /** @type {any} */ (sim?.kitten);
  if (!k) return;
  const pt = stagePoint(e);
  // the paw, or anywhere along its arc: drag it up for bigger angles, down for smaller; letting go jumps
  const paw = pawAt(pawAngle);
  const onKnob = Math.hypot(pt.sx - paw.x, pt.sy - paw.y) < PAW.knob * paw.k * 1.4;
  const onArc = Math.abs(Math.hypot(pt.sx - paw.cx, pt.sy - paw.cy) - paw.r) < 18 * paw.k && Math.abs(Math.atan2(paw.cy - pt.sy, pt.sx - paw.cx)) < paw.max + 0.15;
  if (onKnob || onArc) {
    aim = { angle: onKnob ? pawAngle : angleAt(pt.sx, pt.sy) };
    canvas.setPointerCapture(e.pointerId);
    // the camera glides back to the kitten
    cam.free = false;
    cam.follow = true;
    return;
  }
  playPan = { sx: pt.sx, sy: pt.sy, cx: cam.x, cy: cam.y, moved: false, pt };
  canvas.setPointerCapture(e.pointerId);
}
/** The character under a point in play (a placed one or one in the overlays), the topmost first. */
function speakerAt(pt) {
  for (const a of [...speakers()].reverse()) {
    if (hiddenIds.has(a.id)) continue;
    if ((scene.overlays || []).includes(a)) {
      const cb = overlayCharBox(a);
      if (cb && pt.x >= cam.x + cb.x && pt.x <= cam.x + cb.x + cb.w && pt.y >= cam.y + cb.y && pt.y <= cam.y + cb.y + cb.h) return a;
    } else {
      const b = actorBox(a);
      if (b && pt.x >= b.x0 && pt.x <= b.x1 && pt.y >= b.y0 && pt.y <= b.y1) return a;
    }
  }
  return null;
}
/** A click on the scene while playing: a speech bubble hides, a character repeats its last line, the kitten is petted, or woken when it sleeps. */
function playClick(pt) {
  const k = /** @type {any} */ (sim?.kitten);
  if (!k) return;
  // a click on a speech bubble hides it; a click on a character shows the last thing it said
  const hit = [...bubbles].reverse().find((b) => b.box && pt.x >= b.box.x && pt.x <= b.box.x + b.box.w && pt.y >= b.box.y && pt.y <= b.box.y + b.box.h);
  if (hit) { bubbles = bubbles.filter((b) => b !== hit); return; }
  const speaker = speakerAt(pt);
  if (speaker && lastSaid.has(speaker.id)) {
    const text = /** @type {string} */ (lastSaid.get(speaker.id));
    bubbles = bubbles.filter((b) => b.who !== speaker.id);
    bubbles.push({ who: speaker.id, text });
    return;
  }
  const p = k.pos();
  if (k.idleT > 12) { k.idleT = 0; k.setEmote('surprised', 0.6); sfx('wake'); return; }
  if (Math.hypot(pt.x - p.x, pt.y - (p.y - 8)) < k.R * 1.4) k.pet();
}
function playPointerMove(e) {
  const pt = stagePoint(e);
  if (aim) {
    const a = angleAt(pt.sx, pt.sy);
    if (Math.floor(a / 5) !== Math.floor(aim.angle / 5)) sfx('tick');   // a soft click every 5°
    aim = { angle: a };
    return;
  }
  if (!playPan) return;
  if (!playPan.moved && Math.hypot(pt.sx - playPan.sx, pt.sy - playPan.sy) < 4) return;
  playPan.moved = true;
  cam.free = true;                                    // the camera stays where it was moved until the paw is taken
  cam.follow = false;
  cam.x = playPan.cx - (pt.sx - playPan.sx) / T.z;
  cam.y = playPan.cy - (pt.sy - playPan.sy) / T.z;
  clampCam();
}
function playPointerUp() {
  const k = /** @type {any} */ (sim?.kitten);
  if (playPan) { const p = playPan; playPan = null; if (!p.moved) playClick(p.pt); return; }
  if (!aim || !k) return;
  pawAngle = aim.angle;
  aim = null;
  // while there are tasks the paw answers the helper; the helper moves the kitten
  if (taskRun) { if (taskRun.phase === 'answer') sfx(taskRun.answer(pawAngle) ? 'right' : 'wrong'); runTasks(); return; }
  k.jumpAt(pawAngle, jumpSpeed());
}

function stepPlay(dt) {
  if (!sim?.kitten) return;
  const k = sim.kitten;
  const steps = Math.max(1, Math.round(dt * 120));
  for (let i = 0; i < steps; i++) {
    k.step(1 / 120);
    sim.update(1 / 120);
  }
  const events = k.events.splice(0);
  stepFlow(dt, events);
  stepTasks();
  for (const ev of events) {
    if (ev.type === 'land') { puff(ev.x, ev.y, Math.round(clamp(ev.impact, 2, 8)), clamp(ev.impact / 5, 0.5, 1.6)); sfx('land', ev.impact / 8); }
    if (ev.type === 'jump') { puff(ev.x, ev.y, 4, 0.7); sfx('jump'); }
    if (ev.type === 'success') {
      sfx('star');
      burst('heart', ev.x, ev.y, 6);
      burst('star', ev.x, ev.y - 30, 6);
      renderStars();
      // a flow with a "done" box ends the level itself; otherwise enough stars do
      if (!hasDone(scene.flow) && sim.stars.need && k.won.size >= sim.stars.need) finishLevel();
    }
    if (ev.type === 'pet') { burst('heart', ev.x, ev.y, 4); sfx('pet'); }
    if (ev.type === 'break') { puff(ev.x, ev.y, 10, 1.3); sfx(breaksLikeGlass(ev.id) ? 'glass' : 'break', 0.8); }
    if (ev.type === 'fall') { puff(ev.x, ev.y, 4, 0.6); sfx('fall'); }
    if (ev.type === 'lost') { renderStars(); sfx('lost'); }
    if (ev.type === 'bonus') { burst('star', ev.x, ev.y + 20, 8); puff(ev.x, ev.y, 6, 0.8); renderStars(); sfx('bonus'); }
    if (ev.type === 'miss' && !taskRun) sfx('miss');
  }
  // the camera stays on its frame until the kitten moves, then follows it, a little ahead of where it looks
  const p = k.pos();
  const outside = p.x < cam.x || p.x > cam.x + cam.w || p.y < cam.y || p.y > cam.y + cam.h;
  if (cam.free && k.jump) cam.free = false;           // moved by hand: back to the kitten when it jumps
  if (!cam.free && !cam.follow && (k.jump || k.running || outside)) cam.follow = true;
  if (cam.follow) {
    const tx = p.x - cam.w / 2 + k.face * 80;
    const ty = p.y - cam.h * 0.55;
    cam.x += (tx - cam.x) * Math.min(1, dt * 4);
    cam.y += (ty - cam.y) * Math.min(1, dt * 4);
    clampCam();
  }
  if (k.idleT > 12 && Math.random() < dt * 1.1) bits.push({ kind: 'z', x: p.x + 14 * k.face, y: p.y - 16, vx: 9 * k.face, vy: -20, life: 1.8, age: 0, size: 11 });
}
/** Glass, jars and bottles ring when they break; wood and clay knock. */
function breaksLikeGlass(id) {
  const name = itemOf(scene.placed.find((p) => p.id === id) || {})?.name || '';
  return /чаш|бутил|буркан|ваз|стък|кана|картин/i.test(name);
}
function puff(x, y, n, power) {
  for (let i = 0; i < n; i++) {
    const side = i % 2 ? 1 : -1;
    bits.push({ kind: 'dust', x: x + side * 6, y: y - 2, vx: side * (20 + Math.random() * 60) * power, vy: -Math.random() * 26, life: 0.45 + Math.random() * 0.2, age: 0, size: 3 + Math.random() * 4 });
  }
}
function burst(kind, x, y, n) {
  for (let i = 0; i < n; i++) bits.push({ kind, x: x + (Math.random() - 0.5) * 30, y: y - 20, vx: (Math.random() - 0.5) * 70, vy: -50 - Math.random() * 70, life: 1.2 + Math.random() * 0.5, age: 0, size: 7 + Math.random() * 5 });
}

// ---------------------------------------------------------------- drawing
let time = 0;
const zoomEl = $('[data-zoom]');
function drawBackground() {
  ctx.fillStyle = scene.color || '#f7f8fc';
  ctx.fillRect(0, 0, scene.w, scene.h);
  const b = library.backgrounds.find((x) => x.id === scene.background);
  const im = b && img(b.image);
  if (!b || !im) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, scene.w, scene.h);
  ctx.clip();
  const ax = b.alignX ?? 0.5;
  const ay = b.alignY ?? 0.5;
  if (b.fit === 'stretch') ctx.drawImage(im, 0, 0, scene.w, scene.h);
  else if (b.fit === 'tile') {
    const s = scene.h / b.h;
    const tw = b.w * s;
    const off = -(ax * tw) % tw;
    for (let x = off - tw; x < scene.w; x += tw) ctx.drawImage(im, x, 0, tw + 0.5, scene.h);
  } else {
    const s = b.fit === 'natural' ? 1 : Math.max(scene.w / b.w, scene.h / b.h);
    const w = b.w * s;
    const hh = b.h * s;
    ctx.drawImage(im, (scene.w - w) * ax, (scene.h - hh) * ay, w, hh);
  }
  ctx.restore();
}

function drawItemAt(it, x, y, angleRad, scale, flip) {
  const im = img(it.image);
  const k = (it.size / it.w) * scale;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angleRad);
  ctx.scale(flip ? -k : k, k);
  if (im) ctx.drawImage(im, -it.w / 2, -it.h / 2, it.w, it.h);
  else { ctx.fillStyle = 'rgba(255,255,255,.2)'; ctx.fillRect(-it.w / 2, -it.h / 2, it.w, it.h); }
  ctx.restore();
}

/** A star above every target, so it is clear what the kitten is after: yellow to land on, orange to break. */
function drawTargetStars() {
  const play = mode === 'play' && sim;
  const r = play ? 13 : 11 / T.z;
  const bob = play ? Math.sin(time * 3) * 3 : 0;
  const k = play ? sim.kitten : null;
  const goals = goalsOf(scene);
  const inOrder = scene.goalsInOrder !== false;
  const cur = k ? k.current() : null;
  goals.forEach((g, i) => {
    // where the star is: over the thing, over a solid's top, or where a broken goal broke
    let x;
    let y;
    if (g.solid) {
      if (!g.solid.points.length) return;
      x = g.solid.points.reduce((sum, q) => sum + q[0], 0) / g.solid.points.length;
      y = Math.min(...g.solid.points.map((q) => q[1])) - r * 1.6;
    } else if (play) {
      if (hiddenIds.has(g.id)) return;                // not there until the events show it
      const e = sim.bodies.find((b) => b.placed.id === g.id);
      const at = k?.won.get(g.id) || k?.lost.get(g.id);
      if (e) {
        const p = e.body.getPosition();
        x = p.x * PPM;
        y = p.y * PPM - (e.item.h / 2) * (e.item.size / e.item.w) * (e.placed.scale || 1) - r * 1.6;
      } else if (at) { x = at.x; y = at.y - r * 3; } else return;
    } else {
      const it = itemOf(g.placed);
      if (!it) return;
      const corners = [[0, 0], [it.w, 0], [it.w, it.h], [0, it.h]].map(([ix, iy]) => placedToWorld(g.placed, it, ix, iy));
      x = g.placed.x;
      y = Math.min(...corners.map((c) => c.y)) - r * 1.6;
    }
    if (hoverGoal === g.id && !play) {
      ctx.save();
      ctx.strokeStyle = 'rgba(75,50,255,.7)';
      ctx.lineWidth = 3 / T.z;
      ctx.beginPath();
      ctx.arc(x, y, r * 2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    if (!k) { star(x, y, r, g.kind, inOrder && goals.length > 1 ? i + 1 : null); return; }
    if (k.won.has(g.id)) return;          // a won goal's star goes up to the bar; nothing stays in the scene
    if (inOrder && scene.onlyCurrentGoal && g.id !== cur) return;   // only the current goal has a star
    if (k.lost.has(g.id)) star(x, y, r * 0.8, 'lost');
    else if (!inOrder || g.id === cur) star(x, y + bob, r, g.kind);
    else star(x, y, r * 0.6, g.kind, null, 0.4);
  });
  // bonuses: a purple diamond in the editor (in play they glow by themselves)
  if (!play) {
    for (const p of scene.placed) {
      const it = itemOf(p);
      if (!it || !p.bonus) continue;
      const corners = [[0, 0], [it.w, 0], [it.w, it.h], [0, it.h]].map(([ix, iy]) => placedToWorld(p, it, ix, iy));
      star(p.x, Math.min(...corners.map((c) => c.y)) - r * 1.6, r, 'bonus');
    }
  }
}
function star(x, y, r, kind, num = null, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const d = i % 2 ? r * 0.45 : r;
    ctx.lineTo(Math.cos(a) * d, Math.sin(a) * d);
  }
  ctx.closePath();
  if (kind === 'bonus') {
    ctx.beginPath();
    ctx.moveTo(0, -r); ctx.lineTo(r * 0.75, 0); ctx.lineTo(0, r); ctx.lineTo(-r * 0.75, 0);
    ctx.closePath();
    ctx.fillStyle = '#9b6bff';
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = r * 0.16;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    return;
  }
  if (kind === 'won') { ctx.shadowColor = 'rgba(255,200,0,.9)'; ctx.shadowBlur = r; }
  ctx.fillStyle = kind === 'break' ? '#ff7a1a' : kind === 'won' ? '#ffd84a' : kind === 'lost' ? '#c9ccd6' : '#ffc400';
  ctx.strokeStyle = kind === 'won' ? '#fff' : kind === 'lost' ? '#9aa0ad' : 'rgba(90,50,0,.55)';
  ctx.lineWidth = r * 0.16;
  ctx.lineJoin = 'round';
  ctx.fill();
  ctx.stroke();
  if (num != null) {
    // the goal's number in a small badge at the star's lower right
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.arc(r * 0.95, r * 0.55, r * 0.62, 0, Math.PI * 2);
    ctx.fillStyle = '#4b32ff';
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = `700 ${r * 0.85}px Inter, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(num), r * 0.95, r * 0.6);
  }
  ctx.restore();
}

/** A shard of a broken thing: its piece of the thing's picture, fading at the end. */
function drawShard(sh) {
  const im = img(sh.item.image);
  if (!im) return;
  const p = sh.body.getPosition();
  ctx.save();
  ctx.globalAlpha = clamp((SHARD_LIFE - sh.age) / SHARD_FADE, 0, 1);
  ctx.translate(p.x * PPM, p.y * PPM);
  ctx.rotate(sh.body.getAngle());
  ctx.scale(sh.kx, sh.ky);
  ctx.beginPath();
  sh.poly.forEach(([x, y], i) => (i ? ctx.lineTo(x - sh.c[0], y - sh.c[1]) : ctx.moveTo(x - sh.c[0], y - sh.c[1])));
  ctx.closePath();
  ctx.clip();
  ctx.drawImage(im, -sh.c[0], -sh.c[1], sh.item.w, sh.item.h);
  ctx.restore();
}

function drawPieces(it, x, y, angleRad, scale, flip, color) {
  const k = (it.size / it.w) * scale;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angleRad);
  ctx.scale(flip ? -k : k, k);
  ctx.lineWidth = 1.2 / (k * T.z);
  ctx.strokeStyle = color;
  ctx.fillStyle = color.replace('1)', '.15)');
  for (const piece of piecesOf(it)) {
    ctx.beginPath();
    piece.forEach(([px, py], i) => (i ? ctx.lineTo(px - it.w / 2, py - it.h / 2) : ctx.moveTo(px - it.w / 2, py - it.h / 2)));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

function pathOf(points, closed) {
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  if (closed) ctx.closePath();
}

function drawSolids(showAlways) {
  for (const s of scene.solids) {
    const on = sel?.kind === 'solid' && sel.id === s.id;
    if (!showAlways && !on) continue;
    const closed = s.kind === 'shape';
    const pts = solidPoints(s);
    if (pts.length < 2) continue;
    const color = s.target ? '255,196,0' : '25,195,125';
    pathOf(pts, closed);
    if (closed) { ctx.fillStyle = `rgba(${color},${on ? 0.28 : 0.18})`; ctx.fill(); }
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.lineWidth = (closed ? 2 : 4) / T.z;
    ctx.strokeStyle = `rgba(${color},${on ? 1 : 0.85})`;
    ctx.stroke();
    if (on && mode === 'edit') {
      if (s.smooth) { pathOf(s.points, closed); ctx.setLineDash([4 / T.z, 4 / T.z]); ctx.lineWidth = 1 / T.z; ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.stroke(); ctx.setLineDash([]); }
      for (const [x, y] of s.points) {
        const r = 5 / T.z;
        ctx.fillStyle = '#fff';
        ctx.strokeStyle = '#111';
        ctx.lineWidth = 1.5 / T.z;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
        ctx.strokeRect(x - r, y - r, r * 2, r * 2);
      }
    }
  }
}

function drawSprite(name, x, y, { size = 1, flip = 1, rot = 0, sx = 1, sy = 1, anchor = 'feet', alpha = 1 } = {}) {
  const f = kitten.frames[name];
  if (!f || !kitten.atlas.complete) return;
  const s = size * (name.startsWith('big_') ? 0.6 : 1);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(flip * s * sx, s * sy);
  ctx.drawImage(kitten.atlas, f.x, f.y, f.w, f.h, anchor === 'feet' ? -f.fx : -f.cx, anchor === 'feet' ? -f.h : -f.cy, f.w, f.h);
  ctx.restore();
}

function drawKittenStart() {
  const k = scene.kitten;
  const R = 28 * k.size;
  const on = sel?.kind === 'kitten';
  drawSprite('idle1', k.x, k.y + R + 1, { size: R * 0.0352, alpha: 0.95 });
  ctx.setLineDash([5 / T.z, 4 / T.z]);
  ctx.lineWidth = (on ? 2 : 1.2) / T.z;
  ctx.strokeStyle = on ? '#4b32ff' : 'rgba(75,50,255,.45)';
  ctx.beginPath();
  ctx.arc(k.x, k.y, R, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
}

// ---------------------------------------------------------------- the scene's size: drag its edges like a canvas
/** Which edges of the scene the point is on: { l, r, t, b }, or null. Mostly outside the edge, so things at the edge stay clickable. */
function sceneEdgeHit(pt, tol) {
  const near = (v, edge) => v > edge - tol && v < edge + tol * 0.4;
  const nearEnd = (v, edge) => v < edge + tol && v > edge - tol * 0.4;
  if (pt.x < -tol || pt.x > scene.w + tol || pt.y < -tol || pt.y > scene.h + tol) return null;
  const e = { l: near(pt.x, 0), r: nearEnd(pt.x, scene.w), t: near(pt.y, 0), b: nearEnd(pt.y, scene.h) };
  return e.l || e.r || e.t || e.b ? e : null;
}
/** Resizes the scene from a drag. Growing or shrinking on the left or top moves everything with that edge, so nothing jumps on screen. */
function resizeScene(d, pt) {
  const { edge: e, orig: o } = d;
  const mx = (pt.sx - d.sx) / view.z;
  const my = (pt.sy - d.sy) / view.z;
  const w = clamp(Math.round(d.w0 + (e.r ? mx : e.l ? -mx : 0)), 200, 20000);
  const h = clamp(Math.round(d.h0 + (e.b ? my : e.t ? -my : 0)), 200, 20000);
  const dx = e.l ? w - d.w0 : 0;
  const dy = e.t ? h - d.h0 : 0;
  scene.w = w;
  scene.h = h;
  scene.placed.forEach((p, i) => { p.x = o.placed[i].x + dx; p.y = o.placed[i].y + dy; });
  scene.solids.forEach((sl, i) => { sl.points = o.solids[i].points.map(([x, y]) => [x + dx, y + dy]); });
  scene.characters.forEach((a, i) => { a.x = o.characters[i].x + dx; a.y = o.characters[i].y + dy; });
  scene.kitten.x = o.kitten.x + dx;
  scene.kitten.y = o.kitten.y + dy;
  if (o.camera) scene.camera = { ...o.camera, x: o.camera.x + dx, y: o.camera.y + dy };
  view.x = d.vx + dx;
  view.y = d.vy + dy;
  view.touched = true;
}
function drawSceneHandles() {
  const r = 4 / T.z;
  ctx.lineWidth = 1.2 / T.z;
  ctx.strokeStyle = 'rgba(40,40,90,.45)';
  ctx.fillStyle = '#fff';
  for (const x of [0, scene.w / 2, scene.w]) {
    for (const y of [0, scene.h / 2, scene.h]) {
      if (x === scene.w / 2 && y === scene.h / 2) continue;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
      ctx.strokeRect(x - r, y - r, r * 2, r * 2);
    }
  }
  if (drag?.type === 'scene-size') {
    ctx.fillStyle = '#4b32ff';
    ctx.font = `600 ${12 / T.z}px Inter, system-ui, sans-serif`;
    ctx.fillText(`${scene.w} × ${scene.h}`, scene.w + 10 / T.z, scene.h + 18 / T.z);
  }
}
/** The mouse cursor tells what a drag would do: move the camera or resize the scene. */
function setCursor(pt) {
  let cur = '';
  if (mode === 'edit' && tool === 'select') {
    const e = sceneEdgeHit(pt, 8 / view.z);
    if (cameraHit(cameraOf(), pt)) cur = 'move';
    else if (e) cur = (e.l && e.t) || (e.r && e.b) ? 'nwse-resize' : (e.r && e.t) || (e.l && e.b) ? 'nesw-resize' : e.l || e.r ? 'ew-resize' : 'ns-resize';
  }
  if (canvas.style.cursor !== cur) canvas.style.cursor = cur;
}

/** The camera's label tab in scene pixels (it keeps its screen size); it sits above the frame's right end, away from the scene's label. */
function cameraTab(c, z) {
  return { x: c.x + c.w - 70 / z, y: c.y - 24 / z, w: 70 / z, h: 22 / z };
}
function cameraHit(c, pt) {
  const tab = cameraTab(c, view.z);
  return pt.x >= tab.x && pt.x <= tab.x + tab.w && pt.y >= tab.y && pt.y <= tab.y + tab.h;
}
function drawCameraFrame() {
  const c = cameraOf();
  const on = sel?.kind === 'camera';
  const color = on ? '#4b32ff' : 'rgba(75,50,255,.6)';
  ctx.setLineDash(on ? [] : [10 / T.z, 6 / T.z]);
  ctx.lineWidth = (on ? 2 : 1.5) / T.z;
  ctx.strokeStyle = color;
  ctx.strokeRect(c.x, c.y, c.w, c.h);
  ctx.setLineDash([]);
  const tab = cameraTab(c, T.z);
  ctx.fillStyle = on ? '#4b32ff' : 'rgba(75,50,255,.75)';
  ctx.beginPath();
  ctx.roundRect(tab.x, tab.y, tab.w, tab.h, 6 / T.z);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = `600 ${12 / T.z}px Inter, system-ui, sans-serif`;
  ctx.fillText('Камера', tab.x + 9 / T.z, tab.y + 15 / T.z);
}

/** The nail a hanging thing is held by: a small round head with a shine, on canvas c (the scene, or the item's picture). */
function drawNail(x, y, r = 4.5, c = ctx) {
  c.save();
  const g = c.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r);
  g.addColorStop(0, '#e9c9a0');
  g.addColorStop(0.5, '#9a6a3c');
  g.addColorStop(1, '#5a3a1e');
  c.fillStyle = g;
  c.shadowColor = 'rgba(40,20,10,.35)';
  c.shadowBlur = 2;
  c.shadowOffsetY = 1;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
  c.restore();
}

function drawSelection() {
  const p = selected();
  if (sel?.kind !== 'placed' || !p) return;
  const it = itemOf(p);
  if (!it) return;
  const corners = [[0, 0], [it.w, 0], [it.w, it.h], [0, it.h]].map(([ix, iy]) => placedToWorld(p, it, ix, iy));
  ctx.setLineDash([5 / T.z, 4 / T.z]);
  ctx.lineWidth = 1.5 / T.z;
  ctx.strokeStyle = '#4b32ff';
  ctx.beginPath();
  corners.forEach((c, i) => (i ? ctx.lineTo(c.x, c.y) : ctx.moveTo(c.x, c.y)));
  ctx.closePath();
  ctx.stroke();
  ctx.setLineDash([]);
  const hd = handlesOf(p);
  if (!hd) return;
  ctx.beginPath();
  ctx.moveTo(hd.topMid.x, hd.topMid.y);
  ctx.lineTo(hd.rotate.x, hd.rotate.y);
  ctx.stroke();
  const r = 6 / T.z;
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.arc(hd.rotate.x, hd.rotate.y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillRect(hd.scale.x - r, hd.scale.y - r, r * 2, r * 2);
  ctx.strokeRect(hd.scale.x - r, hd.scale.y - r, r * 2, r * 2);
}

function drawDrafts() {
  if (draft && draft.points.length) {
    const pts = draft.points.concat([[pointer.x, pointer.y]]);
    pathOf(pts, false);
    ctx.lineWidth = 3 / T.z;
    ctx.strokeStyle = 'rgba(25,195,125,.95)';
    ctx.stroke();
    for (const [x, y] of draft.points) { ctx.fillStyle = '#fff'; ctx.fillRect(x - 3 / T.z, y - 3 / T.z, 6 / T.z, 6 / T.z); }
  }
}

/** The kitten while playing: the drawing that fits, leaning in the air, squashing on landing, with a shadow. */
function drawPlayKitten(k) {
  const p = k.pos();
  const v = k.vel();
  const name = k.frame();
  const ks = k.R * 0.0352;
  // the shadow on whatever is under the kitten
  let ground = null;
  const from = { x: p.x / PPM, y: p.y / PPM };
  sim?.world.rayCast(from, { x: from.x, y: from.y + 900 / PPM }, (fixture, point, _normal, fraction) => {
    if (fixture.getBody() === k.body) return -1;
    ground = point.y * PPM;
    return fraction;
  });
  if (ground !== null) {
    const height = Math.max(0, ground - (p.y + k.R));
    const fade = clamp(1 - height / 260, 0.15, 1);
    ctx.fillStyle = `rgba(40,25,40,${0.22 * fade})`;
    ctx.beginPath();
    ctx.ellipse(p.x, ground + 1, k.R * 0.85 * (0.6 + 0.4 * fade), k.R * 0.18 * fade, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  const wide = 1 + k.squash * 0.45;
  const tall = 1 - k.squash * 0.45;
  if (!k.grounded && k.airT > 0.05 && !name.startsWith('big_')) {
    const lean = clamp(Math.atan2(v.y, Math.abs(v.x) + 0.001) * 0.32, -0.45, 0.6) * k.face;
    drawSprite(name, p.x, p.y, { size: ks, flip: k.face, rot: lean, sx: wide, sy: tall, anchor: 'middle' });
    return;
  }
  let sy = tall;
  let rot = 0;
  let lift = 0;
  if (name.startsWith('idle') || name === 'big_wink') sy *= 1 + Math.sin(time * 2.6) * 0.018;
  if (name === 'big_sleep') sy *= 1 + Math.sin(time * 1.5) * 0.035;
  if (name === 'dizzy') rot = Math.sin(time * 8) * 0.07;
  if (k.emote === 'happy') lift = Math.abs(Math.sin(k.emoteAge * 6.4)) * 7 * k.size;
  if (k.running) lift = Math.abs(Math.sin((k.runDist / 13) * Math.PI)) * 2.5;
  drawSprite(name, p.x, p.y + k.R + 1 - lift, { size: ks, flip: k.face, rot, sx: wide, sy, anchor: 'feet' });
}

/** While the paw is dragged: the angle by the kitten (the floor, the line of the jump and the wedge between them), no number and no path. */
function drawAim(k) {
  if (!aim) return;
  const p = k.pos();
  const a = rad(aim.angle);
  const base = p.y + k.R;
  const L = 74 * Math.max(1, k.size);
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#4d2a44';
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.moveTo(p.x, base); ctx.lineTo(p.x + L, base); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(p.x, base); ctx.lineTo(p.x + Math.cos(a) * L, base - Math.sin(a) * L); ctx.stroke();
  ctx.fillStyle = 'rgba(255,138,61,.45)';
  // a right angle has its own mark: a small square in the corner; any other angle a wedge
  if (aim.angle === 90) { const q = L * 0.3; ctx.beginPath(); ctx.rect(p.x, base - q, q, q); ctx.fill(); ctx.stroke(); return; }
  ctx.beginPath(); ctx.moveTo(p.x, base); ctx.arc(p.x, base, L * 0.55, 0, -a, true); ctx.closePath(); ctx.fill(); ctx.stroke();
}

function drawBits(dt) {
  for (let i = bits.length - 1; i >= 0; i--) {
    const b = bits[i];
    b.age += dt;
    if (b.age >= b.life) { bits.splice(i, 1); continue; }
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    if (b.kind === 'dust') b.vx *= 0.9; else b.vy += 30 * dt;
    const left = 1 - b.age / b.life;
    ctx.save();
    ctx.globalAlpha = Math.min(1, left * 1.6);
    ctx.translate(b.x, b.y);
    if (b.kind === 'dust') {
      ctx.fillStyle = '#fff6ea';
      ctx.beginPath(); ctx.arc(0, 0, b.size * (1.4 - left * 0.5), 0, Math.PI * 2); ctx.fill();
    } else if (b.kind === 'heart') {
      const s = b.size / 10;
      ctx.scale(s, s);
      ctx.fillStyle = '#ff6f8f'; ctx.strokeStyle = '#4d2a44'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(0, 4); ctx.bezierCurveTo(-11, -4, -5, -11, 0, -5); ctx.bezierCurveTo(5, -11, 11, -4, 0, 4); ctx.closePath();
      ctx.fill(); ctx.stroke();
    } else if (b.kind === 'star') {
      ctx.fillStyle = '#ffd23f'; ctx.strokeStyle = '#4d2a44'; ctx.lineWidth = 1;
      ctx.beginPath();
      for (let q = 0; q < 10; q++) { const rr = q % 2 ? b.size * 0.22 : b.size * 0.5; ctx.lineTo(Math.sin((q * Math.PI) / 5) * rr, -Math.cos((q * Math.PI) / 5) * rr); }
      ctx.closePath(); ctx.fill(); ctx.stroke();
    } else {
      ctx.fillStyle = '#8a7ac0';
      ctx.font = `700 ${Math.round(b.size + (1 - left) * 6)}px system-ui, sans-serif`;
      ctx.fillText('z', 0, 0);
    }
    ctx.restore();
  }
}

/** An iPhone 13 on its side, in points: the screen is 844 × 390 (the camera, 1170 × 540, has the same shape), round corners,
 * the notch on the right (the left edge has the paw) and the home bar at the bottom. */
const PHONE = { h: 390, radius: 47.33, bezel: 14, notch: { long: 162, short: 33 }, home: { long: 134, short: 5, gap: 8 } };
/** A touch screen: the editor is open on a phone or a tablet. */
const onPhone = () => matchMedia('(pointer: coarse)').matches;
/** The game alone fills the screen, no phone drawn around it: on a phone, and on a ?play link (only the game, like an app). */
const fullScreen = () => playerOnly || onPhone();
/** Draws the phone around the play screen (x, y, w, h in canvas pixels) and the page around it. */
function drawPhone(x, y, w, hh) {
  if (fullScreen()) {                                  // the screen itself is the frame: only the page around the game
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, canvas.width, canvas.height);
    ctx.rect(x, y, w, hh);
    ctx.fillStyle = '#d6d9e4';
    ctx.fill('evenodd');
    ctx.restore();
    return;
  }
  const k = hh / PHONE.h;
  const r = PHONE.radius * k;
  const b = PHONE.bezel * k;
  const body = () => ctx.roundRect(x - b, y - b, w + 2 * b, hh + 2 * b, r + b);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, canvas.width, canvas.height);
  body();
  ctx.fillStyle = '#d6d9e4';
  ctx.fill('evenodd');
  ctx.beginPath();
  body();
  ctx.roundRect(x, y, w, hh, r);
  ctx.fillStyle = '#17171c';
  ctx.fill('evenodd');
  ctx.beginPath();
  body();
  ctx.lineWidth = 2 * k;
  ctx.strokeStyle = '#3b3b45';
  ctx.stroke();
  ctx.beginPath();
  ctx.roundRect(x + w - PHONE.notch.short * k, y + (hh - PHONE.notch.long * k) / 2, PHONE.notch.short * k + 1, PHONE.notch.long * k, [18 * k, 0, 0, 18 * k]);
  ctx.fillStyle = '#17171c';
  ctx.fill();
  ctx.beginPath();
  ctx.roundRect(x + (w - PHONE.home.long * k) / 2, y + hh - (PHONE.home.gap + PHONE.home.short) * k, PHONE.home.long * k, PHONE.home.short * k, PHONE.home.short * k / 2);
  ctx.fillStyle = 'rgba(0,0,0,.5)';
  ctx.fill();
  ctx.restore();
}

function draw(dt) {
  const dpr = window.devicePixelRatio || 1;
  const cw = canvasW();
  const ch = canvasH();
  if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#e4e7f0';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  if (mode === 'play') {
    // the phone as big as a real one: one iPhone point is one CSS pixel (the screen is 844 × 390), smaller only when the stage is;
    // on a phone itself and on a ?play link the game fills the screen and no phone is drawn around it
    const frame = fullScreen() ? 0 : 2 * PHONE.bezel * (cam.h / PHONE.h);
    const top = fullScreen() ? 0 : 84;
    const room = fullScreen() ? 0 : 40;
    const z = Math.min(fullScreen() ? Infinity : PHONE.h / cam.h, (cw - room) / (cam.w + frame), (ch - top - (room ? 24 : 0)) / (cam.h + frame));
    T.z = z;
    T.x = cam.x - (cw - cam.w * z) / 2 / z;
    T.y = cam.y - (top + (ch - top - (room ? 12 : 0) - cam.h * z) / 2) / z;
  } else {
    T.z = view.z;
    T.x = view.x;
    T.y = view.y;
  }
  const zoomText = `${Math.round(T.z * 100)}%`;
  if (zoomEl.textContent !== zoomText) zoomEl.textContent = zoomText;
  ctx.setTransform(dpr * T.z, 0, 0, dpr * T.z, -T.x * T.z * dpr, -T.y * T.z * dpr);
  // 'high' upscales with a slow filter: in play the background is enlarged and drew at 40 fps; 'medium' still shrinks smoothly
  ctx.imageSmoothingQuality = 'medium';
  drawBackground();

  if (mode === 'play' && sim) {
    for (const { body, placed, item, nail } of sim.bodies) {
      if (hiddenIds.has(placed.id)) continue;
      const p = body.getPosition();
      if (placed.bonus) {
        ctx.save();
        ctx.shadowColor = 'rgba(160,110,255,.9)';
        ctx.shadowBlur = 18 + Math.sin(time * 4) * 6;
        drawItemAt(item, p.x * PPM, p.y * PPM + Math.sin(time * 3 + p.x) * 5, body.getAngle(), placed.scale || 1, placed.flip);
        ctx.restore();
        continue;
      }
      drawItemAt(item, p.x * PPM, p.y * PPM, body.getAngle(), placed.scale || 1, placed.flip);
      if (nail) { const n = nail.getAnchorA(); drawNail(n.x * PPM, n.y * PPM); }
      if (opts.bodies && placed.interactive !== false) drawPieces(item, p.x * PPM, p.y * PPM, body.getAngle(), placed.scale || 1, placed.flip, 'rgba(255,45,111,1)');
    }
    for (const sh of sim.shards) drawShard(sh);
    drawTargetStars();
    drawActors();
    if (opts.bodies) drawSolids(true);
    if (sim.kitten) { drawPlayKitten(sim.kitten); drawBits(dt); drawAim(sim.kitten); }
    drawVignette(cam);
    if (sim.kitten) { const kp = sim.kitten.pos(); drawKittenLight(kp.x, kp.y, cam); }   // over the dark edges: the kitten stays lit near them
    drawOverlays(cam.x, cam.y);
    drawBubbles(cam.x, cam.y, cam.w, cam.h);
    // the phone around the screen, and the page around the phone
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    drawPaw(dpr);
    drawPhone(((cam.x - T.x) * T.z) * dpr, ((cam.y - T.y) * T.z) * dpr, cam.w * T.z * dpr, cam.h * T.z * dpr);
    return;
  }

  placeSceneLabel();
  drawSolids(true);
  for (const p of scene.placed) {
    const it = itemOf(p);
    if (!it) continue;
    if (p.hidden) ctx.globalAlpha = 0.4;          // hidden at the start: the events show it
    drawItemAt(it, p.x, p.y, rad(p.angle), p.scale || 1, p.flip);
    if (p.interactive !== false && !p.bonus && holdOf(p, it) === 'hang') { const n = placedToWorld(p, it, ...(it.nail || nailOf(it))); drawNail(n.x, n.y); }
    ctx.globalAlpha = 1;
    if (opts.bodies && p.interactive !== false) drawPieces(it, p.x, p.y, rad(p.angle), p.scale || 1, p.flip, holdOf(p, it) !== 'static' ? 'rgba(255,45,111,1)' : 'rgba(79,157,255,1)');
  }
  drawTargetStars();
  drawActors();
  drawKittenStart();
  { const c = cameraOf(); drawVignette(c); drawKittenLight(scene.kitten.x, scene.kitten.y, c); drawOverlays(c.x, c.y); }
  if (tasksEditable()) drawTaskPaths();
  drawCameraFrame();
  // the scene's border
  ctx.lineWidth = 1 / T.z;
  ctx.strokeStyle = 'rgba(40,40,90,.18)';
  ctx.strokeRect(0, 0, scene.w, scene.h);
  drawSceneHandles();
  drawSelection();
  drawDrafts();
}

function placeSceneLabel() {
  const x = (0 - T.x) * T.z;
  const y = (0 - T.y) * T.z - 34;
  sceneLabel.style.transform = `translate(${Math.round(Math.max(8, x))}px, ${Math.round(Math.max(76, y))}px)`;
}

let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  time += dt;
  if (mode === 'play') { playTime += dt; stepPlay(dt); } else stepSettle(dt);
  draw(dt);
  requestAnimationFrame(loop);
}

// ---------------------------------------------------------------- the items work place
const itemsView = $('[data-items-view]');

function showSpace(name) {
  if (name !== 'items' && closeEditor) closeEditor();
  if (name !== 'scene') stopPlay();
  space = name;
  $('[data-app]').classList.toggle('items-space', name === 'items');
  stage.hidden = name !== 'scene';
  itemsView.hidden = name !== 'items';
  if (name === 'items') {
    help.textContent = '';
  } else {
    setTool(tool);
    if (!view.touched) fitView();
  }
}

// ---------------------------------------------------------------- the character editor (in the items work place)
/** Cuts a sprite sheet into cols × rows frames (empty cells are skipped) and returns them as PNG files. */
async function cutSheet(file, cols, rows) {
  const bmp = await createImageBitmap(file);
  const fw = Math.floor(bmp.width / cols);
  const fh = Math.floor(bmp.height / rows);
  const base = file.name.replace(/\.[a-z]+$/i, '');
  const out = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cv = document.createElement('canvas');
      cv.width = fw;
      cv.height = fh;
      const g = /** @type {CanvasRenderingContext2D} */ (cv.getContext('2d'));
      g.drawImage(bmp, c * fw, r * fh, fw, fh, 0, 0, fw, fh);
      const px = g.getImageData(0, 0, fw, fh).data;
      let ink = false;
      for (let i = 3; i < px.length && !ink; i += 16) ink = px[i] > 8;
      if (!ink) continue;
      const blob = await new Promise((res) => cv.toBlob(res, 'image/png'));
      out.push(new File([/** @type {Blob} */ (blob)], `${base}-${out.length + 1}.png`, { type: 'image/png' }));
    }
  }
  return out;
}

function openCharacterEditor(ch) {
  if (closeEditor) closeEditor();
  showSpace('items');
  const modal = itemsView;
  const isNew = !ch;
  const work = ch ? JSON.parse(JSON.stringify(ch)) : {
    id: uniqueId('geroy', library.characters.map((c) => c.id)), name: 'Нов герой', description: '', size: 80, controllable: false,
    states: [{ id: 'stoi', name: 'стои', frames: [], fps: 6, loop: true }], defaultState: 'stoi', talkState: null,
  };
  const uploaded = [];                  // frames uploaded here: removed again if the character is not saved
  let preview = work.defaultState;
  let busy = false;
  modal.innerHTML = '';
  const view2 = h('div', { class: 'view' }, h('canvas'), h('div', { class: 'tip' }, 'Тук се вижда избраното състояние. ▶ до състояние го показва.'));
  const c2 = /** @type {HTMLCanvasElement} */ (view2.querySelector('canvas'));
  const g2 = /** @type {CanvasRenderingContext2D} */ (c2.getContext('2d'));
  const form = h('form', { onsubmit: (e) => e.preventDefault() });
  modal.append(
    h('div', { class: 'items-head' },
      h('button', { type: 'button', class: 'ghost', onclick: () => close() }, icon('arrow-left'), 'Към сцената'),
      h('h3', {}, isNew ? 'Нов герой' : work.name)),
    h('div', { class: 'dialog' }, view2, form));

  async function addFrames(st, files) {
    if (busy) return;
    busy = true;
    try {
      const list = [...files].filter(isPicture).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      for (const f of list) {
        const path = await uploadPng(f);
        await loadImage(path);
        st.frames.push(path);
        uploaded.push(path);
      }
      preview = st.id;
    } catch (e) { flash('Кадрите не се качиха: ' + e.message, true); }
    busy = false;
    renderForm();
  }
  function renderForm() {
    form.innerHTML = '';
    const stateCard = (st) => {
      const radio = (name, on, set) => {
        const r = h('input', { type: 'radio', name });
        r.checked = on;
        r.addEventListener('change', () => { set(); renderForm(); });
        return r;
      };
      const sheetCols = h('input', { type: 'number', min: 1, max: 50, value: 4 });
      const sheetRows = h('input', { type: 'number', min: 1, max: 50, value: 1 });
      const sheetFile = h('input', { type: 'file', accept: PICTURES, hidden: true, onchange: async (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        const files = await cutSheet(f, Math.max(1, Number(sheetCols.value) || 1), Math.max(1, Number(sheetRows.value) || 1));
        await addFrames(st, files);
      } });
      return h('div', { class: 'state-card' + (preview === st.id ? ' on' : '') },
        h('div', { class: 'state-top' },
          h('input', { type: 'text', value: st.name, oninput: (e) => { st.name = e.target.value; } }),
          h('button', { type: 'button', class: 'ghost', title: 'Покажи', onclick: () => { preview = st.id; renderForm(); } }, icon('play')),
          h('button', { type: 'button', class: 'ghost', title: 'Махни състоянието', disabled: work.states.length < 2, onclick: () => {
            if (!confirm(`Да махна ли състоянието „${st.name}“?`)) return;
            work.states = work.states.filter((x) => x !== st);
            if (work.defaultState === st.id) work.defaultState = work.states[0].id;
            if (work.talkState === st.id) work.talkState = null;
            if (preview === st.id) preview = work.defaultState;
            renderForm();
          } }, icon('trash-2'))),
        h('div', { class: 'state-roles' },
          h('label', {}, radio('default', work.defaultState === st.id, () => { work.defaultState = st.id; }), 'основно'),
          h('label', {}, radio('talk', work.talkState === st.id, () => { work.talkState = st.id; }), 'при говорене')),
        h('div', { class: 'frames' },
          ...st.frames.map((f, i) => h('div', { class: 'frame' },
            h('img', { src: DATA + f, alt: '' }),
            h('button', { type: 'button', title: 'Махни кадъра', onclick: () => { st.frames.splice(i, 1); renderForm(); } }, icon('x')))),
          st.frames.length ? null : h('span', { class: 'hint' }, 'Още няма кадри.')),
        field('Кадри в секунда', st.fps || 6, (v) => { st.fps = v; }, { tip: 'Колко бързо се сменят кадрите на това състояние: повече е по-бърза анимация.', kind: 'range', min: 1, max: 24, step: 1 }),
        field('повтаря се', st.loop !== false, (v) => { st.loop = v; }, { kind: 'check' }),
        h('div', { class: 'row' },
          h('label', { class: 'add' }, icon('upload'), 'Кадри (PNG)', h('input', { type: 'file', accept: PICTURES, multiple: true, hidden: true, onchange: (e) => addFrames(st, e.target.files || []) })),
          h('span', { class: 'sheet' }, 'лист', sheetCols, '×', sheetRows, h('label', { class: 'add' }, 'Нарежи', sheetFile))));
    };
    form.append(
      h('h3', {}, 'Герой'),
      field('Име', work.name, (v) => { work.name = v; }, { kind: 'text' }),
      field('Описание', work.description, (v) => { work.description = v; }, { kind: 'area' }),
      field('Ширина в сцената (px)', work.size, (v) => { work.size = clamp(Math.round(v), 4, 5000); }, { min: 4, max: 5000, step: 1 }),
      field('Управляем', !!work.controllable, (v) => { work.controllable = v; }, { kind: 'check' }),
      h('p', { class: 'hint' }, 'Управляем: играчът го движи (като котето). Неуправляем: прави каквото му кажат събитията на нивото (като котката-помощник).'),
      h('hr'),
      h('h4', {}, 'Състояния', h('button', { type: 'button', onclick: () => {
        const st = { id: uniqueId('s', work.states.map((x) => x.id)), name: 'ново', frames: [], fps: 6, loop: true };
        work.states.push(st);
        preview = st.id;
        renderForm();
      } }, icon('plus'), 'Ново')),
      h('p', { class: 'hint' }, 'Всяко състояние е анимация от кадри. „Основно“ е това, в което героят стои; „при говорене“ се играе, докато героят казва нещо. Кадрите от лист: брой колони × редове, после „Нарежи“ и избери картинката.'),
      ...work.states.map(stateCard),
      h('div', { class: 'actions' },
        isNew ? null : h('button', { type: 'button', class: 'danger', onclick: () => { if (deleteCharacter(ch)) close(true); } }, 'Изтрий'),
        h('span', { style: 'flex:1' }),
        h('button', { type: 'button', onclick: () => close() }, 'Затвори'),
        h('button', { type: 'button', class: 'primary', onclick: save }, 'Запази')));
    icons(form);
  }
  function save() {
    const before = ch ? ch.states.flatMap((st) => st.frames) : [];
    if (isNew) library.characters.push(work);
    else Object.assign(/** @type {any} */ (ch), work);
    uploaded.length = 0;
    for (const f of before) removeImageIfUnused(f);
    saveLibrary();
    renderLibrary();
    renderPanel();
    close(true);
  }
  function close(saved = false) {
    if (!saved) for (const p of uploaded) removeImageIfUnused(p);
    cancelAnimationFrame(raf);
    window.removeEventListener('keydown', onKey, true);
    closeEditor = null;
    modal.innerHTML = '';
    showSpace('scene');
  }
  closeEditor = () => close();
  function onKey(e) {
    const tag = /** @type {HTMLElement} */ (e.target).tagName;
    if (e.key === 'Escape' && tag !== 'INPUT' && tag !== 'TEXTAREA') { e.stopPropagation(); close(); }
  }
  window.addEventListener('keydown', onKey, true);
  // the preview: the chosen state, playing, standing on a line
  let raf = 0;
  const t0 = performance.now();
  function frame() {
    const dpr = window.devicePixelRatio || 1;
    const cw = c2.clientWidth;
    const ch2 = c2.clientHeight;
    if (c2.width !== Math.round(cw * dpr)) { c2.width = Math.round(cw * dpr); c2.height = Math.round(ch2 * dpr); }
    g2.setTransform(dpr, 0, 0, dpr, 0, 0);
    g2.clearRect(0, 0, cw, ch2);
    const st = stateOf(work, preview);
    const f = img(frameAt(st, (performance.now() - t0) / 1000));
    const floor = ch2 - 70;
    g2.strokeStyle = 'rgba(40,40,90,.2)';
    g2.beginPath(); g2.moveTo(30, floor); g2.lineTo(cw - 30, floor); g2.stroke();
    if (f) {
      const z = Math.min((cw - 80) / f.naturalWidth, (floor - 40) / f.naturalHeight, 4);
      g2.imageSmoothingQuality = 'high';
      g2.drawImage(f, cw / 2 - (f.naturalWidth * z) / 2, floor - f.naturalHeight * z, f.naturalWidth * z, f.naturalHeight * z);
    }
    g2.fillStyle = '#6b6f80';
    g2.font = '600 14px Inter, system-ui, sans-serif';
    g2.fillText(st ? `${st.name} · ${st.frames.length} кадъра` : '', 20, 28);
    raf = requestAnimationFrame(frame);
  }
  renderForm();
  raf = requestAnimationFrame(frame);
}
// ---------------------------------------------------------------- the events: a flowchart from "the level begins" (see flow.js)
/** @type {null | (() => void)} redraws the flow editor when it is open (after undo) */
let renderFlowView = null;
const BOX_TYPES = [
  ['act', 'Герой → състояние', 'message-circle'],
  ['wait', 'Чакай', 'hourglass'],
  ['if', 'Ако', 'git-branch'],
  ['show', 'Покажи / скрий', 'eye'],
  ['tasks', 'Задачите', 'target'],
  ['done', 'Нивото е готово', 'flag'],
];
function newBox(type, rest) {
  const id = uid('n');
  if (type === 'act') return { id, type, who: defaultSpeaker(), state: SAY, args: { text: '' }, wait: true, next: rest };
  if (type === 'wait') return { id, type, branches: [{ event: { kind: 'goal', id: '' }, next: rest }] };
  if (type === 'if') return { id, type, cond: { kind: 'misses', n: 2 }, yes: rest, no: null };
  if (type === 'show') return { id, type, target: '', visible: true, next: rest };
  if (type === 'tasks') return { id, type, next: rest };
  return { id, type: 'done' };
}
/** The names the boxes pick from: who can act, what can be shown, the goals, the things that break. */
function flowNames() {
  // characters by their library id (so a box still finds the cat after it is placed again), the narrator last
  const placedChars = [...(scene.overlays || []).filter((e) => e.character), ...scene.characters];
  const who = [
    ...[...new Set(placedChars.map((a) => a.character))].map((cid) => {
      const first = /** @type {any} */ (placedChars.find((a) => a.character === cid));
      const where = (scene.overlays || []).includes(first) ? 'в overlays' : 'в сцената';
      return [cid, `${charOf(first)?.name || 'герой'} (${where})`];
    }),
    [NARRATOR, 'Разказвач (горе на екрана)']];
  const itemName = (p) => itemOf(p)?.name || 'предмет';
  const targets = [
    ...scene.placed.map((p) => [p.id, itemName(p) + (p.hidden ? ' (скрит)' : '')]),
    ...scene.characters.map((a) => [a.id, (charOf(a)?.name || 'герой') + (a.hidden ? ' (скрит)' : '')]),
    ...(scene.overlays || []).map((e) => [e.id, 'Overlay: ' + overlayName(e) + (e.character ? ' + ' + (charOf(e)?.name || 'герой') : '') + (e.hidden ? ' (скрит)' : '')])];
  const goals = goalsOf(scene).map((g, i) => [g.id, `${i + 1}. ${g.placed ? itemName(g.placed) : g.solid.name || 'линия'}`]);
  const breaking = scene.placed.filter((p) => itemOf(p)?.breakable);
  const breakable = breaking.map((p) => [p.id, itemName(p) + (p.target ? ' (цел)' : '')]);
  const breakableItems = [...new Set(breaking.map((p) => p.item))].map((id) => ['item:' + id, `коя да е: ${library.items.find((i) => i.id === id)?.name || id}`]);
  return { who, targets, goals, breakable, breakableItems };
}

// The events open as a panel under the scene ("Събития…" in the goals tab or the File menu); × closes it and the grip
// on its top edge changes its height. Both are remembered.
const eventsBox = $('[data-events]');
const eventsBody = $('[data-events-body]');
let eventsH = 320;
try { eventsH = Number(localStorage.getItem('ak-editor-events-h')) || 320; } catch { /* default */ }
function openFlowEditor(open = true) {
  eventsBox.hidden = !open;
  try { localStorage.setItem('ak-editor-events', open ? '1' : ''); } catch { /* fine */ }
  setEventsHeight(eventsH);
  renderFlowView?.();
  renderRight();
}
function setEventsHeight(px) {
  const max = Math.max(160, ($('.center').clientHeight || 800) - 220);
  eventsH = Math.round(clamp(px, 120, max));
  eventsBox.style.height = eventsH + 'px';
}
{
  const grip = $('[data-events-grip]');
  let start = null;
  grip.addEventListener('pointerdown', (e) => { start = { y: e.clientY, h: eventsH }; grip.setPointerCapture(e.pointerId); });
  grip.addEventListener('pointermove', (e) => { if (start) setEventsHeight(start.h - (e.clientY - start.y)); });
  grip.addEventListener('pointerup', () => { start = null; try { localStorage.setItem('ak-editor-events-h', String(eventsH)); } catch { /* fine */ } });
  $('[data-act=events-close]').addEventListener('click', () => openFlowEditor(false));
}
{
  let menuAt = '';                      // the [+] whose menu is open
  const edit = (key, fn, redraw = true) => { change('flow-' + key, fn); if (redraw) render(); };
  const root = () => (scene.flow ||= newFlow());

  function sel2(value, options, onSet) {
    const s = h('select');
    for (const [v, t] of options) s.append(new Option(t, v));
    if (!options.some(([v]) => v === value)) s.append(new Option('(няма го)', value || ''));
    s.value = value ?? '';
    s.addEventListener('change', () => onSet(s.value));
    return s;
  }
  function eventEditor(b, names) {
    const e = b.event || (b.event = { kind: 'goal' });
    const kind = sel2(e.kind, [['goal', 'котето вземе цел'], ['miss', 'котето пропусне'], ['break', 'нещо се счупи'], ['bonus', 'котето вземе бонус'], ['bonuses', 'вземе всички бонуси'], ['time', 'минат секунди']],
      (v) => edit('ev', () => { b.event = v === 'time' ? { kind: v, seconds: 3 } : { kind: v, id: '' }; }));
    let extra = null;
    if (e.kind === 'goal') extra = sel2(e.id || '', [['', 'коя да е'], ...names.goals], (v) => edit('ev', () => { e.id = v; }));
    if (e.kind === 'break') {
      // anything, any thing of one item (any glass), or one thing
      const value = e.item ? 'item:' + e.item : e.id || '';
      extra = sel2(value, [['', 'кое да е'], ...names.breakableItems, ...names.breakable], (v) => edit('ev', () => {
        if (v.startsWith('item:')) { e.item = v.slice(5); e.id = ''; } else { e.id = v; delete e.item; }
      }));
    }
    if (e.kind === 'time') {
      extra = h('input', { type: 'number', min: 0.5, step: 0.5, value: e.seconds ?? 3 });
      extra.addEventListener('input', () => { const v = Number(extra.value); if (v > 0) edit('evs' + b.next?.id, () => { e.seconds = v; }, false); });
    }
    return h('div', { class: 'fl-event' }, kind, extra);
  }
  function boxBody(n, names) {
    if (n.type === 'start') return [h('b', {}, 'Начало на нивото')];
    if (n.type === 'done') return [h('b', {}, 'Нивото е готово'), h('small', {}, 'излиза „Браво!“')];
    if (n.type === 'act') {
      const a = n.who === NARRATOR ? null : speakerById(n.who);
      const ch = a && charOf(a);
      const states = [[SAY, 'казва'], ...(ch ? ch.states.map((st) => [st.id, st.name]) : [])];
      const out = [h('div', { class: 'fl-line2' },
        // older boxes name one placement: the list shows its character, the box keeps what it says until changed
        sel2(a && n.who === a.id ? a.character : n.who, names.who, (v) => edit('who', () => { n.who = v; if (v === NARRATOR) n.state = SAY; })),
        sel2(n.state || SAY, states, (v) => edit('st', () => { n.state = v; })))];
      if ((n.state || SAY) === SAY) {
        const t = h('textarea', { rows: 2, placeholder: 'какво казва' }, n.args?.text || '');
        t.addEventListener('input', () => edit('text' + n.id, () => { n.args = { ...(n.args || {}), text: t.value }; }, false));
        const w = h('input', { type: 'checkbox' });
        w.checked = !!n.wait;
        w.addEventListener('change', () => edit('wait', () => { n.wait = w.checked; }));
        out.push(t, h('label', { class: 'fl-check' }, w, 'изчакай да го каже'));
      } else if (n.who !== NARRATOR) {
        const sec = h('input', { type: 'number', min: 0, step: 0.5, value: n.args?.seconds || 0 });
        sec.addEventListener('input', () => { const v = Number(sec.value); if (v >= 0) edit('secs' + n.id, () => { n.args = { ...(n.args || {}), seconds: v }; }, false); });
        out.push(h('label', { class: 'fl-check' }, 'за', sec, 'сек (0 = остава така)'));
      }
      return out;
    }
    if (n.type === 'wait') return [h('b', {}, 'Чакай'), h('small', {}, 'първото от тези неща')];
    if (n.type === 'tasks') {
      const k = (scene.tasks || []).length;
      return [h('b', {}, 'Задачите'), h('small', {}, k ? `${k} ${k === 1 ? 'задача' : 'задачи'} една след друга; после продължава надолу` : 'още няма задачи: добави ги в раздела „Задачи“'),
        h('button', { type: 'button', class: 'fl-more', onclick: () => showTab('tasks') }, icon('target'), 'Задачи…')];
    }
    if (n.type === 'if') {
      const c = n.cond || (n.cond = { kind: 'misses', n: 2 });
      const kind = sel2(c.kind, [['misses', 'пропуски поне'], ['stars', 'звездички поне'], ['bonuses', 'бонуси поне'], ['goal', 'взета е целта']],
        (v) => edit('cond', () => { n.cond = v === 'goal' ? { kind: v, id: names.goals[0]?.[0] || '' } : { kind: v, n: c.n ?? 1 }; }));
      let extra;
      if (c.kind === 'goal') extra = sel2(c.id || '', names.goals, (v) => edit('cond', () => { c.id = v; }));
      else {
        extra = h('input', { type: 'number', min: 0, step: 1, value: c.n ?? 1 });
        extra.addEventListener('input', () => { const v = Number(extra.value); if (v >= 0) edit('condn' + n.id, () => { c.n = v; }, false); });
      }
      return [h('div', { class: 'fl-line2' }, h('b', {}, 'Ако'), kind, extra)];
    }
    if (n.type === 'show') {
      return [h('div', { class: 'fl-line2' },
        sel2(n.visible === false ? 'hide' : 'show', [['show', 'Покажи'], ['hide', 'Скрий']], (v) => edit('vis', () => { n.visible = v === 'show'; })),
        sel2(n.target || '', [['', '(избери)'], ...names.targets], (v) => edit('target', () => { n.target = v; })))];
    }
    return [h('b', {}, n.type)];
  }
  /** A [+] between boxes: its menu inserts a box at this place; what was here goes after the new box. */
  function plus(key, slot) {
    const open = menuAt === key;
    const out = h('div', { class: 'fl-plus' },
      h('button', { type: 'button', class: 'fl-add' + (open ? ' on' : ''), title: 'Добави кутия', onclick: () => { menuAt = open ? '' : key; render(); } }, icon('plus')));
    if (open) {
      out.append(h('div', { class: 'fl-menu' }, BOX_TYPES
        .filter(([t]) => t !== 'done' || !slot.get())
        .map(([t, name, ic]) => h('button', { type: 'button', onclick: () => { menuAt = ''; edit('add', () => slot.set(newBox(t, slot.get()))); } }, icon(ic), name))));
    }
    return out;
  }
  function remove(n, slot) {
    if ((n.type === 'wait' || n.type === 'if') && (n.type === 'wait' ? n.branches.some((b) => b.next) : n.yes || n.no)
      && !confirm('Да махна ли тази кутия заедно с всичко под нея?')) return;
    edit('del', () => slot.set(n.type === 'wait' || n.type === 'if' || n.type === 'done' ? null : n.next));
  }
  /** A chain of boxes from a slot down: each box, a [+] under it, and where an ended branch goes. */
  function chain(slot, key, inWait, names) {
    const col = h('div', { class: 'fl-col' });
    let s = slot;
    let k = key;
    for (let guard = 0; guard < 200; guard++) {
      const n = s.get();
      if (!n) {
        col.append(plus(k, s), h('div', { class: 'fl-end' }, inWait ? '↩ обратно към „Чакай“ над него' : 'край на събитията'));
        return col;
      }
      const here = s;
      col.append(h('div', { class: 'fl-box ' + n.type },
        ...boxBody(n, names),
        h('button', { type: 'button', class: 'fl-del', title: 'Махни кутията', onclick: () => remove(n, here) }, icon('x'))));
      if (n.type === 'done') return col;
      if (n.type === 'wait') {
        col.append(h('div', { class: 'fl-branches' },
          ...n.branches.map((b, i) => h('div', { class: 'fl-branch' },
            h('div', { class: 'fl-when' }, h('span', {}, 'когато'), eventEditor(b, names),
              n.branches.length > 1 ? h('button', { type: 'button', class: 'fl-del', title: 'Махни това събитие', onclick: () => edit('delb', () => { n.branches.splice(i, 1); }) }, icon('x')) : null),
            chain({ get: () => b.next, set: (v) => { b.next = v; } }, `${n.id}.b${i}`, true, names))),
          h('button', { type: 'button', class: 'fl-more', onclick: () => edit('addb', () => { n.branches.push({ event: { kind: 'miss' }, next: null }); }) }, icon('plus'), 'събитие')));
        return col;
      }
      if (n.type === 'if') {
        col.append(h('div', { class: 'fl-branches' },
          h('div', { class: 'fl-branch' }, h('div', { class: 'fl-when yes' }, 'да'), chain({ get: () => n.yes, set: (v) => { n.yes = v; } }, n.id + '.yes', inWait, names)),
          h('div', { class: 'fl-branch' }, h('div', { class: 'fl-when no' }, 'не'), chain({ get: () => n.no, set: (v) => { n.no = v; } }, n.id + '.no', inWait, names))));
        return col;
      }
      const node = n;
      s = { get: () => node.next, set: (v) => { node.next = v; } };
      k = (n.id || 'start') + '.next';
      if (s.get()) col.append(plus(k, s));
    }
    return col;
  }
  const body = eventsBody;
  function render() {
    if (eventsBox.hidden) return;
    const names = flowNames();
    const r = root();
    const boxes = countBoxes(r) - 1;
    $('[data-events-count]').textContent = boxes > 0 ? `${boxes} ${boxes === 1 ? 'кутия' : 'кутии'}${hasDone(r) ? ' · нивото свършва от тях' : ''}` : 'още няма кутии';
    body.innerHTML = '';
    body.append(chain({ get: () => r, set: () => {} }, 'root', false, names));
    // the start box cannot be removed
    body.querySelector('.fl-box.start .fl-del')?.remove();
    icons(body);
  }
  renderFlowView = render;
  window.addEventListener('keydown', (e) => {
    const tag = /** @type {HTMLElement} */ (e.target).tagName;
    if (e.key === 'Escape' && menuAt && tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') { e.stopPropagation(); menuAt = ''; render(); }
  }, true);
}

function deleteCharacter(ch) {
  if (!confirm(`Да изтрия ли героя „${ch.name}“? Махам го и от тази сцена.`)) return false;
  library.characters = library.characters.filter((x) => x !== ch);
  if (scene.characters.some((a) => a.character === ch.id)) change('del-char', () => { scene.characters = scene.characters.filter((a) => a.character !== ch.id); });
  for (const st of ch.states) for (const f of st.frames) removeImageIfUnused(f);
  saveLibrary();
  select(null);
  renderLibrary();
  return true;
}

// ---------------------------------------------------------------- the item editor (in the items work place)
function openItemEditor(item) {
  if (closeEditor) closeEditor();
  showSpace('items');
  const modal = itemsView;
  const work = JSON.parse(JSON.stringify(item));
  let showPieces = true;
  /** @type {null | { i?: number, nail?: boolean }} */
  let dragPoint = null;
  modal.innerHTML = '';
  const view2 = h('div', { class: 'view' }, h('canvas'), h('div', { class: 'tip' }, 'Зелено: очертанието за физиката. Влачи точка, за да я местиш; двоен клик върху линията добавя точка; десен клик (или Alt + клик) маха точка.'));
  const c2 = /** @type {HTMLCanvasElement} */ (view2.querySelector('canvas'));
  const g = /** @type {CanvasRenderingContext2D} */ (c2.getContext('2d'));
  const info = h('p', { class: 'hint' });
  const warn = h('p', { class: 'warn' });
  const thumbImg = h('img', { class: 'thumb', src: DATA + work.image, alt: '' });

  // hanging: how firmly the nail holds (the nail point itself is dragged on the picture)
  const hangBox = h('div', { class: 'hang-box' },
    h('p', { class: 'hint' }, 'Виси на кафявото пиронче: влачи го по картинката, за да избереш откъде се държи.'),
    field('Сила, която го откача', work.grip ?? NAIL_GRIP, (v) => { if (v === NAIL_GRIP) delete work.grip; else work.grip = v; }, { tip: 'Колко пъти теглото си издържа пиронът, преди да го пусне. 0: никога не пада. 10: пада и от скок отстрани. 30: скок отстрани го люлее, котето отгоре го сваля. 80: почти не пада.', kind: 'range', min: 0, max: 80, step: 1 }),
    field('Колко се клати', work.swing ?? SWING, (v) => { if (v === SWING) delete work.swing; else work.swing = v; }, { tip: 'Колко дълго се люлее, след като го бутнат: 0 спира веднага, 5 обичайно, 10 се люлее дълго. Колко силно го завърта ударът зависи от теглото (плътността): по-лекият се завърта повече.', kind: 'range', min: 0, max: 10, step: 0.5 }),)
  hangBox.hidden = work.body !== 'hang';
  const form = h('form', { onsubmit: (e) => e.preventDefault() },
    h('h3', {}, 'Предмет'),
    field('Име', work.name, (v) => { work.name = v; }, { kind: 'text' }),
    field('Описание', work.description, (v) => { work.description = v; }, { kind: 'area' }),
    h('div', { class: 'field' }, h('span', {}, 'Картинка', h('b', {}, `${work.w}×${work.h}`)), thumbImg,
      h('label', { class: 'add' }, 'Смени картинката', h('input', { type: 'file', accept: PICTURES, hidden: true, onchange: async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const path = await uploadPng(file);
        const im = await loadImage(path);
        const ratio = work.size / work.w;
        work.image = path;
        work.w = im.naturalWidth;
        work.h = im.naturalHeight;
        work.size = Math.round(work.w * ratio);
        thumbImg.setAttribute('src', DATA + path);
        await retrace();
      } }))),
    field('Ширина в сцената (px)', work.size, (v) => { work.size = clamp(Math.round(v), 4, 5000); }, { min: 4, max: 5000, step: 1 }),
    h('hr'),
    h('h4', {}, 'Физика'),
    h('div', { class: 'field' }, h('span', {}, 'Вид'),
      h('div', { class: 'radio' },
        ...[['static', 'Неподвижен (като мебел)'], ['dynamic', 'Пада и се бута'], ['hang', 'Закачен и се бута']].map(([v, text]) => {
          const r = h('input', { type: 'radio', name: 'body', value: v });
          r.checked = work.body === v;
          r.addEventListener('change', () => {
            work.body = v;
            if (v === 'hang') work.nail ||= nailOf(work);
            hangBox.hidden = v !== 'hang';
          });
          return h('label', {}, r, text);
        }))),
    hangBox,
    field('Триене', work.friction, (v) => { work.friction = v; }, { tip: 'Колко хлъзгав е предметът: 0 се плъзга като лед, 1 спира веднага.', kind: 'range', min: 0, max: 1, step: 0.05 }),
    field('Отскок', work.bounce, (v) => { work.bounce = v; }, { tip: 'Колко отскача, като падне или го ударят: 0 не отскача, 1 подскача като топка.', kind: 'range', min: 0, max: 1, step: 0.05 }),
    field('Тегло (плътност)', work.density, (v) => { work.density = v; }, { tip: 'Колко тежък е за размера си: тежкият трудно се бута и завърта, лекият лесно.', kind: 'range', min: 0.1, max: 5, step: 0.1 }),
    field('Котето скача през него отдолу', !!work.passBelow, (v) => { if (v) work.passBelow = true; else delete work.passBelow; }, { kind: 'check' }),
    h('p', { class: 'hint' }, 'За рафт или маса: котето минава през предмета, като скача отдолу, и стъпва отгоре му. Отстрани и отгоре е твърд. Само за котето: другите предмети не минават.'),
    h('hr'),
    h('h4', {}, 'Чупене'),
    field('Чупи се', !!work.breakable, (v) => { work.breakable = v; }, { kind: 'check' }),
    field('Здравина', work.strength ?? 6, (v) => { work.strength = v; }, { tip: 'Колко силен удар издържа, преди да се счупи, в м/с: чаша около 4, кутия около 12. Важи само с „Чупи се“.', kind: 'range', min: 1, max: 20, step: 0.5, suffix: ' м/с' }),
    field('Чупи се от удар с котето', work.kittenBreaks !== false, (v) => { work.kittenBreaks = v; }, { kind: 'check' }),
    h('p', { class: 'hint' }, 'Без „удар с котето“ котето не може да го счупи, като скочи върху него: трябва да го бутне, за да падне и да се счупи. Чупят се само предметите, които падат и се бутат.'),
    h('hr'),
    h('h4', {}, 'Очертание за физиката'),
    field('Подробност', work.detail, (v) => { work.detail = v; retrace(); }, { tip: 'Колко точно зеленото очертание (тялото за физиката) следва картинката: по-малко е по-точно, но с повече точки. Плъзгачът очертава наново и маха ръчните промени.', kind: 'range', min: 0.5, max: 20, step: 0.5, suffix: ' px' }),
    field('покажи частите за физиката', showPieces, (v) => { showPieces = v; }, { kind: 'check' }),
    info, warn,
    h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'danger', onclick: () => { if (deleteItem(item)) close(); } }, 'Изтрий'),
      h('span', { style: 'flex:1' }),
      h('button', { type: 'button', onclick: () => close() }, 'Затвори'),
      h('button', { type: 'button', class: 'primary', onclick: save }, 'Запази')),
  );
  modal.append(
    h('div', { class: 'items-head' },
      h('button', { type: 'button', class: 'ghost', onclick: () => close() }, icon('arrow-left'), 'Към сцената'),
      h('h3', {}, item.name)),
    h('div', { class: 'dialog' }, view2, form));

  async function retrace() {
    const { alpha, w, h: hh } = await alphaOf(work.image);
    work.outline = outlineFromAlpha(alpha, w, hh, work.detail);
  }
  function save() {
    if (work.body !== 'hang') for (const key of ['nail', 'grip', 'swing']) { delete work[key]; delete item[key]; }
    Object.assign(item, work);
    saveLibrary();
    renderLibrary();
    renderPanel();
    if (opts.gravity) startSettle();
    close();
  }
  function close() {
    cancelAnimationFrame(raf);
    window.removeEventListener('keydown', onKey, true);
    closeEditor = null;
    modal.innerHTML = '';
    showSpace('scene');
  }
  closeEditor = close;
  function onKey(e) {
    const tag = /** @type {HTMLElement} */ (e.target).tagName;
    if (e.key === 'Escape' && tag !== 'INPUT' && tag !== 'TEXTAREA') { e.stopPropagation(); close(); }
  }
  window.addEventListener('keydown', onKey, true);

  // the picture view
  const fitT = () => {
    const cw = c2.clientWidth;
    const ch = c2.clientHeight;
    const z = Math.min((cw - 50) / work.w, (ch - 70) / work.h, 6);
    return { z, ox: (cw - work.w * z) / 2, oy: (ch - 30 - work.h * z) / 2 };
  };
  const toImg = (e) => {
    const r = c2.getBoundingClientRect();
    const { z, ox, oy } = fitT();
    return { x: (e.clientX - r.left - ox) / z, y: (e.clientY - r.top - oy) / z, z };
  };
  const near = (pt) => work.outline.findIndex(([x, y]) => Math.hypot(x - pt.x, y - pt.y) < 8 / pt.z);
  c2.addEventListener('pointerdown', (e) => {
    const pt = toImg(e);
    if (work.body === 'hang' && e.button === 0 && work.nail && Math.hypot(work.nail[0] - pt.x, work.nail[1] - pt.y) < 10 / pt.z) {
      dragPoint = { nail: true };
      c2.setPointerCapture(e.pointerId);
      return;
    }
    const i = near(pt);
    if (i < 0 || e.button !== 0) return;
    if (e.altKey) { if (work.outline.length > 3) work.outline.splice(i, 1); return; }
    dragPoint = { i };
    c2.setPointerCapture(e.pointerId);
  });
  c2.addEventListener('pointermove', (e) => {
    if (!dragPoint) return;
    const pt = toImg(e);
    const q = [round(clamp(pt.x, 0, work.w)), round(clamp(pt.y, 0, work.h))];
    if (dragPoint.nail) work.nail = q; else work.outline[dragPoint.i] = q;
  });
  c2.addEventListener('pointerup', () => { dragPoint = null; });
  c2.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const i = near(toImg(e));
    if (i >= 0 && work.outline.length > 3) work.outline.splice(i, 1);
  });
  c2.addEventListener('dblclick', (e) => {
    const pt = toImg(e);
    let best = -1;
    let bestD = 10 / pt.z;
    for (let i = 0; i < work.outline.length; i++) {
      const { d } = distToSegment(pt.x, pt.y, work.outline[i], work.outline[(i + 1) % work.outline.length]);
      if (d < bestD) { bestD = d; best = i; }
    }
    if (best >= 0) work.outline.splice(best + 1, 0, [round(pt.x), round(pt.y)]);
  });

  let raf = 0;
  const frame = () => {
    const dpr = window.devicePixelRatio || 1;
    const cw = c2.clientWidth;
    const ch = c2.clientHeight;
    if (c2.width !== Math.round(cw * dpr)) { c2.width = Math.round(cw * dpr); c2.height = Math.round(ch * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, cw, ch);
    const { z, ox, oy } = fitT();
    // checkerboard under the picture
    const cell = 10;
    for (let y = 0; y < work.h * z; y += cell) {
      for (let x = 0; x < work.w * z; x += cell) {
        g.fillStyle = ((x + y) / cell) % 2 ? '#e9ebf2' : '#f8f9fc';
        g.fillRect(ox + x, oy + y, Math.min(cell, work.w * z - x), Math.min(cell, work.h * z - y));
      }
    }
    const im = img(work.image);
    if (im) g.drawImage(im, ox, oy, work.w * z, work.h * z);
    const P = ([x, y]) => [ox + x * z, oy + y * z];
    const crosses = work.outline.length >= 3 && selfIntersects(work.outline);
    if (showPieces && !crosses) {
      const colors = ['#ff6b6b', '#ffd23f', '#4f9dff', '#c77dff', '#19c37d', '#ff9f43'];
      convexPieces(work.outline).forEach((piece, n) => {
        g.beginPath();
        piece.forEach((q, i) => { const [x, y] = P(q); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
        g.closePath();
        g.fillStyle = colors[n % colors.length] + '33';
        g.strokeStyle = colors[n % colors.length] + '99';
        g.lineWidth = 1;
        g.fill();
        g.stroke();
      });
    }
    g.beginPath();
    work.outline.forEach((q, i) => { const [x, y] = P(q); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
    g.closePath();
    g.strokeStyle = crosses ? '#ff6b6b' : '#19c37d';
    g.lineWidth = 2;
    g.stroke();
    for (const q of work.outline) {
      const [x, y] = P(q);
      g.fillStyle = '#fff';
      g.strokeStyle = '#111';
      g.fillRect(x - 3.5, y - 3.5, 7, 7);
      g.strokeRect(x - 3.5, y - 3.5, 7, 7);
    }
    if (work.body === 'hang' && work.nail) { const [x, y] = P(work.nail); drawNail(x, y, 8, g); }
    info.textContent = `${work.outline.length} точки · ${crosses ? '—' : convexPieces(work.outline).length} части за физиката`;
    warn.textContent = crosses ? 'Очертанието пресича само себе си: оправи точките или очертай наново.' : '';
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- help: the guide and the tour (texts in help.js)
const helpMenu = $('[data-help-menu]');
const helpBtn = $('[data-act=help]');
function toggleHelpMenu(on = helpMenu.hidden) {
  helpMenu.hidden = !on;
  helpBtn.setAttribute('aria-expanded', String(on));
  helpBtn.classList.toggle('on', on);
}
document.addEventListener('pointerdown', (e) => {
  if (!helpMenu.hidden && !(/** @type {HTMLElement} */ (e.target)).closest('.helpbar')) toggleHelpMenu(false);
});

/** The guide: the topics on the left, one topic's text on the right. */
function openGuide(first = GUIDE[0].id) {
  toggleHelpMenu(false);
  const body = h('div', { class: 'guide-body' });
  const nav = h('nav', { class: 'guide-nav' }, ...GUIDE.map((sec) => h('button', { type: 'button', 'data-sec': sec.id, onclick: () => show(sec.id) }, sec.title)));
  const wrap = h('div', { class: 'guide-wrap', onpointerdown: (e) => { if (e.target === wrap) close(); } },
    h('div', { class: 'guide', role: 'dialog', 'aria-label': 'Ръководство' },
      h('div', { class: 'guide-head' },
        h('h3', {}, 'Ръководство'),
        h('button', { type: 'button', class: 'accent', onclick: () => { close(); startTour(); } }, icon('map'), 'Обиколка'),
        h('button', { type: 'button', class: 'icon-only ghost', 'aria-label': 'Затвори', onclick: () => close() }, icon('x'))),
      h('div', { class: 'guide-main' }, nav, body)));
  function show(id) {
    const sec = GUIDE.find((g) => g.id === id) || GUIDE[0];
    body.innerHTML = `<h2>${sec.title}</h2>${sec.html}`;
    body.scrollTop = 0;
    for (const b of nav.children) b.classList.toggle('on', /** @type {HTMLElement} */ (b).dataset.sec === sec.id);
  }
  function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } }
  function close() { window.removeEventListener('keydown', onKey, true); wrap.remove(); }
  window.addEventListener('keydown', onKey, true);
  document.body.append(wrap);
  show(first);
}

/** The tour: the screen is dimmed except one part, and a card says what it is. → / Enter next, ← back, Esc ends. */
function startTour() {
  toggleHelpMenu(false);
  if (mode === 'play') stopPlay();
  let i = 0;
  const hole = h('div', { class: 'tour-hole' });
  const card = h('div', { class: 'tour-card', role: 'dialog', 'aria-live': 'polite' });
  const layer = h('div', { class: 'tour' }, hole, card);
  document.body.append(layer);
  // what a step needs to be visible: the scene with nothing open, or a tab on the right
  const prep = (key) => {
    if (key === 'home') { if (closeEditor) closeEditor(); select(null); eventsBox.hidden = true; }
    else if (key?.startsWith('tab:')) { if (closeEditor) closeEditor(); showTab(key.slice(4)); }
  };
  function go(step) {
    i += step;
    if (i < 0) i = 0;
    if (i >= TOUR.length) { close(); return; }
    prep(TOUR[i].prep);
    requestAnimationFrame(place);
  }
  function place() {
    const st = TOUR[i];
    const last = i === TOUR.length - 1;
    card.replaceChildren(
      h('div', { class: 'tour-count' }, `${i + 1} от ${TOUR.length}`),
      h('h4', {}, st.title),
      h('p', {}, st.text),
      h('div', { class: 'tour-actions' },
        h('button', { type: 'button', class: 'ghost', onclick: () => close() }, last ? 'Затвори' : 'Спри'),
        h('span', { class: 'spacer' }),
        i ? h('button', { type: 'button', onclick: () => go(-1) }, 'Назад') : null,
        h('button', { type: 'button', class: 'accent', onclick: () => go(1) }, last ? 'Готово' : 'Напред')));
    const el = st.target ? document.querySelector(st.target) : null;
    const r = el?.getBoundingClientRect();
    const W = innerWidth;
    const H = innerHeight;
    const pad = 6;
    if (r && r.width) Object.assign(hole.style, { left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + 2 * pad}px`, height: `${r.height + 2 * pad}px` });
    else Object.assign(hole.style, { left: `${W / 2}px`, top: `${H / 2}px`, width: '0px', height: '0px' });
    // the card: under the lit part, else above it, else beside it; inside a big part, at its bottom
    const cw = card.offsetWidth;
    const ch = card.offsetHeight;
    let x = (W - cw) / 2;
    let y = (H - ch) / 2;
    if (r && r.width) {
      const gap = 14;
      x = r.left + r.width / 2 - cw / 2;
      if (r.bottom + gap + ch < H - 10) y = r.bottom + gap;
      else if (r.top - gap - ch > 10) y = r.top - gap - ch;
      else if (r.left - gap - cw > 10) { x = r.left - gap - cw; y = r.top + r.height / 2 - ch / 2; }
      else if (r.right + gap + cw < W - 10) { x = r.right + gap; y = r.top + r.height / 2 - ch / 2; }
      else y = r.bottom - ch - 24;
    }
    card.style.left = `${clamp(x, 10, W - cw - 10)}px`;
    card.style.top = `${clamp(y, 10, H - ch - 10)}px`;
  }
  function onKey(e) {
    e.stopPropagation();
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowRight' || e.key === 'Enter') { e.preventDefault(); go(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
  }
  function onResize() { place(); }
  function close() {
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', onResize);
    layer.remove();
  }
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', onResize);
  go(0);
}

// ---------------------------------------------------------------- sound on and off (remembered)
function renderSoundButton() {
  const b = $('[data-act=sound]');
  if (!b) return;
  b.innerHTML = ICONS[isMuted() ? 'volume-x' : 'volume-2'];
  b.dataset.tip = isMuted() ? 'Пусни звука (M)' : 'Спри звука (M)';
}
function toggleSound() {
  setMuted(!isMuted());
  renderSoundButton();
}
renderSoundButton();

// ---------------------------------------------------------------- toolbar and keys
const ACTS = {
  help: () => toggleHelpMenu(),
  tour: () => startTour(),
  guide: () => openGuide(),
  undo, redo,
  fit: fitView,
  zoom100: () => { const cw = canvasW(); const ch = canvasH(); const cx = view.x + cw / 2 / view.z; const cy = view.y + ch / 2 / view.z; view.z = 1; view.x = cx - cw / 2; view.y = cy - ch / 2; },
  play: () => (mode === 'play' ? stopPlay() : startPlay()),
  stop: stopPlay,
  restart: () => restartKitten(),
  sound: () => toggleSound(),
  keep: () => { $('[data-done]').hidden = true; },
  next: nextLevel,
  save: saveScene,
  'new-scene': () => newScene(false),
  'copy-scene': () => newScene(true),
  'delete-scene': deleteScene,
  deselect: () => select(null),
};
for (const b of $$('[data-act]')) b.addEventListener('click', () => ACTS[/** @type {string} */ (b.dataset.act)]?.());
for (const box of $$('[data-opt]')) {
  const input = /** @type {HTMLInputElement} */ (box);
  const key = /** @type {'gravity' | 'bodies'} */ (input.dataset.opt);
  input.checked = opts[key];
  input.addEventListener('change', () => {
    opts[key] = input.checked;
    try { localStorage.setItem('ak-editor-opts', JSON.stringify(opts)); } catch { /* fine */ }
    if (key === 'gravity' && input.checked) startSettle();
  });
}

window.addEventListener('keydown', (e) => {
  const tag = /** @type {HTMLElement} */ (e.target).tagName;
  const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  const cmd = e.metaKey || e.ctrlKey;
  if (cmd && e.key.toLowerCase() === 's') { e.preventDefault(); saveScene(); return; }
  if (e.key === 'Escape' && !menu.hidden) { openMenu(false); return; }
  if (typing || space !== 'scene') return;
  if (mode === 'play') {
    if (e.key === 'r' || e.key === 'R') restartKitten();
    else if (e.key === 'm' || e.key === 'M') toggleSound();
    else if (!playerOnly && (e.key === 'Escape' || e.key === 'p' || e.key === 'P')) stopPlay();
    else return;
    e.preventDefault();
    return;
  }
  if (cmd && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
  if (cmd && (e.code === 'BracketRight' || e.code === 'BracketLeft')) {
    e.preventDefault();
    const up = e.code === 'BracketRight';
    restack(e.shiftKey ? (up ? Infinity : -Infinity) : up ? 1 : -1);
    return;
  }
  if (cmd && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
  if (cmd && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicate(); return; }
  if (cmd) return;
  if (e.key === ' ') { spaceDown = true; e.preventDefault(); return; }
  if (e.key === 'Escape') { if (draft) { draft = null; } else select(null); return; }
  if (e.key === 'Enter' && draft) { finishDraft(); return; }
  if (e.key === 'Backspace' && draft) { draft.points.pop(); if (!draft.points.length) draft = null; e.preventDefault(); return; }
  if (e.key === 'Delete' || e.key === 'Backspace') { if (sel?.kind === 'placed' || sel?.kind === 'solid' || sel?.kind === 'actor' || sel?.kind === 'overlay' || sel?.kind === 'place') { e.preventDefault(); removeSelected(); } return; }
  const k = e.key.toLowerCase();
  if (k === 'v') setTool('select');
  else if (k === 'l') setTool('line');
  else if (k === 'p') startPlay();
  else if (k === 'f' && sel?.kind === 'placed') { const p = selected(); if (p) { pushUndo(); p.flip = !p.flip; renderPanel(); startSettle(); } }
  else if (e.key.startsWith('Arrow')) {
    const thing = selected();
    if (!thing || !sel) return;
    e.preventDefault();
    const step = e.shiftKey ? 10 : 1;
    const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
    const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
    change('nudge', () => {
      if (sel?.kind === 'solid') thing.points = thing.points.map(([x, y]) => [x + dx, y + dy]);
      else if (sel?.kind === 'placed' || sel?.kind === 'kitten') { thing.x += dx; thing.y += dy; }
      else if (sel?.kind === 'camera') setCamera({ x: thing.x + dx, y: thing.y + dy });
      else if (sel?.kind === 'actor') { thing.x += dx; thing.y += dy; }
      else if (sel?.kind === 'overlay' || sel?.kind === 'place') { thing.x += dx; thing.y += dy; }
    });
    if (sel?.kind === 'place') renderPanel();
  }
});
window.addEventListener('keyup', (e) => {
  if (e.key === ' ') spaceDown = false;
});
window.addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });
// until the view is moved by hand, it keeps the whole scene in sight when the window changes size
new ResizeObserver(() => { if (canvasW() && !view.touched) fitView(); }).observe(stage);

function renderAll() {
  renderSceneList();
  renderLibrary();
  renderPanel();
  renderStatus();
}

// ---------------------------------------------------------------- start
(async function start() {
  icons();
  for (const el of $$('.toolbar [title], .topbar [title], .helpbar [title], .inspector .close')) {
    el.dataset.tip = el.getAttribute('title') || '';
    el.removeAttribute('title');
  }
  setTool('select');
  try { if (localStorage.getItem('ak-editor-events') === '1') eventsBox.hidden = false; } catch { /* closed */ }
  setEventsHeight(eventsH);
  showSpace('scene');
  showTab(['scene', 'items', 'characters', 'overlays', 'goals'].includes(rightTab) ? rightTab : 'items');
  readOnly = !(await fetch('/api/scenes').then((r) => r.ok && !!r.headers.get('content-type')?.includes('json')).catch(() => false));
  try {
    library = await api('GET', 'library');
    library.items ||= [];
    library.backgrounds ||= [];
    library.characters ||= [];
    library.overlayItems ||= [];
    sceneList = await api('GET', 'scenes');
    levelOrder = (await api('GET', 'levels').catch(() => ({}))).order || [];
    if (!levelOrder.length) levelOrder = sceneList.map((s) => s.id);   // no order yet: the scenes as they are listed
  } catch (e) {
    flash('Няма връзка със сървъра: пусни python3 editor/server.py', true);
  }
  // a link can name the scene and start it at once (for a phone): ?scene=<id>&play
  const link = new URLSearchParams(location.search);
  let wanted = link.get('scene');
  if (!wanted) try { wanted = localStorage.getItem('ak-editor-scene'); } catch { /* fine */ }
  const first = sceneList.find((s) => s.id === wanted) || sceneList[0];
  if (first) await openScene(first.id);
  else { newScene(false); dirty = false; }
  fitView();
  renderAll();
  requestAnimationFrame(loop);
  if (link.has('play')) {
    playerOnly = true;
    $('[data-app]').classList.add('player');
    document.title = (scene.name || 'Angle Kittens') + ' · Angle Kittens';
    startPlay();
  }
  // for checks from the browser console
  Object.assign(window, { __editor: { get scene() { return scene; }, get library() { return library; }, get sim() { return sim; }, startPlay, stopPlay, placeItem, placeCharacter, select, view, cam, addPictures, openItemEditor, openCharacterEditor, saveScene, exportLevel, importLevel } });
})();
