// The level editor: a scene (background, items with physics, solids drawn over the background, a camera the size of the
// game's screen), the kitten's goals in order, bonuses, and a play mode with the kitten. Everything is saved through
// server.py into ../scenes/.

import * as pl from './vendor/planck.mjs';
import { outlineFromAlpha, pointInPolygon, simplifyLine, convexPieces, selfIntersects } from './shapes.js';
import { SIDES, stopsOf, areasOf, predictLanding, PPM, SHARD_LIFE, SHARD_FADE, targetKind, starsOf, goalsOf, buildWorld, piecesOf, itemScale, settled, solidPoints, clothPoints, CLOTH_THICK, isClothPicture, liftPairs, liftHook, holdOf, isDecor, nailOf, NAIL_GRIP, SWING } from './play.js';
import { ICONS } from './vendor/icons.js';
import { SAY, NARRATOR, NEAR_R, newFlow, hasDone, sayTime, createRunner } from './flow.js';
import { GUIDE, TOUR } from './help.js';
import { INPUTS, CONDS, angleRange, solveJump, createTaskRunner } from './tasks.js';
import { sfx, startMusic, stopMusic, isMuted, setMuted, SOUNDS } from './audio.js';
import { drawLively, pressedPicture, outOfFocus, drawSunFloor, drawSunAir, drawFireGlow, drawEvening } from './living.js';
import { INTRO_ART, createGameScreens, readPlayer } from './start.js';
import { WORLD_ART, ROOM_ITEMS, ROOM_CHEST_ITEM, ROOM_SCENE, ROOM_TOOLS, LASER_ART, CHEST, FISH_ART, DEFAULT_PLACES, LESSONS, isLesson, kittenNeed, createCampaignProgress, roomHud } from './campaign.js';
import { VALLEY_ART } from './map.js';

const CAMERA = { w: 1170, h: 540 };   // the game's screen (app/draw.js); its width follows the device below
/** The devices the camera can be: always 540 high, as wide as the device's screen on its side is in proportion.
 * radius: the screen's corners, in points of a screen 390 high (like PHONE); notch: a phone's notch on the right. */
const DEVICES = [
  { id: 'iphone', name: 'iPhone · 19.5:9', w: 1170, radius: 47.33, notch: true },
  { id: 'android', name: 'Android phone · 20:9', w: 1200, radius: 30 },
  { id: 'phone-16-9', name: 'Phone 16:9 · iPhone SE', w: 960, radius: 0 },
  { id: 'ipad-air', name: 'iPad Air / Pro · 10:7', w: 778, radius: 9 },
  { id: 'ipad', name: 'iPad · 4:3', w: 720, radius: 0 },
];
let device = DEVICES[0];
try { device = DEVICES.find((d) => d.id === localStorage.getItem('ak-editor-device')) || device; } catch { /* the first */ }
CAMERA.w = device.w;
const DATA = '../scenes/';
/** A game made by Build (one HTML file) carries its levels, library and pictures as data: URLs here. */
const BUILD = /** @type {null | { files: Record<string, string> }} */ (/** @type {any} */ (window).AK_BUILD || null);
/** Where a file under scenes/ is: in a built game the copy inside the HTML, else on the server. */
const dataUrl = (path) => BUILD?.files[path] ?? DATA + path;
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
let rightClosed = false;              // the right panel closed to its tabs (the open tab clicked again)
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
    name: 'New scene',
    description: '',
    w: CAMERA.w,
    h: CAMERA.h,
    color: '#f7f8fc',
    background: null,
    gravity: 14,
    edges: { left: true, right: true, bottom: true, top: false },
    kitten: { x: 140, y: CAMERA.h - 70, size: 1, bounce: 0.02, weight: 1 },
    placed: [],
    zones: [],                          // depth zones: { id, x, y, w, h, far, near }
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
/** The game's own colour for what to press and where to aim, as in the styles (--go). */
const goColour = () => getComputedStyle(document.documentElement).getPropertyValue('--go2').trim() || '#24806c';
/** The whole game runs (not the editor, nor one scene's ?play link). */
const asGame = !!BUILD || (new URLSearchParams(location.search).has('play') && !new URLSearchParams(location.search).get('scene'));
let playerOnly = false;   // opened by a ?play link: only the game, no way back to editing
/** The game's start and settings screens (start.js): only when the editor runs as the game, not for one scene's ?play link. */
let gameScreens = /** @type {null | ReturnType<typeof createGameScreens>} */ (null);
let ownKitten = '';       // the kitten the child chose there (a character's id): it plays in every level
const campaignProgress = createCampaignProgress();
async function api(method, path, body, type = 'application/json') {
  if (readOnly) {
    if (method !== 'GET') throw new Error('here you can only look and play, changes are not saved');
    const file = path === 'scenes' || path === 'library' || path === 'levels' ? path + '.json' : path.replace(/^scenes\//, '') + '.json';
    const res = await fetch(dataUrl(file));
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
    try { await api('PUT', 'library', library); flash('Items and backgrounds saved'); } catch (e) { flash('Not saved: ' + e.message, true); }
  }, 300);
}

// the order the levels are played in (scene ids), kept in scenes/levels.json: "Следващо ниво" after "Браво!" goes along it
/** @type {string[]} */
let levelOrder = [];
/** The levels in order (only scenes that are there). */
const levels = () => levelOrder.filter((id) => sceneList.some((s) => s.id === id));
/**
 * The campaign's places (the house, the yard, …), kept in levels.json next to the order: [{ id, name, image, levels }].
 * A level not listed in any place belongs to the place of the level before it (the first place at the start), so a new
 * level joins the place the order ends in.
 */
let levelPlaces = structuredClone(DEFAULT_PLACES);
/** Each level's place: level id → place id, along the order. */
function placeMap() {
  const map = new Map();
  let at = levelPlaces[0]?.id;
  for (const id of levels()) {
    at = levelPlaces.find((p) => p.levels?.includes(id))?.id || at;
    map.set(id, at);
  }
  return map;
}
/** Puts a level in a place; every level's place is written out, so the others stay where they are. */
function setLevelPlace(id, placeId) {
  const map = placeMap();
  map.set(id, placeId);
  for (const p of levelPlaces) p.levels = levels().filter((x) => map.get(x) === p.id);
  saveLevels();
}
function saveLevels() {
  levelOrder = levels();
  const places = levelPlaces.map((p) => Object.fromEntries(Object.entries(p).filter(([k, v]) => !(k === 'image' && v === DEFAULT_PLACES.find((d) => d.id === p.id)?.image))));
  api('PUT', 'levels', { order: levelOrder, places }).catch((e) => flash('The level order was not saved: ' + e.message, true));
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
const nextLevel = () => goLevel(1);
/** Plays the level `step` away in the order (1 the next, -1 the one before); in the game only an unlocked one. */
async function goLevel(step) {
  const id = levels()[levels().indexOf(scene.id) + step];
  if (!id) return;
  if (gameScreens) { await playCampaignLevel(id, false); return; }
  stopPlay();
  await openScene(id);
  if (scene.id === id) startPlay();
}

let savingScene = false;
async function saveScene() {
  if (readOnly || savingScene) return;
  const isNew = !scene.id || !sceneList.some((s) => s.id === scene.id);
  if (!scene.id) scene.id = uniqueId(slug(scene.name) || 'scene', [...sceneList.map((s) => s.id), 'library', 'levels']);   // not a scene file
  const id = scene.id;
  const saved = snapshot();
  savingScene = true;
  renderSaveButton();
  try {
    await api('PUT', 'scenes/' + id, scene);
    if (snapshot() === saved) dirty = false;
    sceneList = await api('GET', 'scenes');
    if (isNew) addToLevels(id);
    renderSceneList();
    if (scene.id === id) {
      try { localStorage.setItem('ak-editor-scene', id); } catch { /* fine */ }
    }
    flash('Scene saved');
  } catch (e) {
    flash('Not saved: ' + e.message, true);
  } finally {
    savingScene = false;
    renderSaveButton();
  }
}

const PICTURES = 'image/png,image/jpeg,image/webp';
const isPicture = (f) => PICTURES.split(',').includes(f.type) || /\.(png|jpe?g|webp)$/i.test(f.name);
/** Uploads a picture; a JPG or WebP is turned into a PNG first, the server keeps only PNGs.
 * to: 'images' (the gallery), or the folder of an item or a character ('items/<id>', 'characters/<id>'). */
async function uploadPng(file, to = 'images') {
  let bytes = await file.arrayBuffer();
  const sig = new Uint8Array(bytes, 0, 4);
  if (!(sig[0] === 0x89 && sig[1] === 0x50 && sig[2] === 0x4e && sig[3] === 0x47)) {
    const bmp = await createImageBitmap(file);
    const c = document.createElement('canvas');
    c.width = bmp.width;
    c.height = bmp.height;
    c.getContext('2d').drawImage(bmp, 0, 0);
    const png = await new Promise((res) => c.toBlob(res, 'image/png'));
    if (!png) throw new Error('the picture did not open');
    bytes = await png.arrayBuffer();
  }
  const name = file.name.replace(/\.(jpe?g|webp)$/i, '.png');
  const { path } = await api('POST', `images?name=${encodeURIComponent(name)}&to=${to}`, bytes, 'image/png');
  return path;
}

// ---------------------------------------------------------------- the gallery: the pictures backgrounds, levels and overlays are picked from
// (scenes/images; the items and the characters keep their pictures in their own folders)
/** Opens the gallery; resolves with the picked picture's path, or null when it is closed. */
function openGallery(title = 'Gallery') {
  return new Promise((done) => {
    let fresh = new Set();               // just added from the computer: shown first, marked
    const grid = h('div', { class: 'gallery-grid' });
    const close = (path = null) => { back.remove(); window.removeEventListener('keydown', onKey, true); done(path); };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    const input = h('input', { type: 'file', accept: PICTURES, multiple: true, hidden: true, onchange: async () => {
      const files = [...(input.files || [])].filter(isPicture);
      input.value = '';
      fresh = new Set();
      for (const f of files) {
        try { fresh.add(await uploadPng(f)); } catch (e) { flash(`${f.name}: ${e.message}`, true); }
      }
      await fill();
    } });
    const back = h('div', { class: 'gallery-back', onclick: (e) => { if (e.target === back) close(); } },
      h('div', { class: 'gallery card', role: 'dialog', 'aria-label': title },
        h('div', { class: 'gallery-head' },
          h('h3', {}, title),
          h('span', { class: 'hint' }, 'Click picks a picture.'),
          h('span', { style: 'flex:1' }),
          readOnly ? null : h('label', { class: 'accent gallery-add' }, icon('upload'), 'Add from computer', input),
          h('button', { type: 'button', class: 'ghost icon-only', title: 'Close (Esc)', onclick: () => close() }, icon('x'))),
        grid));
    async function fill() {
      let list = [];
      try { list = (await api('GET', 'images')).map((x) => x.path); } catch {
        // the published copy has no server: what the library already uses
        list = [...new Set(library.backgrounds.map((x) => x.image))];
      }
      list = [...fresh, ...list.filter((x) => !fresh.has(x))];
      grid.innerHTML = '';
      for (const path of list) {
        const name = path.split('/').pop().replace(/\.png$/, '').replace(/-/g, ' ');
        grid.append(h('button', { type: 'button', class: 'gallery-pic' + (fresh.has(path) ? ' new' : ''), title: name, onclick: () => close(path) },
          h('span', { class: 'gallery-img' }, h('img', { src: dataUrl(path), alt: '', loading: 'lazy' })), h('span', {}, name)));
      }
      if (!list.length) grid.append(h('p', { class: 'hint' }, 'No pictures yet: add some from your computer.'));
    }
    document.body.append(back);
    icons(back);
    window.addEventListener('keydown', onKey, true);
    fill();
  });
}

// ---------------------------------------------------------------- a level as a folder (.zip): <name>/level.json, library.json (what it uses), its pictures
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
  if (e < 0) throw new Error('this is not a .zip');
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
    else throw new Error('cannot unpack ' + name);
  }
  return out;
}
const LIBRARY_KINDS = ['items', 'backgrounds', 'characters', 'overlayItems'];
function stringValues(data) {
  const values = new Set();
  JSON.stringify(data, (_key, value) => { if (typeof value === 'string') values.add(value); return value; });
  return values;
}
/** The library entries a level names (placed things, background, characters, overlays, events), only those. */
function usedLibrary(sc) {
  const named = stringValues(sc);
  named.add(sc.kitten?.character || 'kitten');            // the character the player moves
  return Object.fromEntries(LIBRARY_KINDS.map((kind) => [kind, (library[kind] || []).filter((x) => named.has(x.id))]));
}
const PICTURE_PATH = /(?:images|items\/[a-z0-9-]+|characters\/[a-z0-9-]+|overlays\/[a-z0-9-]+)\/[^"/]+?\.png/g;
const picturesIn = (data) => [...new Set(JSON.stringify(data).match(PICTURE_PATH) || [])];
/** Downloads the level as it is now (saved or not) as a folder in a .zip, with the pictures it needs. */
async function exportLevel() {
  const folder = scene.id || slug(scene.name) || 'level';
  const lib = usedLibrary(scene);
  const text = (data) => new TextEncoder().encode(JSON.stringify(data, null, 2));
  const files = [[`${folder}/level.json`, text(scene)], [`${folder}/library.json`, text(lib)]];
  for (const path of picturesIn(lib)) {
    const res = await fetch(dataUrl(path));
    if (!res.ok) throw new Error(`${path}: ${res.status}`);
    files.push([`${folder}/${path}`, new Uint8Array(await res.arrayBuffer())]);
  }
  const a = h('a', { href: URL.createObjectURL(zip(files)), download: folder + '.zip' });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  flash(`Downloaded: ${folder}.zip (${files.length - 2} pictures)`);
}
/** Opens a level from such a .zip as a new scene. What the library has already (the same id) stays as it is; the rest is added with its pictures. */
async function importLevel(file) {
  if (readOnly) throw new Error('nothing is saved here, open it in the editor on your computer');
  if (dirty && !confirm('This scene has unsaved changes. Discard them?')) return;
  const files = await unzip(await file.arrayBuffer());
  const levelPath = [...files.keys()].find((n) => /(^|\/)level\.json$/.test(n));
  if (!levelPath) throw new Error('the folder has no level.json');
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
        const to = kind === 'items' || kind === 'characters' ? `${kind}/${x.id}` : kind === 'overlayItems' ? `overlays/${x.id}` : 'images';
        if (bytes && !moved.has(path)) moved.set(path, await uploadPng(new File([bytes], path.split('/').pop(), { type: 'image/png' }), to));
      }
      library[kind].push(JSON.parse(JSON.stringify(x).replace(PICTURE_PATH, (path) => moved.get(path) || path)));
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
  flash(`Opened: "${level.name}"` + (added ? ` (${added} new in the library)` : ''));
}
function pickLevel() {
  const input = h('input', { type: 'file', accept: '.zip,application/zip', hidden: true });
  input.addEventListener('change', () => { const f = input.files?.[0]; input.remove(); if (f) importLevel(f).catch((e) => flash('Did not open: ' + e.message, true)); });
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

// ---------------------------------------------------------------- the HUD: how the player's stars, buttons and windows look
// library.hud holds gallery pictures (and a few texts and colours); what is not set looks as before
const HUD_SLOTS = [
  ['Stars and bonus', [['starOn', 'Star, won'], ['starOff', 'Star, not yet'], ['bonus', 'Bonus']]],
  ['Paw (the angle control)', [['paw', 'Paw button']]],
  ['Buttons while playing', [['btnRestart', 'Restart'], ['btnSoundOn', 'Sound on'], ['btnSoundOff', 'Sound off'], ['btnStop', 'Stop']]],
  ['Stars bar', [['barImg', 'Background']]],
  ['Success window', [['winPic', 'Picture'], ['winImg', 'Background']]],
  ['Fail window', [['failPic', 'Picture'], ['failImg', 'Background']]],
  ['Window buttons', [['btnAgain', 'Again'], ['btnKeep', 'Keep playing'], ['btnNext', 'Next level'], ['btnStopDone', 'Stop']]],
];
const hud = () => (library.hud ||= {});
/** A HUD picture as an <img>, or null when it is not set. */
const hudImg = (key, cls = '') => (hud()[key] ? h('img', { src: dataUrl(hud()[key]), alt: '', class: cls }) : null);
/** Puts the HUD's pictures, texts and colours on the page; called after a change and when the library loads. */
function applyHud() {
  const u = hud();
  const app = $('[data-app]');
  const url = (key) => (u[key] ? `url("${dataUrl(u[key])}")` : '');
  for (const [v, key] of [['--hud-bar-img', 'barImg'], ['--hud-win-img', 'winImg'], ['--hud-fail-img', 'failImg']]) app.style.setProperty(v, url(key) || 'none');
  for (const [v, key] of [['--hud-bar', 'bar'], ['--hud-win', 'win'], ['--hud-fail', 'fail'], ['--hud-text', 'text']]) {
    if (u[key]) app.style.setProperty(v, u[key]); else app.style.removeProperty(v);
  }
  // a button with a picture is only its picture; without, it is what the page had. The whole game has its own round buttons.
  for (const el of $$('[data-hud-btn]')) {
    const b = /** @type {HTMLElement & { _orig?: string }} */ (el);
    b._orig ??= b.innerHTML;
    const pic = asGame ? null : u[/** @type {string} */ (b.dataset.hudBtn)];
    b.classList.toggle('hud-pic', !!pic);
    b.innerHTML = pic ? `<img src="${dataUrl(pic)}" alt="">` : b._orig;
  }
  for (const el of $$('[data-hud-pic]')) {
    const im = /** @type {HTMLImageElement} */ (el);
    const pic = u[/** @type {string} */ (im.dataset.hudPic)];
    im.hidden = !pic;
    if (pic) im.src = dataUrl(pic);
  }
  for (const el of $$('[data-hud-text]')) {
    const t = /** @type {HTMLElement & { _orig?: string }} */ (el);
    t._orig ??= t.textContent || '';
    t.textContent = u[/** @type {string} */ (t.dataset.hudText)] || t._orig;
  }
  const gem = $('[data-hud-gem]');
  gem.innerHTML = '';
  gem.append(hudImg('bonus') || '◆');
  setPlayButton(mode === 'play');
  renderSoundButton();
}
/** The HUD tab: a picture from the gallery for each part, the windows' texts and colours, and a preview. */
let hudPreview = 'win';
function hudTab(box) {
  const u = hud();
  const set = (key, v) => { if (v == null || v === '') delete u[key]; else u[key] = v; saveLibrary(); applyHud(); renderHudPreview(); };
  const slot = ([key, label]) => h('div', { class: 'hud-slot' },
    h('span', {}, label),
    h('span', { class: 'hud-thumb' }, hudImg(key)),
    h('button', { type: 'button', title: 'Pick a picture from the gallery', onclick: async () => {
      const path = await openGallery(`HUD: ${label}`);
      if (path) { set(key, path); renderRight(); }
    } }, icon('image')),
    u[key] ? h('button', { type: 'button', class: 'clear', title: 'Back to the default look', onclick: () => { set(key, null); renderRight(); } }, icon('x')) : h('span'));
  const text = (key, label, def) => field(label, u[key] || def, (v) => set(key, v === def ? null : v), { kind: 'text' });
  const colour = (key, label, def) => field(label, u[key] || def, (v) => set(key, v), { kind: 'color' });
  box.append(
    h('div', { class: 'hud-preview' },
      ...[['win', 'Preview success'], ['fail', 'Preview fail'], ['', 'No preview']].map(([k, label]) =>
        h('button', { type: 'button', class: hudPreview === k ? 'on' : '', onclick: () => { hudPreview = k; renderHudPreview(); renderRight(); } }, label))),
    ...HUD_SLOTS.flatMap(([title, slots]) => [h('h4', {}, title), ...slots.map(slot)]),
    h('h4', {}, 'Texts and colours'),
    text('winTitle', 'Success title', 'Браво! Нивото е готово.'),
    text('failTitle', 'Fail title', 'Опитай пак!'),
    h('div', { class: 'pair' },
      colour('bar', 'Stars bar', '#ffffff'),
      colour('text', 'Text', '#1d1d29')),
    h('div', { class: 'pair' },
      colour('win', 'Success window', '#ffffff'),
      colour('fail', 'Fail window', '#ffffff')),
    h('button', { type: 'button', class: 'wide', onclick: () => {
      if (!confirm('Put the whole HUD back to its usual look?')) return;
      library.hud = {};
      saveLibrary(); applyHud(); renderHudPreview(); renderRight();
    } }, icon('rotate-ccw'), 'Usual look'));
}
/** While the HUD tab is open (not playing), the stars bar and a window show with made-up numbers. */
function renderHudPreview() {
  if (mode === 'play') return;
  const on = rightTab === 'hud' && space === 'scene';
  $('[data-stats]').hidden = !on;
  $('[data-done]').hidden = !on || hudPreview !== 'win';
  $('[data-fail]').hidden = !on || hudPreview !== 'fail';
  if (!on) return;
  const stars = $('[data-stats-stars]');
  stars.innerHTML = '';
  [' on', ' on', ''].forEach((st) => stars.append(starEl(st)));
  $('[data-stars]').textContent = '2 / 3';
  $('[data-stats-main]').hidden = false;
  $('[data-stats-bonus]').hidden = false;
  $('[data-stats-bonus-text]').textContent = '1 / 2';
  fillDone(2, 3, 1, 2);
  $('[data-act=next]').hidden = false;
}
/** One star of the bar: the HUD's picture (won or not yet) or the drawn ★. */
function starEl(st) {
  const pic = hudImg(st.includes('on') ? 'starOn' : 'starOff');
  return h('span', { class: 'st' + st }, pic || '★');
}
/** The success window's stars come one after another (ms): the first after STAR_FIRST, then one every STAR_EACH. */
const STAR_FIRST = 250;
const STAR_EACH = 380;
let starTimers = [];
/** The success window's stars and bonuses: each star pops in, a won one with its chime. */
function fillDone(won, total, bonus, bonuses) {
  const stars = $('[data-done-stars]');
  stars.innerHTML = '';
  for (const t of starTimers) clearTimeout(t);
  starTimers = [];
  const pics = !!(hud().starOn || hud().starOff);
  for (let i = 0; i < total; i++) {
    const on = i < won;
    stars.append(h('span', { class: 'ds' + (on ? ' on' : ''), style: `--i:${i}` }, (pics && hudImg(on ? 'starOn' : 'starOff')) || '★'));
    if (on && mode === 'play') starTimers.push(setTimeout(() => sfx('star'), STAR_FIRST + i * STAR_EACH));
  }
  const b = $('[data-done-bonus]');
  b.innerHTML = '';
  if (bonuses) b.append(hudImg('bonus') || '◆', ` ${bonus} от ${bonuses} бонуса`);
}

// ---------------------------------------------------------------- Build: the whole game as one HTML file
// The player (this editor's code, opened only to play), every level in its order, what they use from the library, the HUD
// and every picture, all inside one file: it opens with a double click and plays offline. The levels as saved, except the
// open one, which goes as it is now.
const BUILD_MODULES = ['vendor/planck.mjs', 'shapes.js', 'play.js', 'vendor/icons.js', 'flow.js', 'help.js', 'tasks.js', 'audio.js', 'campaign.js', 'map.js', 'start.js', 'living.js', 'editor.js'];   // each after what it imports
const asDataUrl = (blob) => new Promise((done, fail) => { const fr = new FileReader(); fr.onload = () => done(/** @type {string} */ (fr.result)); fr.onerror = fail; fr.readAsDataURL(blob); });
async function fetchOk(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res;
}
async function buildGame() {
  const ids = levels();
  if (!ids.length) throw new Error('there are no levels in the order yet: save a scene first');
  flash('Building the game…');
  const scenes = [];
  for (const id of ids) scenes.push(id === scene.id ? scene : await api('GET', 'scenes/' + id));
  // the room and the lessons are scenes too, not levels: they are in the game but not in the order
  for (const id of [ROOM_SCENE, ...LESSONS.map((l) => l.id)]) {
    if (!ids.includes(id) && sceneList.some((s) => s.id === id)) scenes.push(id === scene.id ? scene : await api('GET', 'scenes/' + id));
  }
  // what the levels use from the library, and the HUD
  const lib = { ...Object.fromEntries(LIBRARY_KINDS.map((kind) => [kind, []])), hud: library.hud || {} };
  for (const sc of scenes) {
    const used = usedLibrary(sc);
    for (const kind of LIBRARY_KINDS) for (const x of used[kind]) if (!lib[kind].includes(x)) lib[kind].push(x);
  }
  for (const ch of library.characters) {
    if (choosable(ch) && !lib.characters.includes(ch)) lib.characters.push(ch);
  }
  const referenced = stringValues(scenes);
  for (const state of ['idle', 'run', 'walk-cycle', 'jump', 'tumble', 'crash', 'dizzy', 'sad', 'happy', ...Object.values(SPRITE_STATE)]) {
    referenced.add(state);
  }
  // The player keeps every animation it can draw and every state named by a scene.
  lib.characters = lib.characters.map((ch) => ({
    ...ch,
    states: ch.states.filter((state, index) => index === 0 || state.id === ch.defaultState || state.id === ch.talkState || referenced.has(state.id)),
  }));
  for (const item of [...ROOM_ITEMS.map((entry) => entry.item), ROOM_CHEST_ITEM]) {
    const asset = library.items.find((entry) => entry.id === item);
    if (asset && !lib.items.includes(asset)) lib.items.push(asset);
  }
  const json = (data) => asDataUrl(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  /** @type {Record<string, string>} */
  const files = {
    'library.json': await json(lib),
    'levels.json': await json({ order: ids, places: levelPlaces }),
    'scenes.json': await json(scenes.map((sc) => ({ id: sc.id, name: sc.name }))),
  };
  for (const sc of scenes) files[sc.id + '.json'] = await json(sc);
  const pictures = new Set([
    ...picturesIn({ lib, scenes }),
    ...lib.backgrounds.map((background) => background.image).filter(Boolean),
    ...levelPlaces.map((place) => place.image).filter(Boolean),
    FISH_ART,
    LASER_ART,
    ...INTRO_ART,
    WORLD_ART,
    ...VALLEY_ART,
    ...DEFAULT_PLACES.map((place) => place.image),
  ]);
  for (const path of pictures) files[path] = await asDataUrl(await (await fetchOk(dataUrl(path))).blob());
  /** @type {Record<string, string>} */
  const src = {};
  for (const m of BUILD_MODULES) src[m] = await (await fetchOk(m)).text();
  const css = await (await fetchOk('editor.css')).text();
  const page = await (await fetchOk('index.html')).text();
  // the modules become blob URLs when the file opens, each with its imports pointing at the ones made before it
  const loader = `(() => {
  const SRC = ${JSON.stringify(src)};
  const ORDER = ${JSON.stringify(BUILD_MODULES)};
  const make = (asUrl) => {
    const urls = {};
    for (const name of ORDER) {
      const dir = name.slice(0, name.lastIndexOf('/') + 1);
      const code = SRC[name].replace(/(\\bfrom\\s*)(['"])\\.\\/([^'"]+)\\2/g, (m, a, q, p) => a + q + urls[dir + p] + q);
      urls[name] = asUrl(code);
    }
    return import(urls['editor.js']);
  };
  make((code) => URL.createObjectURL(new Blob([code], { type: 'text/javascript' })))
    .catch(() => make((code) => 'data:text/javascript;charset=utf-8,' + encodeURIComponent(code).replace(/'/g, '%27')));
})();`;
  // nothing inside may close the <script> it sits in
  const inScript = (text) => text.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
  const title = scenes[0]?.name ? `${scenes[0].name} · Angle Kittens` : 'Angle Kittens';
  const html = page
    .replace(/<title>[^<]*<\/title>/, () => `<title>${title.replace(/</g, '&lt;')}</title>`)
    .replace('<link rel="stylesheet" href="editor.css">', () => `<style>\n${css}\n</style>`)
    .replace('<script type="module" src="editor.js"></script>', () => `<script>window.AK_BUILD = ${inScript(JSON.stringify({ files }))};</script>\n<script>\n${inScript(loader)}\n</script>`);
  const name = slug(scenes[0]?.name || 'angle-kittens') || 'angle-kittens';
  const a = h('a', { href: URL.createObjectURL(new Blob([html], { type: 'text/html' })), download: `angle-kittens-${name}.html` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  flash(`Built: ${ids.length} ${ids.length === 1 ? 'level' : 'levels'}, ${Object.keys(files).length - 3 - scenes.length} pictures, ${Math.round(html.length / 1024)} KB`);
}

// ---------------------------------------------------------------- pictures
const images = new Map();
function img(path) {
  if (!path) return null;
  if (!images.has(path)) {
    const im = new Image();
    im.src = dataUrl(path);
    im.onload = () => { renderLibrary(); };
    let left = 4;                                      // a picture that did not come is asked for again
    im.onerror = () => { if (left-- > 0) setTimeout(() => { im.src = dataUrl(path); }, 600); };
    images.set(path, im);
  }
  const im = images.get(path);
  return im.complete && im.naturalWidth ? im : null;
}
async function loadImage(path) {
  img(path);
  const im = images.get(path);
  for (let i = 0; !im.complete || !im.naturalWidth; i++) {
    try { await im.decode(); } catch (e) { if (i === 4) throw e; await new Promise((done) => { setTimeout(done, 700); }); }
  }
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
  if (sel.kind === 'overlayItem') return library.overlayItems.find((i) => i.id === sel.id) || null;
  if (sel.kind === 'control') return controlsOf().find((c) => c.id === sel.id) || null;
  if (sel.kind === 'place') return placeOf(sel.id);
  if (sel.kind === 'zone') return (scene.zones || []).find((z) => z.id === sel.id) || null;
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
  renderSaveButton();
  clearTimeout(statusTimer);
  statusTimer = setTimeout(renderStatus, bad ? 6000 : 1800);
}
function renderStatus() {
  const el = $('[data-status]');
  el.style.color = '';
  el.textContent = readOnly ? 'view and play only' : '';   // unsaved changes: Save is active
  renderSaveButton();
}
/** Save is active only when there is something to save: a change, or a scene not saved yet. */
function renderSaveButton() {
  $('[data-act=save]').disabled = readOnly || savingScene || !(dirty || !sceneList.some((s) => s.id === scene.id));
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


/** The editor's version, major.minor.fix: a fix is the next fix (2.1.1), a new feature the next minor (2.2.0), a big change
 * the next major (3.0.0); each one kept is in the README ("Версии") and is the git tag angle-kittens-editor-v<version>. */
const EDITOR_VERSION = '2.4.0';
function renderMenu() {
  const entry = (iconName, text, fn, { key = '', cls = '' } = {}) => h('button', { type: 'button', class: cls, role: 'menuitem', onclick: () => { openMenu(false); fn(); } }, icon(iconName), text, key ? h('span', { class: 'key' }, key) : null);
  menu.innerHTML = '';
  menu.append(
    entry('plus', 'New scene', () => newScene(false)),
    entry('copy', 'Duplicate scene', () => newScene(true)),
    entry('save', 'Save', saveScene, { key: '⌘S' }),
    entry('arrow-down-to-line', 'Download as folder (.zip)', () => exportLevel().catch((e) => flash('Not downloaded: ' + e.message, true))),
    entry('upload', 'Open from folder (.zip)…', pickLevel),
    entry('scan', 'Check picture resolution', () => openResCheck().catch((e) => flash(e.message, true))),
    h('div', { class: 'menu-sep' }),
    h('div', { class: 'menu-title' }, 'Open'),
    // the levels in their order, numbered, then the scenes that are not in it
    ...(sceneList.length
      ? [...levels(), ...sceneList.map((s) => s.id).filter((id) => !levels().includes(id))].map((id) => {
        const n = levels().indexOf(id);
        return entry('chevron-right', (n < 0 ? '' : `${n + 1}. `) + sceneList.find((s) => s.id === id)?.name, () => openScene(id), { cls: id === scene.id ? 'on' : '' });
      })
      : [h('div', { class: 'menu-title' }, '(no saved scenes)')]),
    h('div', { class: 'menu-sep' }),
    entry('trash-2', 'Delete scene…', deleteScene, { cls: 'danger' }),
    h('div', { class: 'menu-sep' }),
    h('div', { class: 'menu-title' }, `Editor v${EDITOR_VERSION}`),
  );
}
/** Kept for the places that used to refresh the list of scenes: the menu and the label show the scene's name. */
function renderSceneList() {
  if (!menu.hidden) renderMenu();
  $('[data-scene-name]').textContent = scene.name + (sceneList.some((x) => x.id === scene.id) ? '' : ' (unsaved)');
}
const sceneLabel = $('[data-scene-label]');
sceneLabel.addEventListener('click', () => showTab('scene'));

// ---------------------------------------------------------------- how sharp the pictures are
// The camera is 540 high and a tablet's screen about 1620 of its own pixels: a picture needs 3 of its pixels for every
// pixel it takes in the scene (x3) to be sharp on a tablet; 2 (x2) is enough for a phone.
/** The grade of a picture picPx wide drawn over scenePx of the scene: 3, 2, 1, or 0 for less than x1. */
function resGrade(picPx, scenePx) {
  const r = picPx / Math.max(1e-6, scenePx);
  return r >= 2.95 ? 3 : r >= 1.95 ? 2 : r >= 0.95 ? 1 : 0;
}
const resLabel = (g) => (g ? 'x' + g : 'under x1');
/** "x2 · 300 px for 150 in the scene; x3 needs 450 px" */
function resText(picPx, scenePx) {
  const g = resGrade(picPx, scenePx);
  return `${resLabel(g)} · ${Math.round(picPx)} px for ${Math.round(scenePx)} in the scene${g < 3 ? `; x3 needs ${Math.ceil(scenePx * 3)} px` : ''}`;
}
/** The grade as a small coloured tag, in text: x3, x2, x1, <x1. */
function resTag(picPx, scenePx) {
  if (!picPx) return null;
  const g = resGrade(picPx, scenePx);
  return h('span', { class: 'res-tag res-' + g, title: resText(picPx, scenePx) }, g ? 'x' + g : '<x1');
}
// Every hover tip in the editor: an element's title (made its data-tip, so the browser's own tip never shows) or
// data-tip, shown under it (above it at the window's bottom) after the pointer rests on it 750 ms. A tip of two or more
// lines has its first line as a heading, like the tabs'.
const floatTip = h('div', { class: 'tab-tip float-tip', hidden: true });
let floatTimer = 0;
/** @type {Element | null} */
let tipFor = null;
function hideTip() {
  clearTimeout(floatTimer);
  tipFor = null;
  floatTip.hidden = true;
}
function showTip(el, text) {
  if (!el.isConnected) return;
  const [first, ...rest] = text.split('\n');
  floatTip.replaceChildren(...(rest.length ? [h('b', {}, first), rest.join(' ')] : [first]));
  if (!floatTip.isConnected) document.body.append(floatTip);
  floatTip.hidden = false;
  const r = el.getBoundingClientRect();
  const tw = floatTip.offsetWidth;
  const th = floatTip.offsetHeight;
  floatTip.style.left = clamp(r.left + r.width / 2 - tw / 2, 8, window.innerWidth - tw - 8) + 'px';
  floatTip.style.top = (r.bottom + 8 + th > window.innerHeight ? r.top - 8 - th : r.bottom + 8) + 'px';
}
document.addEventListener('mouseover', (e) => {
  const el = /** @type {Element} */ (e.target).closest?.('[title], [data-tip]') || null;
  if (el === tipFor) return;
  hideTip();
  if (!el) return;
  if (el.hasAttribute('title')) { el.setAttribute('data-tip', el.getAttribute('title') || ''); el.removeAttribute('title'); }
  const text = el.getAttribute('data-tip');
  if (!text) return;
  tipFor = el;
  floatTimer = setTimeout(() => showTip(el, text), 750);
});
document.addEventListener('mouseout', (e) => { if (!e.relatedTarget) hideTip(); });   // out of the window
for (const type of ['pointerdown', 'keydown', 'wheel']) document.addEventListener(type, hideTip, true);
/** On a picture that is not x3: a red circle with a ✕, and resting on it says what is wrong. Nothing for x3. */
function resBadge(picPx, scenePx) {
  if (!picPx) return null;
  const g = resGrade(picPx, scenePx);
  if (g >= 3) return null;
  const what = g === 2 ? 'Sharp on phones, blurry on tablets.' : g === 1 ? 'Blurry on phones and on tablets.' : 'Blurry everywhere: the picture is smaller than it is in the scene.';
  return h('span', { class: 'res-bad', 'aria-label': 'Resolution too low',
    'data-tip': `${g ? `Resolution only x${g}` : 'Resolution under x1'}\n${what} The picture is ${Math.round(picPx)} px wide for ${Math.round(scenePx)} in the scene; x3 needs ${Math.ceil(scenePx * 3)} px.` }, icon('x'));
}
/** How wide an item is in the scene at most: its size, bigger where this scene scales a copy of it up. */
const itemScenePx = (it) => it.size * Math.max(1, ...scene.placed.filter((p) => p.item === it.id).map((p) => Math.abs(p.scale || 1)));
/** The same for an overlay picture, on this scene's camera. */
const overlayScenePx = (it) => it.size * Math.max(1, ...(scene.overlays || []).filter((e) => e.item === it.id).map((e) => Math.abs(e.scale || 1) * Math.max(Math.abs(e.sx || 1), 1)));
/** How wide a background is drawn on this scene, as its fit says (drawBackdrop). */
function backdropScenePx(b) {
  const s = b.fit === 'natural' ? 1 : b.fit === 'tile' ? scene.h / b.h : Math.max(scene.w / b.w, scene.h / b.h);
  return b.w * s;
}
/** Every picture with its grade, the worst first: items, overlays, characters, and the backgrounds of this scene. */
async function openResCheck() {
  const rows = [];
  const add = (kind, name, path, picPx, scenePx) => rows.push({ kind, name, path, picPx, scenePx, g: resGrade(picPx, scenePx) });
  for (const it of library.items) if (it.image && it.w) add('Item', it.name, it.image, it.w, itemScenePx(it));
  for (const it of library.overlayItems) if (it.w) add('Overlay', it.name, it.image, it.w, overlayScenePx(it));
  for (const id of new Set([scene.background, ...(scene.layers || []).map((l) => l.background)].filter(Boolean))) {
    const b = library.backgrounds.find((x) => x.id === id);
    if (b) add('Background (this scene)', b.name, b.image, b.w, backdropScenePx(b));
  }
  for (const ch of library.characters) {
    const first = stateOf(ch, ch.defaultState)?.frames[0];
    if (!first) continue;
    try { const im = await loadImage(first); add('Character', ch.name, first, im.naturalWidth, ch.size); } catch { /* no picture */ }
  }
  rows.sort((a, b) => a.g - b.g || a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));
  const count = (g) => rows.filter((r) => r.g === g).length;
  const close = () => { back.remove(); window.removeEventListener('keydown', onKey, true); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  const back = h('div', { class: 'gallery-back', onclick: (e) => { if (e.target === back) close(); } },
    h('div', { class: 'gallery card res-check', role: 'dialog', 'aria-label': 'Picture resolution' },
      h('div', { class: 'gallery-head' },
        h('h3', {}, 'Picture resolution'),
        h('span', { class: 'hint' }, `x3: ${count(3)} · x2: ${count(2)} · x1: ${count(1)} · under x1: ${count(0)}`),
        h('span', { style: 'flex:1' }),
        h('button', { type: 'button', class: 'ghost icon-only', title: 'Close (Esc)', onclick: close }, icon('x'))),
      h('p', { class: 'hint' }, 'x3 is sharp on tablets, x2 on phones; x1 and under blur. A picture needs 3 of its pixels for every pixel it takes in the scene. Backgrounds are checked for this scene, items and overlays at the biggest scale this scene uses them.'),
      h('div', { class: 'res-list' }, rows.map((r) => h('div', { class: 'res-row' },
        h('img', { src: dataUrl(r.path), alt: '' }),
        h('span', {}, h('b', {}, r.name), h('small', {}, r.kind)),
        resTag(r.picPx, r.scenePx),
        h('small', {}, resText(r.picPx, r.scenePx)))))));
  document.body.append(back);
  icons(back);
  window.addEventListener('keydown', onKey, true);
}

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
/** The "+ New" tile, first in a list. */
const newTile = (onclick, ...kids) => h('div', { class: 'pal new-tile', title: 'New', onclick }, icon('plus'), ...(kids.length ? kids : [h('span', {}, 'New')]));
function renderLibrary() {
  const box = $('[data-items]');
  box.innerHTML = '';
  box.append(newTile(() => openItemEditor(newItemDraft(), true)));
  // every item, the ones that do something by themselves (a tablecloth, a lift) too
  for (const it of library.items) {
    // only the picture; the name shows on hover
    const card = h('div', { class: 'pal pic' + (sel?.kind === 'item' && sel.id === it.id ? ' on' : ''), draggable: 'true', title: it.name },
      h('img', { src: dataUrl(it.image), alt: it.name, style: `--w: ${it.size}px` }));   // as big as in the scene at its zoom now (--zoom), smaller only when the panel is narrower
    const bad = resBadge(it.w, itemScenePx(it));
    if (bad) card.append(bad);
    card.addEventListener('dragstart', (e) => {
      e.dataTransfer?.setData('text/x-item', it.id);
      dragLook(e, it, /** @type {HTMLImageElement} */ (card.querySelector('img')));
    });
    card.addEventListener('click', () => select({ kind: 'item', id: it.id }));
    card.addEventListener('dblclick', () => openItemEditor(it));
    box.append(card);
  }
  const cast = $('[data-characters]');
  cast.innerHTML = '';
  cast.append(newTile(() => openCharacterEditor(null)));
  for (const ch of library.characters) {
    const first = stateOf(ch, ch.defaultState)?.frames[0];
    const card = h('div', { class: 'pal' + (sel?.kind === 'character' && sel.id === ch.id ? ' on' : ''), draggable: 'true', title: ch.description || ch.name },
      first ? h('img', { src: dataUrl(first), alt: '' }) : h('div', { class: 'pal-empty' }, icon('cat')),
      h('span', {}, ch.name));
    const im = first ? img(first) : null;
    // standard states it needs and has no frames for, else a picture too small
    const missing = missingStates(ch);
    const bad = missing.length ? h('span', { class: 'res-bad', 'data-tip': `Missing states\n${missing.map((s) => s.name).join(', ')}: ${ch.controllable ? 'a controllable character needs them to play' : 'every character needs them'}.` }, icon('x'))
      : im?.naturalWidth ? resBadge(im.naturalWidth, ch.size) : null;
    if (bad) card.append(bad);
    card.addEventListener('dragstart', (e) => { e.dataTransfer?.setData('text/x-character', ch.id); });
    card.addEventListener('click', () => select({ kind: 'character', id: ch.id }));
    card.addEventListener('dblclick', () => openCharacterEditor(ch));
    cast.append(card);
  }
}

/** The library's background for a gallery picture: the one that shows it already, or a new one. */
async function backgroundFor(path) {
  const had = library.backgrounds.find((x) => x.image === path);
  if (had) return had;
  const im = await loadImage(path);
  const name = path.split('/').pop().replace(/\.png$/, '').replace(/-/g, ' ');
  const b = { id: uniqueId(slug(name) || 'bg', library.backgrounds.map((x) => x.id)), name, image: path, w: im.naturalWidth, h: im.naturalHeight, fit: 'cover', alignX: 0.5, alignY: 0.5 };
  library.backgrounds.push(b);
  saveLibrary();
  return b;
}

/** New items from pictures on the computer (dropped, or picked). */
async function addPictures(files, dropAt = null) {
  const pngs = [...files].filter(isPicture);
  if (!pngs.length) { flash('Pictures only: PNG, JPG or WebP', true); return; }
  for (const file of pngs) {
    try {
      // each item is a folder of its own: its picture goes there
      const name = file.name.replace(/\.(png|jpe?g|webp)$/i, '').replace(/[-_]+/g, ' ');
      const id = uniqueId(slug(name) || 'item', library.items.map((x) => x.id));
      const path = await uploadPng(file, 'items/' + id);
      const im = await loadImage(path);
      const w = im.naturalWidth;
      const h = im.naturalHeight;
      const detail = round(Math.max(1.5, Math.hypot(w, h) / 90), 1);
      const { alpha } = await alphaOf(path);
      const it = {
        id,
        name, description: '', image: path, w, h,
        size: Math.round(Math.min(w, 220)),
        body: 'dynamic', friction: 0.6, bounce: 0.1, density: 1,
        detail, outline: outlineFromAlpha(alpha, w, h, detail),
      };
      library.items.push(it);
      if (dropAt) placeItem(it, dropAt.x, dropAt.y);
      else select({ kind: 'item', id: it.id });
      if (pngs.length === 1 && !dropAt) openItemEditor(it);
      saveLibrary();
    } catch (e) {
      flash(`${file.name}: ${e.message}`, true);
    }
  }
  renderLibrary();
}

{
  const box = $('[data-items-panel]');
  box.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); box.classList.add('drop'); } });
  box.addEventListener('dragleave', () => box.classList.remove('drop'));
  box.addEventListener('drop', (e) => {
    box.classList.remove('drop');
    if (!e.dataTransfer?.files.length) return;
    e.preventDefault();
    addPictures(e.dataTransfer.files);
  });
}

// ---------------------------------------------------------------- the right panel's tabs: the scene, the items, the goals
let rightTab = 'items';
try { rightTab = localStorage.getItem('ak-editor-tab') || 'items'; } catch { /* default */ }
// under the scene: the events, the goals and the tasks, each a button that opens a panel; which are open is remembered
let docksOpen = new Set();
try { docksOpen = new Set(JSON.parse(localStorage.getItem('ak-editor-docks') || '[]')); } catch { /* none */ }
const dockOpen = (name) => docksOpen.has(name);
/** Closes the right panel to its tabs (no tab lit), or opens it again on its tab. */
function closeRight(on) {
  rightClosed = on;
  $('[data-items-panel]').classList.toggle('closed', on);
  for (const b of $$('[data-tab]')) b.classList.toggle('on', !on && b.dataset.tab === rightTab);
}
function showTab(name) {
  if (rightClosed) closeRight(false);
  rightTab = name;
  try { localStorage.setItem('ak-editor-tab', name); } catch { /* fine */ }
  for (const b of $$('[data-tab]')) b.classList.toggle('on', b.dataset.tab === name);
  for (const el of $$('[data-tab-body]')) el.hidden = el.dataset.tabBody !== name;
  sceneLabel.classList.toggle('on', name === 'scene');
  renderRight();
}
// a tab clicked while something's settings are open: back to that tab; the open tab clicked again (its list showing):
// the panel closes to its tabs, until a tab or something in the scene is picked
for (const b of $$('[data-tab]')) b.addEventListener('click', () => {
  const name = /** @type {string} */ (b.dataset.tab);
  const showing = name === rightTab && !rightClosed && !$('[data-items-panel]').classList.contains('inspecting');
  if (sel && sel.kind !== 'scene') select(null);
  if (showing) closeRight(true);
  else showTab(name);
});
/** The scene and overlays tabs, and the goals or tasks under the scene, are drawn again after every change; the items tab by renderLibrary. */
function renderRight() {
  renderDock();
  const box = $(`[data-tab-body=${rightTab}]`);
  renderHudPreview();
  if (!box || !['scene', 'overlays', 'hud', 'order', 'controls'].includes(rightTab)) return;
  box.innerHTML = '';
  if (rightTab === 'scene') scenePanel(box);
  else if (rightTab === 'hud') hudTab(box);
  else if (rightTab === 'order') box.append(levelSection());
  else if (rightTab === 'controls') controlsTab(box);
  else overlaysTab(box);
  icons(box);
}
/** The panels under the scene: the open ones shown, the goals and the tasks drawn (the events by the events code). */
function renderDock() {
  for (const el of $$('[data-dock-box]')) el.classList.toggle('open', dockOpen(/** @type {string} */ (el.dataset.dockBox)));
  for (const name of ['goals', 'tasks']) {
    const box = $(`[data-dock-body=${name}]`);
    if (!box || !dockOpen(name)) continue;
    box.innerHTML = '';
    if (name === 'goals') goalsPanel(box);
    else tasksPanel(box);
    icons(box);
  }
}
/** Opens (or closes) a panel under the scene: 'events', 'goals' or 'tasks'. */
function openDock(name, open = true) {
  if (open) docksOpen.add(name);
  else docksOpen.delete(name);
  try { localStorage.setItem('ak-editor-docks', JSON.stringify([...docksOpen])); } catch { /* fine */ }
  renderFlowView?.();
  renderRight();
}
for (const b of $$('[data-dock]')) b.addEventListener('click', () => openDock(/** @type {string} */ (b.dataset.dock), !dockOpen(/** @type {string} */ (b.dataset.dock))));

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
/** The field with its label and its box on one line. */
const inline = (f) => { f.classList.add('inline'); return f; };
/** A field that shows a value and cannot be changed; tip says why. */
function lockedField(label, value, tip) {
  const f = field(label, value, () => {}, { tip });
  const input = f.querySelector('input');
  if (input) input.disabled = true;
  return f;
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
  if (!inspector.hidden && rightClosed) closeRight(false);   // something picked in the scene opens the panel again
  // it takes the open tab's place; a library item is only a preview between the tabs and the list, which stays
  // (and the preview does not scroll away with the list)
  const preview = !inspector.hidden && (sel?.kind === 'item' || sel?.kind === 'overlayItem');
  $('[data-items-panel]').classList.toggle('inspecting', !inspector.hidden && !preview);
  if (preview) $('[data-right-body]').before(inspector);
  else $('[data-right-body]').prepend(inspector);
  if (!sel || !thing) return;
  if (sel.kind === 'placed') placedPanel(thing);
  else if (sel.kind === 'solid') solidPanel(thing);
  else if (sel.kind === 'kitten') kittenPanel();
  else if (sel.kind === 'camera') cameraPanel();
  else if (sel.kind === 'item') itemPanel(thing);
  else if (sel.kind === 'actor') actorPanel(thing);
  else if (sel.kind === 'character') characterPanel(thing);
  else if (sel.kind === 'overlay') overlayPanel(thing);
  else if (sel.kind === 'overlayItem') overlayItemPanel(thing);
  else if (sel.kind === 'control') controlPanel(thing);
  else if (sel.kind === 'place') placePanel(thing);
  else if (sel.kind === 'zone') zonePanel(thing);
  icons(panel);
}

function scenePanel(box) {
  const s = scene;
  box.append(
    h('h3', {}, 'Scene'),
    // label and box on one line, to save room
    inline(field('Name', s.name, (v) => change('name', () => { s.name = v; renderSceneList(); }), { kind: 'text' })),
    h('div', { class: 'pair' },
      inline(field('Width', s.w, (v) => change('w', () => { s.w = clamp(Math.round(v), 200, 20000); }), { min: 200, max: 20000, step: 10 })),
      inline(field('Height', s.h, (v) => change('h', () => setSceneHeight(v)), { min: CAMERA.h, max: 20000, step: 10, tip: `At least ${CAMERA.h}, the camera's height. Taller: the room grows upwards (everything stays on the floor) and the camera follows the kitten up and down.` }))),
    h('p', { class: 'hint' }, `The scene is the canvas: drag its edges to make it wider or taller (at least ${CAMERA.h} high). The camera is always the game screen, ${CAMERA.w}×${CAMERA.h}, one to one: the "Camera" frame says where the level starts, then it follows the kitten, sideways and, in a taller scene, up and down.`),
    h('hr'),
    ...levelsSection(),
    ...backgroundSection(),
    field('Colour behind the background', s.color, (v) => change('color', () => { s.color = v; }), { kind: 'text' }),
    h('hr'),
    h('h4', {}, 'Light'),
    field('Evening', !!s.evening, (v) => change('evening', () => { if (v) s.evening = true; else delete s.evening; }), { kind: 'check', tip: 'It is getting dark: only the lamps, the fire, the window and a little light around the kitten. By day the sun falls in through the windows.' }),
    h('hr'),
    h('h4', {}, 'Physics'),
    field('Gravity', s.gravity, (v) => change('gravity', () => { s.gravity = v; }), { tip: 'How hard everything falls in this scene. 14 is usual; less: everything falls slowly and the kitten jumps higher; more: everything falls heavy and fast.', kind: 'range', min: 2, max: 30, step: 0.5, suffix: ' m/s²' }),
    h('div', { class: 'field' }, h('span', {}, 'Solid scene edges'),
      h('div', { class: 'checks two' },
        field('left', s.edges.left, (v) => change('edges', () => { s.edges.left = v; }), { kind: 'check' }),
        field('right', s.edges.right, (v) => change('edges', () => { s.edges.right = v; }), { kind: 'check' }),
        field('bottom', s.edges.bottom, (v) => change('edges', () => { s.edges.bottom = v; }), { kind: 'check' }),
        field('top', s.edges.top, (v) => change('edges', () => { s.edges.top = v; }), { kind: 'check' }))),
    h('hr'),
    h('p', { class: 'hint' }, `${s.placed.length} items, ${s.solids.length} solid lines and shapes.`),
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
      h('span', {}, 'Level order', h('b', {}, i < 0 ? 'not in the order' : `level ${i + 1} of ${n}`)),
      !saved ? h('p', { class: 'hint' }, 'Save the scene: then it goes to the end of the order.')
        : i < 0 ? h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => moveLevel(Infinity) }, 'Add at the end'))
          : h('div', { class: 'row' },
            btn('arrow-up-to-line', 'First', -Infinity, i === 0),
            btn('arrow-up', 'Earlier', -1, i === 0),
            btn('arrow-down', 'Later', 1, i === n - 1),
            btn('arrow-down-to-line', 'Last', Infinity, i === n - 1),
            h('button', { type: 'button', title: 'Take it out of the order (the scene stays)', onclick: () => moveLevel(null) }, 'Remove'))),
    // the place it is in (the house, the yard, …): the game's map goes through the places, with their levels on the road
    i >= 0 ? field('Place', placeMap().get(scene.id) || '', (v) => setLevelPlace(scene.id, v), { kind: 'select', options: levelPlaces.map((pl) => [pl.id, pl.name]),
      tip: 'Where this level is on the game\'s map. A level not set follows the one before it.' }) : null,
    n ? h('div', { class: 'level-places' }, ...levelPlaces.map((pl) => {
      const own = list.filter((id) => placeMap().get(id) === pl.id);
      return h('div', {}, h('h4', {}, pl.name, h('small', {}, own.length ? ` · ${own.length}` : ' · no levels yet')),
        own.length ? h('ol', { class: 'level-list', start: String(list.indexOf(own[0]) + 1) }, ...own.map((id) => h('li', { class: id === scene.id ? 'on' : '' },
          h('button', { type: 'button', class: 'link', onclick: () => id !== scene.id && openScene(id) }, sceneList.find((x) => x.id === id)?.name)))) : null);
    })) : null,
    h('p', { class: 'hint' }, 'After "Браво!" the "Следващо ниво" (next level) button opens and starts the next one in this order. The places come in their order; a place opens when the levels before it are passed.'));
}

function placedPanel(p) {
  const item = itemOf(p);
  const decor = isDecor(p, item);
  panel.append(
    h('h3', {}, item ? item.name : '(missing item)'),
    h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => item && openItemEditor(item) }, 'The item…')),
    h('hr'),
    h('div', { class: 'pair' },
      field('X', round(p.x), (v) => change('x' + p.id, () => { p.x = v; })),
      field('Y', round(p.y), (v) => change('y' + p.id, () => { p.y = v; }))),
    field('Angle', round(p.angle), (v) => change('a' + p.id, () => { p.angle = v; }), { tip: 'Rotation of the item in degrees: 0 is as drawn.', kind: 'range', min: -180, max: 180, step: 1, suffix: '°' }),
    field('Size', p.scale, (v) => change('s' + p.id, () => { p.scale = v; }), { tip: 'How big this one is compared to the item\'s width ("Width in the scene"): 1 is the same.', kind: 'range', min: 0.1, max: 4, step: 0.05, suffix: '×' }),
    h('div', { class: 'checks' },
      field('interactive', !decor, (v) => {
        // off: only a decoration, so it cannot be a goal or a bonus either; the same as the item says: it follows the item again
        change('int' + p.id, () => {
          if (v === !item?.decor) delete p.interactive; else p.interactive = v;
          if (v) delete p.dist; else Object.assign(p, { target: false, bonus: false });
        });
        renderPanel();
      }, { kind: 'check', tip: item?.decor ? 'The item is "just background": its copies are decorations unless this is on.' : 'Off: only a decoration (like the item\'s "just background").' }),
      field('mirrored', p.flip, (v) => change('f' + p.id, () => { p.flip = v; }), { kind: 'check' }),
      ...(decor ? [] : [
        field('nailed here', p.pinned, (v) => change('pin' + p.id, () => { p.pinned = v; }), { kind: 'check' }),
        field('bonus', !!p.bonus, (v) => { change('bonus' + p.id, () => { p.bonus = v; if (v) { p.target = false; delete p.cloth; } }); renderPanel(); }, { kind: 'check' }),
        field('tablecloth (cloth)', !!p.cloth, (v) => {
          change('cloth' + p.id, () => { if (v) Object.assign(p, { cloth: true, target: false, bonus: false }); else { delete p.cloth; delete p.slide; } });
          renderPanel();
        }, { kind: 'check' })]),
      field('hidden at the start', !!p.hidden, (v) => change('hid' + p.id, () => { p.hidden = v; }), { kind: 'check' })),
    ...(decor ? [
      h('p', { class: 'hint' }, 'Decoration only: the kitten and other items pass through it, it does not fall and is not a goal.'),
      field('Distance (m)', p.dist ?? 0, (v) => change('dist' + p.id, () => { if (v === 0) delete p.dist; else p.dist = clamp(v, -200, NEAREST_M); }),
        { tip: `0: in the scene. Minus: that many metres behind the background (seen through the windows), moves slower in the game. Plus: in front of the kitten, moves faster (at most +${NEAREST_M}). It is in its place when the camera is right over it.`, step: 0.05 }),
      h('p', { class: 'hint' }, `In the game it moves ×${depthAt(p.dist ?? 0).toFixed(2)} relative to the scene.`),
    ] : p.bonus ? [h('p', { class: 'hint' }, 'Bonus: hangs in the air, the kitten passes through and collects it. Does not fall or push anything.')] : isClothPicture(p) ? [
      h('p', { class: 'hint' }, 'Tablecloth: in the game the picture becomes a cloth as long as it, along its top edge. Whatever sticks out past the table drapes over the edge, and the picture bends with the cloth. The kitten hooks its claws into the hanging end and pulls it, dragging whatever stands on top. The picture is an unrolled strip: the tablecloth stretched out sideways.'),
      field('Slides on the table', p.slide ?? 0.1, (v) => change('cls' + p.id, () => { p.slide = v; }), { tip: 'How easily the tablecloth slides on the table and floor: 0 like ice, 1 hardly moves.', kind: 'range', min: 0, max: 1, step: 0.05 }),
    ] : [
    field('Goal for the kitten', targetKind(p.target) || '', (v) => { change('t' + p.id, () => { p.target = v || false; }); renderPanel(); },
      { kind: 'select', options: [['', 'not a goal'], ['touch', 'touch: the kitten lands on it'], ['break', 'break: the item has to break']] }),
    ...(targetKind(p.target) === 'break' && !(item?.breakable && holdOf(p, item) !== 'static')
      ? [h('p', { class: 'hint warn' }, 'This item cannot break: turn on "Breaks" in the item, and make it not "Static" here.')]
      : [])]),
    ...(decor || isClothPicture(p) ? [] : [h('p', { class: 'hint' }, {
      static: p.pinned ? 'Nailed here: does not move in this scene.' : 'Static item.',
      dynamic: 'Falls and can be pushed; "nailed here" keeps it in place in this scene only.',
      hang: 'Hangs on its nail (the point is set in the item, double click): swings when pushed, a hard hit knocks it down. "Nailed here" keeps it still.',
    }[holdOf(p, item)])]),
    ...(p.pulley ? liftFields(p) : []),
    layerRow('placed', p),
    h('div', { class: 'row' },
      h('button', { type: 'button', onclick: duplicate }, 'Duplicate'),
      h('button', { type: 'button', class: 'danger', onclick: removeSelected }, 'Remove')),
  );
}

/** A lift basket's settings: where its wheels are (both baskets share them). */
function liftFields(p) {
  const other = scene.placed.find((q) => q.id === p.pulley.with && q.pulley?.with === p.id);
  if (!other) return [h('p', { class: 'hint warn' }, 'The other basket of this lift is missing: in the game it is a plain item.')];
  return [
    h('p', { class: 'hint' }, 'Lift: one rope over two wheels, a basket at each end. Whatever goes down on one side lifts the other: the kitten jumps into one basket and lifts whatever is in the other. The baskets only move up and down, under their wheels. Move each basket on its own; the wheels are above them.'),
    field('Wheels: height (y)', p.pulley.top, (v) => change('lift' + p.id, () => { p.pulley.top = v; other.pulley.top = v; }),
      { tip: 'How high in the scene the wheels are (y in pixels). The baskets must be below them.', step: 1 }),
  ];
}

function solidPanel(s) {
  const closed = s.kind === 'shape';
  panel.append(
    h('h3', {}, closed ? 'Solid shape' : 'Ground (line)'),
    field('Name', s.name || '', (v) => change('n' + s.id, () => { s.name = v; }), { kind: 'text' }),
    h('div', { class: 'checks' },
      field('smooth (curves)', s.smooth, (v) => change('sm' + s.id, () => { s.smooth = v; }), { kind: 'check' }),
      field('goal for the kitten', s.target, (v) => change('t' + s.id, () => { s.target = v; }), { kind: 'check' }),
      ...(closed ? [] : [field('tablecloth (cloth)', !!s.cloth, (v) => { change('cl' + s.id, () => { if (v) s.cloth = true; else delete s.cloth; }); renderPanel(); }, { kind: 'check' })]),
      ...(closed ? [] : [field('the kitten jumps through it from below', s.passBelow !== false, (v) => change('pb' + s.id, () => { if (v) delete s.passBelow; else s.passBelow = false; }), { kind: 'check' })])),
    ...(s.cloth && !closed ? [
      h('p', { class: 'hint' }, 'Tablecloth: in the game it is a cloth of short pieces laid along the line. The kitten hooks its claws into the hanging end and pulls it; whatever stands on it is dragged along and falls off the table. Draw it on the table, with ends that hang down.'),
      field('Colour', s.color || '#e2574c', (v) => change('clc' + s.id, () => { s.color = v; }), { kind: 'text' }),
      field('Slides on the table', s.slide ?? 0.1, (v) => change('cls' + s.id, () => { s.slide = v; }), { tip: 'How easily the tablecloth slides on the table and floor: 0 like ice, 1 hardly moves.', kind: 'range', min: 0, max: 1, step: 0.05 }),
    ] : []),
    ...(closed ? [] : [h('p', { class: 'hint' }, 'On: the kitten passes through the line when jumping from below and lands on top. From above it is solid ground. Items do not pass through it.')]),
    field('Friction', s.friction, (v) => change('fr' + s.id, () => { s.friction = v; }), { tip: 'How slippery this ground is: 0 is like ice and everything slides, 1 is rough and everything stops.', kind: 'range', min: 0, max: 1, step: 0.05 }),
    field('Bounce', s.bounce, (v) => change('b' + s.id, () => { s.bounce = v; }), { tip: 'How much things bounce when they land on this ground: 0 not at all, 1 almost back to the same height.', kind: 'range', min: 0, max: 1, step: 0.05 }),
    h('p', { class: 'hint' }, `${s.points.length} points. Drag a point to move it; double click on the line adds a point; right click (or Alt + click) on a point removes it. Drag the line to move all of it.`),
    h('div', { class: 'row' },
      h('button', { type: 'button', onclick: duplicate }, 'Duplicate'),
      h('button', { type: 'button', class: 'danger', onclick: removeSelected }, 'Remove')),
  );
}

function kittenPanel() {
  const k = scene.kitten;
  panel.append(
    h('h3', {}, 'Kitten: start'),
    h('div', { class: 'pair' },
      field('X', round(k.x), (v) => change('kx', () => { k.x = v; })),
      field('Y', round(k.y), (v) => change('ky', () => { k.y = v; }))),
    field('Size in this scene', k.size, (v) => change('kitten-size', () => { k.size = v; }), { tip: 'How big the kitten is in this scene: 1 is its character\'s size.', kind: 'range', min: 0.5, max: 2.5, step: 0.05, suffix: '×' }),
    h('p', { class: 'hint' }, 'The kitten starts here when playing. The camera starts from it. Its pictures, jump, bounce and weight are its character\'s.'),
    h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => { const ch = playerChar(); if (ch) openCharacterEditor(ch); } }, icon('pencil'), 'The character')),
  );
}

/** When the level is done: at how many of the scene's stars (one for each target). */
function goalFields(s) {
  const { total } = starsOf(s);
  if (!total) return [h('p', { class: 'hint' }, 'The level is done when the kitten collects the stars. Set "goal for the kitten" on an item, line or shape to get stars.')];
  const options = [['all', `all ${total}`], ...Array.from({ length: total - 1 }, (_, i) => [String(i + 1), `${i + 1} of ${total}`])];
  const value = s.starsToWin && s.starsToWin < total ? String(s.starsToWin) : 'all';
  return [field('Level done at stars', value, (v) => change('stars', () => { if (v === 'all') delete s.starsToWin; else s.starsToWin = Number(v); }), { kind: 'select', options })];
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
    const name = it ? it.name : g.solid.name || (g.solid.kind === 'shape' ? 'shape' : 'ground');
    const kind = g.placed
      ? field('', g.kind, (v) => { change('t' + g.id, () => { g.placed.target = v; }); renderPanel(); }, { kind: 'select', options: [['touch', 'touch'], ['break', 'break']] })
      : h('span', { class: 'goal-kind' }, 'touch');
    const row = h('div', { class: 'goal-row' + (g.kind === 'break' ? ' break' : '') },
      h('span', { class: 'goal-num' }, inOrder ? String(i + 1) : '★'),
      it ? h('img', { src: dataUrl(it.image), alt: '' }) : h('span', { class: 'goal-solid', 'data-icon': g.solid.kind === 'shape' ? 'pentagon' : 'spline' }),
      h('button', { type: 'button', class: 'goal-name', title: 'Select in the scene', onclick: () => select(g.placed ? { kind: 'placed', id: g.id } : { kind: 'solid', id: g.id }) }, name),
      kind,
      h('span', { class: 'goal-moves' },
        h('button', { type: 'button', title: 'Earlier', disabled: i === 0, onclick: () => move(i, -1) }, '↑'),
        h('button', { type: 'button', title: 'Later', disabled: i === goals.length - 1, onclick: () => move(i, 1) }, '↓'),
        h('button', { type: 'button', title: 'Not a goal', onclick: () => unset(g) }, icon('x'))));
    row.addEventListener('mouseenter', () => { hoverGoal = g.id; });
    row.addEventListener('mouseleave', () => { if (hoverGoal === g.id) hoverGoal = null; });
    return row;
  });
  const boxes = countBoxes(s.flow) - 1;
  box.append(
    h('div', { class: 'flow-card' },
      h('div', {}, h('b', {}, 'Events'), h('small', {}, boxes > 0 ? `${boxes} ${boxes === 1 ? 'box' : 'boxes'}${hasDone(s.flow) ? ' · they end the level' : ''}` : 'what the characters say and do')),
      h('button', { type: 'button', class: 'primary', onclick: () => openDock('events') }, icon('git-branch'), 'Events…')),
    h('h3', {}, 'Kitten goals'),
    field('in order', inOrder, (v) => { change('goals-order', () => { s.goalsInOrder = v; }); renderRight(); }, { kind: 'check' }),
    ...(inOrder ? [
      field('break only in order', !!s.breakInOrder, (v) => { change('break-order', () => { s.breakInOrder = v; }); renderRight(); }, { kind: 'check' }),
      field('show only the current goal', !!s.onlyCurrentGoal, (v) => { change('only-current', () => { s.onlyCurrentGoal = v; }); renderRight(); }, { kind: 'check' }),
    ] : []),
    h('p', { class: 'hint' }, !inOrder
      ? 'The kitten takes the goals in any order.'
      : 'The kitten takes the goals one after another: only the goal whose turn it is gives a star; the next ones are smaller and faded. '
        + (s.breakInOrder
          ? 'Goals to break cannot break before their turn.'
          : 'A goal to break broken before its turn loses its star.')
        + (s.onlyCurrentGoal ? ' In play only the current goal has a star.' : '')),
    ...(goals.length ? [h('div', { class: 'goal-list' }, rows), ...goalFields(s)] : []),
    h('p', { class: 'hint' }, goals.length
      ? 'New goal: select an item, line or shape in the scene and set "Goal for the kitten" in its settings.'
      : 'No goals yet. Select an item, line or shape in the scene and set "Goal for the kitten" in its settings.'),
  );
}

// ---------------------------------------------------------------- game tasks (tasks.js): a helper asks for an angle, a right one sends the kitten to a place
/** Places and jump paths are shown and edited only while the tasks tab is open. */
// ---------------------------------------------------------------- controls: how the player moves the kitten
/** The controls a scene can have, one of each kind. */
const CONTROL_KINDS = [
  { kind: 'paw', name: 'Paw', icon: 'paw-print', tip: 'Paw\nThe slider at the left of the screen: drag the paw up or down for the angle, let go to jump.' },
  { kind: 'keys', name: 'Arrow keys', icon: 'arrow-keys', tip: 'Arrow keys\nFor a keyboard: ← and → held walk the kitten that way, Space jumps the way it faces.' },
  { kind: 'laser', name: 'Laser', icon: 'crosshair', tip: 'Laser\nFor a touch screen: tap where the kitten should land and it jumps there, like to a task point.' },
];
const controlKind = (kind) => CONTROL_KINDS.find((c) => c.kind === kind);
const NEW_CONTROL = { paw: { tasks: true }, keys: { jumpKey: ' ', jumpAngle: 60 }, laser: { reach: true, showPoint: true } };
/** The scene's controls; a scene from before controls has the paw, answering the tasks. */
const controlsOf = (s = scene) => s.controls || [{ id: 'paw', kind: 'paw', tasks: true }];
/**
 * The control of this kind while playing. In the game (not the editor) the player has only the paw, and it answers the
 * tasks; the arrow keys and the laser are for trying a scene in the editor. Free play has every control.
 */
function controlOf(kind) {
  // the room: the paw, the arrow keys on a computer, and the laser once it is bought
  if (room) return kind === 'laser' && !campaignProgress.owned('laser') ? null : { kind, ...NEW_CONTROL[kind], tasks: false };
  if (freePlay) return { kind, ...NEW_CONTROL[kind] };
  const own = controlsOf().find((c) => c.kind === kind) || null;
  if (!playerOnly) return own;
  return kind === 'paw' ? { id: 'paw', ...own, kind: 'paw', tasks: true } : null;
}
/** The scene's own control by id (the scene gets its own list first, if it had the default). */
function ownControl(id) {
  scene.controls ||= controlsOf().map((c) => ({ ...c }));
  return scene.controls.find((c) => c.id === id) || null;
}
/** A control dropped on the scene: added, or the one there moved; its icon sits where it was dropped, only while editing. */
function placeControl(kind, x, y) {
  pushUndo();
  scene.controls ||= controlsOf().map((c) => ({ ...c }));
  let c = scene.controls.find((x0) => x0.kind === kind);
  if (!c) { c = { id: kind, kind, ...NEW_CONTROL[kind] }; scene.controls.push(c); }
  c.x = round(x);
  c.y = round(y);
  select({ kind: 'control', id: c.id });
}
/** Where a control's icon is in the scene: where it was dropped; the default paw at the camera's left. */
function controlSpot(c) {
  const cf = cameraOf();
  return { x: c.x ?? cf.x + 50, y: c.y ?? cf.y + cf.h / 2 };
}
const CONTROL_ICON = 40;               // its icon's size on the screen
function controlAt(pt) {
  for (const c of [...controlsOf()].reverse()) {
    const s = controlSpot(c);
    if (Math.abs(pt.x - s.x) < CONTROL_ICON / 2 / T.z && Math.abs(pt.y - s.y) < CONTROL_ICON / 2 / T.z) return c;
  }
  return null;
}
/** An icon as a picture for the canvas, in the accent colour. */
const iconImages = new Map();
function iconImage(name) {
  if (!iconImages.has(name)) {
    const im = new Image();
    im.src = 'data:image/svg+xml,' + encodeURIComponent((ICONS[name] || '').replace('stroke="currentColor"', 'stroke="#4b32ff"'));
    iconImages.set(name, im);
  }
  return iconImages.get(name);
}
/** The controls' icons in the scene (only while editing: while playing they are not seen). */
function drawControls() {
  for (const c of controlsOf()) {
    const { x, y } = controlSpot(c);
    const s = CONTROL_ICON / T.z;
    const on = sel?.kind === 'control' && sel.id === c.id;
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,.92)';
    ctx.strokeStyle = on ? '#4b32ff' : 'rgba(75,50,255,.35)';
    ctx.lineWidth = (on ? 2 : 1.2) / T.z;
    ctx.beginPath();
    ctx.roundRect(x - s / 2, y - s / 2, s, s, 10 / T.z);
    ctx.fill();
    ctx.stroke();
    const im = iconImage(controlKind(c.kind)?.icon || 'x');
    if (im.complete) ctx.drawImage(im, x - s * 0.32, y - s * 0.32, s * 0.64, s * 0.64);
    ctx.restore();
  }
}
/** The Controls tab: the kinds, dragged onto the scene; the ones in this scene are marked and a click picks them. */
function controlsTab(box) {
  const here = controlsOf();
  const answers = here.some((c) => c.tasks);
  box.append(
    h('div', { class: 'palette control-palette' }, CONTROL_KINDS.map((k) => {
      const c = here.find((x) => x.kind === k.kind);
      return h('div', { class: 'pal control-tile' + (c ? ' used' : '') + (sel?.kind === 'control' && c && sel.id === c.id ? ' on' : ''), draggable: 'true', 'data-tip': k.tip,
        ondragstart: (e) => e.dataTransfer?.setData('text/x-control', k.kind),
        onclick: () => { if (c) select({ kind: 'control', id: c.id }); } },
      icon(k.icon), h('span', {}, k.name), h('small', {}, c ? 'in this scene' + (c.tasks ? ' · tasks' : '') : 'drag onto the scene'));
    })),
    scene.tasks?.length && !answers ? h('p', { class: 'warn' }, 'This scene has tasks, but no control answers them: put the paw in it with "Used for tasks" on.') : null,
  );
}
/** A control's settings. */
function controlPanel(c) {
  const k = controlKind(c.kind);
  const set = (key, fn) => change('ctl-' + key + c.id, () => fn(/** @type {any} */ (ownControl(c.id))));
  const tasks = field('Used for tasks', !!c.tasks, (v) => set('t', (o) => { o.tasks = v; }), { kind: 'check' });
  panel.append(
    h('h3', {}, k?.name || 'Control'),
    h('p', { class: 'hint' }, (k?.tip || '').split('\n').slice(1).join(' ')),
    ...(c.kind === 'paw' ? [tasks, h('p', { class: 'hint' }, 'Used for tasks: the helper\'s questions are answered with the paw\'s angle. While the tasks run it answers them and does not jump.')] : []),
    ...(c.kind === 'keys' ? [
      field('Jump key', c.jumpKey ?? ' ', (v) => set('k', (o) => { o.jumpKey = v; }), { kind: 'select', options: [[' ', 'Space'], ['Enter', 'Enter']] }),
      field('Jump angle', c.jumpAngle ?? 60, (v) => set('a', (o) => { o.jumpAngle = v; }), { tip: 'How steep the jump is, the way the kitten faces: small is long and low, near 90° high and short.', kind: 'range', min: 15, max: 85, step: 1, suffix: '°' }),
      h('p', { class: 'hint' }, 'While walking the kitten shows its "runs" animation.'),
    ] : []),
    ...(c.kind === 'laser' ? [
      field('Only as far as its jump reaches', c.reach !== false, (v) => set('r', (o) => { o.reach = v; }), { kind: 'check' }),
      h('p', { class: 'hint' }, 'On: a tap further than the kitten\'s jump strength can reach does nothing. Off: it jumps anywhere it is tapped.'),
      field('Shows where it was tapped', c.showPoint !== false, (v) => set('p', (o) => { o.showPoint = v; }), { kind: 'check' }),
    ] : []),
    h('p', { class: 'hint' }, 'Its icon is only seen here while editing; while playing it is not there.'),
    h('div', { class: 'row' }, h('button', { type: 'button', class: 'danger', onclick: () => removeSelected() }, icon('trash-2'), 'Remove')),
  );
}

const tasksEditable = () => mode !== 'play' && dockOpen('tasks');
/** The step whose jump is drawn bold: the card last touched in the tab. */
let taskFocus = 0;
const placeOf = (id) => (scene.places || []).find((p) => p.id === id) || null;
const placeName = (spot) => `Task point ${(scene.places || []).indexOf(spot) + 1}`;
const kittenR = () => 28 * playerSize();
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
  // the last place this task's kitten was sent to, else where that kitten starts
  const who = scene.tasks?.[i]?.kitten || '@start';
  for (let j = i - 1; j >= 0; j--) {
    if ((scene.tasks?.[j]?.kitten || '@start') !== who) continue;
    const spot = placeOf(scene.tasks?.[j]?.yes?.place);
    if (spot) return { x: spot.x, y: spot.y - kittenR() };
  }
  const a = who !== '@start' ? scene.characters.find((x) => x.id === who) : null;
  if (a) { const ch = charOf(a); const r = 28 * (((ch?.size || KITTEN_W) / KITTEN_W) * (a.scale || 1)); return { x: a.x, y: a.y - r - 1 }; }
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

/** A small select for the tasks' cards. */
function sel2task(value, options, onSet) {
  const s = h('select', {}, ...options.map(([v, text]) => h('option', { value: v }, text)));
  s.value = value;
  s.addEventListener('change', () => onSet(s.value));
  return s;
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
    const states = [[SAY, 'says'], ...(ch ? ch.states.map((st) => [st.id, st.name]) : [])];
    const whoSel = field('', r.who, (v) => edit(key + 'who', () => { r.who = v; if (v === NARRATOR) r.state = SAY; }, true), { kind: 'select', options: names.who });
    const row = [whoSel];
    if (!ask) row.push(field('', r.state || SAY, (v) => edit(key + 'st', () => { r.state = v; }, true), { kind: 'select', options: states }));
    const out = [h('div', { class: 'pair' }, ...row)];
    if (ask || (r.state || SAY) === SAY) {
      const t = h('textarea', { rows: 2, placeholder: ask ? 'what it asks, e.g. „Направи остър ъгъл“' : 'what it says' }, r.text || '');
      t.addEventListener('input', () => edit(key + 'text', () => { r.text = t.value; }));
      out.push(t);
    } else {
      out.push(field('for seconds (0 = stays)', r.seconds || 0, (v) => edit(key + 'sec', () => { r.seconds = Math.max(0, v); }), { min: 0, step: 0.5 }));
    }
    return out;
  };
  const condFields = (t) => {
    const c = t.cond || (t.cond = { kind: 'acute' });
    const out = [field('Condition', c.kind, (v) => edit('cond', () => {
      t.cond = v === 'range' ? { kind: v, min: 30, max: 60 } : v === 'exact' ? { kind: v, value: 45, tol: 3 } : v === 'right' ? { kind: v, tol: 1 } : { kind: v };
    }, true), { kind: 'select', options: CONDS })];
    if (c.kind === 'range') out.push(h('div', { class: 'pair' },
      field('from', c.min ?? 0, (v) => edit('cmin', () => { c.min = clamp(v, 0, 180); }), { min: 0, max: 180, step: 1, suffix: '°' }),
      field('to', c.max ?? 180, (v) => edit('cmax', () => { c.max = clamp(v, 0, 180); }), { min: 0, max: 180, step: 1, suffix: '°' })));
    if (c.kind === 'exact') out.push(h('div', { class: 'pair' },
      field('angle', c.value ?? 45, (v) => edit('cval', () => { c.value = clamp(v, 0, 180); }), { min: 0, max: 180, step: 1 }),
      field('± tolerance', c.tol ?? 3, (v) => edit('ctol', () => { c.tol = clamp(v, 0, 45); }), { min: 0, max: 45, step: 1 })));
    if (c.kind === 'right') out.push(field('± tolerance', c.tol ?? 1, (v) => edit('ctol', () => { c.tol = clamp(v, 0, 20); }), { min: 0, max: 20, step: 1 }));
    return out;
  };
  const placeOptions = [['', 'stays in place'], ...places.map((spot) => [spot.id, placeName(spot)]), ['+', '+ new task point…']];
  const cards = tasks.map((t, i) => {
    const j = taskJump(i, sampleAngle(t.cond));
    const where = !t.yes?.place ? '' : !placeOf(t.yes.place) ? 'the task point is missing' : j ? `jumps at ${Math.round(j.angle)}°${j.own ? '' : ' (the nearest angle that reaches it)'}` : 'cannot reach it';
    const card = h('div', { class: 'task-card' + (i === taskFocus ? ' on' : '') },
      h('div', { class: 'task-head' },
        h('span', { class: 'goal-num' }, String(i + 1)),
        h('b', {}, 'Task'),
        h('span', { class: 'goal-moves' },
          h('button', { type: 'button', title: 'Earlier', disabled: i === 0, onclick: () => move(i, -1) }, '↑'),
          h('button', { type: 'button', title: 'Later', disabled: i === tasks.length - 1, onclick: () => move(i, 1) }, '↓'),
          h('button', { type: 'button', title: 'Remove the task', onclick: () => { edit('del', () => { tasks.splice(i, 1); }, true); taskFocus = Math.max(0, Math.min(taskFocus, tasks.length - 1)); } }, icon('x')))),
      playingActors().length || t.kitten
        ? h('div', { class: 'task-sec' }, h('small', {}, 'For'), sel2task(t.kitten || '', [['', 'the kitten being moved'], ...kittenOptions()], (v) => edit('kit', () => { if (v) t.kitten = v; else delete t.kitten; }, true)))
        : null,
      h('div', { class: 'task-sec' }, h('small', {}, 'Asks the player'), ...doer(t.ask || (t.ask = { who: defaultSpeaker(), text: '' }), 'ask', true)),
      h('div', { class: 'task-sec' },
        field('The player gives', t.input || 'angle', (v) => edit('input', () => { t.input = v; }), { kind: 'select', options: INPUTS }),
        ...condFields(t)),
      h('div', { class: 'task-sec yes' }, h('small', {}, 'If yes'), ...doer(t.yes || (t.yes = { who: defaultSpeaker(), state: SAY, text: '' }), 'yes'),
        field('The kitten jumps to', t.yes.place || '', (v) => {
          if (v === '+') { const spot = addPlace(); t.yes.place = spot.id; renderRight(); return; }
          edit('place', () => { t.yes.place = v; }, true);
        }, { kind: 'select', options: placeOptions }),
        where ? h('p', { class: 'hint' }, where) : null),
      h('div', { class: 'task-sec no' }, h('small', {}, 'If no'), ...doer(t.no || (t.no = { who: defaultSpeaker(), state: SAY, text: '' }), 'no')));
    // the card being filled in is the one whose jump is drawn bold
    card.addEventListener('pointerdown', () => { if (taskFocus !== i) { taskFocus = i; for (const el of box.querySelectorAll('.task-card')) el.classList.toggle('on', el === card); } }, true);
    card.addEventListener('focusin', () => { taskFocus = i; for (const el of box.querySelectorAll('.task-card')) el.classList.toggle('on', el === card); });
    return card;
  });
  const starts = hasTasksBox(s.flow) ? 'The tasks start when the events reach the "Tasks" box, and after the last one the events go on.' : 'The tasks start with the level (the events have no "Tasks" box).';
  box.append(
    h('h3', {}, 'Tasks'),
    (s.tasks || []).length && !controlsOf().some((c) => c.tasks) ? h('p', { class: 'warn' }, 'No control answers the tasks: put the paw in the scene (Controls tab) with "Used for tasks" on.') : null,
    h('p', { class: 'hint' }, 'The helper asks the player for something (an angle with the paw). If it is right, it says something and the kitten jumps to the chosen task point; if not, it says something else and waits for another try. After the last task the player controls the kitten alone. ' + starts),
    h('h3', {}, 'Task points'),
    places.length
      ? h('div', { class: 'place-list' }, places.map((spot) => h('div', { class: 'place-row' + (sel?.kind === 'place' && sel.id === spot.id ? ' on' : '') },
        h('button', { type: 'button', class: 'goal-name', title: 'Select in the scene', onclick: () => select({ kind: 'place', id: spot.id }) }, placeName(spot)),
        h('small', {}, `${spot.x}, ${spot.y}`),
        h('button', { type: 'button', title: 'Remove the task point', onclick: () => { removePlace(spot.id); if (sel?.kind === 'place' && sel.id === spot.id) select(null); else renderRight(); } }, icon('x')))))
      : h('p', { class: 'hint' }, 'A task point is where the kitten stands after a right answer. Drag it in the scene.'),
    h('button', { type: 'button', class: 'wide', onclick: () => { const spot = addPlace(); select({ kind: 'place', id: spot.id }); } }, icon('map'), 'Task point'),
    h('h3', {}, 'Steps'),
    ...cards,
    h('button', { type: 'button', class: 'wide primary', onclick: () => { edit('add', () => { (s.tasks ||= []).push(newTask()); }); taskFocus = (s.tasks || []).length - 1; renderRight(); } }, icon('plus'), 'Task'),
  );
}
/** A place in the inspector: where it is. */
function placePanel(spot) {
  panel.append(
    h('h3', {}, placeName(spot)),
    h('div', { class: 'pair' },
      field('X', spot.x, (v) => change('plx', () => { spot.x = Math.round(v); })),
      field('Y', spot.y, (v) => change('ply', () => { spot.y = Math.round(v); }))),
    h('p', { class: 'hint' }, 'The kitten stands here (the point is under its feet) when a task sends it. Drag it in the scene.'),
  );
}

// ---------------------------------------------------------------- depth zones: the kitten smaller far away, bigger near
// A zone is a rectangle in the scene: its top edge is the farthest the kitten can go (size `far`), its bottom edge the
// nearest (size `near`), and its 1× line (`mid`, at first the ground the kitten walks on) is where it is its own size;
// between them the size changes evenly. Only the picture changes size, the kitten's body stays the same.
const ZONE_MIN = 20;
/** The y of the ground line (a ground line drawn in the scene) at x, nearest to y; null without one. */
function groundYAt(x, y) {
  let best = null;
  for (const s of scene.solids || []) {
    if (s.kind === 'shape' || s.points.length < 2) continue;
    for (let i = 0; i + 1 < s.points.length; i++) {
      const [ax, ay] = s.points[i];
      const [bx, by] = s.points[i + 1];
      if (x < Math.min(ax, bx) || x > Math.max(ax, bx) || ax === bx) continue;
      const gy = ay + ((x - ax) / (bx - ax)) * (by - ay);
      if (best === null || Math.abs(gy - y) < Math.abs(best - y)) best = gy;
    }
  }
  return best;
}
/** A zone's 1× line: its own, else the ground under its middle, else its middle; always inside it. */
function zoneMid(z) {
  const g = Number.isFinite(z.mid) ? z.mid : groundYAt(z.x + z.w / 2, z.y + z.h / 2) ?? z.y + z.h / 2;
  return clamp(g, z.y, z.y + z.h);
}
/** How big the kitten looks with its feet (or the bottom of what it stands on) at y, at x: far at the zone's top, 1 on
 * its 1× line, near at its bottom (above or below the zone: far or near); 1 outside every zone (the topmost wins). */
function zoneScale(x, y) {
  const zones = scene.zones || [];
  for (let i = zones.length - 1; i >= 0; i--) {
    const z = zones[i];
    if (x < z.x || x > z.x + z.w) continue;
    const mid = zoneMid(z);
    if (y <= mid) return mid > z.y ? z.far + (1 - z.far) * clamp((y - z.y) / (mid - z.y), 0, 1) : 1;
    const bottom = z.y + z.h;
    return bottom > mid ? 1 + (z.near - 1) * clamp((y - mid) / (bottom - mid), 0, 1) : 1;
  }
  return 1;
}
/** The lowest row of a picture that is not see-through (its pixels read once); null until they are. */
const pictureBottoms = new Map();
function pictureBottomRow(it) {
  if (pictureBottoms.has(it.image)) return pictureBottoms.get(it.image);
  const a = alphaCache.get(it.image);
  if (!a) { alphaOf(it.image).catch(() => {}); return null; }
  let row = a.h - 1;
  outer: for (; row > 0; row--) for (let x = 0; x < a.w; x++) if (a.alpha[row * a.w + x] > 20) break outer;
  const bottom = ((row + 1) / a.h) * it.h;             // in the item's own pixels
  pictureBottoms.set(it.image, bottom);
  return bottom;
}
/** The y that says how far away the kitten is: on a thing, where the thing's picture starts at the bottom (where it stands
 * in the room, as it is drawn now), else the kitten's feet. */
function depthY(on, feetY) {
  if (on?.kind !== 'thing') return feetY;
  const e = sim?.bodies.find((b) => b.placed.id === on.id);
  if (!e) return feetY;
  const { item, placed, body } = e;
  const k = itemScale(item, placed).ky;
  const p = body.getPosition();
  const a = body.getAngle();
  const rows = pictureBottomRow(item) ?? item.h;
  // the picture's corners (its bottom where it is not see-through), turned with it: the lowest one
  let low = -Infinity;
  for (const [ix, iy] of [[0, 0], [item.w, 0], [0, rows], [item.w, rows]]) {
    const dx = (ix - item.w / 2) * k;
    const dy = (iy - item.h / 2) * k;
    low = Math.max(low, dx * Math.sin(a) + dy * Math.cos(a));
  }
  return p.y * PPM + low;
}
/** Each kitten's size for the zones, every frame. In the air it never follows where it is: from the moment it leaves the
 * ground (a jump, a fall, a bump) it goes smoothly from its size then to its size where it will land, over the flight.
 * On the ground it is the size of what it stands on (a quick ease if it landed somewhere else than was foreseen). */
function stepDepth(dt) {
  for (const k of sim?.kittens || []) {
    const p = k.pos();
    if (k.ds === undefined) k.ds = zoneScale(p.x, depthY(k.support, p.y + k.R));
    // in the air without a plan (it fell or was knocked off, not jumped): plan the landing now
    if (!k.grounded && !k.dj && k.wasGrounded) startDepthJump(k);
    k.wasGrounded = k.grounded;
    const j = k.dj;
    if (j) {
      const e = (playTime - j.t0) / j.T;
      const u = clamp(e, 0, 1);
      k.ds = j.from + (j.to - j.from) * u * u * (3 - 2 * u);
      if (k.grounded && playTime - j.t0 > 0.08) k.dj = null;   // landed: the size of what it stands on from here
      else if (e > 4) k.dj = null;                             // it never lands (fell out): give up the plan
      continue;
    }
    if (!k.grounded) continue;                                 // in the air: keep the size
    const here = zoneScale(p.x, depthY(k.support, p.y + k.R));
    k.ds += (here - k.ds) * Math.min(1, dt * 10);
  }
}
/** A kitten has just jumped: where it will land, and its size there. */
function startDepthJump(k) {
  const hit = predictLanding(sim, k);
  k.dj = { from: k.ds ?? 1, to: hit ? zoneScale(hit.x, depthY(hit.on, hit.y)) : k.ds ?? 1, t0: playTime, T: Math.max(0.15, hit?.t ?? 0.8) };
}
/** The label tab of a zone (it keeps its screen size), above its top left corner. */
function zoneTab(z) {
  return { x: z.x, y: z.y - 22 / view.z, w: 150 / view.z, h: 20 / view.z };
}
/** What of a zone is under the point: its label ('move'), a corner ('tl', 'tr', 'bl', 'br') or an edge ('t', 'b', 'l', 'r'). */
function zoneHit(pt, tol) {
  const zones = scene.zones || [];
  for (let i = zones.length - 1; i >= 0; i--) {
    const z = zones[i];
    const t = zoneTab(z);
    if (pt.x >= t.x && pt.x <= t.x + t.w && pt.y >= t.y && pt.y <= t.y + t.h) return { z, part: 'move' };
    const inX = pt.x >= z.x - tol && pt.x <= z.x + z.w + tol;
    const inY = pt.y >= z.y - tol && pt.y <= z.y + z.h + tol;
    if (!inX || !inY) continue;
    if (sel?.kind === 'zone' && sel.id === z.id && Math.abs(pt.y - zoneMid(z)) < tol && pt.x > z.x + tol && pt.x < z.x + z.w - tol) return { z, part: 'm' };
    const l = Math.abs(pt.x - z.x) < tol;
    const r = Math.abs(pt.x - z.x - z.w) < tol;
    const tp = Math.abs(pt.y - z.y) < tol;
    const b = Math.abs(pt.y - z.y - z.h) < tol;
    const part = (tp ? 't' : b ? 'b' : '') + (l ? 'l' : r ? 'r' : '');
    if (part) return { z, part };
  }
  return null;
}
function dragZone(d, pt) {
  const { z, o } = d;
  const dx = Math.round(pt.x - d.px);
  const dy = Math.round(pt.y - d.py);
  const mid0 = zoneMid(o);
  if (d.part === 'm') { z.mid = clamp(Math.round(mid0 + dy), z.y, z.y + z.h); return; }
  if (d.part === 'move') { z.x = o.x + dx; z.y = o.y + dy; z.mid = mid0 + dy; return; }
  z.mid = mid0;
  if (d.part.includes('l')) { z.x = Math.min(o.x + dx, o.x + o.w - ZONE_MIN); z.w = o.x + o.w - z.x; }
  if (d.part.includes('r')) z.w = Math.max(ZONE_MIN, o.w + dx);
  if (d.part.includes('t')) { z.y = Math.min(o.y + dy, o.y + o.h - ZONE_MIN); z.h = o.y + o.h - z.y; }
  if (d.part.includes('b')) z.h = Math.max(ZONE_MIN, o.h + dy);
  z.mid = clamp(z.mid, z.y, z.y + z.h);
}
/** The rectangle dragged with the zone tool becomes a zone (a click alone makes none). */
function addZone(d) {
  const x = Math.round(Math.min(d.x0, d.x1));
  const y = Math.round(Math.min(d.y0, d.y1));
  const w = Math.round(Math.abs(d.x1 - d.x0));
  const hh = Math.round(Math.abs(d.y1 - d.y0));
  if (w < ZONE_MIN || hh < ZONE_MIN) return;
  pushUndo();
  const z = { id: uid('z'), x, y, w, h: hh, far: 0.8, near: 1.2 };
  z.mid = Math.round(zoneMid(z));                     // the ground under it, else its middle
  scene.zones.push(z);
  setTool('select');
  select({ kind: 'zone', id: z.id });
}
function drawZones() {
  const pc = playerChar();
  const one = (z, picked) => {
    ctx.save();
    const grad = ctx.createLinearGradient(0, z.y, 0, z.y + z.h);
    grad.addColorStop(0, 'rgba(75,50,255,.10)');
    grad.addColorStop(1, 'rgba(75,50,255,.02)');
    ctx.fillStyle = grad;
    ctx.fillRect(z.x, z.y, z.w, z.h);
    ctx.setLineDash(picked ? [] : [8 / T.z, 6 / T.z]);
    ctx.lineWidth = (picked ? 2 : 1.5) / T.z;
    ctx.strokeStyle = 'rgba(75,50,255,.75)';
    ctx.strokeRect(z.x, z.y, z.w, z.h);
    ctx.setLineDash([]);
    if (z.far === undefined) { ctx.restore(); return; }
    // the label tab, and the size at the far and the near edge
    const t = zoneTab(z);
    ctx.fillStyle = picked ? '#4b32ff' : 'rgba(75,50,255,.8)';
    ctx.fillRect(t.x, t.y, t.w, t.h);
    ctx.font = `600 ${11 / T.z}px system-ui, sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff';
    ctx.fillText(`Depth · far ${z.far}× → near ${z.near}×`, t.x + 6 / T.z, t.y + t.h / 2);
    ctx.fillStyle = 'rgba(75,50,255,.9)';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`far ${z.far}×`, z.x + z.w - 6 / T.z, z.y - 3 / T.z);
    ctx.textBaseline = 'top';
    ctx.fillText(`near ${z.near}×`, z.x + z.w - 6 / T.z, z.y + z.h + 3 / T.z);
    // the 1x line: the kitten's own size (at first the ground it walks on)
    const mid = zoneMid(z);
    ctx.setLineDash([4 / T.z, 4 / T.z]);
    ctx.strokeStyle = 'rgba(75,50,255,.9)';
    ctx.beginPath();
    ctx.moveTo(z.x, mid);
    ctx.lineTo(z.x + z.w, mid);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.textBaseline = 'bottom';
    ctx.fillText('1×', z.x + z.w - 6 / T.z, mid - 3 / T.z);
    if (picked) {
      // how big the kitten is at the far and the near edge, and the corners to drag
      if (pc) {
        ctx.globalAlpha = 0.55;
        drawCharacter(pc, z.x + 50, z.y, pc.defaultState, 0, { scale: playerSize() * z.far });
        drawCharacter(pc, z.x + 110, mid, pc.defaultState, 0, { scale: playerSize() });
        drawCharacter(pc, z.x + 170, z.y + z.h, pc.defaultState, 0, { scale: playerSize() * z.near });
        ctx.globalAlpha = 1;
      }
      const hs = 8 / T.z;
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = '#4b32ff';
      ctx.lineWidth = 1.5 / T.z;
      for (const [cx, cy] of [[z.x, z.y], [z.x + z.w, z.y], [z.x, z.y + z.h], [z.x + z.w, z.y + z.h]]) {
        ctx.fillRect(cx - hs / 2, cy - hs / 2, hs, hs);
        ctx.strokeRect(cx - hs / 2, cy - hs / 2, hs, hs);
      }
    }
    ctx.restore();
  };
  for (const z of scene.zones || []) one(z, sel?.kind === 'zone' && sel.id === z.id);
  if (drag?.type === 'zone-new') {
    one({ x: Math.min(drag.x0, drag.x1), y: Math.min(drag.y0, drag.y1), w: Math.abs(drag.x1 - drag.x0), h: Math.abs(drag.y1 - drag.y0) }, true);
  }
}
function zonePanel(z) {
  panel.append(
    h('h3', {}, 'Depth zone'),
    h('div', { class: 'pair' },
      field('X', z.x, (v) => change('zx', () => { z.x = Math.round(v); })),
      field('Y', z.y, (v) => change('zy', () => { z.y = Math.round(v); }))),
    h('div', { class: 'pair' },
      field('Width', z.w, (v) => change('zw', () => { z.w = Math.max(ZONE_MIN, Math.round(v)); })),
      field('Height', z.h, (v) => change('zh', () => { z.h = Math.max(ZONE_MIN, Math.round(v)); }))),
    field('Far (top edge)', z.far, (v) => change('zfar', () => { z.far = v; }), { tip: 'How big the kitten is at the top edge, the farthest it can go: 1 is its size.', kind: 'range', min: 0.3, max: 1.5, step: 0.05, suffix: '×' }),
    field('1× line (Y)', Math.round(zoneMid(z)), (v) => change('zmid', () => { z.mid = clamp(Math.round(v), z.y, z.y + z.h); }), { tip: 'Where the kitten is its own size: at first the ground it walks on. Drag the dashed line in the scene.' }),
    field('Near (bottom edge)', z.near, (v) => change('znear', () => { z.near = v; }), { tip: 'How big the kitten is at the bottom edge, the nearest: 1 is its size.', kind: 'range', min: 0.3, max: 1.5, step: 0.05, suffix: '×' }),
    h('p', { class: 'hint' }, 'In the game the kitten is its own size on the dashed 1× line (at first the ground), smaller towards the top edge and bigger towards the bottom, so things placed higher look farther away and things placed lower nearer. On a thing, where the thing\'s picture starts at the bottom says how far it is; on the ground, its feet. When it jumps, its size changes smoothly on the way to where it will land. Only the picture changes: the jumps and the bumps stay the same. Drag the label to move it, the edges and corners to resize; Delete removes it.'),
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
/**
 * The states every character has: the ones the game knows. The kitten's drawing is picked from them by what its body
 * does; the events set them by id. need: 'all' every character needs it, 'player' a controllable one does, '' optional.
 * A frame lines up the same way for everyone: on the ground its feet at the picture's bottom middle; in the air (jump 1–6,
 * tumble) the body in the picture's middle.
 */
const STANDARD_STATES = [
  { id: 'idle', name: 'stands', frames: 8, need: 'all', when: 'Stands, blinks, looks around. The default state.' },
  { id: 'run', name: 'runs', frames: 8, need: 'player', when: 'Runs to a jump.' },
  { id: 'jump', name: 'jumps', frames: 8, need: 'player', when: '0 crouches, 1–3 going up, 4 the top, 5–6 coming down, 7 lands. 1–6 are in the air: the body in the middle of the picture.' },
  { id: 'tumble', name: 'tumbles', frames: 4, need: 'player', when: 'Falls a long way, turning over. In the air: the body in the middle of the picture.' },
  { id: 'crash', name: 'crashes', frames: 4, need: 'player', when: 'Lands hard.' },
  { id: 'dizzy', name: 'dizzy', frames: 8, need: 'player', when: 'Stunned after a crash.' },
  { id: 'happy', name: 'happy', frames: 3, need: 'all', when: 'A star, a right answer.' },
  { id: 'sad', name: 'sad', frames: 1, need: 'all', when: 'A miss, a wrong answer.' },
  { id: 'proud', name: 'proud', frames: 1, need: '', when: 'The level is done.' },
  { id: 'surprised', name: 'surprised', frames: 1, need: '', when: 'Bounced off something, woken up.' },
  { id: 'sleep', name: 'sleeps', frames: 1, need: '', when: 'Nothing happened for a long time.' },
  { id: 'sit', name: 'sits', frames: 1, need: '', when: 'Sits: the helper\'s usual state.' },
  { id: 'wink', name: 'winks', frames: 1, need: '', when: 'Winks, when the events say so.' },
];
const needsState = (ch, s) => s.need === 'all' || (s.need === 'player' && !!ch.controllable);
/** The standard states a character needs and has no frames for. */
const missingStates = (ch) => STANDARD_STATES.filter((s) => needsState(ch, s) && !ch.states.find((st) => st.id === s.id)?.frames.length);
/** The kitten's width at size 1: a character's body (KITTEN_R at size 1) is in proportion to its width. */
const KITTEN_W = 80.9;
/** The character the player moves: the scene's, else "kitten", else the first controllable one. */
function playerChar() {
  return library.characters.find((c) => c.id === (scene.kitten.character || 'kitten')) || library.characters.find((c) => c.controllable) || null;
}
/** A character the child can choose as their kitten on the start screen: controllable, unless told not to offer it. */
const choosable = (ch) => !!ch.controllable && ch.choose !== false;
/** The character drawn for the player: in the game the child's own kitten, as big as the level's and with its jump and body. */
function heroChar(pc) {
  const own = gameScreens && ownKitten && pc && library.characters.find((c) => c.id === ownKitten && choosable(c));
  return own && own !== pc ? { ...own, size: pc.size, jump: pc.jump, weight: pc.weight, bounce: pc.bounce, friction: pc.friction } : pc;
}
function campaignLevels() {
  return levels().map((id, index, ids) => ({
    id,
    n: index + 1,
    name: (sceneList.find((x) => x.id === id)?.name || '').replace(/^\d+\.\s*/, ''),
    stars: campaignProgress.stars(id),
    unlocked: index === 0 || campaignProgress.stars(id) > 0 || campaignProgress.stars(ids[index - 1]) > 0,
  }));
}
/** The places for the game's map: each with its levels, its stars, and open when its first level is. */
function campaignPlaces() {
  const all = campaignLevels();
  const map = placeMap();
  return levelPlaces.map((saved) => {
    // levels.json says the name, the levels and, if it has one, a picture of its own
    const known = DEFAULT_PLACES.find((d) => d.id === saved.id);
    const own = all.filter((l) => map.get(l.id) === saved.id);
    return { id: saved.id, name: saved.name, image: dataUrl(saved.image || known?.image || DEFAULT_PLACES[1].image), levels: own,
      unlocked: !!own[0]?.unlocked, stars: own.reduce((s, l) => s + l.stars, 0), max: 3 * own.length };
  });
}
async function playCampaignLevel(id, free) {
  const level = campaignLevels().find((entry) => entry.id === id);
  if (!level?.unlocked || (free && level.stars !== 3)) return false;
  if (mode === 'play') stopPlay();
  if (scene.id !== id) await openScene(id);
  if (scene.id !== id) return false;
  await picturesReady();
  startPlay(free);
  return mode === 'play';
}
/** The open scene's pictures are loaded (or it took too long), so a level does not open half drawn. */
function picturesReady(ms = 5000) {
  // not the characters' hundreds of frames: they come as they are needed
  const { items, backgrounds } = usedLibrary(scene);
  const hero = heroChar(playerChar());
  const seen = [hero, ...scene.characters.map(charOf)].filter(Boolean).flatMap((ch) => [...(stateOf(ch, 'idle')?.frames || []), ...(ch === hero ? stateOf(ch, 'jump')?.frames || [] : [])]);
  const all = [...new Set([...picturesIn({ items, backgrounds, scene, hud: hud() }), ...seen])].map((path) => loadImage(path).catch(() => null));
  return Promise.race([Promise.all(all), new Promise((done) => { setTimeout(done, ms); })]);
}
/** A lesson from the room: like a level, without stars; when it is done, the room opens again (finishLevel). */
async function playLesson(id) {
  if (mode === 'play') stopPlay();
  if (scene.id !== id) await openScene(id);
  if (scene.id !== id) return false;
  await picturesReady();
  startPlay();
  return mode === 'play';
}
/** The player's size against the kitten's: its character's width, then this scene's size. */
const playerSize = () => ((playerChar()?.size || KITTEN_W) / KITTEN_W) * (scene.kitten.size || 1);
/** Placed characters that are controllable: they play too, as more kittens. */
const playingActors = () => scene.characters.filter((a) => charOf(a)?.controllable);
/** Placed characters the player does not control: kittens with a body all the same (they fall, get pushed), never picked. */
const npcActors = () => scene.characters.filter((a) => charOf(a) && !charOf(a)?.controllable);
/** The kitten body of a placed character while playing, if it has one. */
const kittenOfActor = (a) => (mode === 'play' && sim?.kittens?.find((k) => k.actor === a.id)) || null;
/** Where a placed character's feet are: on its body while playing, else where it was put. */
function actorPos(a) {
  const k = kittenOfActor(a);
  if (!k) return { x: a.x, y: a.y };
  const p = k.pos();
  return { x: p.x, y: p.y + k.R + 1 };
}
/** The scene's kittens for the events and the tasks: [key, name]; the start one is '@start', the others their placed id. */
function kittenOptions() {
  const pc = playerChar();
  return [['@start', `${pc?.name || 'Kitten'} (start)`], ...playingActors().map((a, i) => [a.id, `${charOf(a)?.name || 'Kitten'} ${i + 2}`])];
}
/** Moves the kitten with this key (a task for it, or an event). */
function pickKittenByKey(key) {
  const i = sim?.kittens?.findIndex((k) => k.key === key) ?? -1;
  if (i >= 0 && i !== activeKitten) pickKitten(i);
}
/** Index of the kitten being moved while playing (sim.kittens). */
let activeKitten = 0;
/** Moves another kitten: the paw jumps it and the camera follows it. */
function pickKitten(i) {
  if (!sim?.kittens?.[i] || sim.kittens[i].npc) return;
  activeKitten = i;
  sim.kitten = sim.kittens[i];
  // the others stand like things until they are picked
  sim.kittens.forEach((k, j) => k.setPassive(j !== i, k.ch?.friction ?? 0.9));
  cam.free = false;
  cam.follow = true;
  renderPlayers();
}
/** While playing with more than one kitten: a small button for each at the top right; the lit one is moved. */
function renderPlayers() {
  const box = $('[data-players]');
  const players = (sim?.kittens || []).map((k, i) => ({ k, i })).filter(({ k }) => !k.npc);
  const list = players.length > 1 ? players : [];   // shown only while playing (CSS)
  box.hidden = !list.length;
  box.replaceChildren(...list.map(({ k, i }) => {
    const first = stateOf(k.ch, 'idle')?.frames[0];
    return h('button', { type: 'button', class: i === activeKitten ? 'on' : '', title: k.ch?.name || 'Kitten', onclick: () => pickKitten(i) },
      first ? h('img', { src: dataUrl(first), alt: '' }) : icon('cat'));
  }));
}
/** The play code's drawing names ('idle3', 'big_sleep', …) as a standard state and its frame. */
const SPRITE_STATE = { big_happy: 'proud', big_surprised: 'surprised', big_sleep: 'sleep', big_sit: 'sit', big_wink: 'wink' };
function frameOfName(name) {
  if (SPRITE_STATE[name]) return [SPRITE_STATE[name], 0];
  const m = /^([a-z]+)(\d*)$/.exec(name);
  return m ? [m[1], Number(m[2] || 0)] : ['idle', 0];
}
/** Frame i of a character's state at (x, y): anchor 'feet' (the picture's bottom middle) or 'middle'. A state it does not have: its default. */
function drawCharFrame(ch, stateId, i, x, y, { scale = 1, flip = 1, rot = 0, sx = 1, sy = 1, anchor = 'feet', alpha = 1 } = {}) {
  if (!ch) return;
  const frames = stateOf(ch, stateId)?.frames || [];
  const im = img(frames[Math.min(i, frames.length - 1)]);
  const k = charScale(ch, scale);
  if (!im || !k || !im.naturalWidth) return;
  const w = im.naturalWidth;
  const hh = im.naturalHeight;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(flip * k * sx, k * sy);
  ctx.drawImage(im, -w / 2, anchor === 'feet' ? -hh : -hh / 2, w, hh);
  ctx.restore();
}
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
  const { x, y } = actorPos(a);
  return { x0: x - w / 2, x1: x + w / 2, y0: y - hh, y1: y };
}
function drawActors() {
  for (const a of scene.characters) {
    const ch = charOf(a);
    if (!ch) continue;
    if (mode === 'play' && (hiddenIds.has(a.id) || sim?.kittens?.some((k) => k.actor === a.id))) continue;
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
  renderSaveButton();   // dropped, not picked: a click on it picks it, so several can be dropped one after another
}
function actorPanel(a) {
  const ch = charOf(a);
  panel.append(
    h('h3', {}, ch?.name || 'Character'),
    h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => ch && openCharacterEditor(ch) }, 'The character…')),
    h('hr'),
    h('div', { class: 'pair' },
      field('X', round(a.x), (v) => change('ax' + a.id, () => { a.x = v; })),
      field('Y', round(a.y), (v) => change('ay' + a.id, () => { a.y = v; }))),
    field('Size', a.scale || 1, (v) => change('as' + a.id, () => { a.scale = v; }), { tip: 'How big the character is in the scene: 1 is its size in the library.', kind: 'range', min: 0.2, max: 4, step: 0.05, suffix: '×' }),
    h('div', { class: 'checks' },
      field('mirrored', !!a.flip, (v) => change('af' + a.id, () => { a.flip = v; }), { kind: 'check' }),
      field('hidden at the start', !!a.hidden, (v) => change('ahid' + a.id, () => { a.hidden = v; }), { kind: 'check' })),
    ...(ch ? [field('State at the start', stateOf(ch, a.state)?.id || '', (v) => change('ast' + a.id, () => { a.state = v; }), { kind: 'select', options: ch.states.map((st) => [st.id, st.name]) })] : []),
    layerRow('actor', a),
    h('p', { class: 'hint' }, (ch?.controllable ? 'Controllable character. ' : 'Not controllable: the player does not move it. ') + 'Its position is at its feet. Delete removes it from the scene.'),
    h('div', { class: 'row' }, h('button', { type: 'button', class: 'danger', onclick: () => removeSelected() }, icon('trash-2'), 'Remove')),
  );
}
function characterPanel(ch) {
  const used = scene.characters.filter((a) => a.character === ch.id).length;
  const first = stateOf(ch, ch.defaultState)?.frames[0];
  panel.append(
    h('h3', {}, ch.name),
    first ? h('img', { class: 'thumb', src: dataUrl(first), alt: '' }) : null,
    h('p', { class: 'hint' }, ch.description || 'No description.'),
    h('p', { class: 'hint' }, `${ch.controllable ? 'Controllable' : 'Not controllable'} · width ${ch.size} px · states: ${ch.states.map((st) => st.name).join(', ') || 'none'}`),
    h('p', { class: 'hint' }, used ? `In this scene: ${used}.` : 'Drag it into the scene.'),
    h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => openCharacterEditor(ch) }, icon('pencil'), 'Edit')),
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
function addOverlay(it, at = null) {
  pushUndo();
  scene.overlays ||= [];
  const n = scene.overlays.length;
  // where it was dropped on the camera; else a picture as wide as the screen (a frame for the camera) goes in the middle, others near the bottom left
  const wide = it.size >= CAMERA.w * 0.8;
  const e = { id: uid('h'), kind: 'item', item: it.id, x: at ? round(at.x) : wide ? CAMERA.w / 2 : 130 + n * 20, y: at ? round(at.y) : wide ? CAMERA.h / 2 : CAMERA.h - 90 - n * 20, scale: 1, flip: false, character: null, u: 0.5, state: null, charFlip: false, charScale: 1 };
  scene.overlays.push(e);
  select({ kind: 'overlay', id: e.id });
}
const overlayName = (e) => overlayItemOf(e)?.name || 'picture';
/** A new overlay picture before it has a picture: what its window starts from for "+ New". */
function newOverlayDraft() {
  return { id: uniqueId('overlay', library.overlayItems.map((x) => x.id)), name: 'New overlay', image: null, w: 0, h: 0, size: 240, surface: [[0.12, 0.1], [0.88, 0.1]] };
}
/** An overlay picture's window, like an item's: isNew: not in the library yet; Save adds it, Close leaves nothing behind. */
function openOverlayEditor(item, isNew = false) {
  if (closeEditor) closeEditor();
  showSpace('items');
  const modal = itemsView;
  const work = JSON.parse(JSON.stringify(item));
  /** @type {null | number} which end of the surface is dragged */
  let dragEnd = null;
  modal.innerHTML = '';
  const view2 = h('div', { class: 'view' }, h('canvas'), h('div', { class: 'tip' }, 'Green: the surface a character stands on. Drag its two ends.'));
  const c2 = /** @type {HTMLCanvasElement} */ (view2.querySelector('canvas'));
  const g = /** @type {CanvasRenderingContext2D} */ (c2.getContext('2d'));
  const thumbImg = h('img', { class: 'thumb', src: work.image ? dataUrl(work.image) : '', alt: '', hidden: !work.image });
  const sizeTag = h('b', {}, work.image ? `${work.w}×${work.h}` : '');
  const pictureLabel = h('span', {}, work.image ? 'Change the picture' : 'Pick a picture');
  const resLine = h('p', { class: 'item-meta' });
  const showRes = () => resLine.replaceChildren(...(work.image ? [resTag(work.w, work.size), ' ', resText(work.w, work.size)] : []));
  showRes();
  const form = h('form', { onsubmit: (e) => e.preventDefault() },
    h('h3', {}, 'Overlay picture'),
    field('Name', work.name, (v) => { work.name = v; }, { kind: 'text' }),
    h('div', { class: 'field' }, h('span', {}, 'Picture', sizeTag), thumbImg,
      h('label', { class: 'add' }, pictureLabel, h('input', { type: 'file', accept: PICTURES, hidden: true, onchange: async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const path = await uploadPng(file, 'overlays/' + work.id);
        const im = await loadImage(path);
        const first = !work.image;
        const ratio = first ? 0 : work.size / work.w;
        work.image = path;
        work.w = im.naturalWidth;
        work.h = im.naturalHeight;
        if (first) {
          // the first picture: as wide as it is (at most the camera), where one stands across its top, and its name
          work.size = Math.round(Math.min(work.w, CAMERA.w));
          work.surface = await surfaceFromPicture(path);
          if (work.name === 'New overlay') work.name = file.name.replace(/\.(png|jpe?g|webp)$/i, '').replace(/[-_]+/g, ' ');
          const nameBox = /** @type {HTMLInputElement | null} */ (form.querySelector('input[type=text]'));
          if (nameBox) nameBox.value = work.name;
          const sizeBox = /** @type {HTMLInputElement | null} */ (form.querySelector('input[type=number]'));
          if (sizeBox) sizeBox.value = String(work.size);
        } else work.size = Math.round(work.w * ratio);
        thumbImg.setAttribute('src', dataUrl(path));
        thumbImg.hidden = false;
        sizeTag.textContent = `${work.w}×${work.h}`;
        pictureLabel.textContent = 'Change the picture';
        showRes();
      } }))),
    field('Width on the screen (px)', work.size, (v) => { work.size = clamp(Math.round(v), 4, 5000); showRes(); }, { min: 4, max: 5000, step: 1, tip: 'How wide it is on the game screen (the camera), in its pixels. A copy placed on the camera can be made bigger or smaller.' }),
    resLine,
    h('hr'),
    h('h4', {}, 'Surface'),
    h('p', { class: 'hint' }, 'Where a character stands on it (the green line). A character put on the picture is always seen, wherever the kitten goes.'),
    h('div', { class: 'row' }, h('button', { type: 'button', onclick: async () => { if (work.image) work.surface = await surfaceFromPicture(work.image); } }, 'Across the top')),
    h('div', { class: 'actions' },
      isNew ? null : h('button', { type: 'button', class: 'danger', onclick: () => { if (deleteOverlayItem(item)) close(); } }, 'Delete'),
      h('span', { style: 'flex:1' }),
      h('button', { type: 'button', onclick: () => close() }, 'Close'),
      h('button', { type: 'button', class: 'primary', onclick: save }, 'Save')),
  );
  modal.append(
    h('div', { class: 'items-head' },
      h('button', { type: 'button', class: 'ghost', onclick: () => close() }, icon('arrow-left'), 'Back to the scene'),
      h('h3', {}, item.name)),
    h('div', { class: 'dialog' }, view2, form));
  icons(modal);

  function save() {
    if (!work.image) { flash('Pick a picture first', true); return; }
    Object.assign(item, work);
    if (isNew) { library.overlayItems.push(item); isNew = false; sel = { kind: 'overlayItem', id: item.id }; }
    saveLibrary();
    renderRight();
    renderPanel();
    close();
  }
  function close() {
    // a new one closed without saving: its folder (with the picture picked) goes away again
    if (isNew && work.image) api('DELETE', 'overlays/' + work.id).catch(() => {});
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

  // the picture, and the surface's ends dragged on it (they are kept as fractions of the picture)
  const fitT = () => {
    const cw = c2.clientWidth;
    const ch = c2.clientHeight;
    const z = work.w ? Math.min((cw - 50) / work.w, (ch - 70) / work.h, 6) : 1;
    return { z, ox: (cw - work.w * z) / 2, oy: (ch - 30 - work.h * z) / 2 };
  };
  const ends = () => {
    const { z, ox, oy } = fitT();
    return work.surface.map(([u, v]) => [ox + u * work.w * z, oy + v * work.h * z]);
  };
  const at = (e) => { const r = c2.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  c2.addEventListener('pointerdown', (e) => {
    if (!work.image || e.button !== 0) return;
    const [x, y] = at(e);
    const i = ends().findIndex(([ex, ey]) => Math.hypot(ex - x, ey - y) < 12);
    if (i < 0) return;
    dragEnd = i;
    c2.setPointerCapture(e.pointerId);
  });
  c2.addEventListener('pointermove', (e) => {
    if (dragEnd === null) return;
    const [x, y] = at(e);
    const { z, ox, oy } = fitT();
    work.surface[dragEnd] = [round(clamp((x - ox) / (work.w * z), 0, 1), 3), round(clamp((y - oy) / (work.h * z), 0, 1), 3)];
  });
  c2.addEventListener('pointerup', () => { dragEnd = null; });

  let raf = 0;
  const frame = () => {
    const dpr = window.devicePixelRatio || 1;
    const cw = c2.clientWidth;
    const ch = c2.clientHeight;
    if (c2.width !== Math.round(cw * dpr)) { c2.width = Math.round(cw * dpr); c2.height = Math.round(ch * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, cw, ch);
    if (work.image) {
      const { z, ox, oy } = fitT();
      const cell = 10;                   // a checkerboard under the picture
      for (let y = 0; y < work.h * z; y += cell) {
        for (let x = 0; x < work.w * z; x += cell) {
          g.fillStyle = ((x + y) / cell) % 2 ? '#e9ebf2' : '#f8f9fc';
          g.fillRect(ox + x, oy + y, Math.min(cell, work.w * z - x), Math.min(cell, work.h * z - y));
        }
      }
      const im = img(work.image);
      if (im) g.drawImage(im, ox, oy, work.w * z, work.h * z);
      const [a, b] = ends();
      g.strokeStyle = '#19c37d';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(a[0], a[1]);
      g.lineTo(b[0], b[1]);
      g.stroke();
      for (const [x, y] of [a, b]) {
        g.beginPath();
        g.arc(x, y, 7, 0, Math.PI * 2);
        g.fillStyle = '#fff';
        g.fill();
        g.stroke();
      }
    } else {
      g.fillStyle = '#8a8ca0';
      g.font = '14px system-ui, sans-serif';
      g.textAlign = 'center';
      g.fillText('Pick a picture on the right', cw / 2, ch / 2);
      g.textAlign = 'start';
    }
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
}
function deleteOverlayItem(it) {
  const used = (scene.overlays || []).some((e) => e.item === it.id);
  if (!confirm(`Delete the picture "${it.name}"?${used ? ' It is also removed from this scene\'s overlays.' : ''}`)) return false;
  library.overlayItems = library.overlayItems.filter((x) => x !== it);
  if (used) change('del-overlay-item', () => { scene.overlays = scene.overlays.filter((e) => e.item !== it.id); });
  api('DELETE', 'overlays/' + it.id).catch((e) => flash('Not deleted: ' + e.message, true));   // its folder, with the picture
  saveLibrary();
  select(null);
  return true;
}
/** A picked overlay picture: a preview above the list, like an item's; it goes on the camera by dragging it. */
function overlayItemPanel(it) {
  const usedHere = (scene.overlays || []).filter((e) => e.item === it.id).length;
  panel.append(
    h('div', { class: 'item-head' },
      h('h3', {}, it.name),
      h('button', { type: 'button', title: 'Edit the picture', 'aria-label': 'Edit the picture', onclick: () => openOverlayEditor(it) }, icon('pencil'))),
    h('img', { class: 'thumb', src: dataUrl(it.image), alt: '' }),
    h('p', { class: 'item-meta' }, `On this scene's camera: ${usedHere}`),
    h('p', { class: 'item-meta' }, resTag(it.w, overlayScenePx(it)), ' ', resText(it.w, overlayScenePx(it))),
  );
}
function overlaysTab(box) {
  box.append(
    h('div', { class: 'palette real overlay-palette' },
      newTile(() => openOverlayEditor(newOverlayDraft(), true)),
      library.overlayItems.map((it) => h('div', { class: 'pal pic' + (sel?.kind === 'overlayItem' && sel.id === it.id ? ' on' : ''), title: it.name, draggable: 'true',
        onclick: () => select({ kind: 'overlayItem', id: it.id }), ondblclick: () => openOverlayEditor(it), ondragstart: (e) => {
        e.dataTransfer?.setData('text/x-overlay', it.id);
        dragLook(e, it, /** @type {HTMLImageElement} */ (e.currentTarget.querySelector('img')));
      } }, h('img', { src: dataUrl(it.image), alt: it.name, style: `--w: ${it.size}px` }), resBadge(it.w, overlayScenePx(it))))),
  );
}
function overlayPanel(e) {
  const ch = e.character && charOf(e);
  const it = overlayItemOf(e);
  const box = overlayBox(e);
  const k = () => (it.size / it.w) * (e.scale || 1);   // read when typed: "Size" may have changed since
  const looks = [
    field('Size', e.scale || 1, (v) => change('hs' + e.id, () => { e.scale = v; }), { tip: 'How big the picture is on the screen: 1 is its size in the library.', kind: 'range', min: 0.1, max: 4, step: 0.05, suffix: '×' }),
    field('Angle', round(e.angle || 0), (v) => change('ha' + e.id, () => { e.angle = v; }), { tip: 'Rotation of the picture in degrees: 0 is as drawn.', kind: 'range', min: -180, max: 180, step: 1, suffix: '°' }),
    ...(it && box ? [
      h('div', { class: 'pair' },
        field('Width', round(box.w), (v) => { if (v > 4) change('hsx' + e.id, () => { e.sx = round(v / (it.w * k()), 3); }); }),
        field('Height', round(box.h), (v) => { if (v > 4) change('hsy' + e.id, () => { e.sy = round(v / (it.h * k()), 3); }); })),
      ...((e.sx && e.sx !== 1) || (e.sy && e.sy !== 1)
        ? [h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => { change('hs1' + e.id, () => { delete e.sx; delete e.sy; }); renderPanel(); } }, 'No stretching'))]
        : []),
      h('p', { class: 'hint' }, 'The square at the bottom right stretches it (Shift keeps the proportion), the circle on top rotates it (Shift in 15° steps).'),
    ] : []),
    h('div', { class: 'checks' }, field('mirrored', !!e.flip, (v) => change('hfl' + e.id, () => { e.flip = v; }), { kind: 'check' })),
    layerRow('overlay', e),
    ...(it ? [
      h('h4', {}, 'The picture (for all scenes)'),
      h('p', { class: 'hint' }, 'Its name, width and surface (the green line the character stands on; its ends can also be dragged in the camera frame) are in its window.'),
      h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => openOverlayEditor(it) }, icon('pencil'), 'Edit the picture')),
    ] : []),
  ];
  panel.append(
    h('h3', {}, 'Overlay · ' + overlayName(e)),
    h('div', { class: 'pair' },
      field('X', round(e.x), (v) => change('hx' + e.id, () => { e.x = v; })),
      field('Y', round(e.y), (v) => change('hy' + e.id, () => { e.y = v; }))),
    ...looks,
    h('h4', {}, 'Character spot'),
    field('Character', e.character || '', (v) => { change('hch' + e.id, () => { e.character = v || null; e.state = (v && library.characters.find((c) => c.id === v)?.defaultState) || null; }); renderPanel(); },
      { kind: 'select', options: [['', 'none'], ...library.characters.map((c) => [c.id, c.name])] }),
    ...(ch ? [
      field('Spot on the surface', e.u ?? 0.5, (v) => change('hu' + e.id, () => { e.u = v; }), { tip: 'Where on the picture the character stands: 0 is the left end, 0.5 the middle, 1 the right.', kind: 'range', min: 0, max: 1, step: 0.01 }),
      field('Character size', e.charScale || 1, (v) => change('hcs' + e.id, () => { e.charScale = v; }), { tip: 'How big the character is on the picture: 1 is its size in the library.', kind: 'range', min: 0.2, max: 4, step: 0.05, suffix: '×' }),
      field('State at the start', stateOf(ch, e.state)?.id || '', (v) => change('hst' + e.id, () => { e.state = v; }), { kind: 'select', options: ch.states.map((st) => [st.id, st.name]) }),
      h('div', { class: 'checks' }, field('character mirrored', !!e.charFlip, (v) => change('hcf' + e.id, () => { e.charFlip = v; }), { kind: 'check' })),
    ] : []),
    h('div', { class: 'checks' }, field('hidden at the start', !!e.hidden, (v) => change('hhid' + e.id, () => { e.hidden = v; }), { kind: 'check' })),
    h('p', { class: 'hint' }, 'Fixed to the game screen, not the scene. Events can show or hide it, and the character here talks and changes states like the characters in the scene.'),
    h('div', { class: 'row' }, h('button', { type: 'button', class: 'danger', onclick: () => removeSelected() }, icon('trash-2'), 'Remove')),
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
/**
 * In the whole game the lines are on a card at the top, always in the same place, with the speaker's face: a speaker off the
 * screen is still seen, and nothing in the scene is covered. A line that is not a question goes away with the next jump.
 */
let sayCard = null;
let sayShown = '';
function renderSay() {
  if (sim?.kitten?.jump && !taskRun) bubbles = bubbles.filter((b) => playTime - (b.at || 0) < 1.2);
  const b = room || $('.done:not([hidden])') ? null : bubbles[bubbles.length - 1];
  const key = b ? b.who + b.text + (b.mood || '') : '';
  if (key === sayShown) return;
  sayShown = key;
  sayCard?.remove();
  sayCard = null;
  if (!b) return;
  const speaker = b.who === NARRATOR ? null : speakerById(b.who);
  const ch = speaker && charOf(speaker);
  const face = ch && stateOf(ch, 'idle')?.frames[0];
  sayCard = h('button', { type: 'button', class: `game-say ${b.mood || ''}`, title: 'Скрий', onclick: () => { bubbles = []; } },
    face ? h('span', { class: 'game-say-face' }, h('img', { src: dataUrl(face), alt: '' })) : null, h('span', {}, b.text));
  $('[data-stage]').append(sayCard);
}
function drawBubbles(ox, oy, sw, sh) {
  if (asGame) { renderSay(); return; }
  const pad = 14;
  const lh = 27;
  // in the game the buttons are at the top: the lines stay under them, and off the screen's round edges
  const head = playerOnly ? (62 * sh) / PHONE.h : 8;
  const edge = playerOnly ? 18 : 8;
  for (const b of bubbles) {
    const a = b.who === NARRATOR ? null : speakerById(b.who);
    const inOverlays = !!a && (scene.overlays || []).includes(a);
    let top = null;                                       // the point over the speaker's head
    let bottom = null;                                    // ... and under its feet, if there is no room above
    let left = 0;                                         // its left side: the line stands there when it does not fit above
    if (a && !hiddenIds.has(a.id)) {
      if (inOverlays) { const cb = overlayCharBox(a); if (cb) { top = { x: ox + cb.x + cb.w / 2, y: oy + cb.y }; bottom = { x: top.x, y: oy + cb.y + cb.h }; left = ox + cb.x; } }
      else { const box = actorBox(a); if (box) { const cx = (box.x0 + box.x1) / 2; top = { x: cx, y: box.y0 }; bottom = { x: cx, y: box.y1 }; left = box.x0; } }
    }
    ctx.save();
    ctx.font = '600 21px system-ui, sans-serif';
    const lines = wrapText(b.text, 340);
    const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + pad * 2;
    const hh = lines.length * lh + pad * 2 - 6;
    let x;
    let y;
    let tail = 0;                                         // 1: tail down to the head, -1: tail up to the feet, 2: tail right to the speaker
    if (!top) { x = ox + sw / 2 - w / 2; y = oy + 64; }
    else if (top.y - 18 - hh >= oy + head) { x = top.x - w / 2; y = top.y - 18 - hh; tail = 1; }
    else if (Math.min(left, ox + sw - edge) - 20 - w >= ox + sw * 0.3) { x = Math.min(left, ox + sw - edge) - 20 - w; y = top.y; tail = 2; }
    else { x = bottom.x - w / 2; y = bottom.y + 18; tail = -1; }
    x = clamp(x, ox + edge, ox + sw - edge - w);
    y = clamp(y, oy + head, oy + sh - 8 - hh);
    b.box = { x, y, w, h: hh };                          // where it is, for a click that hides it
    ctx.fillStyle = top ? '#ffffff' : '#fff6d8';
    ctx.strokeStyle = top ? '#2b2050' : '#c99a2e';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(x, y, w, hh, 16);
    ctx.fill();
    ctx.stroke();
    if (tail === 2) {
      const ty = y + hh / 2;
      ctx.beginPath();
      ctx.moveTo(x + w - 1.5, ty - 10);
      ctx.lineTo(x + w + 13, ty);
      ctx.lineTo(x + w - 1.5, ty + 10);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(x + w, ty - 10);
      ctx.lineTo(x + w + 14, ty);
      ctx.lineTo(x + w, ty + 10);
      ctx.stroke();
    } else if (tail) {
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
/** The camera becomes another device's screen: its width changes, its height stays. Remembered in this browser. */
function setDevice(id) {
  device = DEVICES.find((d) => d.id === id) || DEVICES[0];
  CAMERA.w = device.w;
  cam.w = CAMERA.w;
  try { localStorage.setItem('ak-editor-device', device.id); } catch { /* fine */ }
  renderPanel();
}
function cameraPanel() {
  const c = cameraOf();
  const vig = vignetteOf();
  const glow = kittenLightOf();
  panel.append(
    h('h3', {}, 'Camera'),
    h('div', { class: 'pair' },
      field('X', round(c.x), (v) => change('cam-x', () => setCamera({ x: v }))),
      field('Y', round(c.y), (v) => change('cam-y', () => setCamera({ y: v })))),
    field('Device', device.id, (v) => setDevice(v), { kind: 'select', options: DEVICES.map((d) => [d.id, `${d.name} (${d.w}×${CAMERA.h})`]),
      tip: 'Which screen the camera is: always 540 high, as wide as that screen is on its side. Only for the editor and Play here: the scene stays the same.' }),
    h('p', { class: 'hint' }, `What the child sees when the level starts: the game screen, ${c.w}×${c.h}, one to one. Once the kitten moves, the camera follows it. Move it by its label.`),
    scene.camera
      ? h('button', { type: 'button', class: 'pill-btn', onclick: () => change('cam-auto', () => { delete scene.camera; renderPanel(); }) }, 'Around the kitten')
      : h('p', { class: 'hint' }, 'The frame is now around the kitten.'),
    h('hr'),
    h('h4', {}, 'Dark edges'),
    field('Strength', vig.strength, (v) => change('vig-s', () => setVignette({ strength: v })),
      { tip: 'How much the screen edges darken so the eye looks at the middle: 0 not at all.', kind: 'range', min: 0, max: 1, step: 0.05 }),
    field('Radius', vig.radius, (v) => change('vig-r', () => setVignette({ radius: v })),
      { tip: 'How big the bright middle is: small darkens almost the whole screen, large only the very edges.', kind: 'range', min: 0.05, max: 0.95, step: 0.05 }),
    h('h4', {}, 'Light around the kitten'),
    field('Strength', glow.strength, (v) => change('kl-s', () => setKittenLight({ strength: v })),
      { tip: 'How bright it is around the kitten, wherever it goes: 0 not at all.', kind: 'range', min: 0, max: 1, step: 0.05 }),
    field('Size', glow.size, (v) => change('kl-r', () => setKittenLight({ size: v })),
      { tip: 'How far from the kitten the light reaches, in scene pixels.', kind: 'range', min: 40, max: 500, step: 10, suffix: ' px' }),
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
  // the name with Edit next to the ✕; it goes into the scene by dragging it from the list
  const kindField = field('Kind', it.kind || '', (v) => {
      if (v) it.kind = v; else delete it.kind;
      saveLibrary();
      renderLibrary();
  }, { kind: 'select', options: [['', 'item'], ['cloth', 'tablecloth (interactive)'], ['pulley', 'pulley lift (interactive)']], tip: 'Tablecloth: placed in the scene, it is a cloth: its ends drape over the edge of the table, and the kitten grabs them and pulls it. Lift: the picture is a basket; placed in the scene, it comes with a second basket and a rope over two wheels.' });
  kindField.classList.add('inline');
  panel.append(
    h('div', { class: 'item-head' },
      h('h3', {}, it.name),
      h('button', { type: 'button', title: 'Edit the item', 'aria-label': 'Edit the item', onclick: () => openItemEditor(it) }, icon('pencil'))),
    h('img', { class: 'thumb', src: dataUrl(it.image), alt: '' }),
    h('p', { class: 'item-meta' }, [it.description, `In this scene: ${usedHere}`].filter(Boolean).join(' · ')),
    h('p', { class: 'item-meta' }, resTag(it.w, itemScenePx(it)), ' ', resText(it.w, itemScenePx(it))),
    kindField,
  );
}

/**
 * The scene's levels, far to near. Level 0 is the background; the minus levels are pictures behind it, seen through its
 * see-through parts (windows), the plus ones are pictures in front of everything. Each is so many metres from the scene,
 * and that decides how fast it moves while playing. Every level but 0 can be removed.
 */
function levelsSection() {
  const list = scene.layers || [];
  const back = list.filter((l) => l.dist < 0).sort((a, b) => a.dist - b.dist);
  const front = list.filter((l) => l.dist > 0).sort((a, b) => a.dist - b.dist);
  const edit = (key, fn) => { change(key, fn); renderPanel(); };
  const thumb = (id) => {
    const b = library.backgrounds.find((x) => x.id === id);
    return h('span', { class: 'level-thumb', title: b?.name || 'no picture' }, b ? h('img', { src: dataUrl(b.image), alt: '' }) : null, b ? resBadge(b.w, backdropScenePx(b)) : null);
  };
  const browse = (key, pick) => h('button', { type: 'button', class: 'level-browse', title: 'Pick a picture from the gallery', onclick: async () => {
    const path = await openGallery('Picture for the level');
    if (!path) return;
    try { const b = await backgroundFor(path); edit(key, () => pick(b.id)); } catch (err) { flash(err.message, true); }
  } }, icon('image'));
  const distBox = (l) => {
    const input = h('input', { type: 'number', step: 0.05, value: l.dist, title: 'Metres from the scene: minus behind it, plus in front of it' });
    input.addEventListener('change', () => {
      const v = Number(input.value);
      if (!Number.isFinite(v) || v === 0) { input.value = l.dist; return; }
      edit('lay-dist', () => { l.dist = clamp(v, -200, NEAREST_M); });
    });
    return h('span', { class: 'level-dist' }, input, 'm', h('i', {}, '×' + depthAt(l.dist).toFixed(2)));
  };
  const row = (n, l) => h('div', { class: 'level-row' },
    h('b', {}, String(n)), thumb(l.background), browse('lay-img', (id) => { l.background = id; }), distBox(l),
    h('button', { type: 'button', class: 'level-del', title: 'Remove the level', onclick: () => edit('lay-del', () => {
      list.splice(list.indexOf(l), 1);
      if (!list.length) delete scene.layers;
    }) }, icon('x')));
  const add = (text, dist) => h('button', { type: 'button', class: 'level-add', onclick: () => edit('lay-add', () => {
    (scene.layers ||= []).push({ background: null, dist });
  }) }, icon('plus'), text);
  return [
    h('h4', {}, 'Levels'),
    h('p', { class: 'hint' }, `0 is the background. Minus levels are behind it and show through its transparent parts (the windows); plus levels are in front of everything. The number is how many metres the level is from the scene; it sets how fast it moves in the game (×). The nearest is +${NEAREST_M} m.`),
    add('Level behind', back.length ? roundDist(back[0].dist * 2) : -2),
    ...back.map((l, i) => row(i - back.length, l)),
    h('div', { class: 'level-row base' },
      h('b', {}, '0'), thumb(scene.background), browse('background', (id) => { scene.background = id; }),
      h('span', { class: 'level-dist' }, 'background, 0 m'),
      // takes the background off this scene; level 0 stays, the picture stays in the library and the gallery
      scene.background ? h('button', { type: 'button', class: 'level-del', title: 'Remove the background from this scene', onclick: () => edit('background', () => { scene.background = null; }) }, icon('x')) : null),
    ...front.map((l, i) => row(i + 1, l)),
    add('Level in front', front.length ? Math.min(NEAREST_M, roundDist(front[front.length - 1].dist + 0.2)) : 0.3),
  ];
}

/** The settings of the background (level 0), shared by every scene that uses it. */
function backgroundSection() {
  const b = library.backgrounds.find((x) => x.id === scene.background);
  if (!b) return [];
  const edit = (fn) => { fn(); saveLibrary(); };
  return [
    h('h4', {}, 'Background (level 0)'),
    field('Background name', b.name, (v) => edit(() => { b.name = v; }), { kind: 'text' }),
    field('Fit', b.fit, (v) => edit(() => { b.fit = v; }), { kind: 'select', options: [['cover', 'covers the scene'], ['stretch', 'stretched to the scene'], ['tile', 'repeats horizontally'], ['natural', 'actual size']] }),
    field('Horizontal offset', b.alignX, (v) => edit(() => { b.alignX = v; }), { tip: 'Which part of the background shows when it is wider than the scene: 0 the left edge, 0.5 the middle, 1 the right.', kind: 'range', min: 0, max: 1, step: 0.01 }),
    field('Vertical offset', b.alignY, (v) => edit(() => { b.alignY = v; }), { tip: 'Which part of the background shows when it is taller than the scene: 0 the top, 0.5 the middle, 1 the bottom.', kind: 'range', min: 0, max: 1, step: 0.01 }),
    h('p', { class: 'hint' }, `${b.w}×${b.h} px. The background is shared: changes here apply to every scene that uses it.`),
    h('p', { class: 'item-meta' }, resTag(b.w, backdropScenePx(b)), ' On this scene: ', resText(b.w, backdropScenePx(b))),
  ];
}

function deleteItem(it) {
  if (!confirm(`Delete the item "${it.name}"? It is also removed from this scene; in other scenes it simply will not show.`)) return false;
  library.items = library.items.filter((x) => x !== it);
  if (scene.placed.some((p) => p.item === it.id)) change('del-item', () => { scene.placed = scene.placed.filter((p) => p.item !== it.id); });
  api('DELETE', 'items/' + it.id).catch((e) => flash('Not deleted: ' + e.message, true));   // its folder, with the picture
  saveLibrary();
  select(null);
  return true;
}
function removeImageIfUnused(path) {
  const used = library.items.some((x) => x.image === path) || library.backgrounds.some((x) => x.image === path)
    || library.overlayItems.some((x) => x.image === path) || (scene.overlays || []).some((e) => e.image === path)
    || library.characters.some((c) => c.states.some((st) => st.frames.includes(path)));
  // the gallery keeps its pictures; only a picture in an item's or a character's folder goes
  if (!used && !path.startsWith('images/')) api('DELETE', 'files/' + path).catch(() => {});
}

// ---------------------------------------------------------------- scene actions
function placeItem(it, x, y) {
  stopSettle();
  pushUndo();
  const make = (px, py) => ({ id: uid('p'), item: it.id, x: round(px), y: round(py), angle: 0, scale: 1, flip: false, pinned: false, target: false });
  const p = make(x, y);
  if (it.kind === 'cloth') p.cloth = true;           // a tablecloth item is a cloth right away
  scene.placed.push(p);
  if (it.kind === 'pulley') {
    // a lift is two baskets on one rope over two wheels: the second basket to the right, the wheels above both
    const q = make(x + 240, y);
    p.pulley = { with: q.id, top: round(Math.max(10, y - 220)) };
    q.pulley = { with: p.id, top: p.pulley.top };
    scene.placed.push(q);
  }
  renderSaveButton();   // dropped, not picked: a click on it picks it, so several can be dropped one after another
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
    h('span', {}, 'Layer', h('b', {}, `${i + 1} of ${n}`)),
    h('div', { class: 'row' },
      btn('arrow-up-to-line', 'To the top (⇧⌘])', Infinity, i === n - 1),
      btn('arrow-up', 'Up (⌘])', 1, i === n - 1),
      btn('arrow-down', 'Down (⌘[)', -1, i === 0),
      btn('arrow-down-to-line', 'To the bottom (⇧⌘[)', -Infinity, i === 0)));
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
  if (sel.kind === 'overlayItem') { const it = selected(); if (it) deleteOverlayItem(it); return; }
  if (sel.kind === 'control') { const id = sel.id; change('ctl-del', () => { scene.controls = controlsOf().filter((c) => c.id !== id); }); select(null); return; }
  if (sel.kind === 'place') { removePlace(sel.id); select(null); return; }
  if (sel.kind === 'zone') { const id = sel.id; change('zone-del', () => { scene.zones = scene.zones.filter((z) => z.id !== id); }); select(null); return; }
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
  if (dirty && !confirm('This scene has unsaved changes. Discard them?')) return;
  stopPlay();
  stopSettle();
  try {
    const data = await api('GET', 'scenes/' + id);
    scene = { ...blankScene(), ...data, edges: { ...blankScene().edges, ...(data.edges || {}) }, kitten: { ...blankScene().kitten, ...(data.kitten || {}) } };
    scene.placed ||= [];
    scene.characters ||= [];
    scene.overlays = (scene.overlays || []).filter((e) => e.kind === 'item');   // overlays are pictures only
    scene.solids ||= [];
    scene.zones ||= [];
    const oldH = scene.h;
    scene.h = Math.max(CAMERA.h, Math.round(scene.h || CAMERA.h));   // at least the camera's height; taller is fine
    undoStack.length = 0;
    redoStack.length = 0;
    dirty = oldH !== scene.h && !readOnly;
    if (dirty) flash(`The scene's height is now ${scene.h} (it was ${oldH}): save to keep it.`);
    sel = null;
    try { localStorage.setItem('ak-editor-scene', id); } catch { /* fine */ }
    fitView();
    renderAll();
  } catch (e) {
    flash('Did not open: ' + e.message, true);
  }
}
function newScene(copy = false) {
  if (dirty && !confirm('This scene has unsaved changes. Discard them?')) return;
  stopPlay();
  stopSettle();
  const next = copy ? { ...JSON.parse(snapshot()), id: null, name: scene.name + ' (copy)' } : blankScene();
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
  if (!confirm(`Delete the scene "${scene.name}"? This cannot be undone.`)) return;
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
  const top = 60;      // under the bars at the top
  const bottom = 64;   // the events, goals and tasks buttons under the scene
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
/** A point on a placed item's picture (not its physics outline): any pixel that is not see-through, a few pixels around too. */
function hitPlaced(p, wx, wy) {
  const it = itemOf(p);
  if (!it) return false;
  const { ix, iy } = placedLocal(p, it, wx, wy);
  if (ix < 0 || iy < 0 || ix > it.w || iy > it.h) return false;
  const a = alphaCache.get(it.image);
  if (!a) { alphaOf(it.image).catch(() => {}); return true; }    // until its pixels are read: the picture's box
  const k = a.w / it.w;
  const r = Math.max(1, Math.round(3 * k));
  const cx = Math.floor(ix * k);
  const cy = Math.floor(iy * k);
  for (let y = Math.max(0, cy - r); y <= Math.min(a.h - 1, cy + r); y++) {
    for (let x = Math.max(0, cx - r); x <= Math.min(a.w - 1, cx + r); x++) if (a.alpha[y * a.w + x] > 20) return true;
  }
  return false;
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
    zone: 'Depth zone: drag a rectangle. At its top edge (far) the kitten is smaller, at its bottom edge (near) bigger.',
    line: 'Ground: click places a point, dragging draws freely. Double click or Enter finishes, Backspace removes the last point, Esc cancels.',
  };
  help.textContent = tips[t] || '';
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

  if (tool === 'zone') {
    drag = { type: 'zone-new', x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y };
    return;
  }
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
  // a depth zone: its label, or its edges and corners once it is picked
  const zh = zoneHit(pt, tol);
  if (zh && (zh.part === 'move' || (sel?.kind === 'zone' && sel.id === zh.z.id))) {
    if (sel?.kind !== 'zone' || sel.id !== zh.z.id) select({ kind: 'zone', id: zh.z.id });
    pushUndo();
    drag = { type: 'zone', part: zh.part, z: zh.z, px: pt.x, py: pt.y, o: { ...zh.z } };
    return;
  }
  // a control's icon
  const ctl = controlAt(pt);
  if (ctl) {
    if (sel?.kind !== 'control' || sel.id !== ctl.id) select({ kind: 'control', id: ctl.id });
    pushUndo();
    const own = /** @type {any} */ (ownControl(ctl.id));
    const at = controlSpot(own);
    drag = { type: 'control', c: own, dx: pt.x - at.x, dy: pt.y - at.y };
    return;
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
  if (Math.hypot(pt.x - k.x, pt.y - k.y) < 30 * playerSize() + tol) {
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
  if (zh) {                                           // the edge of a zone not picked yet: pick it
    select({ kind: 'zone', id: zh.z.id });
    pushUndo();
    drag = { type: 'zone', part: 'move', z: zh.z, px: pt.x, py: pt.y, o: { ...zh.z } };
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
  } else if (drag.type === 'control') {
    drag.c.x = Math.round(pt.x - drag.dx);
    drag.c.y = Math.round(pt.y - drag.dy);
  } else if (drag.type === 'place') {
    drag.spot.x = Math.round(clamp(pt.x - drag.dx, 0, scene.w));
    drag.spot.y = Math.round(clamp(pt.y - drag.dy, 0, scene.h));
  } else if (drag.type === 'scene-size') {
    resizeScene(drag, pt);
  } else if (drag.type === 'zone-new') {
    drag.x1 = pt.x;
    drag.y1 = pt.y;
  } else if (drag.type === 'zone') {
    dragZone(drag, pt);
  }
});

// in the room a finger the browser takes back (a system gesture) ends what it was doing there
canvas.addEventListener('pointercancel', (e) => { if (mode === 'play' && room) { if (roomDrag) roomPointerUp(e); else roomFingers.delete(e.pointerId); } });
canvas.addEventListener('pointerup', (e) => {
  if (mode === 'play') return playPointerUp(e);
  if (draft) draft.down = false;
  if (!drag) return;
  const d = drag;
  drag = null;
  if (d.type === 'pan') { if (d.clear) select(null); return; }
  if (d.type === 'zone-new') { addZone(d); return; }
  dropEmptyUndo();
  if (d.type === 'overlay' && d.library) saveLibrary();
  renderPanel();
  if (d.type === 'camera-move' || d.type === 'overlay' || d.type === 'place' || d.type === 'zone') return;
  startSettle();
});

canvas.addEventListener('dblclick', (e) => {
  if (mode === 'play') return;
  if (draft) { finishDraft(); return; }
  const pt = stagePoint(e);
  const s = selected();
  // a double click on an item in the scene opens its window (the topmost one under the point, picked or not)
  if (sel?.kind !== 'solid') {
    const p = [...scene.placed].reverse().find((q) => hitPlaced(q, pt.x, pt.y));
    const it = p && itemOf(p);
    if (it) { openItemEditor(it); return; }
  }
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
  if (s.points.length <= min) { flash(`At least ${min} points are needed`, true); return; }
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
  const ck = e.dataTransfer?.getData('text/x-control');
  if (ck) { placeControl(ck, pt.x, pt.y); return; }
  const cid = e.dataTransfer?.getData('text/x-character');
  if (cid) { const ch = library.characters.find((x) => x.id === cid); if (ch) placeCharacter(ch, pt.x, pt.y); return; }
  const id = e.dataTransfer?.getData('text/x-item');
  if (id) { const it = library.items.find((x) => x.id === id); if (it) placeItem(it, pt.x, pt.y); return; }
  const oid = e.dataTransfer?.getData('text/x-overlay');
  if (oid) {
    // overlays are on the camera: where it falls on the camera frame, in its pixels
    const it = library.overlayItems.find((x) => x.id === oid);
    const c = cameraOf();
    if (it) addOverlay(it, { x: pt.x - c.x, y: pt.y - c.y });
    return;
  }
  if (e.dataTransfer?.files.length) addPictures(e.dataTransfer.files, { x: pt.x, y: pt.y });
});

// ---------------------------------------------------------------- settling: placed things fall by themselves
/** @type {null | ReturnType<typeof buildWorld>} */
let settleSim = null;
let settleT = 0;
let settleMoved = false;
let settleQuiet = 0;
function startSettle() {
  if (!opts.gravity || mode !== 'edit') return;
  if (!scene.placed.some((p) => !isDecor(p, itemOf(p)) && !p.bonus && holdOf(p, itemOf(p)) !== 'static')) return;
  try { settleSim = buildWorld(pl, scene, library, { kitten: false }); settleT = 0; settleQuiet = 0; settleMoved = false; } catch (e) { flash('Physics did not start: ' + e.message, true); return; }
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
let freePlay = false;
let taskMistakes = 0;
/** Free jumps in this try that landed on no goal (a lesson then shows the way). */
let flowMisses = 0;
/** The game's tasks done in this try: together with the goals they are the level's steps. */
let tasksDone = 0;
const touchedThings = new Set();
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
/** How the last answer was ('right' or 'wrong'), for the line that comes next. */
let sayMood = '';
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
  taskRun = null;
  taskJumpNow = null;
  flow = null;
  hiddenIds = new Set([...scene.placed, ...speakers(), ...(scene.overlays || [])].filter((x) => x.hidden).map((x) => x.id));
  for (const e of sim?.bodies || []) if (hiddenIds.has(e.placed.id)) e.body.setActive(false);
  for (const k of sim?.kittens || []) if (k.actor && hiddenIds.has(k.actor)) k.body.setActive(false);
  if (freePlay) return;
  const s = sim;
  flow = createRunner(scene.flow || newFlow(), {
    stars: () => s?.kitten?.won.size || 0,
    bonuses: () => s?.kitten?.bonus.size || 0,
    bonusTotal: s?.bonuses || 0,
    won: (id) => !!s?.kitten?.won.has(id),
    kitten: () => s?.kitten?.key,
  });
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
  // a task for one kitten: that one is moved while it runs
  const forKitten = taskRun.task?.kitten;
  if (forKitten) pickKittenByKey(forKitten);
  if (outs.some((o) => o.type === 'act')) bubbles = [];
  for (const o of outs) {
    if (o.type === 'act') act(o.who, o.state, o.args);
    else if (o.type === 'jump') taskJumpNow = { place: o.place, angle: o.angle, range: o.range, at: playTime + 0.6, started: false };
    else if (o.type === 'done') { taskRun = null; tasksDone = scene.tasks.length; renderStars(); flow?.handle({ type: 'tasksDone' }); runFlow(); return; }
  }
  tasksDone = Math.max(0, taskRun.index);
  renderStars();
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
    else if (o.type === 'fail') failLevel();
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
  bubbles.push({ who, text, mood: sayMood, at: playTime });
  sayMood = '';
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
  const k = sim?.kittens?.find((x) => x.actor === id);
  if (k) { k.body.setActive(visible); if (visible) k.body.setAwake(true); }
}
/** The state a character shows now: the one the events gave it, else the one it starts in. */
function playStateOf(a) {
  if (mode !== 'play') return { state: a.state, t: time };
  const ps = playStates.get(a.id);
  return ps ? { state: ps.state, t: time - ps.t0 } : { state: a.state, t: time };
}
function finishLevel() {
  if (!sim || sim.done || freePlay) return;
  sim.done = true;
  const finished = sim;
  if (gameScreens && isLesson(scene.id)) {
    const at = LESSONS.findIndex((l) => l.id === scene.id);
    campaignProgress.learn(scene.id);
    sfx('win');
    const p = sim.kitten.pos();
    burst('star', p.x, p.y - 30, 14);
    setTimeout(() => { if (sim === finished) gameScreens?.openRoom({ hello: LESSONS[at + 1] ? `Браво! Научи „${LESSONS[at].label}“.` : 'Браво! Сега към картата.', opened: LESSONS[at + 1] ? 'lessons' : '' }); }, 1500);
    return;
  }
  const { total } = sim.stars;
  const won = sim.kitten.won.size;
  const goalStars = total ? Math.floor(3 * won / total) : 3;
  const earned = Math.max(1, goalStars - Math.min(2, taskMistakes));
  if (gameScreens) campaignProgress.complete(scene.id, earned);
  setTimeout(() => { if (sim === finished) showDone(earned); }, 900);
}
/** "Level failed" in the events: the fail window. */
function failLevel() {
  if (!sim || sim.done || freePlay) return;
  sim.done = true;
  const failed = sim;
  setTimeout(() => { if (sim !== failed) return; sfx('fail'); $('[data-fail]').hidden = false; }, 900);
}
// "the kitten comes near": the zones the flow waits for now, and which of them the kitten is in
let nearInside = new Set();
let nearWait = null;
/** Where a placed thing (as it is now, falling or not) or a character is, in scene pixels. */
function whereIs(id) {
  const b = sim?.bodies.find((x) => x.placed.id === id);
  if (b) { const p = b.body.getPosition(); return { x: p.x * PPM, y: p.y * PPM }; }
  const a = scene.characters.find((x) => x.id === id);
  return a ? actorPos(a) : null;
}
/** Tells the flow when the kitten steps into a zone it waits for; stepping out and in again tells it again. */
function stepNear() {
  if (flow.waiting !== nearWait) { nearWait = flow.waiting; nearInside = new Set(); }
  if (!sim?.kitten || !nearWait) return;
  for (const k of sim.kittens) {
    const p = k.pos();
    for (const b of nearWait.branches) {
      const e = b.event;
      if (e?.kind !== 'near' || !e.id || hiddenIds.has(e.id) || (e.kitten && e.kitten !== k.key)) continue;
      const at = whereIs(e.id);
      const r = e.r ?? NEAR_R;
      const key = k.key + '/' + e.id + '/' + r;
      if (at && Math.hypot(p.x - at.x, p.y - at.y) <= r) {
        if (!nearInside.has(key)) { nearInside.add(key); flow.handle({ type: 'near', id: e.id, r, who: k.key }); }
      } else nearInside.delete(key);
    }
  }
}
/** Every "near" zone in the scene's flow, to draw them while editing. */
function nearEvents(n, out = []) {
  if (!n) return out;
  if (n.type === 'wait') for (const b of n.branches || []) { if (b.event?.kind === 'near' && b.event.id) out.push(b.event); nearEvents(b.next, out); }
  else if (n.type === 'if') { nearEvents(n.yes, out); nearEvents(n.no, out); }
  else nearEvents(n.next, out);
  return out;
}
/** The near zones as dashed circles: where the kitten has to come. */
function drawNearZones() {
  for (const e of nearEvents(scene.flow)) {
    const t = scene.placed.find((p) => p.id === e.id) || scene.characters.find((a) => a.id === e.id);
    if (!t) continue;
    ctx.save();
    ctx.setLineDash([8 / T.z, 6 / T.z]);
    ctx.lineWidth = 2 / T.z;
    ctx.strokeStyle = 'rgba(75,50,255,.6)';
    ctx.fillStyle = 'rgba(75,50,255,.05)';
    ctx.beginPath();
    ctx.arc(t.x, t.y, e.r ?? NEAR_R, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = `${12 / T.z}px system-ui, sans-serif`;
    ctx.fillStyle = 'rgba(75,50,255,.9)';
    ctx.textAlign = 'center';
    ctx.fillText('kitten comes near', t.x, t.y - (e.r ?? NEAR_R) - 6 / T.z);
    ctx.restore();
  }
}

/** The flow hears about the level: goals, misses, breaks, bonuses; and its time goes on. */
function stepFlow(dt, events) {
  if (!flow) return;
  for (const ev of events) {
    if (ev.type === 'success') flow.handle({ type: 'goal', id: ev.id, who: ev.who });
    else if (ev.type === 'break' || ev.type === 'touch') flow.handle({ type: ev.type, id: ev.id, item: scene.placed.find((p) => p.id === ev.id)?.item, who: ev.who });
    else if ((ev.type === 'miss' && !taskRun) || ev.type === 'bonus') flow.handle({ type: ev.type, id: ev.id, who: ev.who });   // the tasks' own jumps are not misses
  }
  stepNear();
  flow.tick(dt);
  runFlow();
  for (const [id, ps] of playStates) {
    if (!ps.until || ps.until > playTime) continue;
    if (ps.then) playStates.set(id, { state: ps.then, t0: time, until: 0, then: null }); else playStates.delete(id);
  }
}

function startPlay(free = false) {
  if (mode === 'play') return;
  if (space !== 'scene') showSpace('scene');
  stopSettle();
  if (draft) finishDraft();
  freePlay = free;
  if (!buildLevel()) { freePlay = false; return; }
  mode = 'play';
  pawAngle = PAW_START;
  $('[data-app]').classList.add('playing');
  renderCoins();
  renderSoundButton();
  startMusic(scene.id);
  startIntroPan();
  setPlayButton(true);
  help.textContent = 'Playing: drag the paw along the arc on the left (big angles at the top, small at the bottom) and let go: the kitten jumps. Clicking the kitten pets it. P or Esc stops.';
}
/** A level wider than the screen starts at its last goal and glides to the kitten, so the child sees where to go; a touch ends it. */
let introPan = null;
function startIntroPan() {
  introPan = null;
  const k = sim?.kitten;
  if (!asGame || freePlay || room || !k?.goals.length || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const last = scene.placed.find((p) => p.id === k.goals[k.goals.length - 1]);
  if (!last || last.x < cam.x + cam.w - 40) return;
  introPan = { from: clamp(last.x - cam.w / 2, 0, Math.max(0, scene.w - cam.w)), to: cam.x, t0: playTime };
}
function stepIntroPan() {
  if (!introPan) return false;
  const f = clamp((playTime - introPan.t0 - 0.9) / 1.7, 0, 1);
  cam.x = introPan.from + (introPan.to - introPan.from) * (f * f * (3 - 2 * f));
  if (f === 1) introPan = null;
  return true;
}
function endIntroPan() {
  if (!introPan) return;
  cam.x = introPan.to;
  introPan = null;
}
function stopPlay() {
  if (mode !== 'play') return;
  introPan = null;
  pull = null;
  aim = null;
  closeRoom();
  sim = null;
  freePlay = false;
  renderCoins();
  keysHeld.left = keysHeld.right = false;
  taskRun = null;
  taskJumpNow = null;
  playPan = null;
  stopMusic();
  $('[data-done]').hidden = true;
  $('[data-fail]').hidden = true;
  $('[data-stats]').hidden = true;
  mode = 'edit';
  $('[data-app]').classList.remove('playing');
  setPlayButton(false);
  setTool(tool);
}
function setPlayButton(on) {
  const b = $('[data-act=play]');
  b.classList.toggle('on', on);
  b.dataset.tip = on ? 'Stop (P or Esc)' : 'Play with the kitten (P)';
  const pic = on && hud().btnStop;
  b.classList.toggle('hud-pic', !!pic);
  b.innerHTML = pic ? `<img src="${dataUrl(pic)}" alt="">` : ICONS[on ? 'square' : 'play'];
}
/** The level from the start: the world built again (broken things whole, stars not won), the camera on its frame. */
function buildLevel() {
  resetSoft();
  const pc = playerChar();
  // the controllable characters in the scene are kittens too: at their feet, their body's middle a radius up
  const actors = [...playingActors(), ...npcActors()];
  const others = actors.map((a) => {
    const ch = /** @type {any} */ (charOf(a));
    const size = ((ch.size || KITTEN_W) / KITTEN_W) * (a.scale || 1);
    return { x: a.x, y: a.y - 28 * size - 1, size, weight: ch.weight, bounce: ch.bounce, friction: ch.friction, npc: !ch.controllable };
  });
  try { sim = buildWorld(pl, scene, library, { player: { size: playerSize(), weight: pc?.weight, bounce: pc?.bounce }, others }); } catch (e) { flash('Physics did not start: ' + e.message, true); return false; }
  // each kitten knows its character and its size in this scene, for drawing it and for its jump
  sim.kittens.forEach((k, i) => {
    const a = i ? actors[i - 1] : null;
    Object.assign(k, { ch: a ? charOf(a) : heroChar(pc), drawScale: a ? a.scale || 1 : scene.kitten.size || 1, actor: a?.id || null, key: a ? a.id : '@start' });
    if (a?.flip) k.face = -1;
  });
  activeKitten = 0;
  taskMistakes = 0;
  flowMisses = 0;
  tasksDone = 0;
  lessonStep = { key: '', t0: 0, mistakes: 0 };
  touchedThings.clear();
  renderPlayers();
  bits = [];
  aim = null;
  Object.assign(cam, cameraOf(), { follow: false, free: false });
  $('[data-done]').hidden = true;
  $('[data-fail]').hidden = true;
  startFlow();
  renderStars();
  return true;
}
function restartKitten() {
  if (mode === 'play') buildLevel();
}
/** The level's stats at the top while playing: the stars won out of all (★★☆) and how many finish it. */
function renderStars() {
  const goals = sim?.stars || { total: 0, need: 0 };
  // in the game every task is a step too, so the child sees how much is left
  const tasks = asGame && !scene.lesson ? (scene.tasks || []).length : 0;
  const total = goals.total + tasks;
  const need = goals.need + tasks;
  const bonuses = sim?.bonuses || 0;
  $('[data-stats]').hidden = freePlay || (!total && !bonuses);
  $('[data-stats-bonus]').hidden = !bonuses;
  $('[data-stats-bonus-text]').textContent = `${sim?.kitten?.bonus.size || 0} / ${bonuses}`;
  $('[data-stats-main]').hidden = !total;
  if (!total) return;
  const k = sim.kitten;
  const won = k.won.size + (tasks ? tasksDone : 0);
  const cur = k.current();
  const box = $('[data-stats-stars]');
  box.innerHTML = '';
  // in order: each star is its goal (won, lost, now, later); in any order: won ones first
  const states = k.inOrder
    ? k.goals.map((id) => (k.won.has(id) ? ' on' : k.lost.has(id) ? ' lost' : id === cur ? ' now' : ''))
    : k.goals.map((_, i) => (i < won ? ' on' : ''));
  if (tasks) states.unshift(...Array.from({ length: tasks }, (_, i) => (i < tasksDone ? ' on' : i === tasksDone ? ' now' : '')));
  states.forEach((st, i) => { const el = starEl(st); if (i === need - 1 && need < total) el.classList.add('need'); box.append(el); });
  $('[data-stars]').textContent = `${won} / ${total}` + (need < total ? ` · нужни ${need}` : '');
}
function showDone(earned) {
  sfx('win');
  const { total } = sim.stars;
  const won = sim.kitten.won.size;
  const at = levels().indexOf(scene.id);
  const next = levels()[at + 1];
  const prev = at > 0 ? levels()[at - 1] : null;
  const nameOf = (id) => sceneList.find((s) => s.id === id)?.name || '';
  if (gameScreens) {
    // the game: three stars open free play (stay and play); fewer, a try again
    fillDone(earned, 3, sim.kitten.bonus.size, sim.bonuses);
    $('[data-act=free]').hidden = campaignProgress.stars(scene.id) < 3;
    $('[data-done] [data-act=restart]').hidden = earned >= 3;
    const prevBtn = $('[data-done] [data-act=prev]');
    prevBtn.hidden = !prev;
    if (prev) prevBtn.title = nameOf(prev);
  } else fillDone(won, total, sim.kitten.bonus.size, sim.bonuses);
  const nextBtn = $('[data-act=next]');
  nextBtn.hidden = !next;
  if (next) nextBtn.title = nameOf(next);
  $('[data-act=keep]').hidden = playerOnly;   // in the game, moving freely is "Свободна игра", after 3 stars
  $('[data-done]').hidden = false;
}
function renderCoins() {
  const chip = $('[data-game-coins]');
  chip.hidden = !freePlay || !!room;
  chip.replaceChildren('Свободна игра · ', h('img', { class: 'gs-fish', src: dataUrl(FISH_ART), alt: 'рибки' }), ` ${campaignProgress.coins()}`);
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
const PAW = { reach: 40, shift: 36, travel: 150, knob: 39, thin: 6, thick: 36 };
/** Where the paw stays between jumps (degrees). A level starts with it here: above the kitten, not over it, and no task's answer. */
const PAW_START = 75;
let pawAngle = PAW_START;
/** How fast the kitten jumps (m/s): the player sets only the angle, the level sets the strength. */
function jumpSpeed() { return (sim?.kitten?.ch || playerChar())?.jump ?? scene.jumpSpeed ?? 9; }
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
  drawLessonArc(p, s, k);
  const pawPic = img(hud().paw);
  if (pawPic) {
    const w = r * 2.2;
    const hh = (w * pawPic.naturalHeight) / pawPic.naturalWidth;
    ctx.shadowColor = 'transparent';
    ctx.drawImage(pawPic, x - w / 2, y - hh / 2, w, hh);
    ctx.restore();
    return;
  }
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
// ---------------------------------------------------------------- lessons: the move is shown on the paw's arc
// scene.lesson: { hand: 'now' (the move is shown at once) | 'late' (after a wrong try or a while), marks: the degrees along the arc }
const LESSON_LATE = 7;                                // seconds before 'late' helps by itself
/** The step the hand is for: when it began and the mistakes until then. */
let lessonStep = { key: '', t0: 0, mistakes: 0 };
/** The angles that are right now: a task's, or the ones that land on the goal the events wait for. Null: nothing to show. */
function lessonAngles() {
  const k = sim?.kitten;
  if (!(scene.lesson || asGame) || !k || room || freePlay || sim.done) return null;
  if (taskRun) return taskRun.phase === 'answer' ? { key: 't' + taskRun.index, range: angleRange(taskRun.task.cond) } : null;
  const goal = flow?.waiting?.branches.find((b) => b.event?.kind === 'goal')?.event.id || k.current?.();
  const e = goal && sim.bodies.find((x) => x.placed.id === goal);
  if (!e || k.jump) return null;
  // the angle whose jump, always this strong, comes down in the middle of the goal; too far: the longest jump that way
  const p = k.pos();
  const at = e.body.getPosition();
  const dx = at.x - p.x / PPM;
  const it = itemOf(e.placed);
  const up = (p.y + k.R) / PPM - at.y + (it.h * itemScale(it, e.placed).ky) / 2 / PPM;
  const g = scene.gravity ?? 14;
  const v2 = jumpSpeed() ** 2;
  const root = v2 * v2 - g * (g * dx * dx + 2 * up * v2);
  const a = root < 0 ? 45 : deg(Math.atan((v2 + Math.sqrt(root)) / (g * Math.max(0.05, Math.abs(dx)))));
  const angle = dx < 0 ? 180 - a : a;
  return { key: goal, range: [angle - 6, angle + 6] };
}
/** What the lesson shows now: the right angles, or null. */
function lessonHelp() {
  const right = lessonAngles();
  if (!right) return null;
  if (lessonStep.key !== right.key) lessonStep = { key: right.key, t0: time, mistakes: taskMistakes + flowMisses };
  const tries = taskMistakes + flowMisses - lessonStep.mistakes;
  if (!scene.lesson) return tries >= (taskRun ? 2 : 3) ? right.range : null;      // a level: only when the child is stuck
  if (scene.lesson.hand === 'late' && taskMistakes + flowMisses === lessonStep.mistakes && time - lessonStep.t0 < LESSON_LATE) return null;
  return right.range;
}
/** On the arc, under the paw: the part with the right angles in orange, and the degrees along it. */
function drawLessonArc(p, s, k) {
  if (!(scene.lesson || asGame) || room) return;
  const phi = (angle) => -(angle / 90 - 1) * p.max;   // on the canvas y goes down
  const range = lessonHelp();
  if (range) {
    ctx.save();
    ctx.shadowColor = 'transparent';
    ctx.beginPath();
    ctx.arc(s(p.cx), s(p.cy), s(p.r), phi(range[1]), phi(range[0]));
    ctx.lineCap = 'round';
    ctx.lineWidth = (15 + 2 * Math.sin(time * 4)) * k;
    ctx.strokeStyle = goColour();
    ctx.stroke();
    ctx.restore();
  }
  if (!scene.lesson?.marks) return;
  const now = aim ? aim.angle : null;
  ctx.save();
  ctx.shadowColor = 'transparent';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const label = (angle, text, size, dark) => {
    const q = pawAt(angle);
    ctx.font = `800 ${size * k}px system-ui, sans-serif`;
    const w = ctx.measureText(text).width + 14 * k;
    const x = s(q.x) + (PAW.knob + 8) * k;
    const y = clamp(s(q.y), s(p.cy) - (PHONE.h / 2 - 18) * k, s(p.cy) + (PHONE.h / 2 - 18) * k);
    ctx.beginPath();
    ctx.roundRect(x, y - size * 0.8 * k, w, size * 1.6 * k, size * 0.8 * k);
    ctx.fillStyle = dark ? goColour() : 'rgba(255,253,248,.92)';
    ctx.fill();
    ctx.fillStyle = dark ? '#fff' : '#583914';
    ctx.fillText(text, x + w / 2, y + size * 0.05 * k);
  };
  for (const a of [0, 45, 90, 135, 180]) if (now === null || Math.abs(a - now) > 18) label(a, a + '°', 14, false);
  if (now !== null) label(now, now + '°', 24, true);
  ctx.restore();
}
/** A hand that takes the paw, drags it to the right angle and lets go, over and over, until the child takes the paw. */
function drawLessonHand(dpr) {
  if (aim) return;
  const range = lessonHelp();
  if (!range) return;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const t = calm ? 1.7 : (time - lessonStep.t0) % 2.9;
  const go = clamp((t - 0.5) / 1, 0, 1);
  const eased = go * go * (3 - 2 * go);
  const goal = (range[0] + range[1]) / 2;
  const q = pawAt(pawAngle + (goal - pawAngle) * eased);
  const alpha = Math.min(clamp(t / 0.3, 0, 1), clamp((2.4 - t) / 0.4, 0, 1));
  if (alpha <= 0) return;
  const k = q.k * dpr;
  const press = t < 0.35 ? 1.25 - 0.25 * (t / 0.35) : t > 1.9 ? 1 + 0.25 * clamp((t - 1.9) / 0.3, 0, 1) : 1;
  const x = q.x * dpr;
  const y = q.y * dpr;
  ctx.save();
  ctx.globalAlpha = alpha * 0.55;
  const pic = img(hud().paw);
  if (pic && go > 0) { const w = PAW.knob * k * 2.2; const hh = (w * pic.naturalHeight) / pic.naturalWidth; ctx.drawImage(pic, x - w / 2, y - hh / 2, w, hh); }
  ctx.globalAlpha = alpha;
  // the hand (Lucide's pointer, its finger's tip at 8, 2): white with a dark edge
  ctx.translate(x + 4 * k, y + 2 * k);
  ctx.scale(2.6 * k * press, 2.6 * k * press);
  ctx.translate(-8, -2);
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.shadowColor = 'rgba(40,20,20,.35)';
  ctx.shadowBlur = 6 * k;
  ctx.fillStyle = '#fff';
  ctx.fill(HAND_FILL);
  ctx.shadowColor = 'transparent';
  ctx.lineWidth = 1.7;
  ctx.strokeStyle = '#4d2a44';
  ctx.stroke(HAND_FILL);
  ctx.restore();
}
const HAND_FILL = new Path2D('M10 9.5V4a2 2 0 0 0-4 0v11.5l-1.18-1.18a2 2 0 0 0-2.83 2.82l3.6 3.6C7.5 21.14 9.2 22 12 22h2a8 8 0 0 0 8-8v-3a2 2 0 0 0-4 0v-1a2 2 0 0 0-4 0V9a2 2 0 0 0-4 0z');
/** A drag on the scene while playing moves the camera; a press without moving is a click (pets the kitten). */
/** @type {null | { sx: number, sy: number, cx: number, cy: number, moved: boolean, pt: any }} */
let playPan = null;
/** Where a finger took the kitten to aim from it; the angle is from the kitten to the finger. */
/** @type {null | { x: number, y: number, sx: number, sy: number }} */
let pull = null;
function pullTo(k, pt) {
  const p = k.pos();
  const [dx, up] = [pt.x - p.x, p.y - pt.y];
  if (Math.hypot(dx, up) < k.R * 1.5) { aim = null; return; }      // back on the kitten: no jump
  const angle = up <= 0 ? (dx >= 0 ? 0 : 180) : Math.round(deg(Math.atan2(up, dx)));
  if (!aim || Math.floor(angle / 5) !== Math.floor(aim.angle / 5)) sfx('tick', angle / 180);
  aim = { angle };
}
function playPointerDown(e) {
  const k = /** @type {any} */ (sim?.kitten);
  if (!k) return;
  endIntroPan();
  const pt = stagePoint(e);
  if (room?.editing) { roomPointerDown(e, pt); return; }
  // the paw, or anywhere along its arc: drag it up for bigger angles, down for smaller; letting go jumps
  const paw = pawAt(pawAngle);
  const hasPaw = !!controlOf('paw');
  const onKnob = hasPaw && Math.hypot(pt.sx - paw.x, pt.sy - paw.y) < PAW.knob * paw.k * 1.4;
  const onArc = hasPaw && Math.abs(Math.hypot(pt.sx - paw.cx, pt.sy - paw.cy) - paw.r) < 18 * paw.k && Math.abs(Math.atan2(paw.cy - pt.sy, pt.sx - paw.cx)) < paw.max + 0.15;
  if (onKnob || onArc) {
    aim = { angle: onKnob ? pawAngle : angleAt(pt.sx, pt.sy) };
    canvas.setPointerCapture(e.pointerId);
    // the camera glides back to the kitten
    cam.free = false;
    cam.follow = true;
    return;
  }
  // or from the kitten itself: pulled towards where it should jump (a tap without a pull pets it)
  const kp = k.pos();
  if (asGame && hasPaw && Math.hypot(pt.x - kp.x, pt.y - kp.y) < k.R * 2) {
    pull = pt;
    canvas.setPointerCapture(e.pointerId);
    return;
  }
  playPan = { sx: pt.sx, sy: pt.sy, cx: cam.x, cy: cam.y, moved: false, pt };
  canvas.setPointerCapture(e.pointerId);
  // in the room, a finger held still moves things: the thing under it is picked up at once
  if (room) {
    clearTimeout(room.hold);
    room.hold = window.setTimeout(() => {
      if (!playPan || playPan.moved || !room) return;
      playPan = null;
      editRoom(true);
      roomPointerDown(e, pt);
    }, ROOM_HOLD_MS);
  }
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
    bubbles.push({ who: speaker.id, text, at: playTime });
    return;
  }
  if (room && roomThingAt(pt)?.placed.room === CHEST) { pickInRoom(CHEST); return; }
  const p = k.pos();
  if (k.idleT > 12) { k.idleT = 0; k.setEmote('surprised', 0.6); sfx('wake'); return; }
  if (Math.hypot(pt.x - p.x, pt.y - (p.y - 8)) < k.R * 1.4) { k.pet(); return; }
  laserJump(k, pt);
}
function playPointerMove(e) {
  const pt = stagePoint(e);
  if (roomDrag) { roomPointerMove(pt, e); return; }
  if (room?.editing && roomFingers.has(e.pointerId)) roomFingers.set(e.pointerId, pt);
  if (pull) { if (sim?.kitten) pullTo(sim.kitten, pt); return; }
  if (aim) {
    const a = angleAt(pt.sx, pt.sy);
    if (Math.floor(a / 5) !== Math.floor(aim.angle / 5)) sfx('tick', a / 180);   // a soft click every 5°, higher up the arc sounds higher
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
function playPointerUp(e) {
  const k = /** @type {any} */ (sim?.kitten);
  if (room) clearTimeout(room.hold);
  if (roomDrag) { roomPointerUp(e); return; }
  if (e) roomFingers.delete(e.pointerId);
  if (room?.editing && playPan) { const p = playPan; playPan = null; if (!p.moved) pickInRoom(null); return; }
  if (playPan) { const p = playPan; playPan = null; if (!p.moved) playClick(p.pt); return; }
  if (pull) { const from = pull; pull = null; if (!aim) { if (k) playClick(from); return; } }
  if (!aim || !k) return;
  pawAngle = aim.angle;
  aim = null;
  // while there are tasks the paw answers the helper; the helper moves the kitten
  answerOrJump(k, controlOf('paw'));
}
/** A control's jump at the paw's angle; while the tasks run, an answer (only from a control used for tasks). */
function answerOrJump(k, c) {
  if (taskRun) {
    if (!c?.tasks) return;
    if (taskRun.phase === 'answer') {
      const correct = taskRun.answer(pawAngle);
      if (!correct) { taskMistakes += 1; k.setEmote('sad', 1.4); }
      sayMood = correct ? 'right' : 'wrong';
      sfx(correct ? 'right' : 'wrong');
    }
    runTasks();
    return;
  }
  k.jumpAt(pawAngle, jumpSpeed());
}
/** The arrow keys while playing: ← and → held walk the kitten, the jump key jumps at the control's angle the way it faces. */
const keysHeld = { left: false, right: false };
function playKey(e) {
  const c = /** @type {any} */ (controlOf('keys'));
  const k = /** @type {any} */ (sim?.kitten);
  if (!c || !k) return false;
  if (e.key === 'ArrowLeft') keysHeld.left = true;
  else if (e.key === 'ArrowRight') keysHeld.right = true;
  else if (e.key === (c.jumpKey ?? ' ')) {
    if (!e.repeat && !taskRun) { const a = c.jumpAngle ?? 60; k.jumpAt(k.face > 0 ? a : 180 - a, jumpSpeed()); }
  } else return false;
  return true;
}
window.addEventListener('keyup', (e) => {
  if (e.key === 'ArrowLeft') keysHeld.left = false;
  if (e.key === 'ArrowRight') keysHeld.right = false;
});
window.addEventListener('blur', () => { keysHeld.left = keysHeld.right = false; });
/** The laser: a tap on the scene; the kitten jumps to land there, like to a task point. */
let laserMark = null;
function laserJump(k, pt) {
  const c = /** @type {any} */ (controlOf('laser'));
  if (!c || taskRun) return false;
  const p = k.pos();
  const dx = (pt.x - p.x) / PPM;
  const up = (p.y - (pt.y - k.R)) / PPM;
  const j = solveJump(dx >= 0 ? 60 : 120, dx, up, scene.gravity ?? 14, [5, 175], c.reach !== false ? jumpSpeed() : 22);
  if (c.showPoint !== false) laserMark = { x: pt.x, y: pt.y, t: playTime, ok: !!j };
  if (j) k.jumpAt(j.angle, j.speed);
  else sfx('miss');
  return true;
}
/** Where the laser was tapped: a red point with a ring, fading. */
function drawLaserMark() {
  if (!laserMark) return;
  const age = playTime - laserMark.t;
  if (age > 0.9) { laserMark = null; return; }
  const f = 1 - age / 0.9;
  ctx.save();
  ctx.globalAlpha = f;
  ctx.fillStyle = laserMark.ok ? '#ff2d55' : '#999';
  ctx.beginPath();
  ctx.arc(laserMark.x, laserMark.y, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = ctx.fillStyle;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(laserMark.x, laserMark.y, 8 + age * 30, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

// ---------------------------------------------------------------- the kitten's room: a scene played freely, with the child's things in it
/** How long a finger is held still before the things can be moved (ms). */
const ROOM_HOLD_MS = 550;
/** The room while it is open: back (to the screen it came from), moving things or not, the picked thing, the hold timer, the buttons. */
/** @type {null | { back: () => void, editing: boolean, selected: string | null, hold: number, hud: ReturnType<typeof roomHud> }} */
let room = null;
/** The room thing being dragged while things are moved: its body and where the finger holds it. */
/** turn: it is turned by its handle; twist: by two fingers (a0 the fingers' angle, b0 the thing's at the start) */
/** @type {null | { e: any, dx: number, dy: number, sx: number, sy: number, moved: boolean, turn?: boolean, twist?: boolean, a0?: number, b0?: number }} */
let roomDrag = null;
/** The fingers on the screen while moving things (pointer id → stage point): two of them turn the picked thing. */
const roomFingers = new Map();
/** The turning handle: this far above the picked thing's frame (screen pixels), this big. */
const ROOM_HANDLE = { gap: 30, r: 18 };   // big enough for a child's finger (with the 8 px around it)
/** The kittens the child can choose, in the library's order; the first few are open, the others open as levels are passed. */
function gameKittens() {
  const frames = (ch, id) => (stateOf(ch, id)?.frames || []).map(dataUrl);
  return library.characters.filter(choosable).map((ch, i) => ({ id: ch.id, name: ch.name, fps: stateOf(ch, 'idle')?.fps || 8, need: kittenNeed(i),
    idle: frames(ch, stateOf(ch, 'idle') ? 'idle' : ch.defaultState) }));
}
/** The game's small pictures for buttons (HTML, or a picture's url for the fish). */
const gameIcons = () => ({ gear: ICONS.settings, store: ICONS.store, bag: ICONS.backpack, lock: ICONS.lock, map: ICONS.map, next: ICONS['arrow-right'], learn: ICONS['graduation-cap'],
  fish: dataUrl(FISH_ART) });
const passedLevels = () => campaignLevels().filter((l) => l.stars > 0).length;
/** What is sold for the room, with its picture. */
function roomItems() {
  return ROOM_ITEMS.flatMap((item) => {
    const asset = library.items.find((entry) => entry.id === item.item);
    return asset?.image ? [{ ...item, image: dataUrl(asset.image) }] : [];
  });
}
/**
 * The child's things as the room's placed things: each where it was left (scene points), the chest too. A place kept from
 * the old room (% of the screen) is turned into scene points, standing on the floor.
 */
function roomThings() {
  const floor = scene.solids.find((s) => s.id === 'pod')?.points?.[0]?.[1] ?? scene.h - 90;
  const thing = (id, itemId, at) => {
    const it = library.items.find((x) => x.id === itemId);
    if (!it || !at) return null;
    const placed = { id: 'room-' + id, item: itemId, x: 0, y: 0, angle: 0, scale: 1, flip: false, pinned: false, target: false, room: id };
    if (at.pt) Object.assign(placed, { x: at.x, y: at.y, angle: at.angle || 0 });
    else Object.assign(placed, { x: round(clamp(at.x, 4, 96) * scene.w / 100), y: round(floor - (it.h * itemScale(it, placed).ky) / 2) });
    return placed;
  };
  return [
    ...ROOM_ITEMS.filter((i) => campaignProgress.owned(i.id)).map((i) => thing(i.id, i.item, campaignProgress.placed(i.id))),
    thing(CHEST, ROOM_CHEST_ITEM, campaignProgress.chestAt()),
  ].filter(Boolean);
}
/** Where the room's things are now (they fall, the kitten pushes them): kept for the next time. */
function saveRoom() {
  if (!room || !sim) return;
  for (const e of sim.bodies) {
    const id = e.placed.room;
    if (!id) continue;
    const p = e.body.getPosition();
    const at = { x: round(p.x * PPM), y: round(p.y * PPM), angle: round(((deg(e.body.getAngle()) % 360) + 540) % 360 - 180), pt: true };
    if (id === CHEST) campaignProgress.moveChest(at); else campaignProgress.place(id, at);
  }
}
/** The room's world built again with the things as they are kept (after one is put in or away, or another kitten), the kitten where it was. */
function rebuildRoom(change = () => {}) {
  if (!room) return;
  saveRoom();
  change();
  const k = sim?.kitten;
  const at = k ? k.pos() : null;
  const view = { x: cam.x, y: cam.y };
  const start = scene.kitten;
  scene.placed = [...scene.placed.filter((p) => !p.room), ...roomThings()];
  if (at) scene.kitten = { ...start, x: round(at.x), y: round(at.y) };
  buildLevel();
  roomUnbreakable();
  scene.kitten = start;
  Object.assign(cam, view);
  clampCam();
  room.hud.update({ selected: room.selected });
}
/** Opens the room, the game's home: onMap, onSettings and onLesson go to those screens; hello is said instead of the usual tip; opened: the panel open at once. */
async function openRoom({ onMap, onSettings, onLesson, hello, opened }) {
  if (mode === 'play') stopPlay();
  if (scene.id !== ROOM_SCENE) await openScene(ROOM_SCENE);
  if (scene.id !== ROOM_SCENE) return false;
  // the room's buttons are made like the game's screens: html is an icon's markup
  const make = (tag, { html, ...attrs } = {}, ...kids) => { const e = h(tag, attrs, ...kids); if (html) e.innerHTML = html; return e; };
  const hud = roomHud(make, {
    kittens: gameKittens(), icons: gameIcons(), progress: campaignProgress, items: roomItems(),
    tools: ROOM_TOOLS.map((t) => ({ ...t, image: dataUrl(t.image) })), passed: passedLevels,
    kitten: () => gameKittens().find((k) => k.id === sim?.kitten?.ch?.id) || null,
    mapArt: dataUrl(WORLD_ART), opened,
    onMap: () => leaveRoom(onMap),
    onSettings: () => leaveRoom(onSettings),
    onLesson: (id) => leaveRoom(() => onLesson(id)),
    onKitten: (id) => { gameScreens?.setKitten(id); ownKitten = id; sfx('pet'); rebuildRoom(); },
    onEdit: () => editRoom(true),
    onDone: () => editRoom(false),
    onPutIn: (item) => {
      // in the middle of what is seen, up high: it falls when the moving ends
      rebuildRoom(() => { if (!campaignProgress.placed(item.id)) campaignProgress.place(item.id, { x: round(cam.x + cam.w / 2), y: round(cam.y + cam.h * 0.3), angle: 0, pt: true }); });
      pickInRoom(item.id);
    },
    onPutAway: (id) => { room && (room.selected = null); rebuildRoom(() => campaignProgress.place(id, null)); },
  });
  room = { editing: false, selected: null, hold: 0, hud };
  scene.placed = [...scene.placed.filter((p) => !p.room), ...roomThings()];
  startPlay(true);
  if (mode !== 'play') { room = null; return false; }
  roomUnbreakable();
  $('[data-app]').classList.add('room');
  document.body.append(hud.node);
  hud.update({}, hello || (campaignProgress.learned(LESSONS[0].id) ? 'Задръж пръст върху стаята, за да местиш нещата.' : 'За първи път тук? Докосни шапката горе и се научи да играеш.'));
  return true;
}
/** Leaves the room for another screen of the game. */
function leaveRoom(to) {
  stopPlay();
  to();
}
/** The room is closed (play stops): its things kept where they are, its buttons gone. */
function closeRoom() {
  if (!room) return;
  saveRoom();
  clearTimeout(room.hold);
  room.hud.node.remove();
  room = null;
  roomDrag = null;
  $('[data-app]').classList.remove('room');
}
/** Moving things starts (the room stands still) or ends (they fall where they were put). */
function editRoom(on) {
  if (!room || room.editing === on) return;
  room.editing = on;
  room.selected = null;
  roomFingers.clear();
  roomDrag = null;
  aim = null;
  keysHeld.left = keysHeld.right = false;
  if (on) sfx('tick');
  else { roomUnbreakable(); for (const e of sim?.bodies || []) e.body.setAwake(true); saveRoom(); }
  room.hud.update({ editing: on, selected: null });
}
/** A thing picked in the room (its id, CHEST, or none). */
function pickInRoom(id) {
  if (!room) return;
  room.selected = id;
  room.hud.update({ selected: id });
}
/** The topmost room thing under a point: inside its picture's box, turned with it. */
function roomThingAt(pt) {
  for (const e of [...(sim?.bodies || [])].reverse()) {
    if (!e.placed.room) continue;
    const p = e.body.getPosition();
    const a = e.body.getAngle();
    const { kx, ky } = itemScale(e.item, e.placed);
    const dx = pt.x - p.x * PPM;
    const dy = pt.y - p.y * PPM;
    const lx = dx * Math.cos(a) + dy * Math.sin(a);
    const ly = -dx * Math.sin(a) + dy * Math.cos(a);
    if (Math.abs(lx) <= (e.item.w * Math.abs(kx)) / 2 && Math.abs(ly) <= (e.item.h * ky) / 2) return e;
  }
  return null;
}
/** The picked thing of the room while moving things (its body), if any. */
const roomPicked = () => (room?.selected && sim?.bodies.find((e) => e.placed.room === room.selected)) || null;
/** The picked thing's middle and its turning handle (scene points): above its frame, turned with it. */
function roomHandle(e) {
  const p = e.body.getPosition();
  const a = e.body.getAngle();
  const up = (e.item.h * itemScale(e.item, e.placed).ky) / 2 + 4 + ROOM_HANDLE.gap / T.z;
  return { cx: p.x * PPM, cy: p.y * PPM, x: p.x * PPM + up * Math.sin(a), y: p.y * PPM - up * Math.cos(a) };
}
/** An angle near upright, on its side or upside down snaps to it (radians in, radians out). */
function snapTurn(a) {
  const quarter = Math.PI / 2;
  const near = Math.round(a / quarter) * quarter;
  return Math.abs(a - near) < rad(7) ? near : a;
}
function turnThing(e, angle) {
  e.body.setTransform(e.body.getPosition(), snapTurn(angle));
  e.body.setLinearVelocity({ x: 0, y: 0 });
  e.body.setAngularVelocity(0);
}
/** While moving things: the picked thing's handle turns it, a second finger twists it, a press on a thing takes it, elsewhere the camera moves. */
function roomPointerDown(e, pt) {
  try { canvas.setPointerCapture(e.pointerId); } catch { /* the finger is already up */ }
  roomFingers.set(e.pointerId, pt);
  const picked = roomPicked();
  if (picked && roomFingers.size === 2) {
    const [a, b] = [...roomFingers.values()];
    playPan = null;
    roomDrag = { e: picked, dx: 0, dy: 0, sx: pt.sx, sy: pt.sy, moved: true, twist: true, a0: Math.atan2(b.y - a.y, b.x - a.x), b0: picked.body.getAngle() };
    return;
  }
  if (picked) {
    const hd = roomHandle(picked);
    if (Math.hypot(pt.x - hd.x, pt.y - hd.y) < (ROOM_HANDLE.r + 8) / T.z) {
      roomDrag = { e: picked, dx: 0, dy: 0, sx: pt.sx, sy: pt.sy, moved: true, turn: true };
      return;
    }
  }
  const hit = roomThingAt(pt);
  if (!hit) { playPan = { sx: pt.sx, sy: pt.sy, cx: cam.x, cy: cam.y, moved: false, pt }; return; }
  const p = hit.body.getPosition();
  roomDrag = { e: hit, dx: p.x * PPM - pt.x, dy: p.y * PPM - pt.y, sx: pt.sx, sy: pt.sy, moved: false };
  pickInRoom(hit.placed.room);
}
function roomPointerMove(pt, ev) {
  const d = /** @type {any} */ (roomDrag);
  if (ev && roomFingers.has(ev.pointerId)) roomFingers.set(ev.pointerId, pt);
  if (d.twist) {
    if (roomFingers.size < 2) return;
    const [a, b] = [...roomFingers.values()];
    turnThing(d.e, d.b0 + Math.atan2(b.y - a.y, b.x - a.x) - d.a0);
    return;
  }
  if (d.turn) {
    const p = d.e.body.getPosition();
    turnThing(d.e, Math.atan2(pt.y - p.y * PPM, pt.x - p.x * PPM) + Math.PI / 2);
    return;
  }
  if (!d.moved && Math.hypot(pt.sx - d.sx, pt.sy - d.sy) < 4) return;
  d.moved = true;
  const x = clamp(pt.x + d.dx, 0, scene.w);
  const y = clamp(pt.y + d.dy, 0, scene.h);
  d.e.body.setTransform({ x: x / PPM, y: y / PPM }, d.e.body.getAngle());
  d.e.body.setLinearVelocity({ x: 0, y: 0 });
  d.e.body.setAngularVelocity(0);
}
function roomPointerUp(ev) {
  if (ev) roomFingers.delete(ev.pointerId);
  // one finger of a twist lifted: the other does nothing more until it is lifted too
  if (roomDrag?.twist && roomFingers.size) return;
  roomDrag = null;
  saveRoom();
}
/**
 * In the room a thing breaks only from the kitten: after it is built or moved by hand it cannot break (it may fall from
 * where the child put it), and the kitten's touch makes it breakable again (pushed off, it breaks where it falls).
 */
function roomUnbreakable() {
  for (const e of sim?.bodies || []) {
    const ud = e.body.getUserData();
    if (!e.placed.room || !ud) continue;
    ud.canBreak ??= !!ud.breakable;
    ud.breakable = false;
  }
}
function roomTouched(id) {
  const ud = sim?.bodies.find((e) => e.placed.id === id)?.body.getUserData();
  if (ud?.canBreak) ud.breakable = true;
}
/** A thing of the room broke: it is gone, from the room and the inventory. */
function roomBroke(id) {
  const placed = scene.placed.find((p) => p.id === id);
  const item = placed?.room && ROOM_ITEMS.find((i) => i.id === placed.room);
  if (!item) return;
  campaignProgress.breakItem(item);
  room?.hud.update({}, `„${item.label}“ се счупи!`);
}
/** While moving things: a dashed frame around each thing of the room, the picked one in orange. */
function drawRoomEdit() {
  if (!room || !sim) return;
  ctx.save();
  for (const e of sim.bodies) {
    if (!e.placed.room) continue;
    const p = e.body.getPosition();
    const { kx, ky } = itemScale(e.item, e.placed);
    const w = e.item.w * Math.abs(kx);
    const hh = e.item.h * ky;
    const picked = e.placed.room === room.selected;
    ctx.save();
    ctx.translate(p.x * PPM, p.y * PPM);
    ctx.rotate(e.body.getAngle());
    ctx.setLineDash([8 / T.z, 6 / T.z]);
    ctx.lineWidth = (picked ? 3 : 2) / T.z;
    ctx.strokeStyle = picked ? goColour() : 'rgba(255,255,255,.85)';
    ctx.strokeRect(-w / 2 - 4, -hh / 2 - 4, w + 8, hh + 8);
    ctx.restore();
    if (picked) drawTurnHandle(e);
  }
  ctx.restore();
}
/** The picked thing's turning handle: a stick up from its frame and a round button with a turning arrow. */
function drawTurnHandle(e) {
  const hd = roomHandle(e);
  const r = ROOM_HANDLE.r / T.z;
  const a = e.body.getAngle();
  const top = (e.item.h * itemScale(e.item, e.placed).ky) / 2 + 4;
  ctx.save();
  ctx.setLineDash([]);
  ctx.strokeStyle = goColour();
  ctx.lineWidth = 3 / T.z;
  ctx.beginPath();
  ctx.moveTo(hd.cx + top * Math.sin(a), hd.cy - top * Math.cos(a));
  ctx.lineTo(hd.x - r * Math.sin(a), hd.y + r * Math.cos(a));
  ctx.stroke();
  ctx.fillStyle = '#fff8ec';
  ctx.beginPath();
  ctx.arc(hd.x, hd.y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // the turning arrow: most of a circle and its head
  const ar = r * 0.52;
  ctx.lineWidth = 2.4 / T.z;
  ctx.strokeStyle = '#9a5a1c';
  ctx.beginPath();
  ctx.arc(hd.x, hd.y, ar, -Math.PI * 0.35, Math.PI * 1.25);
  ctx.stroke();
  const ex = hd.x + ar * Math.cos(-Math.PI * 0.35);
  const ey = hd.y + ar * Math.sin(-Math.PI * 0.35);
  const s = r * 0.38;
  ctx.fillStyle = '#9a5a1c';
  ctx.beginPath();
  ctx.moveTo(ex + s, ey - s * 0.2);
  ctx.lineTo(ex - s * 0.4, ey - s * 0.9);
  ctx.lineTo(ex - s * 0.1, ey + s * 0.7);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function stepPlay(dt) {
  if (!sim?.kitten || room?.editing) return;
  const k = sim.kitten;
  const steps = Math.max(1, Math.round(dt * 120));
  for (let i = 0; i < steps; i++) {
    const run = controlOf('keys') && !taskRun ? (keysHeld.right ? 1 : 0) - (keysHeld.left ? 1 : 0) : 0;
    k.step(1 / 120, { run });
    for (const kk of sim.kittens) if (kk !== k) kk.step(1 / 120, {}, false);
    sim.update(1 / 120);
  }
  for (const kk of sim.kittens) if (kk.events.some((ev) => ev.type === 'jump')) startDepthJump(kk);
  stepDepth(dt);
  const events = sim.kittens.flatMap((kk) => kk.events.splice(0).filter((ev) => !kk.npc || ev.type === 'land').map((ev) => ({ ...ev, who: kk.key })));
  if (room) for (const ev of events) { if (ev.type === 'touch') roomTouched(ev.id); if (ev.type === 'break') roomBroke(ev.id); }
  if (freePlay && !room) {
    for (const ev of events) if (ev.type === 'touch') touchedThings.add(ev.id);
    for (const ev of events) {
      if ((ev.type === 'knock' || ev.type === 'break') && touchedThings.has(ev.id) && campaignProgress.reward(scene.id, ev.id)) renderCoins();
    }
  }
  stepFlow(dt, events);
  stepTasks();
  stepSoft(dt, events);
  for (const ev of events) {
    if (ev.type === 'land') { puff(ev.x, ev.y, Math.round(clamp(ev.impact, 2, 8)), clamp(ev.impact / 5, 0.5, 1.6)); sfx('land', ev.impact / 8, ev.onKind === 'cloth' ? 'soft' : soundOf(ev.on)); }
    if (ev.type === 'jump') { puff(ev.x, ev.y, 4, 0.7); sfx('jump', (ev.power - 5) / 12); }
    if (ev.type === 'knock') sfx('knock', ev.power / 7, soundOf(ev.id));
    if (ev.type === 'success') {
      sfx('star');
      burst('heart', ev.x, ev.y, 6);
      burst('star', ev.x, ev.y - 30, 6);
      renderStars();
      // a flow with a "done" box ends the level itself; otherwise enough stars do
      if (!hasDone(scene.flow) && sim.stars.need && k.won.size >= sim.stars.need) finishLevel();
    }
    if (ev.type === 'pet') { burst('heart', ev.x, ev.y, 4); sfx('pet'); }
    if (ev.type === 'break') { puff(ev.x, ev.y, 10, 1.3); sfx('break', 0.8, soundOf(ev.id)); }
    if (ev.type === 'fall') { puff(ev.x, ev.y, 4, 0.6); sfx('fall'); }
    if (ev.type === 'lost') { renderStars(); sfx('lost'); }
    if (ev.type === 'bonus') { burst('star', ev.x, ev.y + 20, 8); puff(ev.x, ev.y, 6, 0.8); renderStars(); sfx('bonus'); }
    if (ev.type === 'miss' && !taskRun) { flowMisses += 1; sfx('miss'); }
  }
  if (stepIntroPan()) return;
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
/** What the placed thing with this id sounds like (its item's "Sounds like"); the floor and the lines are wood. */
function soundOf(id) {
  return itemOf(scene.placed.find((p) => p.id === id) || {})?.sound || 'wood';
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
// Distances are in metres from the scene: minus behind it, plus in front of it, towards the camera. The camera is
// CAMERA_M in front of the scene, so a thing dist metres away moves CAMERA_M / (CAMERA_M - dist) as fast as the scene:
// 18 m behind about a tenth (the sky), 3 m behind 0.4, half a metre in front 1.33.
const CAMERA_M = 2;
const NEAREST_M = 1.5;                  // nearer than that, a thing would rush past
const depthAt = (dist) => CAMERA_M / (CAMERA_M - Math.min(dist, NEAREST_M));
const distAt = (d) => CAMERA_M * (1 - 1 / d);
/** A distance as the editor writes it: "−3 m", "+0.4 m". */
const metres = (dist) => `${dist > 0 ? '+' : dist < 0 ? '−' : ''}${round(Math.abs(dist), 2)} m`;
/** A distance rounded to what a hand can set: finer near the scene. */
const roundDist = (dist) => { const s = Math.abs(dist) < 2 ? 0.05 : Math.abs(dist) < 10 ? 0.5 : 1; return round(Math.round(dist / s) * s, 2); };

/** How far depth d moves a thing at x while playing. 1 is the scene itself; less is farther away and moves slower,
 *  more is nearer and moves faster. Sideways it is exactly where it was placed when the camera is centred on it;
 *  up and down, when the camera is as high as its start frame (so a pot on the floor stays on the floor). */
function parallax(d, x) {
  if (d === 1) return { x: 0, y: 0 };
  if (mode === 'play') return { x: (cam.x + cam.w / 2 - x) * (1 - d), y: (cam.y - cameraOf().y) * (1 - d) };
  // editing: everything is where it was placed, unless the camera is being moved in the view from above
  return { x: depthPreview ? (depthPreview.x - x) * (1 - d) : 0, y: 0 };
}

// ---------------------------------------------------------------- the view from above: how far everything is
// Top to bottom: as far as the sky (depth 0), the scene (1: the kitten and the physics), near the camera (DEPTH_NEAR).
// A thing's depth is how fast it moves compared with the scene; up here that is how far away it is.
const depthBox = $('[data-depth]');
const depthCanvas = /** @type {HTMLCanvasElement} */ ($('[data-depth-canvas]'));
const dctx = /** @type {CanvasRenderingContext2D} */ (depthCanvas.getContext('2d'));
const DEPTH_NEAR = 2;
/** The camera moved by hand in the view from above: its middle, in scene pixels (the scene shows the parallax for it). */
/** @type {null | { x: number }} */
let depthPreview = null;
/** @type {null | { row: any, dy: number } | { camera: true }} */
let depthDrag = null;

function toggleDepthView(on = depthBox.hidden) {
  depthBox.hidden = !on;
  depthDock.classList.toggle('open', on);
  try { localStorage.setItem('ak-editor-topview', on ? '1' : ''); } catch { /* fine */ }
  depthPreview = null;
  depthDrag = null;
  // open next to the scene's name, it goes up over the room above the scene; not enough room: the scene moves down
  if (on && !topViewAt && mode !== 'play') {
    const room = -view.y * view.z;                       // the scene's top on the screen
    const need = 52 + depthBox.offsetHeight + 8 + 34;    // under the bars: the panel, 8 px, then the name's row
    if (room < need) { view.y = -need / view.z; view.touched = true; }
  }
}
const depthDock = $('[data-depth-dock]');
/** Where the top view's button was dragged to (its top left, in the stage's pixels); null: next to the scene's name. */
let topViewAt = null;
try { topViewAt = JSON.parse(localStorage.getItem('ak-editor-topview-at') || 'null'); } catch { /* none */ }
function placeTopView() {
  depthDock.style.setProperty('--dock-w', Math.round(CAMERA.w * T.z) + 'px');
  const x = topViewAt ? topViewAt.x : Math.max(8, -T.x * T.z) + sceneLabel.offsetWidth + 8;
  const y = topViewAt ? topViewAt.y : Math.max(52, -T.y * T.z - 34) + 2;   // level with the name
  depthDock.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;   // the panel opens above it (CSS)
}
// dragged by its button or its head; a click that did not move opens or closes it
{
  const head = $('[data-depth-head]');
  let drag = null;
  let moved = false;
  head.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const r = depthDock.getBoundingClientRect();
    drag = { dx: e.clientX - r.left, dy: e.clientY - r.top, x0: e.clientX, y0: e.clientY };
    moved = false;
  });
  window.addEventListener('pointermove', (e) => {
    if (!drag || (!moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 4)) return;
    moved = true;
    const s = $('[data-stage]').getBoundingClientRect();
    topViewAt = { x: clamp(Math.round(e.clientX - s.left - drag.dx), 0, s.width - 60), y: clamp(Math.round(e.clientY - s.top - drag.dy), 0, s.height - 30) };
    placeTopView();
  });
  window.addEventListener('pointerup', () => {
    if (drag && moved) try { localStorage.setItem('ak-editor-topview-at', JSON.stringify(topViewAt)); } catch { /* fine */ }
    drag = null;
  });
  // the click after a drag does not toggle it
  head.addEventListener('click', (e) => { if (moved) { e.stopPropagation(); moved = false; } }, true);
  head.addEventListener('dblclick', (e) => {
    if (/** @type {HTMLElement} */ (e.target).closest('button')) return;
    topViewAt = null;
    try { localStorage.removeItem('ak-editor-topview-at'); } catch { /* fine */ }
    placeTopView();
  });
  // open again if it was open last time, like the panels under the scene
  try { if (localStorage.getItem('ak-editor-topview')) toggleDepthView(true); } catch { /* fine */ }
}
/** Where things are drawn in the view from above, in its CSS pixels. */
function depthGeom() {
  const w = depthCanvas.clientWidth;
  const hh = depthCanvas.clientHeight;
  const L = 74, R = 16, T = 14, B = 34;
  // across, it lines up with the scene under it: the same zoom and pan, so each bar is right above its picture and the
  // camera right above the camera's frame
  const off = canvas.getBoundingClientRect().left - depthCanvas.getBoundingClientRect().left;
  return {
    w, h: hh, L, R, T, B,
    sx: (x) => off + (x - view.x) * view.z,   // the edit view's zoom and pan (the top view is only open while editing)
    xOf: (px) => (px - off) / view.z + view.x,
    y: (d) => T + (d / DEPTH_NEAR) * (hh - T - B),
    dOf: (py) => ((py - T) / (hh - T - B)) * DEPTH_NEAR,
    camY: hh - B + 18,
  };
}
/** What the view from above shows as bars: the scene's levels and the decorations; the others are in the scene itself. */
function depthRows() {
  const rows = (scene.layers || []).map((l) => ({
    key: 'lay-dist', kind: 'layer', dist: l.dist, d: depthAt(l.dist), x0: 0, x1: scene.w, zero: false,
    name: library.backgrounds.find((b) => b.id === l.background)?.name || 'level',
    set: (v) => { l.dist = v; }, pick: () => select({ kind: 'scene' }), on: false,
  }));
  for (const p of scene.placed) {
    const it = itemOf(p);
    if (!isDecor(p, it)) continue;
    const half = it ? (it.size * (p.scale || 1)) / 2 : 20;
    rows.push({
      key: 'dist' + p.id, kind: 'placed', dist: p.dist ?? 0, d: depthOf(p), x0: p.x - half, x1: p.x + half, zero: true,
      name: it?.name || 'decor',
      set: (v) => { if (v === 0) delete p.dist; else p.dist = v; }, pick: () => select({ kind: 'placed', id: p.id }),
      on: sel?.kind === 'placed' && sel.id === p.id,
    });
  }
  return rows;
}
/** The camera's middle in the view from above: moved by hand, or where the level starts. */
const depthCamX = () => depthPreview?.x ?? cameraOf().x + CAMERA.w / 2;

function drawDepthView() {
  const dpr = window.devicePixelRatio || 1;
  const g = depthGeom();
  if (depthCanvas.width !== Math.round(g.w * dpr) || depthCanvas.height !== Math.round(g.h * dpr)) {
    depthCanvas.width = Math.round(g.w * dpr);
    depthCanvas.height = Math.round(g.h * dpr);
  }
  const c = dctx;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  const sky = c.createLinearGradient(0, g.T, 0, g.y(DEPTH_NEAR));
  sky.addColorStop(0, '#dcefff');
  sky.addColorStop(0.5, '#ffffff');
  sky.addColorStop(1, '#fff3e6');
  c.fillStyle = sky;
  c.fillRect(0, 0, g.w, g.h);
  // what the camera sees: at depth d a strip CAMERA.w / d wide (far away, much wider)
  const cx = depthCamX();
  c.beginPath();
  for (let py = g.T; py <= g.y(DEPTH_NEAR); py += 3) c.lineTo(g.sx(cx - CAMERA.w / 2 / Math.max(0.02, g.dOf(py))), py);
  for (let py = g.y(DEPTH_NEAR); py >= g.T; py -= 3) c.lineTo(g.sx(cx + CAMERA.w / 2 / Math.max(0.02, g.dOf(py))), py);
  c.closePath();
  c.fillStyle = 'rgba(75,50,255,.07)';
  c.fill();
  c.setLineDash([4, 4]);
  c.strokeStyle = 'rgba(75,50,255,.35)';
  c.lineWidth = 1;
  c.stroke();
  c.setLineDash([]);
  // the depths written on the left, the scene's line across
  c.font = '11px system-ui, sans-serif';
  c.textBaseline = 'middle';
  c.fillStyle = '#7b7f8e';
  c.fillText('far ↑', 8, g.y(0.06));
  c.fillText('near ↓', 8, g.y(DEPTH_NEAR - 0.06));
  c.fillStyle = '#16161d';
  c.fillText('the scene', 8, g.y(1));
  c.strokeStyle = '#16161d';
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(g.sx(0), g.y(1));
  c.lineTo(g.sx(scene.w), g.y(1));
  c.stroke();
  // what the camera's frame covers on the scene's line: right above the frame drawn on the scene under this view
  c.strokeStyle = '#4b32ff';
  c.lineWidth = 4;
  c.beginPath();
  c.moveTo(g.sx(cx - CAMERA.w / 2), g.y(1));
  c.lineTo(g.sx(cx + CAMERA.w / 2), g.y(1));
  c.stroke();
  c.fillStyle = '#4b32ff';
  c.fillText('camera frame', g.sx(cx - CAMERA.w / 2) + 4, g.y(1) + 12);
  // the things with physics are always in the scene: small marks on its line
  c.fillStyle = 'rgba(22,22,29,.45)';
  for (const p of scene.placed) if (!isDecor(p, itemOf(p))) c.fillRect(g.sx(p.x) - 1, g.y(1) - 5, 2, 10);
  // the bars, far ones first; the main background is the scene's line itself
  const rows = depthRows().sort((a, b) => a.d - b.d);
  for (const r of rows) {
    const y = g.y(r.d);
    const x0 = g.sx(r.x0);
    const x1 = Math.max(x0 + 6, g.sx(r.x1));
    c.fillStyle = r.kind === 'layer' ? (r.d < 1 ? 'rgba(88,160,230,.55)' : 'rgba(245,180,90,.55)') : r.d < 1 ? 'rgba(25,195,125,.6)' : 'rgba(245,140,60,.7)';
    c.beginPath();
    c.roundRect(x0, y - 5, x1 - x0, 10, 5);
    c.fill();
    if (r.on) { c.strokeStyle = '#4b32ff'; c.lineWidth = 2; c.stroke(); }
    c.fillStyle = '#16161d';
    c.fillText(`${r.name}  ${metres(r.dist)}  ×${r.d.toFixed(2)}`, Math.max(g.L, x0) + 4, y - 12);
  }
  // the camera: drag it sideways to see the parallax in the scene
  c.fillStyle = depthPreview ? '#4b32ff' : '#16161d';
  c.beginPath();
  c.moveTo(g.sx(cx), g.camY - 10);
  c.lineTo(g.sx(cx) - 11, g.camY + 6);
  c.lineTo(g.sx(cx) + 11, g.camY + 6);
  c.closePath();
  c.fill();
  c.fillStyle = '#7b7f8e';
  c.fillText('camera', g.sx(cx) + 16, g.camY);
}

function depthPoint(e) {
  const r = depthCanvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}
depthCanvas.addEventListener('pointerdown', (e) => {
  const g = depthGeom();
  const pt = depthPoint(e);
  depthCanvas.setPointerCapture(e.pointerId);
  if (Math.abs(pt.x - g.sx(depthCamX())) < 16 && Math.abs(pt.y - g.camY) < 16) {
    depthDrag = { camera: true };
    return;
  }
  // the nearest bar under the pointer; a decoration before a layer, since it is the smaller one
  const hits = depthRows().filter((r) => pt.x >= g.sx(r.x0) - 6 && pt.x <= Math.max(g.sx(r.x0) + 6, g.sx(r.x1)) + 6 && Math.abs(pt.y - g.y(r.d)) < 10);
  const row = hits.sort((a, b) => (a.kind === 'placed' ? 0 : 1) - (b.kind === 'placed' ? 0 : 1) || Math.abs(pt.y - g.y(a.d)) - Math.abs(pt.y - g.y(b.d)))[0];
  if (!row) return;
  row.pick();
  depthDrag = { row, dy: pt.y - g.y(row.d) };
});
depthCanvas.addEventListener('pointermove', (e) => {
  if (!depthDrag) return;
  const g = depthGeom();
  const pt = depthPoint(e);
  if ('camera' in depthDrag) {
    const lo = Math.min(CAMERA.w / 2, scene.w / 2);
    depthPreview = { x: clamp(g.xOf(pt.x), lo, Math.max(lo, scene.w - CAMERA.w / 2)) };
    return;
  }
  const { row, dy } = depthDrag;
  const dist = Math.min(NEAREST_M, roundDist(distAt(clamp(g.dOf(pt.y - dy), 0.02, DEPTH_NEAR))));
  if ((dist === 0 && !row.zero) || dist === row.dist) return;
  change(row.key, () => row.set(dist));
  row.dist = dist;
  row.d = depthAt(dist);
});
const endDepthDrag = () => {
  if (!depthDrag) return;
  const camera = 'camera' in depthDrag;
  depthDrag = null;
  if (camera) depthPreview = null; else renderPanel();
};
depthCanvas.addEventListener('pointerup', endDepthDrag);
depthCanvas.addEventListener('pointercancel', endDepthDrag);
/** A decoration's depth (things that take part in the physics are always in the scene, depth 1). */
const depthOf = (p) => (isDecor(p, itemOf(p)) ? depthAt(p.dist ?? 0) : 1);
/** The decorations behind the background (front: false) or in front of the kitten (front: true), farthest first. */
const BLUR_FROM = 1.15;                  // a decoration this much nearer than the scene (0.25 m) is out of focus while playing
function drawDepthDecor(front) {
  const list = scene.placed.filter((p) => depthOf(p) !== 1 && depthOf(p) > 1 === front).sort((a, b) => depthOf(a) - depthOf(b));
  for (const p of list) {
    const it = itemOf(p);
    if (!it || (mode === 'play' && hiddenIds.has(p.id))) continue;
    const o = parallax(depthOf(p), p.x);
    if (mode !== 'play' && p.hidden) ctx.globalAlpha = 0.4;
    const im = mode === 'play' && depthOf(p) > BLUR_FROM && img(it.image);
    if (im) {
      const w = it.size * (p.scale || 1);
      const near = outOfFocus(im, w, (w * it.h) / it.w);
      const s = w / (near.im.width - near.pad * 2);
      ctx.save();
      ctx.translate(p.x + o.x, p.y + o.y);
      ctx.rotate(rad(p.angle));
      ctx.scale(p.flip ? -s : s, s);
      ctx.drawImage(near.im, -near.im.width / 2, -near.im.height / 2);
      ctx.restore();
    } else drawItemAt(it, p.x + o.x, p.y + o.y, rad(p.angle), p.scale || 1, p.flip);
    ctx.globalAlpha = 1;
  }
}
/** The background (level 0), and behind it the minus levels and the far decorations, seen through its windows. */
function drawBackground() {
  ctx.fillStyle = scene.color || '#f7f8fc';
  ctx.fillRect(0, 0, scene.w, scene.h);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, scene.w, scene.h);
  ctx.clip();
  drawLevels(false);
  drawDepthDecor(false);
  const b = library.backgrounds.find((x) => x.id === scene.background);
  const im = b && img(b.image);
  if (b && im) drawBackdrop(b, im);
  ctx.restore();
}
/**
 * The scene's levels behind the background (front: false) or in front of everything (front: true), far ones first.
 * A level covers the scene; one behind moves less than the camera, so it always covers what the camera sees.
 */
function drawLevels(front) {
  const list = (scene.layers || []).filter((l) => l.dist > 0 === front).sort((a, b) => a.dist - b.dist);
  if (!list.length) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, scene.w, scene.h);
  ctx.clip();
  for (const l of list) {
    const b = library.backgrounds.find((x) => x.id === l.background);
    const im = b && img(b.image);
    if (!im) continue;
    const o = parallax(depthAt(l.dist), scene.w / 2);
    ctx.save();
    ctx.translate(o.x, o.y);
    drawBackdrop(b, im);
    ctx.restore();
  }
  ctx.restore();
}
/** A library background over the scene, as its settings say (cover, stretch, tile, natural size). */
function drawBackdrop(b, im) {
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
}

/** `pressed`: the picture to draw instead, when the kitten is on something soft. */
function drawItemAt(it, x, y, angleRad, scale, flip, pressed = null) {
  const im = img(it.image);
  const k = (it.size / it.w) * scale;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angleRad);
  ctx.scale(flip ? -k : k, k);
  if (im && mode === 'play' && (it.hearth || it.panes || it.sway)) {
    ctx.translate(-it.w / 2, -it.h / 2);
    drawLively(ctx, it, im, { time, shift: ((cam.x + cam.w / 2 - x) / k) * (flip ? -1 : 1), view: it.view && img(it.view), bush: it.bush && img(it.bush), evening: !!scene.evening });
  } else if (im) ctx.drawImage(pressed || im, -it.w / 2, -it.h / 2, it.w, it.h);
  else { ctx.fillStyle = 'rgba(255,255,255,.2)'; ctx.fillRect(-it.w / 2, -it.h / 2, it.w, it.h); }
  ctx.restore();
}

// ---------------------------------------------------------------- soft things and light, while playing (drawn by living.js)
/** The soft things pressed down now, by placed id: x, y where (scene), d how deep, v how fast. */
const sinks = new Map();
let crouch = 0;                         // 0…1: the kitten gets ready while the paw is held or a task's jump is about to start
const nudge = { d: 0, v: 0 };           // the camera gives a little when the kitten lands
function resetSoft() { sinks.clear(); crouch = 0; nudge.d = nudge.v = 0; }
/** What a kitten stands on; kept through the tiny bounce right after a landing, so it sinks together with the cushion. */
function standsOn(kk) {
  if (kk.grounded && kk.support) kk.under = { id: kk.support.id, t: playTime };
  else if (kk.under && (playTime - kk.under.t > 0.25 || (kk.jump && !kk.jump.landed))) kk.under = null;
  return kk.under?.id;
}
function stepSoft(dt, events) {
  for (const ev of events) {
    if (ev.type !== 'land') continue;
    if (ev.who === sim.kitten.key) nudge.v += Math.min(ev.impact, 10) * 5;
    if (!ev.on || ev.onKind !== 'thing' || soundOf(ev.on) !== 'soft') continue;
    const s = sinks.get(ev.on) || { d: 0, v: 0 };
    sinks.set(ev.on, { ...s, x: ev.x, y: ev.y, v: s.v + Math.min(ev.impact, 9) * 27 });
  }
  const on = new Map(sim.kittens.map((kk) => [standsOn(kk), kk]));
  // small steps: a slow frame must not make the springs jump
  for (let left = Math.min(dt, 0.1); left > 0; left -= 1 / 60) {
    const t = Math.min(left, 1 / 60);
    for (const [id, s] of sinks) {
      const kk = on.get(id);
      if (kk) s.x += (kk.pos().x - s.x) * t * 12;
      s.v += ((kk ? 4 : 0) - s.d) * 260 * t - s.v * 13 * t;
      s.d = clamp(s.d + s.v * t, -3, 15);
      if (!kk && Math.abs(s.d) < 0.05 && Math.abs(s.v) < 0.5) sinks.delete(id);
    }
    nudge.v += -nudge.d * 220 * t - nudge.v * 18 * t;
    nudge.d += nudge.v * t;
  }
  const ready = sim.kitten.grounded && (aim || (taskJumpNow && !taskJumpNow.started));
  crouch += ((ready ? 1 : 0) - crouch) * Math.min(1, dt * (ready ? 12 : 30));
}
/** The picture of a soft thing with the kitten's dent in it, or null when nothing presses it. */
function pressedNow(placed, item, body) {
  const s = sinks.get(placed.id);
  const im = s && img(item.image);
  if (!im || Math.abs(body.getAngle()) > 0.2) return null;
  const px = item.w / (item.size * (placed.scale || 1));                 // the picture's pixels in a scene pixel
  const p = body.getPosition();
  const x = item.w / 2 + (s.x - p.x * PPM) * px * (placed.flip ? -1 : 1);
  return pressedPicture(item, im, x, item.h / 2 + (s.y - p.y * PPM) * px, s.d * px, 70 * px);
}
/** Everything that shines or lets the sun in, where it is now: { it, x, y (its corner), k (scene pixels in a picture pixel) }. */
function shining() {
  const all = mode === 'play' && sim
    ? sim.bodies.filter((b) => !hiddenIds.has(b.placed.id)).map((b) => ({ p: b.placed, it: b.item, x: b.body.getPosition().x * PPM, y: b.body.getPosition().y * PPM }))
    : scene.placed.map((p) => ({ p, it: itemOf(p), x: p.x, y: p.y }));
  return all.filter(({ p, it }) => it && (it.hearth || it.panes || it.light) && depthOf(p) === 1).map(({ p, it, x, y }) => {
    const k = (it.size / it.w) * (p.scale || 1);
    return { it, k, x: x - (p.flip ? -it.w / 2 : it.w / 2) * k, y: y - (it.h / 2) * k, kx: p.flip ? -k : k };
  });
}
/** Where the fire of a fireplace is in the scene. */
const fireAt = ({ it, x, y, k, kx }) => [x + it.hearth.x * kx, y + (it.hearth.bottom - 20) * k];
/** The sun from a window: its middle, its top and the floor under where the sun falls. */
function sunAt({ it, x, y, k, kx }) {
  const mid = x + (it.w / 2) * kx;
  const top = y + it.h * 0.12 * k;
  return [mid, top, groundYAt(mid + 270, top) ?? scene.h - 57];
}
/** The evening over what camera c sees; the stars stay bright, the child has to see the goals. */
function drawEveningOver(c, kittenAt) {
  if (!scene.evening) return;
  const lights = shining().map((s) => {
    if (s.it.hearth) { const [x, y] = fireAt(s); return { kind: 'fire', x, y, r: 600 }; }
    if (s.it.light) return { kind: 'lamp', x: s.x + s.it.light.x * s.kx, y: s.y + s.it.light.y * s.k, r: s.it.light.r };
    return { kind: 'window', x: s.x + (s.it.w / 2) * s.kx, y: s.y + (s.it.h / 2) * s.k, r: 200 };
  });
  drawEvening(ctx, c, [...lights, { kind: 'kitten', x: kittenAt.x, y: kittenAt.y, r: 190 }], time);
  drawTargetStars();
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
    ctx.font = `700 ${r * 0.85}px system-ui, sans-serif`;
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
    if (s.cloth && !closed && mode === 'edit') drawCloth(s, pts);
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

/** A picture placed as a cloth: cut into narrow strips, one for each piece of the cloth, each turned with its piece. */
function drawClothPicture(cl) {
  const im = img(cl.item.image);
  if (!im || hiddenIds.has(cl.placed.id)) return;
  if (!cl.drape) { drawClothStrips(cl, im, im.naturalHeight, cl.thick); return; }
  // the line as a band cut from the picture's top (seen where it hangs past the table), the hanging part over it
  const band = Math.min(cl.thick, 12);
  drawClothStrips(cl, im, (im.naturalHeight * band) / cl.thick, band);
  drawDrape(cl, im);
}
/** The cloth's picture cut into narrow strips, one for each piece, each turned with it: the top srcH pixels, dstH high. */
function drawClothStrips(cl, im, srcH, dstH) {
  const iw = im.naturalWidth;
  const total = cl.links.reduce((s, b) => s + b.getUserData().half * 2, 0);
  const flip = !!cl.placed.flip;
  let u = 0;                                      // where this piece's strip starts in the picture
  for (const b of cl.links) {
    const half = b.getUserData().half;
    const sw = ((half * 2) / total) * iw;
    const p = b.getPosition();
    ctx.save();
    ctx.translate(p.x * PPM, p.y * PPM);
    ctx.rotate(b.getAngle());
    if (flip) ctx.scale(-1, 1);
    // a pixel longer at both ends, so no seam shows where the pieces bend
    ctx.drawImage(im, flip ? iw - u - sw : u, 0, sw, srcH, -half - 1, -CLOTH_THICK / 2, half * 2 + 2, dstH);
    ctx.restore();
    u += sw;
  }
}

/**
 * A cloth with a hanging part: its picture stretched over the net, two triangles for each square of it. The top row is
 * the cloth's line, lifted by half its thickness, so things stand on the picture's top edge.
 */
function drawDrape(cl, im) {
  const iw = im.naturalWidth;
  const ih = im.naturalHeight;
  const { rows, gaps } = cl.drape;
  const total = gaps.reduce((s, g) => s + g, 0) || 1;
  const flip = !!cl.placed.flip;
  const us = [0];
  for (const g of gaps) us.push(us[us.length - 1] + (g / total) * iw);
  const u = (c) => (flip ? iw - us[c] : us[c]);
  const v = (r) => (r / (rows.length - 1)) * ih;
  const at = (r, c) => (r ? rows[r][c] : { x: rows[0][c].x, y: rows[0][c].y - CLOTH_THICK / 2 });
  const grow = 0.6 / T.z;                           // each triangle a hair bigger: no seams between them
  const tri = (a, b, c) => {
    const [s0, s1, s2] = [a, b, c].map(([r, k]) => [u(k), v(r)]);
    const [d0, d1, d2] = [a, b, c].map(([r, k]) => at(r, k));
    const den = (s1[0] - s0[0]) * (s2[1] - s0[1]) - (s2[0] - s0[0]) * (s1[1] - s0[1]);
    if (Math.abs(den) < 1e-6) return;
    const ma = ((d1.x - d0.x) * (s2[1] - s0[1]) - (d2.x - d0.x) * (s1[1] - s0[1])) / den;
    const mc = ((d2.x - d0.x) * (s1[0] - s0[0]) - (d1.x - d0.x) * (s2[0] - s0[0])) / den;
    const mb = ((d1.y - d0.y) * (s2[1] - s0[1]) - (d2.y - d0.y) * (s1[1] - s0[1])) / den;
    const md = ((d2.y - d0.y) * (s1[0] - s0[0]) - (d1.y - d0.y) * (s2[0] - s0[0])) / den;
    const cx = (d0.x + d1.x + d2.x) / 3;
    const cy = (d0.y + d1.y + d2.y) / 3;
    ctx.save();
    ctx.beginPath();
    for (const [i, d] of [d0, d1, d2].entries()) {
      const dx = d.x - cx;
      const dy = d.y - cy;
      const l = Math.hypot(dx, dy) || 1;
      (i ? ctx.lineTo : ctx.moveTo).call(ctx, d.x + (dx / l) * grow, d.y + (dy / l) * grow);
    }
    ctx.closePath();
    ctx.clip();
    ctx.transform(ma, mb, mc, md, d0.x - ma * s0[0] - mc * s0[1], d0.y - mb * s0[0] - md * s0[1]);
    ctx.drawImage(im, 0, 0);
    ctx.restore();
  };
  for (let r = 0; r < rows.length - 1; r++) {
    for (let c = 0; c < rows[0].length - 1; c++) {
      tri([r, c], [r, c + 1], [r + 1, c]);
      tri([r, c + 1], [r + 1, c + 1], [r + 1, c]);
    }
  }
}

/** The lifts' beam, wheels and rope, over the baskets: where each basket is now (playing) or where it is placed. */
function drawLifts() {
  for (const [a, b] of liftPairs(scene.placed)) {
    const ia = itemOf(a);
    const ib = itemOf(b);
    if (!ia || !ib) continue;
    const at = (p) => {
      const x = mode === 'play' && sim ? sim.bodies.find((q) => q.placed === p) : null;
      return x ? { x: x.body.getPosition().x * PPM, y: x.body.getPosition().y * PPM } : { x: p.x, y: p.y };
    };
    const A = at(a);
    const B = at(b);
    const ha = liftHook(ia, a, A.x, A.y);
    const hb = liftHook(ib, b, B.x, B.y);
    const top = a.pulley.top;
    const R = 13;
    const seg = (x0, y0, x1, y1) => { ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); };
    ctx.save();
    ctx.lineCap = 'round';
    // the beam the wheels hang from
    ctx.strokeStyle = '#5c3a22';
    ctx.lineWidth = 9;
    seg(Math.min(ha.x, hb.x) - R - 12, top - R - 12, Math.max(ha.x, hb.x) + R + 12, top - R - 12);
    ctx.lineWidth = 4;
    for (const h of [ha, hb]) seg(h.x, top - R - 12, h.x, top);
    // the rope: up from one basket, over both wheels, down to the other
    ctx.strokeStyle = '#8b6a45';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(ha.x, ha.y);
    ctx.lineTo(ha.x, top - R);
    ctx.lineTo(hb.x, top - R);
    ctx.lineTo(hb.x, hb.y);
    ctx.stroke();
    // the wheels, turning with the rope
    const turn = (ha.y - top) / R;
    for (const h of [ha, hb]) {
      ctx.fillStyle = '#c98b4f';
      ctx.strokeStyle = '#5c3a22';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(h.x, top, R, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) { const t = turn + (i * Math.PI) / 3; seg(h.x - Math.cos(t) * R, top - Math.sin(t) * R, h.x + Math.cos(t) * R, top + Math.sin(t) * R); }
    }
    ctx.restore();
  }
}

/** A tablecloth: a thick band of its colour along its middle line, with a lighter stripe near the edge. */
function drawCloth(s, pts) {
  if (pts.length < 2) return;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  pathOf(pts, false);
  ctx.lineWidth = 9;
  ctx.strokeStyle = 'rgba(60,20,20,.55)';
  ctx.stroke();
  ctx.lineWidth = 7;
  ctx.strokeStyle = s.color || '#e2574c';
  ctx.stroke();
  ctx.setLineDash([7, 7]);
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255,255,255,.85)';
  ctx.stroke();
  ctx.restore();
}

function drawKittenStart() {
  const k = scene.kitten;
  const R = 28 * playerSize();
  const on = sel?.kind === 'kitten';
  drawCharFrame(playerChar(), 'idle', 1, k.x, k.y + R + 1, { scale: k.size || 1, alpha: 0.95 });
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
/** The scene's height from the settings: it grows or shrinks at the top, so everything stays where it is on the floor. */
function setSceneHeight(v) {
  const h = clamp(Math.round(v), CAMERA.h, 20000);
  const dy = h - scene.h;
  if (!dy) return;
  scene.h = h;
  for (const p of scene.placed) p.y += dy;
  for (const sl of scene.solids) sl.points = sl.points.map(([x, y]) => [x, y + dy]);
  for (const a of scene.characters) a.y += dy;
  for (const z of scene.zones || []) { z.y += dy; if (Number.isFinite(z.mid)) z.mid += dy; }
  for (const pl of scene.places || []) pl.y += dy;
  scene.kitten.y += dy;
  if (scene.camera) scene.camera = { ...scene.camera, y: scene.camera.y + dy };
}
/** Resizes the scene from a drag. Growing or shrinking on the left or top moves everything with that edge, so nothing jumps on screen. */
function resizeScene(d, pt) {
  const { edge: e, orig: o } = d;
  const mx = (pt.sx - d.sx) / view.z;
  const my = (pt.sy - d.sy) / view.z;
  const w = clamp(Math.round(d.w0 + (e.r ? mx : e.l ? -mx : 0)), 200, 20000);
  const h = clamp(Math.round(d.h0 + (e.b ? my : e.t ? -my : 0)), CAMERA.h, 20000);   // never lower than the camera
  const dx = e.l ? w - d.w0 : 0;
  const dy = e.t ? h - d.h0 : 0;
  scene.w = w;
  scene.h = h;
  scene.placed.forEach((p, i) => { p.x = o.placed[i].x + dx; p.y = o.placed[i].y + dy; });
  scene.solids.forEach((sl, i) => { sl.points = o.solids[i].points.map(([x, y]) => [x + dx, y + dy]); });
  scene.characters.forEach((a, i) => { a.x = o.characters[i].x + dx; a.y = o.characters[i].y + dy; });
  (scene.zones || []).forEach((z, i) => { const oz = o.zones[i]; z.x = oz.x + dx; z.y = oz.y + dy; if (Number.isFinite(oz.mid)) z.mid = oz.mid + dy; });
  (scene.places || []).forEach((pl, i) => { pl.x = o.places[i].x + dx; pl.y = o.places[i].y + dy; });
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
  for (const [x, y] of [[0, scene.h / 2], [scene.w, scene.h / 2], [scene.w / 2, 0], [scene.w / 2, scene.h]]) {   // the middle of every edge
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
    ctx.strokeRect(x - r, y - r, r * 2, r * 2);
  }
  if (drag?.type === 'scene-size') {
    ctx.fillStyle = '#4b32ff';
    ctx.font = `600 ${12 / T.z}px system-ui, sans-serif`;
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
  ctx.font = `600 ${12 / T.z}px system-ui, sans-serif`;
  ctx.fillText('Camera', tab.x + 9 / T.z, tab.y + 15 / T.z);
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
  const [state, fi] = frameOfName(name);
  const ch = k.ch || playerChar();
  const ds = k.ds ?? 1;                       // the depth zones: smaller far away, bigger near
  const ks = (k.drawScale || scene.kitten.size || 1) * ds;
  const down = sinks.get(k.under?.id)?.d || 0;   // on something soft: as deep as its dent
  const low = k === sim?.kitten ? crouch : 0;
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
    ctx.ellipse(p.x, ground + 1 + down, k.R * ds * 0.85 * (0.6 + 0.4 * fade), k.R * ds * 0.18 * fade, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  const wide = 1 + k.squash * 0.45;
  const tall = 1 - k.squash * 0.45;
  // a kitten the player does not control, standing: the state the events gave it (talking, sleeping…), else its own
  const act = k.npc && k.grounded ? scene.characters.find((x) => x.id === k.actor) : null;
  const told = act && playStateOf(act);
  if (told && (playStates.has(act.id) || told.state !== ch.defaultState)) {
    drawCharacter(ch, p.x, p.y + k.R + 1 + down, told.state, told.t, { scale: ks, flip: k.face < 0 });
    return;
  }
  if (!k.grounded && k.airT > 0.05 && !name.startsWith('big_')) {
    const lean = clamp(Math.atan2(v.y, Math.abs(v.x) + 0.001) * 0.32, -0.45, 0.6) * k.face;
    drawCharFrame(ch, state, fi, p.x, p.y, { scale: ks, flip: k.face, rot: lean, sx: wide, sy: tall, anchor: 'middle' });
    return;
  }
  let sy = tall;
  let lift = 0;
  if (name.startsWith('idle')) sy *= 1 + Math.sin(time * 2.6) * 0.018;
  if (name === 'big_sleep') sy *= 1 + Math.sin(time * 1.5) * 0.035;
  if (k.emote === 'happy') lift = Math.abs(Math.sin(k.emoteAge * 6.4)) * 7 * k.size;
  if (k.running) lift = Math.abs(Math.sin((k.runDist / 14) * Math.PI)) * 2.5;
  drawCharFrame(ch, state, fi, p.x, p.y + k.R + 1 + down - lift, { scale: ks, flip: k.face, sx: wide + low * 0.1, sy: sy * (1 - low * 0.17), anchor: 'feet' });
}

/** While the paw is dragged: the angle by the kitten (the floor, the line of the jump and the wedge between them), no number and no path. */
function drawAim(k) {
  const shown = aim;
  if (!shown) return;
  const p = k.pos();
  const a = rad(shown.angle);
  const base = p.y + k.R;
  const L = 74 * Math.max(1, k.size);
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#4d2a44';
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.moveTo(p.x, base); ctx.lineTo(p.x + L, base); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(p.x, base); ctx.lineTo(p.x + Math.cos(a) * L, base - Math.sin(a) * L); ctx.stroke();
  ctx.fillStyle = asGame ? goColour() + '88' : 'rgba(255,138,61,.45)';
  // a right angle has its own mark: a small square in the corner; any other angle a wedge
  if (shown.angle === 90) { const q = L * 0.3; ctx.beginPath(); ctx.rect(p.x, base - q, q, q); ctx.fill(); ctx.stroke(); return; }
  ctx.beginPath(); ctx.moveTo(p.x, base); ctx.arc(p.x, base, L * 0.55, 0, -a, true); ctx.closePath(); ctx.fill(); ctx.stroke();
}
/** In the game: how many degrees it is, under the kitten, and (when the jump is the child's own) the start of its way. */
function drawAimMore(k) {
  if (!asGame || !aim) return;
  const p = k.pos();
  const a = rad(aim.angle);
  const base = p.y + k.R;
  if (!taskRun) {
    const v = jumpSpeed();
    const g = scene.gravity ?? 14;
    for (let i = 1; i <= 9; i++) {
      const t = 0.09 + i * 0.05;
      ctx.beginPath();
      ctx.arc(p.x + v * Math.cos(a) * t * PPM, p.y - (v * Math.sin(a) * t - (g * t * t) / 2) * PPM, 6.5 - i * 0.4, 0, Math.PI * 2);
      ctx.globalAlpha = 1 - i / 11;
      ctx.fillStyle = '#fffaf0';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#4d2a44';
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  const text = `${aim.angle}°`;
  ctx.font = '800 26px system-ui, sans-serif';
  const w = ctx.measureText(text).width + 22;
  // under the kitten: always there, and never over its way or the paw
  const x = clamp(p.x - w / 2, cam.x + 8, cam.x + cam.w - 8 - w);
  const y = Math.min(base + 9, cam.y + cam.h - 44);
  ctx.beginPath();
  ctx.roundRect(x, y, w, 38, 19);
  ctx.fillStyle = goColour();
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#fffaf0';
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + w / 2, y + 20);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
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
    ctx.fillStyle = '#4a2f22';
    ctx.fill('evenodd');
    // a screen of another shape (a tablet): the picture's edge goes on to the end of it, darker, so no empty bars are seen
    const bar = (sx, sy, sw, sh, dx, dy, dw, dh, dark) => {
      if (dw < 2 || dh < 2) return;
      ctx.drawImage(canvas, sx, sy, sw, sh, dx, dy, dw, dh);
      ctx.fillStyle = dark;
      ctx.fillRect(dx, dy, dw, dh);
    };
    const [l, t, rr, bb] = [Math.ceil(x), Math.ceil(y), Math.floor(x + w), Math.floor(y + hh)];
    const shade = 'rgba(40, 22, 16, .45)';
    bar(l, t, rr - l, 1, l, 0, rr - l, t, shade);
    bar(l, bb - 1, rr - l, 1, l, bb, rr - l, canvas.height - bb, shade);
    bar(l, 0, 1, canvas.height, 0, 0, l, canvas.height, shade);
    bar(rr - 1, 0, 1, canvas.height, rr, 0, canvas.width - rr, canvas.height, shade);
    ctx.restore();
    return;
  }
  const k = hh / PHONE.h;
  const r = (device.radius ?? PHONE.radius) * k;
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
  if (device.notch) {
    ctx.beginPath();
    ctx.roundRect(x + w - PHONE.notch.short * k, y + (hh - PHONE.notch.long * k) / 2, PHONE.notch.short * k + 1, PHONE.notch.long * k, [18 * k, 0, 0, 18 * k]);
    ctx.fillStyle = '#17171c';
    ctx.fill();
  }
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
  ctx.clearRect(0, 0, canvas.width, canvas.height);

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
  if (mode === 'play' && nudge.d > 0) {   // a landing: the picture comes a little closer and back
    const s = 1 + Math.min(nudge.d, 6) * 0.0022;
    ctx.translate(cam.x + cam.w / 2, cam.y + cam.h * 0.78);
    ctx.scale(s, s);
    ctx.translate(-cam.x - cam.w / 2, -cam.y - cam.h * 0.78);
  }
  drawBackground();

  if (mode === 'play' && sim) {
    drawLifts();
    for (const { body, placed, item, nail } of sim.bodies) {
      if (hiddenIds.has(placed.id) || depthOf(placed) !== 1) continue;
      const p = body.getPosition();
      if (placed.bonus) {
        ctx.save();
        ctx.shadowColor = 'rgba(160,110,255,.9)';
        ctx.shadowBlur = 18 + Math.sin(time * 4) * 6;
        drawItemAt(item, p.x * PPM, p.y * PPM + Math.sin(time * 3 + p.x) * 5, body.getAngle(), placed.scale || 1, placed.flip);
        ctx.restore();
        continue;
      }
      drawItemAt(item, p.x * PPM, p.y * PPM, body.getAngle(), placed.scale || 1, placed.flip, pressedNow(placed, item, body));
      if (nail) { const n = nail.getAnchorA(); drawNail(n.x * PPM, n.y * PPM); }
      if (opts.bodies && !isDecor(placed, item)) drawPieces(item, p.x * PPM, p.y * PPM, body.getAngle(), placed.scale || 1, placed.flip, 'rgba(255,45,111,1)');
    }
    for (const cl of sim.cloths || []) if (cl.item) drawClothPicture(cl); else drawCloth(cl.solid, clothPoints(cl));
    for (const sh of sim.shards) drawShard(sh);
    const lit = shining();
    for (const s of lit) if (s.it.hearth) drawFireGlow(ctx, ...fireAt(s), time);
    const suns = scene.evening ? [] : lit.filter((s) => s.it.panes).map(sunAt);
    for (const [x, , ground] of suns) drawSunFloor(ctx, x, ground);
    drawTargetStars();
    drawActors();
    if (opts.bodies) drawSolids(true);
    if (sim.kitten) { for (const kk of sim.kittens) if (kk !== sim.kitten && !(kk.actor && hiddenIds.has(kk.actor))) drawPlayKitten(kk); drawPlayKitten(sim.kitten); drawBits(dt); if (room?.editing) drawRoomEdit(); else drawAim(sim.kitten); drawLaserMark(); }
    for (const [x, top, ground] of suns) drawSunAir(ctx, x, top, ground, time);
    drawDepthDecor(true);
    drawLevels(true);
    if (sim.kitten) drawEveningOver(cam, sim.kitten.pos());
    drawVignette(cam);
    if (sim.kitten) { const kp = sim.kitten.pos(); drawKittenLight(kp.x, kp.y, cam); }   // over the dark edges: the kitten stays lit near them
    if (sim.kitten && !room?.editing) drawAimMore(sim.kitten);                                       // read in the evening too
    drawOverlays(cam.x, cam.y);
    drawBubbles(cam.x, cam.y, cam.w, cam.h);
    // the phone around the screen, and the page around the phone
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (controlOf('paw') && !room?.editing) { ctx.globalAlpha = pull && aim ? 0.35 : 1; drawPaw(dpr); ctx.globalAlpha = 1; drawLessonHand(dpr); }   // aiming from the kitten: the paw is out of the way
    drawPhone(((cam.x - T.x) * T.z) * dpr, ((cam.y - T.y) * T.z) * dpr, cam.w * T.z * dpr, cam.h * T.z * dpr);
    // the kitten buttons sit inside the game screen, at its top right, so the player can switch
    const pb = $('[data-players]');
    if (!pb.hidden) pb.style.transform = `translate(${Math.round((cam.x - T.x + cam.w) * T.z - 10)}px, ${Math.round((cam.y - T.y) * T.z + 10)}px) translateX(-100%)`;
    return;
  }

  placeSceneLabel();
  drawSolids(true);
  drawLifts();
  for (const p of scene.placed) {
    const it = itemOf(p);
    if (!it || depthOf(p) !== 1) continue;
    if (p.hidden) ctx.globalAlpha = 0.4;          // hidden at the start: the events show it
    drawItemAt(it, p.x, p.y, rad(p.angle), p.scale || 1, p.flip);
    if (!isDecor(p, it) && !p.bonus && holdOf(p, it) === 'hang') { const n = placedToWorld(p, it, ...(it.nail || nailOf(it))); drawNail(n.x, n.y); }
    ctx.globalAlpha = 1;
    if (opts.bodies && !isDecor(p, it)) drawPieces(it, p.x, p.y, rad(p.angle), p.scale || 1, p.flip, holdOf(p, it) !== 'static' ? 'rgba(255,45,111,1)' : 'rgba(79,157,255,1)');
  }
  drawTargetStars();
  drawActors();
  drawKittenStart();
  drawControls();
  drawDepthDecor(true);
  drawLevels(true);
  // a decoration behind the background is seen only through its windows: the selected one shows faintly on top
  const back = sel?.kind === 'placed' && scene.placed.find((p) => p.id === sel.id && depthOf(p) < 1);
  if (back && itemOf(back)) { ctx.globalAlpha = 0.45; drawItemAt(itemOf(back), back.x, back.y, rad(back.angle), back.scale || 1, back.flip); ctx.globalAlpha = 1; }
  { const c = cameraOf(); drawEveningOver(c, scene.kitten); drawVignette(c); drawKittenLight(scene.kitten.x, scene.kitten.y, c); drawOverlays(c.x, c.y); }
  if (tasksEditable()) drawTaskPaths();
  drawNearZones();
  drawZones();
  drawCameraFrame();
  if (depthPreview) {
    // the camera moved in the view from above: where it is now
    ctx.save();
    ctx.setLineDash([10 / T.z, 6 / T.z]);
    ctx.lineWidth = 2 / T.z;
    ctx.strokeStyle = '#4b32ff';
    ctx.strokeRect(depthPreview.x - CAMERA.w / 2, cameraOf().y, CAMERA.w, CAMERA.h);
    ctx.restore();
  }
  // the scene's border
  ctx.lineWidth = 1 / T.z;
  ctx.strokeStyle = 'rgba(40,40,90,.18)';
  ctx.strokeRect(0, 0, scene.w, scene.h);
  drawSceneHandles();
  drawSelection();
  drawDrafts();
}

function placeSceneLabel() {
  // the items on the right are as big as they would be in the scene now: they follow the zoom
  if (itemsPanel.style.getPropertyValue('--zoom') !== String(T.z)) itemsPanel.style.setProperty('--zoom', String(T.z));
  const x = (0 - T.x) * T.z;
  const y = (0 - T.y) * T.z - 34;
  sceneLabel.style.transform = `translate(${Math.round(Math.max(8, x))}px, ${Math.round(Math.max(52, y))}px)`;
  // the events, goals and tasks: 24 px under the scene; open, as wide as the camera and as tall as the scene
  docksEl.style.transform = `translate(${Math.round(x) - 16}px, ${Math.round((scene.h - T.y) * T.z + 24) - 16}px)`;   // less the column's padding
  docksEl.style.setProperty('--dock-w', Math.round(CAMERA.w * T.z) + 'px');
  docksEl.style.setProperty('--dock-h', Math.round(scene.h * T.z) + 'px');
  placeTopView();
}
const docksEl = $('[data-docks]');
// a panel's corner taken to drag: the width dragged on another panel before goes, so this one sets the width for all
docksEl.addEventListener('pointerdown', (e) => {
  const d = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('.dock.open'));
  if (!d) return;
  const r = d.getBoundingClientRect();
  if (e.clientX < r.right - 20 || e.clientY < r.bottom - 20) return;
  for (const o of $$('.dock')) if (o !== d) /** @type {HTMLElement} */ (o).style.width = '';
});
const itemsPanel = $('[data-items-panel]');

let last = performance.now();
/** Frames per second while playing in the editor: counted for half a second, then shown by the play buttons. */
const fpsEl = $('[data-fps]');
const fps = { frames: 0, since: 0 };
function countFps(now) {
  if (mode !== 'play') { fps.frames = 0; fps.since = now; return; }
  fps.frames++;
  if (now - fps.since < 500) return;
  const n = Math.round((fps.frames * 1000) / (now - fps.since));
  fpsEl.textContent = `${n} fps`;
  fpsEl.classList.toggle('slow', n < 55 && n >= 30);
  fpsEl.classList.toggle('bad', n < 30);
  fps.frames = 0;
  fps.since = now;
}
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  time += dt;
  countFps(now);
  if (mode === 'play') { playTime += dt; stepPlay(dt); } else stepSettle(dt);
  draw(dt);
  if (!depthBox.hidden && mode !== 'play') drawDepthView();
  requestAnimationFrame(loop);
}

// ---------------------------------------------------------------- the items work place
const itemsView = $('[data-items-view]');

function showSpace(name) {
  if (name !== 'items' && closeEditor) closeEditor();
  if (name !== 'scene') stopPlay();
  space = name;
  $('[data-app]').classList.toggle('items-space', name === 'items');
  itemsView.hidden = name !== 'items';   // a window over the scene: the scene stays behind it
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

/** A copy of a character as it is saved: its own folder with the same frames, "(copy)" after its name; its window opens. */
async function duplicateCharacter(ch) {
  flash('Copying the frames…');
  const copy = JSON.parse(JSON.stringify(ch));
  copy.id = uniqueId(ch.id, library.characters.map((c) => c.id));
  copy.name = ch.name + ' (copy)';
  const moved = new Map();
  for (const st of copy.states) {
    st.frames = await Promise.all(st.frames.map(async (path) => {
      if (!moved.has(path)) {
        const blob = await (await fetchOk(dataUrl(path))).blob();
        moved.set(path, uploadPng(new File([blob], path.split('/').pop(), { type: 'image/png' }), 'characters/' + copy.id));
      }
      return moved.get(path);
    }));
  }
  library.characters.push(copy);
  saveLibrary();
  renderLibrary();
  flash(`Duplicated: "${copy.name}"`);
  openCharacterEditor(copy);
}
function openCharacterEditor(ch) {
  if (closeEditor) closeEditor();
  showSpace('items');
  const modal = itemsView;
  const isNew = !ch;
  const work = ch ? JSON.parse(JSON.stringify(ch)) : {
    id: uniqueId('geroy', library.characters.map((c) => c.id)), name: 'New character', description: '', size: 80, controllable: false,
    states: [], defaultState: 'idle', talkState: null,
  };
  // every standard state has its place, in the standard order (empty ones are not saved); others the character had stay after them
  work.states = [...STANDARD_STATES.map((s) => work.states.find((st) => st.id === s.id) || { id: s.id, name: s.name, frames: [], fps: 6, loop: true }),
    ...work.states.filter((st) => !STANDARD_STATES.some((s) => s.id === st.id))];
  const uploaded = [];                  // frames uploaded here: removed again if the character is not saved
  let preview = work.defaultState;
  let busy = false;
  modal.innerHTML = '';
  const view2 = h('div', { class: 'view' }, h('canvas'), h('div', { class: 'tip' }, 'The chosen state shows here. ▶ next to a state shows it.'));
  const c2 = /** @type {HTMLCanvasElement} */ (view2.querySelector('canvas'));
  const g2 = /** @type {CanvasRenderingContext2D} */ (c2.getContext('2d'));
  const form = h('form', { onsubmit: (e) => e.preventDefault() });
  modal.append(
    h('div', { class: 'items-head' },
      h('button', { type: 'button', class: 'ghost', onclick: () => close() }, icon('arrow-left'), 'Back to the scene'),
      h('h3', {}, isNew ? 'New character' : work.name)),
    h('div', { class: 'dialog' }, view2, form));

  async function addFrames(st, files) {
    if (busy) return;
    busy = true;
    try {
      const list = [...files].filter(isPicture).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      for (const f of list) {
        const path = await uploadPng(f, 'characters/' + work.id);
        await loadImage(path);
        st.frames.push(path);
        uploaded.push(path);
      }
      preview = st.id;
    } catch (e) { flash('Frames not uploaded: ' + e.message, true); }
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
      const std = STANDARD_STATES.find((s) => s.id === st.id);
      const missing = std && needsState(work, std) && !st.frames.length;
      return h('div', { class: 'state-card' + (preview === st.id ? ' on' : '') },
        h('div', { class: 'state-top' },
          h('b', {}, st.name),
          h('span', { class: 'state-need' }, std ? `${std.frames} frame${std.frames > 1 ? 's' : ''} · ${std.need === 'all' ? 'needed' : std.need === 'player' ? 'needed to play' : 'optional'}` : 'not standard: the game does not use it'),
          missing ? h('span', { class: 'res-bad inline', 'data-tip': `Missing\n${work.controllable && std.need === 'player' ? 'A controllable character needs it to play.' : 'Every character needs it.'}` }, icon('x')) : null,
          h('span', { style: 'flex:1' }),
          h('button', { type: 'button', class: 'ghost', title: 'Show', onclick: () => { preview = st.id; renderForm(); } }, icon('play'))),
        std ? h('p', { class: 'hint' }, std.when) : null,
        h('div', { class: 'state-roles' },
          h('label', {}, radio('default', work.defaultState === st.id, () => { work.defaultState = st.id; }), 'default'),
          h('label', {}, radio('talk', work.talkState === st.id, () => { work.talkState = st.id; }), 'when talking')),
        h('div', { class: 'frames' },
          ...st.frames.map((f, i) => h('div', { class: 'frame' },
            h('img', { src: dataUrl(f), alt: '' }),
            h('button', { type: 'button', title: 'Remove the frame', onclick: () => { st.frames.splice(i, 1); renderForm(); } }, icon('x')))),
          st.frames.length ? null : h('span', { class: 'hint' }, 'No frames yet.')),
        field('Frames per second', st.fps || 6, (v) => { st.fps = v; }, { tip: 'How fast this state\'s frames change: more is a faster animation.', kind: 'range', min: 1, max: 24, step: 1 }),
        field('loops', st.loop !== false, (v) => { st.loop = v; }, { kind: 'check' }),
        h('div', { class: 'row' },
          h('label', { class: 'add' }, icon('upload'), 'Frames (PNG)', h('input', { type: 'file', accept: PICTURES, multiple: true, hidden: true, onchange: (e) => addFrames(st, e.target.files || []) })),
          h('span', { class: 'sheet' }, 'sheet', sheetCols, '×', sheetRows, h('label', { class: 'add' }, 'Slice', sheetFile))));
    };
    form.append(
      h('h3', {}, 'Character'),
      field('Name', work.name, (v) => { work.name = v; }, { kind: 'text' }),
      field('Description', work.description, (v) => { work.description = v; }, { kind: 'area' }),
      field('Width in the scene (px)', work.size, (v) => { work.size = clamp(Math.round(v), 4, 5000); }, { min: 4, max: 5000, step: 1 }),
      field('Controllable', !!work.controllable, (v) => { work.controllable = v; renderForm(); }, { kind: 'check' }),
      h('p', { class: 'hint' }, 'Controllable: the player moves it (like the kitten). Not controllable: it does what the level\'s events tell it (like the helper cat).'),
      ...(work.controllable ? [field('The child can choose it', work.choose !== false, (v) => { if (v) delete work.choose; else work.choose = false; }, { kind: 'check', tip: 'Offered on the game\'s start screen as the child\'s own kitten: it then plays in every level, with the jump and the body of the level\'s kitten.' })] : []),
      ...(work.controllable ? [
        field('Jump strength', work.jump ?? 9, (v) => { work.jump = v; }, { tip: 'How fast it leaves the ground: more jumps higher and further. 9 is usual.', kind: 'range', min: 3, max: 17, step: 0.5, suffix: ' m/s' }),
        field('Bounce', work.bounce ?? 0.02, (v) => { work.bounce = v; }, { tip: 'How much it bounces when it lands: 0 lands softly, 1 bounces like a ball.', kind: 'range', min: 0, max: 1, step: 0.05 }),
        field('Weight', work.weight ?? 1, (v) => { work.weight = v; }, { tip: 'How hard it presses on what it lands on: 1 is usual, more pushes and breaks things more easily. The jump does not depend on it.', kind: 'range', min: 0.2, max: 5, step: 0.1, suffix: '×' }),
        field('Friction while waiting', work.friction ?? 0.9, (v) => { work.friction = v; }, { tip: 'With more than one kitten in a scene, the ones not being moved stand like things on a flat base: how well they hold on what they stand on. 0 slides like ice, 1 holds.', kind: 'range', min: 0, max: 1, step: 0.05 }),
      ] : []),
      h('hr'),
      h('h4', {}, 'States'),
      h('p', { class: 'hint' }, 'The same states for every character: the ones the game knows. On the ground a frame has the feet at its bottom middle; in the air (jump 1–6, tumble) the body in its middle. "Default" is the one it stands in; "when talking" plays while it says something. Frames from a sheet: columns × rows, then "Slice" and pick the picture.'),
      ...work.states.map(stateCard),
      h('div', { class: 'actions' },
        isNew ? null : h('button', { type: 'button', class: 'danger', onclick: () => { if (deleteCharacter(ch)) close(true); } }, 'Delete'),
        isNew ? null : h('button', { type: 'button', title: 'A new character from this one as it is saved: its own folder with the same frames', onclick: () => {
          close();
          duplicateCharacter(/** @type {any} */ (ch)).catch((e) => flash('Not duplicated: ' + e.message, true));
        } }, icon('copy'), 'Duplicate'),
        h('span', { style: 'flex:1' }),
        h('button', { type: 'button', onclick: () => close() }, 'Close'),
        h('button', { type: 'button', class: 'primary', onclick: save }, 'Save')));
    icons(form);
  }
  function save() {
    const before = ch ? ch.states.flatMap((st) => st.frames) : [];
    // only states with frames are kept; the default is one of them
    work.states = work.states.filter((st) => st.frames.length);
    if (!work.states.length) { flash('Add frames to "stands" first', true); work.states = [...STANDARD_STATES.map((s) => ({ id: s.id, name: s.name, frames: [], fps: 6, loop: true }))]; renderForm(); return; }
    if (!work.states.some((st) => st.id === work.defaultState)) work.defaultState = work.states[0].id;
    if (work.talkState && !work.states.some((st) => st.id === work.talkState)) work.talkState = null;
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
    g2.font = '600 14px system-ui, sans-serif';
    g2.fillText(st ? `${st.name} · ${st.frames.length} frames` : '', 20, 28);
    raf = requestAnimationFrame(frame);
  }
  renderForm();
  raf = requestAnimationFrame(frame);
}
// ---------------------------------------------------------------- the events: a flowchart from "the level begins" (see flow.js)
/** @type {null | (() => void)} redraws the flow editor when it is open (after undo) */
let renderFlowView = null;
const BOX_TYPES = [
  ['act', 'Character → state', 'message-circle'],
  ['wait', 'Wait', 'hourglass'],
  ['if', 'If', 'git-branch'],
  ['show', 'Show / hide', 'eye'],
  ['tasks', 'Tasks', 'target'],
  ['done', 'Level complete', 'flag'],
  ['fail', 'Level failed', 'circle-x'],
];
function newBox(type, rest) {
  const id = uid('n');
  if (type === 'act') return { id, type, who: defaultSpeaker(), state: SAY, args: { text: '' }, wait: true, next: rest };
  if (type === 'wait') return { id, type, branches: [{ event: { kind: 'goal', id: '' }, next: rest }] };
  if (type === 'if') return { id, type, cond: { kind: 'misses', n: 2 }, yes: rest, no: null };
  if (type === 'show') return { id, type, target: '', visible: true, next: rest };
  if (type === 'tasks') return { id, type, next: rest };
  if (type === 'fail') return { id, type: 'fail' };
  return { id, type: 'done' };
}
/** The names the boxes pick from: who can act, what can be shown, the goals, the things that break. */
function flowNames() {
  // characters by their library id (so a box still finds the cat after it is placed again), the narrator last
  const placedChars = [...(scene.overlays || []).filter((e) => e.character), ...scene.characters];
  const who = [
    ...[...new Set(placedChars.map((a) => a.character))].map((cid) => {
      const first = /** @type {any} */ (placedChars.find((a) => a.character === cid));
      const where = (scene.overlays || []).includes(first) ? 'in overlays' : 'in the scene';
      return [cid, `${charOf(first)?.name || 'character'} (${where})`];
    }),
    [NARRATOR, 'Narrator (top of the screen)']];
  const itemName = (p) => itemOf(p)?.name || 'item';
  const targets = [
    ...scene.placed.map((p) => [p.id, itemName(p) + (p.hidden ? ' (hidden)' : '')]),
    ...scene.characters.map((a) => [a.id, (charOf(a)?.name || 'character') + (a.hidden ? ' (hidden)' : '')]),
    ...(scene.overlays || []).map((e) => [e.id, 'Overlay: ' + overlayName(e) + (e.character ? ' + ' + (charOf(e)?.name || 'character') : '') + (e.hidden ? ' (hidden)' : '')])];
  const goals = goalsOf(scene).map((g, i) => [g.id, `${i + 1}. ${g.placed ? itemName(g.placed) : g.solid.name || 'line'}`]);
  const breaking = scene.placed.filter((p) => itemOf(p)?.breakable);
  const breakable = breaking.map((p) => [p.id, itemName(p) + (p.target ? ' (goal)' : '')]);
  const breakableItems = [...new Set(breaking.map((p) => p.item))].map((id) => ['item:' + id, `any: ${library.items.find((i) => i.id === id)?.name || id}`]);
  // what the kitten can come near: the things and the characters in the scene (not the overlays, they are on the screen)
  const near = [...scene.placed.map((p) => [p.id, itemName(p)]), ...scene.characters.map((a) => [a.id, charOf(a)?.name || 'character'])];
  // what the kitten can touch: the things it can stand on or bump (not decoration), the lines and the shapes, by name
  const solid = scene.placed.filter((p) => !isDecor(p, itemOf(p)) && !p.bonus);
  const touchable = [
    ...solid.map((p) => [p.id, itemName(p)]),
    ...(scene.solids || []).map((s, i) => [s.id, s.name || `${s.kind === 'shape' ? 'shape' : 'line'} ${i + 1}`])];
  const touchItems = [...new Set(solid.map((p) => p.item))].map((id) => ['item:' + id, `any: ${library.items.find((i) => i.id === id)?.name || id}`]);
  return { who, targets, goals, breakable, breakableItems, near, touchable, touchItems };
}

// The right panel: dragging the gap on its left edge changes its width. Remembered.
{
  const app = $('[data-app]');
  const grip = $('[data-right-grip]');
  let rightW = 320;
  try { rightW = Number(localStorage.getItem('ak-editor-right-w')) || 320; } catch { /* default */ }
  const setRightWidth = (px) => {
    rightW = Math.round(clamp(px, 260, Math.min(600, Math.max(260, window.innerWidth * 0.6))));   // at most 600 px wide
    app.style.setProperty('--right-w', rightW + 'px');
  };
  setRightWidth(rightW);
  let start = null;
  grip.addEventListener('pointerdown', (e) => { start = { x: e.clientX, w: rightW }; grip.setPointerCapture(e.pointerId); });
  grip.addEventListener('pointermove', (e) => { if (start) setRightWidth(start.w - (e.clientX - start.x)); });
  grip.addEventListener('pointerup', () => { start = null; try { localStorage.setItem('ak-editor-right-w', String(rightW)); } catch { /* fine */ } });
  grip.addEventListener('dblclick', () => { setRightWidth(320); try { localStorage.removeItem('ak-editor-right-w'); } catch { /* fine */ } });
}
{
  let menuAt = '';                      // the [+] whose menu is open
  const edit = (key, fn, redraw = true) => { change('flow-' + key, fn); if (redraw) render(); };
  const root = () => (scene.flow ||= newFlow());

  function sel2(value, options, onSet) {
    const s = h('select');
    for (const [v, t] of options) s.append(new Option(t, v));
    if (!options.some(([v]) => v === value)) s.append(new Option('(missing)', value || ''));
    s.value = value ?? '';
    s.addEventListener('change', () => onSet(s.value));
    return s;
  }
  function eventEditor(b, names) {
    const e = b.event || (b.event = { kind: 'goal' });
    const kind = sel2(e.kind, [['goal', 'kitten takes a goal'], ['miss', 'kitten misses'], ['break', 'something breaks'], ['bonus', 'kitten takes a bonus'], ['bonuses', 'all bonuses taken'], ['touch', 'kitten touches'], ['near', 'kitten comes near'], ['time', 'seconds pass']],
      (v) => edit('ev', () => { b.event = v === 'time' ? { kind: v, seconds: 3 } : v === 'near' ? { kind: v, id: '', r: NEAR_R } : { kind: v, id: '' }; }));
    let extra = null;
    if (e.kind === 'goal') extra = sel2(e.id || '', [['', 'any'], ...names.goals], (v) => edit('ev', () => { e.id = v; }));
    if (e.kind === 'break') {
      // anything, any thing of one item (any glass), or one thing
      const value = e.item ? 'item:' + e.item : e.id || '';
      extra = sel2(value, [['', 'anything'], ...names.breakableItems, ...names.breakable], (v) => edit('ev', () => {
        if (v.startsWith('item:')) { e.item = v.slice(5); e.id = ''; } else { e.id = v; delete e.item; }
      }));
    }
    if (e.kind === 'touch') {
      // anything, any thing of one item (any cup), or one thing, line or shape, by its name
      const value = e.item ? 'item:' + e.item : e.id || '';
      extra = sel2(value, [['', 'anything'], ...names.touchItems, ...names.touchable], (v) => edit('ev', () => {
        if (v.startsWith('item:')) { e.item = v.slice(5); e.id = ''; } else { e.id = v; delete e.item; }
      }));
    }
    if (e.kind === 'near') {
      // what the kitten comes near, and how near (the zone shows in the scene as a dashed circle)
      const r = h('input', { type: 'number', min: 20, step: 10, value: e.r ?? NEAR_R, title: 'How near, in pixels from its middle' });
      r.addEventListener('input', () => { const v = Number(r.value); if (v > 0) edit('evr' + b.next?.id, () => { e.r = v; }, false); });
      extra = h('span', { class: 'fl-near' }, sel2(e.id || '', [['', 'choose what'], ...names.near], (v) => edit('ev', () => { e.id = v; })), r, 'px');
    }
    if (e.kind === 'time') {
      extra = h('input', { type: 'number', min: 0.5, step: 0.5, value: e.seconds ?? 3 });
      extra.addEventListener('input', () => { const v = Number(extra.value); if (v > 0) edit('evs' + b.next?.id, () => { e.seconds = v; }, false); });
    }
    // with more than one kitten: any kitten's, or only one kitten's
    const byKitten = playingActors().length && ['goal', 'miss', 'bonus', 'touch', 'near'].includes(e.kind)
      ? sel2(e.kitten || '', [['', 'any kitten'], ...kittenOptions()], (v) => edit('ev', () => { if (v) e.kitten = v; else delete e.kitten; }))
      : null;
    return h('div', { class: 'fl-event' }, byKitten, kind, extra);
  }
  function boxBody(n, names) {
    if (n.type === 'start') return [h('b', {}, 'Level start')];
    if (n.type === 'done') return [h('b', {}, 'Level complete'), h('small', {}, 'the success window shows')];
    if (n.type === 'fail') return [h('b', {}, 'Level failed'), h('small', {}, 'the fail window shows')];
    if (n.type === 'act') {
      const a = n.who === NARRATOR ? null : speakerById(n.who);
      const ch = a && charOf(a);
      const states = [[SAY, 'says'], ...(ch ? ch.states.map((st) => [st.id, st.name]) : [])];
      const out = [h('div', { class: 'fl-line2' },
        // older boxes name one placement: the list shows its character, the box keeps what it says until changed
        sel2(a && n.who === a.id ? a.character : n.who, names.who, (v) => edit('who', () => { n.who = v; if (v === NARRATOR) n.state = SAY; })),
        sel2(n.state || SAY, states, (v) => edit('st', () => { n.state = v; })))];
      if ((n.state || SAY) === SAY) {
        const t = h('textarea', { rows: 2, placeholder: 'what it says' }, n.args?.text || '');
        t.addEventListener('input', () => edit('text' + n.id, () => { n.args = { ...(n.args || {}), text: t.value }; }, false));
        const w = h('input', { type: 'checkbox' });
        w.checked = !!n.wait;
        w.addEventListener('change', () => edit('wait', () => { n.wait = w.checked; }));
        out.push(t, h('label', { class: 'fl-check' }, w, 'wait until said'));
      } else if (n.who !== NARRATOR) {
        const sec = h('input', { type: 'number', min: 0, step: 0.5, value: n.args?.seconds || 0 });
        sec.addEventListener('input', () => { const v = Number(sec.value); if (v >= 0) edit('secs' + n.id, () => { n.args = { ...(n.args || {}), seconds: v }; }, false); });
        out.push(h('label', { class: 'fl-check' }, 'for', sec, 's (0 = stays)'));
      }
      return out;
    }
    if (n.type === 'wait') return [h('b', {}, 'Wait'), h('small', {}, 'the first of these')];
    if (n.type === 'tasks') {
      const k = (scene.tasks || []).length;
      return [h('b', {}, 'Tasks'), h('small', {}, k ? `${k} ${k === 1 ? 'task' : 'tasks'} one after another; then it goes on down` : 'no tasks yet: add them in the "Tasks" panel'),
        h('button', { type: 'button', class: 'fl-more', onclick: () => openDock('tasks') }, icon('target'), 'Tasks…')];
    }
    if (n.type === 'if') {
      const c = n.cond || (n.cond = { kind: 'misses', n: 2 });
      const kinds = [['misses', 'misses at least'], ['stars', 'stars at least'], ['bonuses', 'bonuses at least'], ['goal', 'the goal is taken'],
        ...(playingActors().length || c.kind === 'kitten' ? [['kitten', 'the kitten moved is']] : [])];
      const kind = sel2(c.kind, kinds,
        (v) => edit('cond', () => { n.cond = v === 'goal' ? { kind: v, id: names.goals[0]?.[0] || '' } : v === 'kitten' ? { kind: v, id: '@start' } : { kind: v, n: c.n ?? 1 }; }));
      let extra;
      if (c.kind === 'goal') extra = sel2(c.id || '', names.goals, (v) => edit('cond', () => { c.id = v; }));
      else if (c.kind === 'kitten') extra = sel2(c.id || '@start', kittenOptions(), (v) => edit('cond', () => { c.id = v; }));
      else {
        extra = h('input', { type: 'number', min: 0, step: 1, value: c.n ?? 1 });
        extra.addEventListener('input', () => { const v = Number(extra.value); if (v >= 0) edit('condn' + n.id, () => { c.n = v; }, false); });
      }
      return [h('div', { class: 'fl-line2' }, h('b', {}, 'If'), kind, extra)];
    }
    if (n.type === 'show') {
      return [h('div', { class: 'fl-line2' },
        sel2(n.visible === false ? 'hide' : 'show', [['show', 'Show'], ['hide', 'Hide']], (v) => edit('vis', () => { n.visible = v === 'show'; })),
        sel2(n.target || '', [['', '(choose)'], ...names.targets], (v) => edit('target', () => { n.target = v; })))];
    }
    return [h('b', {}, n.type)];
  }
  /** A [+] between boxes: its menu inserts a box at this place; what was here goes after the new box. */
  function plus(key, slot) {
    const open = menuAt === key;
    const out = h('div', { class: 'fl-plus' },
      h('button', { type: 'button', class: 'fl-add' + (open ? ' on' : ''), title: 'Add a box', onclick: () => { menuAt = open ? '' : key; render(); } }, icon('plus')));
    if (open) {
      out.append(h('div', { class: 'fl-menu' }, BOX_TYPES
        .filter(([t]) => (t !== 'done' && t !== 'fail') || !slot.get())
        .map(([t, name, ic]) => h('button', { type: 'button', onclick: () => { menuAt = ''; edit('add', () => slot.set(newBox(t, slot.get()))); } }, icon(ic), name))));
    }
    return out;
  }
  function remove(n, slot) {
    if ((n.type === 'wait' || n.type === 'if') && (n.type === 'wait' ? n.branches.some((b) => b.next) : n.yes || n.no)
      && !confirm('Remove this box together with everything under it?')) return;
    edit('del', () => slot.set(n.type === 'wait' || n.type === 'if' || n.type === 'done' || n.type === 'fail' ? null : n.next));
  }
  /** A chain of boxes from a slot down: each box, a [+] under it, and where an ended branch goes. */
  function chain(slot, key, inWait, names) {
    const col = h('div', { class: 'fl-col' });
    let s = slot;
    let k = key;
    for (let guard = 0; guard < 200; guard++) {
      const n = s.get();
      if (!n) {
        col.append(plus(k, s), h('div', { class: 'fl-end' }, inWait ? '↩ back to the "Wait" above' : 'end of the events'));
        return col;
      }
      const here = s;
      col.append(h('div', { class: 'fl-box ' + n.type },
        ...boxBody(n, names),
        h('button', { type: 'button', class: 'fl-del', title: 'Remove the box', onclick: () => remove(n, here) }, icon('x'))));
      if (n.type === 'done' || n.type === 'fail') return col;
      if (n.type === 'wait') {
        col.append(h('div', { class: 'fl-branches' },
          ...n.branches.map((b, i) => h('div', { class: 'fl-branch' },
            h('div', { class: 'fl-when' }, h('span', {}, 'when'), eventEditor(b, names),
              n.branches.length > 1 ? h('button', { type: 'button', class: 'fl-del', title: 'Remove this event', onclick: () => edit('delb', () => { n.branches.splice(i, 1); }) }, icon('x')) : null),
            chain({ get: () => b.next, set: (v) => { b.next = v; } }, `${n.id}.b${i}`, true, names))),
          h('button', { type: 'button', class: 'fl-more', onclick: () => edit('addb', () => { n.branches.push({ event: { kind: 'miss' }, next: null }); }) }, icon('plus'), 'event')));
        return col;
      }
      if (n.type === 'if') {
        col.append(h('div', { class: 'fl-branches' },
          h('div', { class: 'fl-branch' }, h('div', { class: 'fl-when yes' }, 'yes'), chain({ get: () => n.yes, set: (v) => { n.yes = v; } }, n.id + '.yes', inWait, names)),
          h('div', { class: 'fl-branch' }, h('div', { class: 'fl-when no' }, 'no'), chain({ get: () => n.no, set: (v) => { n.no = v; } }, n.id + '.no', inWait, names))));
        return col;
      }
      const node = n;
      s = { get: () => node.next, set: (v) => { node.next = v; } };
      k = (n.id || 'start') + '.next';
      if (s.get()) col.append(plus(k, s));
    }
    return col;
  }
  const body = $('[data-events-body]');
  function render() {
    if (!dockOpen('events')) return;
    const names = flowNames();
    const r = root();
    const boxes = countBoxes(r) - 1;
    $('[data-events-count]').textContent = boxes > 0 ? `${boxes} ${boxes === 1 ? 'box' : 'boxes'}${hasDone(r) ? ' · they end the level' : ''}` : 'no boxes yet';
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
  if (!confirm(`Delete the character "${ch.name}"? It is also removed from this scene.`)) return false;
  library.characters = library.characters.filter((x) => x !== ch);
  if (scene.characters.some((a) => a.character === ch.id)) change('del-char', () => { scene.characters = scene.characters.filter((a) => a.character !== ch.id); });
  api('DELETE', 'characters/' + ch.id).catch((e) => flash('Not deleted: ' + e.message, true));   // its folder, with the frames
  saveLibrary();
  select(null);
  renderLibrary();
  return true;
}

// ---------------------------------------------------------------- the item editor (in the items work place)
/** A new item before it has a picture: what the item editor starts from for "+ New". */
function newItemDraft() {
  return { id: uniqueId('item', library.items.map((x) => x.id)), name: 'New item', description: '', image: null, w: 0, h: 0, size: 120,
    body: 'dynamic', friction: 0.6, bounce: 0.1, density: 1, detail: 1.5, outline: [] };
}
/** The item's window. isNew: not in the library yet; Save adds it, Close leaves nothing behind. */
function openItemEditor(item, isNew = false) {
  if (closeEditor) closeEditor();
  showSpace('items');
  const modal = itemsView;
  const work = JSON.parse(JSON.stringify(item));
  let showPieces = true;
  /** The area being edited: 0 is the outline traced from the picture, 1… the areas added by hand (work.areas). */
  let cur = 0;
  const areas = () => areasOf(work);
  /** @type {null | { a?: number, i?: number, nail?: boolean }} */
  let dragPoint = null;
  modal.innerHTML = '';
  const view2 = h('div', { class: 'view' }, h('canvas'), h('div', { class: 'tip' }, 'Green: the areas for physics. Click an area to edit it; drag a point to move it; double click on a line adds a point; right click (or Alt + click) removes a point.'));
  const c2 = /** @type {HTMLCanvasElement} */ (view2.querySelector('canvas'));
  const g = /** @type {CanvasRenderingContext2D} */ (c2.getContext('2d'));
  const info = h('p', { class: 'hint' });
  const warn = h('p', { class: 'warn' });
  const removeAreaBtn = h('button', { type: 'button', class: 'danger', onclick: () => removeArea() }, 'Remove this area');
  const thumbImg = h('img', { class: 'thumb', src: work.image ? dataUrl(work.image) : '', alt: '', hidden: !work.image });
  const sizeTag = h('b', {}, work.image ? `${work.w}×${work.h}` : '');
  const pictureLabel = h('span', {}, work.image ? 'Change the picture' : 'Pick a picture');

  // hanging: how firmly the nail holds (the nail point itself is dragged on the picture)
  const hangBox = h('div', { class: 'hang-box' },
    h('p', { class: 'hint' }, 'Hangs on the brown nail: drag it over the picture to choose where it is held.'),
    field('Force that knocks it off', work.grip ?? NAIL_GRIP, (v) => { if (v === NAIL_GRIP) delete work.grip; else work.grip = v; }, { tip: 'How many times its own weight the nail holds before letting go. 0: never falls. 10: falls even from a jump at the side. 30: a jump at the side swings it, the kitten on top knocks it down. 80: hardly ever falls.', kind: 'range', min: 0, max: 80, step: 1 }),
    field('How much it swings', work.swing ?? SWING, (v) => { if (v === SWING) delete work.swing; else work.swing = v; }, { tip: 'How long it swings after a push: 0 stops at once, 5 is usual, 10 swings for long. How hard a hit turns it depends on the weight (density): a lighter one turns more.', kind: 'range', min: 0, max: 10, step: 0.5 }),)
  hangBox.hidden = work.body !== 'hang';
  const form = h('form', { onsubmit: (e) => e.preventDefault() },
    h('h3', {}, 'Item'),
    field('Name', work.name, (v) => { work.name = v; }, { kind: 'text' }),
    field('Description', work.description, (v) => { work.description = v; }, { kind: 'area' }),
    h('div', { class: 'field' }, h('span', {}, 'Picture', sizeTag), thumbImg,
      h('label', { class: 'add' }, pictureLabel, h('input', { type: 'file', accept: PICTURES, hidden: true, onchange: async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const path = await uploadPng(file, 'items/' + work.id);
        const im = await loadImage(path);
        const first = !work.image;
        const ratio = first ? 0 : work.size / work.w;
        work.image = path;
        work.w = im.naturalWidth;
        work.h = im.naturalHeight;
        if (first) {
          // the first picture of a new item: its size, how finely it is traced and, if not given yet, its name
          work.size = Math.round(Math.min(work.w, 220));
          work.detail = round(Math.max(1.5, Math.hypot(work.w, work.h) / 90), 1);
          if (work.name === 'New item') work.name = file.name.replace(/\.(png|jpe?g|webp)$/i, '').replace(/[-_]+/g, ' ');
        } else work.size = Math.round(work.w * ratio);
        thumbImg.setAttribute('src', dataUrl(path));
        thumbImg.hidden = false;
        sizeTag.textContent = `${work.w}×${work.h}`;
        pictureLabel.textContent = 'Change the picture';
        await retrace();
        if (first) { const nameBox = /** @type {HTMLInputElement | null} */ (form.querySelector('input[type=text]')); if (nameBox) nameBox.value = work.name; }
      } }))),
    field('Width in the scene (px)', work.size, (v) => { work.size = clamp(Math.round(v), 4, 5000); }, { min: 4, max: 5000, step: 1 }),
    h('hr'),
    h('h4', {}, 'Physics'),
    h('div', { class: 'field' }, h('span', {}, 'Kind'),
      h('div', { class: 'radio' },
        ...[['static', 'Static (like furniture)'], ['dynamic', 'Falls and can be pushed'], ['hang', 'Hanging and can be pushed']].map(([v, text]) => {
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
    field('Friction', work.friction, (v) => { work.friction = v; }, { tip: 'How slippery the item is: 0 slides like ice, 1 stops at once.', kind: 'range', min: 0, max: 1, step: 0.05 }),
    field('Bounce', work.bounce, (v) => { work.bounce = v; }, { tip: 'How much it bounces when it falls or is hit: 0 not at all, 1 like a ball.', kind: 'range', min: 0, max: 1, step: 0.05 }),
    field('Weight (density)', work.density, (v) => { work.density = v; }, { tip: 'How heavy it is for its size: a heavy one is hard to push and turn, a light one easy.', kind: 'range', min: 0.1, max: 5, step: 0.1 }),
    sidesBox(),
    h('p', { class: 'hint' }, 'A ticked side stops the kitten; through an unticked one it passes in front of the item. Only the top: a shelf or a box it lands on from any way, without hitting the edge. Top and the sides: a table it jumps onto from below. Only for the kitten: other items always bump.'),
    field('Sounds like', work.sound || 'wood', (v) => { if (v === 'wood') delete work.sound; else work.sound = v; }, { kind: 'select', options: SOUNDS, tip: 'The sound when the kitten lands on it, when it is knocked and when it breaks.' }),
    h('hr'),
    h('h4', {}, 'Breaking'),
    field('Just background', !!work.decor, (v) => { work.decor = v; }, { kind: 'check', tip: 'Only a picture for looks (a rug, a picture on the wall): nothing touches it, it does not fall and is not a goal. Each copy in a scene can still be made interactive.' }),
    field('Breaks', !!work.breakable, (v) => { work.breakable = v; }, { kind: 'check' }),
    field('Strength', work.strength ?? 6, (v) => { work.strength = v; }, { tip: 'How hard a hit it takes before breaking, in m/s: a cup about 4, a box about 12. Only with "Breaks".', kind: 'range', min: 1, max: 20, step: 0.5, suffix: ' m/s' }),
    field('Breaks when the kitten hits it', !!work.kittenBreaks, (v) => { work.kittenBreaks = v; }, { kind: 'check', tip: 'Off (the default): the kitten cannot break it by jumping on it; it has to push it off so it falls and breaks.' }),
    h('p', { class: 'hint' }, 'Without "kitten hits it" the kitten cannot break it by jumping on it: it has to push it so it falls and breaks. Only items that fall and can be pushed break.'),
    h('hr'),
    h('h4', {}, 'Areas for physics'),
    field('Detail', work.detail, (v) => { work.detail = v; retrace(); }, { tip: 'How closely the outline traced from the picture (area 1) follows it: less is closer but with more points. The slider traces it again and drops manual changes to it; the added areas stay.', kind: 'range', min: 0.5, max: 20, step: 0.5, suffix: ' px' }),
    field('show the physics parts', showPieces, (v) => { showPieces = v; }, { kind: 'check' }),
    h('div', { class: 'row' },
      h('button', { type: 'button', onclick: addArea }, icon('plus'), 'Area'),
      removeAreaBtn),
    h('p', { class: 'hint' }, 'One item can have more areas: say the seat of a sofa and the top of its back, so the kitten can stand on both. Areas are the same item: same kind, weight and the rest.'),
    info, warn,
    h('div', { class: 'actions' },
      isNew ? null : h('button', { type: 'button', class: 'danger', onclick: () => { if (deleteItem(item)) close(); } }, 'Delete'),
      h('span', { style: 'flex:1' }),
      h('button', { type: 'button', onclick: () => close() }, 'Close'),
      h('button', { type: 'button', class: 'primary', onclick: save }, 'Save')),
  );
  modal.append(
    h('div', { class: 'items-head' },
      h('button', { type: 'button', class: 'ghost', onclick: () => close() }, icon('arrow-left'), 'Back to the scene'),
      h('h3', {}, item.name)),
    h('div', { class: 'dialog' }, view2, form));

  /** The item as a little box with a checkbox on each side: the ticked sides stop the kitten. */
  function sidesBox() {
    const box = h('div', { class: 'sides' }, h('span', { class: 'sides-face' }, 'item'));
    const show = () => { for (const side of SIDES) box.classList.toggle('on-' + side, stopsOf(work).includes(side)); };
    for (const side of SIDES) {
      const cb = h('input', { type: 'checkbox', title: side });
      cb.checked = stopsOf(work).includes(side);
      cb.addEventListener('change', () => {
        const on = SIDES.filter((s) => (s === side ? cb.checked : stopsOf(work).includes(s)));
        if (on.length === SIDES.length) delete work.stops; else work.stops = on;
        show();
      });
      box.append(h('label', { class: 'sides-' + side, title: side }, cb));
    }
    show();
    return h('div', { class: 'field' }, h('span', {}, 'Stops the kitten'), box);
  }
  function addArea() {
    // a flat box near the top of the picture, to drag where it is needed
    const x0 = round(work.w * 0.3);
    const x1 = round(work.w * 0.7);
    const y0 = round(work.h * 0.05);
    const y1 = round(work.h * 0.15);
    (work.areas ||= []).push([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
    cur = work.areas.length;
  }
  function removeArea() {
    if (cur < 1) return;
    work.areas.splice(cur - 1, 1);
    cur = 0;
  }
  async function retrace() {
    const { alpha, w, h: hh } = await alphaOf(work.image);
    work.outline = outlineFromAlpha(alpha, w, hh, work.detail);
  }
  function save() {
    if (!work.image) { flash('Pick a picture for the item first', true); return; }
    if (work.body !== 'hang') for (const key of ['nail', 'grip', 'swing']) { delete work[key]; delete item[key]; }
    if (!work.areas?.length) { delete work.areas; delete item.areas; }
    for (const key of ['stops', 'sound']) if (!(key in work)) delete item[key];   // back to the usual: not kept from before
    Object.assign(item, work);
    if (isNew) { library.items.push(item); isNew = false; sel = { kind: 'item', id: item.id }; }
    saveLibrary();
    renderLibrary();
    renderPanel();
    if (opts.gravity) startSettle();
    close();
  }
  function close() {
    // a new item closed without saving: its folder (with the picture picked) goes away again
    if (isNew && work.image) api('DELETE', 'items/' + work.id).catch(() => {});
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
  /** The point under the mouse: in the area being edited first, then in the others. */
  const near = (pt) => {
    const all = areas();
    for (const a of [cur, ...all.keys()]) {
      const i = all[a].findIndex(([x, y]) => Math.hypot(x - pt.x, y - pt.y) < 8 / pt.z);
      if (i >= 0) return { a, i };
    }
    return null;
  };
  /** The area under the mouse (the last one drawn on top first). */
  const areaAt = (pt) => { const all = areas(); for (let a = all.length - 1; a >= 0; a--) if (pointInPolygon(pt.x, pt.y, all[a])) return a; return -1; };
  c2.addEventListener('pointerdown', (e) => {
    const pt = toImg(e);
    if (work.body === 'hang' && e.button === 0 && work.nail && Math.hypot(work.nail[0] - pt.x, work.nail[1] - pt.y) < 10 / pt.z) {
      dragPoint = { nail: true };
      c2.setPointerCapture(e.pointerId);
      return;
    }
    if (e.button !== 0) return;
    const hit = near(pt);
    if (!hit) { const a = areaAt(pt); if (a >= 0) cur = a; return; }
    cur = hit.a;
    const poly = areas()[hit.a];
    if (e.altKey) { if (poly.length > 3) poly.splice(hit.i, 1); return; }
    dragPoint = hit;
    c2.setPointerCapture(e.pointerId);
  });
  c2.addEventListener('pointermove', (e) => {
    if (!dragPoint) return;
    const pt = toImg(e);
    const q = [round(clamp(pt.x, 0, work.w)), round(clamp(pt.y, 0, work.h))];
    if (dragPoint.nail) work.nail = q; else areas()[dragPoint.a][dragPoint.i] = q;
  });
  c2.addEventListener('pointerup', () => { dragPoint = null; });
  c2.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const hit = near(toImg(e));
    const poly = hit && areas()[hit.a];
    if (poly && poly.length > 3) poly.splice(hit.i, 1);
  });
  c2.addEventListener('dblclick', (e) => {
    const pt = toImg(e);
    let best = null;
    let bestD = 10 / pt.z;
    areas().forEach((poly, a) => {
      for (let i = 0; i < poly.length; i++) {
        const { d } = distToSegment(pt.x, pt.y, poly[i], poly[(i + 1) % poly.length]);
        if (d < bestD) { bestD = d; best = { a, i }; }
      }
    });
    if (best) { cur = best.a; areas()[best.a].splice(best.i + 1, 0, [round(pt.x), round(pt.y)]); }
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
    const all = areas();
    if (cur >= all.length) cur = 0;
    const crosses = all.map((poly) => poly.length >= 3 && selfIntersects(poly));
    if (showPieces) {
      const colors = ['#ff6b6b', '#ffd23f', '#4f9dff', '#c77dff', '#19c37d', '#ff9f43'];
      all.filter((_, a) => !crosses[a]).flatMap((poly) => convexPieces(poly)).forEach((piece, n) => {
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
    // the other areas thin, the one being edited thick with its points on top
    for (const a of [...[...all.keys()].filter((a) => a !== cur), cur]) {
      const poly = all[a];
      g.beginPath();
      poly.forEach((q, i) => { const [x, y] = P(q); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
      g.closePath();
      g.strokeStyle = crosses[a] ? '#ff6b6b' : '#19c37d';
      g.lineWidth = a === cur ? 2.5 : 1.2;
      g.setLineDash(a === cur ? [] : [5, 4]);
      g.stroke();
      g.setLineDash([]);
      const r = a === cur ? 3.5 : 2;
      for (const q of poly) {
        const [x, y] = P(q);
        g.fillStyle = '#fff';
        g.strokeStyle = '#111';
        g.fillRect(x - r, y - r, r * 2, r * 2);
        g.strokeRect(x - r, y - r, r * 2, r * 2);
      }
    }
    if (work.body === 'hang' && work.nail) { const [x, y] = P(work.nail); drawNail(x, y, 8, g); }
    const parts = all.reduce((n, poly, a) => n + (crosses[a] ? 0 : convexPieces(poly).length), 0);
    info.textContent = `Area ${cur + 1} of ${all.length}${cur ? '' : ' (traced)'}: ${all[cur].length} points · ${parts} physics parts in all`;
    warn.textContent = crosses.some(Boolean) ? 'An area crosses itself: fix its points (area 1: or trace it again).' : '';
    removeAreaBtn.disabled = cur < 1;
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
    h('div', { class: 'guide', role: 'dialog', 'aria-label': 'Guide' },
      h('div', { class: 'guide-head' },
        h('h3', {}, 'Guide'),
        h('button', { type: 'button', class: 'accent', onclick: () => { close(); startTour(); } }, icon('map'), 'Tour'),
        h('button', { type: 'button', class: 'icon-only ghost', 'aria-label': 'Close', onclick: () => close() }, icon('x'))),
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
    if (key === 'home') { if (closeEditor) closeEditor(); select(null); docksOpen.clear(); renderDock(); }
    else if (key?.startsWith('tab:')) { if (closeEditor) closeEditor(); showTab(key.slice(4)); }
    else if (key?.startsWith('dock:')) { if (closeEditor) closeEditor(); openDock(key.slice(5)); }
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
      h('div', { class: 'tour-count' }, `${i + 1} of ${TOUR.length}`),
      h('h4', {}, st.title),
      h('p', {}, st.text),
      h('div', { class: 'tour-actions' },
        h('button', { type: 'button', class: 'ghost', onclick: () => close() }, last ? 'Close' : 'Stop'),
        h('span', { class: 'spacer' }),
        i ? h('button', { type: 'button', onclick: () => go(-1) }, 'Back') : null,
        h('button', { type: 'button', class: 'accent', onclick: () => go(1) }, last ? 'Done' : 'Next')));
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
  const pic = asGame ? null : hud()[isMuted() ? 'btnSoundOff' : 'btnSoundOn'];
  b.classList.toggle('hud-pic', !!pic);
  b.innerHTML = pic ? `<img src="${dataUrl(pic)}" alt="">` : ICONS[isMuted() ? 'volume-x' : 'volume-2'];
  b.dataset.tip = asGame ? 'Звук' : isMuted() ? 'Sound on (M)' : 'Sound off (M)';
  if (asGame) b.setAttribute('aria-label', isMuted() ? 'Пусни звука' : 'Спри звука');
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
  depth: () => toggleDepthView(),
  zoom100: () => { const cw = canvasW(); const ch = canvasH(); const cx = view.x + cw / 2 / view.z; const cy = view.y + ch / 2 / view.z; view.z = 1; view.x = cx - cw / 2; view.y = cy - ch / 2; },
  play: () => (mode === 'play' ? stopPlay() : startPlay()),
  stop: stopPlay,
  restart: () => restartKitten(),
  sound: () => toggleSound(),
  keep: () => { $('[data-done]').hidden = true; },
  next: nextLevel,
  prev: () => goLevel(-1),
  // the game: the little house goes to the kitten's room, "Картата" after a level to the map
  home: () => { if (!gameScreens) return; const lesson = isLesson(scene.id); stopPlay(); gameScreens.openRoom(lesson ? { opened: 'lessons' } : {}); },
  map: () => { if (!gameScreens) return; stopPlay(); gameScreens.openMap(scene.id); },
  free: () => playCampaignLevel(scene.id, true),
  build: () => buildGame().catch((e) => flash('Not built: ' + e.message, true)),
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
  if (deviceSim) return;                // only the device's frame here: the game has the keys inside it
  const tag = /** @type {HTMLElement} */ (e.target).tagName;
  const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  const cmd = e.metaKey || e.ctrlKey;
  if (cmd && e.key.toLowerCase() === 's') { e.preventDefault(); saveScene(); return; }
  if (e.key === 'Escape' && !menu.hidden) { openMenu(false); return; }
  if (typing || space !== 'scene') return;
  if (mode === 'play') {
    if (playKey(e)) { e.preventDefault(); return; }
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
  if (e.key === 'Delete' || e.key === 'Backspace') { if (sel?.kind === 'placed' || sel?.kind === 'solid' || sel?.kind === 'actor' || sel?.kind === 'overlay' || sel?.kind === 'place' || sel?.kind === 'control' || sel?.kind === 'zone') { e.preventDefault(); removeSelected(); } return; }
  const k = e.key.toLowerCase();
  if (k === 'v') setTool('select');
  else if (k === 'l') setTool('line');
  else if (k === 'z') setTool('zone');
  else if (k === 'p') startPlay();
  else if (k === 'd') toggleDepthView();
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

// ---------------------------------------------------------------- the game on a computer: inside a device
/** Each device's screen in CSS pixels, held sideways (the scene's 540 is its height). */
const DEVICE_SCREEN = { iphone: [852, 393], android: [915, 412], 'phone-16-9': [667, 375], 'ipad-air': [1180, 820], ipad: [1080, 810] };
const DEVICE_BEZEL = 14;
/** True while this page only shows the game in a device (the game itself runs in the frame inside it). */
let deviceSim = false;
/**
 * A ?play link opened on a computer: the page becomes a phone (or a tablet) at its real size, and the game runs inside
 * it in a frame of the device's size, so it sees that screen (its proportions, its CSS for small screens), as on the
 * device. A select under it changes the device. Not inside that frame, not on a phone, not in a built file.
 */
function showDeviceSim() {
  const link = new URLSearchParams(location.search);
  if (!link.has('play') || BUILD || onPhone() || window.top !== window || !location.protocol.startsWith('http')) return false;
  deviceSim = true;
  document.title = 'Angle Kittens';
  const frame = h('iframe', { class: 'sim-screen', src: location.href, title: 'Angle Kittens', allow: 'autoplay; fullscreen' });
  const phone = h('div', { class: 'sim-phone' }, frame);
  const holder = h('div', { class: 'sim-holder' }, phone);
  const pick = h('select', { 'aria-label': 'Device' }, ...DEVICES.map((d) => h('option', { value: d.id }, d.name)));
  pick.value = device.id;
  const fit = () => {
    const [w, hh] = DEVICE_SCREEN[device.id] || DEVICE_SCREEN.iphone;
    const ow = w + 2 * DEVICE_BEZEL;
    const oh = hh + 2 * DEVICE_BEZEL;
    const k = Math.min(1, (innerWidth - 32) / ow, (innerHeight - 80) / oh);   // smaller only when the window is
    Object.assign(phone.style, { width: w + 'px', height: hh + 'px', transform: `scale(${k})` });
    phone.style.setProperty('--sim-r', device.radius + 'px');
    phone.classList.toggle('notch', !!device.notch);
    Object.assign(holder.style, { width: ow * k + 'px', height: oh * k + 'px' });
  };
  pick.addEventListener('change', () => {
    device = DEVICES.find((d) => d.id === pick.value) || device;
    try { localStorage.setItem('ak-editor-device', device.id); } catch { /* fine */ }
    fit();
  });
  window.addEventListener('resize', fit);
  document.body.replaceChildren(h('div', { class: 'sim-page' }, holder,
    h('label', { class: 'sim-bar' }, 'Device ', pick, h('span', {}, 'the game as on the device, at its real size'))));
  fit();
  return true;
}

// ---------------------------------------------------------------- start
(async function start() {
  if (showDeviceSim()) return;
  icons();
  // a tab's tip: its name as a title, then what it is for (the first line of its title, then the rest)
  const tabTip = h('div', { class: 'tab-tip', hidden: true });
  $('.tabs').append(tabTip);
  let tipTimer = 0;                     // the tip shows only after the pointer rests on a tab a moment
  for (const el of $$('.tabs [title]')) {
    const [name, ...rest] = (el.getAttribute('title') || '').split('\n');
    el.removeAttribute('title');
    el.addEventListener('mouseenter', () => {
      clearTimeout(tipTimer);
      tipTimer = setTimeout(() => { tabTip.replaceChildren(h('b', {}, name), rest.join(' ')); tabTip.hidden = false; }, 750);
    });
    el.addEventListener('mouseleave', () => { clearTimeout(tipTimer); tabTip.hidden = true; });
  }
  setTool('select');
  showSpace('scene');
  showTab(['scene', 'items', 'characters', 'overlays', 'hud', 'order', 'controls'].includes(rightTab) ? rightTab : 'items');
  readOnly = !!BUILD || !(await fetch('/api/scenes').then((r) => r.ok && !!r.headers.get('content-type')?.includes('json')).catch(() => false));
  try {
    library = await api('GET', 'library');
    library.items ||= [];
    library.backgrounds ||= [];
    library.characters ||= [];
    library.overlayItems ||= [];
    applyHud();
    sceneList = await api('GET', 'scenes');
    const saved = await api('GET', 'levels').catch(() => ({}));
    levelOrder = saved.order || [];
    if (saved.places?.length) levelPlaces = saved.places;
    if (!levelOrder.length) levelOrder = sceneList.map((s) => s.id);   // no order yet: the scenes as they are listed
  } catch (e) {
    flash('No connection to the server: run python3 editor/server.py', true);
  }
  // a link can name the scene and start it at once (for a phone): ?scene=<id>&play
  const link = new URLSearchParams(location.search);
  let wanted = asGame ? ROOM_SCENE : link.get('scene');
  if (!wanted) try { wanted = localStorage.getItem('ak-editor-scene'); } catch { /* fine */ }
  const first = sceneList.find((s) => s.id === wanted) || sceneList[0];
  if (first) await openScene(first.id);
  else { newScene(false); dirty = false; }
  fitView();
  renderAll();
  requestAnimationFrame(loop);
  if (link.has('play') || BUILD) {
    playerOnly = true;
    $('[data-app]').classList.add('player');
    ownKitten = readPlayer().kitten || '';
    document.title = asGame ? 'Angle Kittens' : (scene.name || 'Angle Kittens') + ' · Angle Kittens';
    if (asGame) {
      $('[data-app]').classList.add('game');
      const again = $('.topbar [data-act=restart]');
      again.dataset.tip = 'Отначало';
      again.setAttribute('aria-label', 'Отначало');
      gameScreens = createGameScreens(document.body, {
        intro: INTRO_ART.map(dataUrl),
        valley: VALLEY_ART.map(dataUrl),
        openRoom,
        progress: campaignProgress,
        kittens: gameKittens(),
        passed: passedLevels,
        levels: campaignLevels,
        places: campaignPlaces,
        backdrop: () => { const b = library.backgrounds.find((x) => x.id === scene.background); return b ? dataUrl(b.image) : null; },
        play: playCampaignLevel,
        playLesson,
        muted: isMuted,
        setMuted: (on) => { setMuted(on); renderSoundButton(); },
        sound: sfx,
        chosen: (player) => { ownKitten = player.kitten || ''; },
        icons: gameIcons(),
      });
      gameScreens.open();
    } else startPlay();
  }
  // for checks from the browser console
  Object.assign(window, { __editor: { get scene() { return scene; }, get library() { return library; }, get sim() { return sim; }, startPlay, stopPlay, finishLevel, placeItem, placeCharacter, select, view, cam, addPictures, openItemEditor, openCharacterEditor, saveScene, exportLevel, importLevel } });
})();
