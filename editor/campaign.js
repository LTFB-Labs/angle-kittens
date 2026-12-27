/** The valley, on the room's button to the map. */
export const WORLD_ART = 'images/karta-dolina-5.webp';
export const ROOM_CHEST_ITEM = 'wooden-chest';
/** The game's money is fish cookies (рибки курабийки): their picture (looks/hud/make-fish-cookie.py). */
export const FISH_ART = 'images/ribka-kurabiyka.png';
/** The chest's id in the room (its place is kept apart: it is the room's, not bought). */
export const CHEST = 'chest';
/** The room: a scene made in the editor (the bright attic, wider and taller than the screen). */
export const ROOM_SCENE = 'kotka-staya';
/**
 * The lessons: scenes that teach how the game is played (scene.lesson: a hand shows the move on the paw's arc). They are
 * opened from the room, are not in the levels' order and give no stars; the ones done are kept in the progress.
 */
export const LESSONS = [
  { id: 'urok-lapichka', label: 'Лапичката', text: 'Как се скача' },
  { id: 'urok-gradusi', label: 'Градусите', text: 'Прав, остър и тъп ъгъл' },
  { id: 'urok-zvezdi', label: 'Звездите', text: 'Скок до целта' },
];
export const isLesson = (id) => LESSONS.some((l) => l.id === id);
/** The laser pointer's picture (looks/hud/make-laser.py). */
export const LASER_ART = 'images/lazerche.png';
/** What is sold to play with in the room, not put in it: the laser (a tap on the screen and the kitten jumps there). */
export const ROOM_TOOLS = [{ id: 'laser', label: 'Лазерче', price: 10, tool: true, image: LASER_ART }];
/** The kittens: the first ones are open from the start, then one more every few passed levels. */
export const KITTENS_AT_START = 3;
export const LEVELS_PER_KITTEN = 3;
/** How many passed levels open the kitten at this place in the list. */
export const kittenNeed = (index) => Math.max(0, index - KITTENS_AT_START + 1) * LEVELS_PER_KITTEN;

export const ROOM_ITEMS = [
  { id: 'toys', label: 'Кълбо прежда', item: 'yarn-basket', price: 2 },
  { id: 'post', label: 'Драскалка', item: 'scratching-post', price: 3 },
  { id: 'tunnel', label: 'Котешки тунел', item: 'cat-tunnel', price: 4 },
  { id: 'sofa', label: 'Диван', item: 'sofa', price: 5 },
  { id: 'cup', label: 'Чаша с лапичка', item: 'room-item-22', price: 1, fragile: true, daily: true },
  { id: 'vase', label: 'Ваза', item: 'vase', price: 2, fragile: true, daily: true },
  { id: 'fish', label: 'Играчка рибка', item: 'toy-fish', price: 2, daily: true },
  { id: 'frame', label: 'Рамка със снимка', item: 'photo-frame', price: 2, fragile: true, daily: true },
];

const PROGRESS = 'ak-campaign';

export function createCampaignProgress() {
  let state = { stars: {}, coins: 0, rewards: {}, owned: {}, placed: {}, chestAt: { x: 80, y: 76 }, chestDay: null, lessons: {} };
  try {
    const saved = JSON.parse(localStorage.getItem(PROGRESS) || 'null');
    if (saved) state = { ...state, ...saved };
    else {
      const completed = JSON.parse(localStorage.getItem('ak-levels-done') || '[]');
      state.stars = Object.fromEntries(completed.map((id) => [id, 1]));
    }
  } catch { /* a new progress record is ready */ }

  function save() {
    try { localStorage.setItem(PROGRESS, JSON.stringify(state)); } catch { /* keep this session playable */ }
  }

  return {
    stars: (id) => state.stars[id] || 0,
    complete(id, stars) {
      state.stars[id] = Math.max(state.stars[id] || 0, stars);
      save();
    },
    learned: (id) => state.lessons[id] === true,
    learn(id) { state.lessons[id] = true; save(); },
    coins: () => state.coins,
    reward(level, item) {
      if (!item) return false;
      const key = JSON.stringify([level, item]);
      if (state.rewards[key]) return false;
      state.rewards[key] = true;
      state.coins += 1;
      save();
      return true;
    },
    owned: (id) => state.owned[id] === true,
    buy(item) {
      if (state.owned[item.id] || state.coins < item.price) return;
      state.coins -= item.price;
      state.owned[item.id] = true;
      save();
    },
    breakItem(item) {
      if (!item.fragile || !state.owned[item.id] || !state.placed[item.id]) return;
      delete state.owned[item.id];
      delete state.placed[item.id];
      save();
    },
    chestAt: () => state.chestAt,
    moveChest(point) { state.chestAt = point; save(); },
    dailyGift(items, now = new Date()) {
      const day = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000;
      const gifts = items.filter((entry) => entry.daily);
      const item = gifts[day % gifts.length];
      if (!item || (state.chestDay !== null && state.chestDay >= day)) return null;
      state.chestDay = day;
      const coins = state.owned[item.id] ? 2 : 0;
      if (coins) state.coins += coins;
      else state.owned[item.id] = true;
      save();
      return { item, coins };
    },
    placed: (id) => state.placed[id],
    place(id, point) {
      if (!state.owned[id]) return;
      if (point) state.placed[id] = point;
      else delete state.placed[id];
      save();
    },
  };
}

/** The kittens' frames asked for so far (url → picture), kept so that they show at once. */
const frames = new Map();
/** first: before anything else (the frame a kitten is first seen in). */
export function loadFrame(src, first = false) {
  if (!frames.has(src)) { const im = new Image(); if (first) im.fetchPriority = 'high'; let left = 4; im.addEventListener('error', () => { if (left-- > 0) setTimeout(() => { im.src = src; }, 600); }); im.src = src; frames.set(src, im); }
  return frames.get(src);
}
/** The picture a kitten is drawn in, in its frames' pixels: a sitting kitten is about 200 × 227, with its arms up 261 high. */
const KITTEN_BOX = { w: 280, h: 262 };
/** From the middle of a frame to the middle of what is drawn in it (some have an empty side). */
const middles = new Map();
function middleOf(src, im) {
  if (!middles.has(src)) {
    const c = document.createElement('canvas');
    c.width = im.naturalWidth;
    c.height = im.naturalHeight;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(im, 0, 0);
    const { data } = g.getImageData(0, 0, c.width, c.height);
    let from = c.width;
    let to = 0;
    for (let y = 0; y < c.height; y += 3) for (let x = 0; x < c.width; x++) if (data[(y * c.width + x) * 4 + 3] > 40) { if (x < from) from = x; if (x > to) to = x; }
    middles.set(src, (from + to) / 2 - c.width / 2);
  }
  return middles.get(src);
}
/**
 * A kitten that goes from frame to frame: { node, show(set, i) }. sets: { idle: [urls] }. Every kitten is drawn at
 * the same scale, its feet at the bottom middle. The frames are kept loaded, and one not loaded yet leaves the one before it,
 * so the kitten never blinks out.
 */
export function kittenPicture(cls, sets) {
  const node = document.createElement('canvas');
  node.className = cls;
  node.width = KITTEN_BOX.w;
  node.height = KITTEN_BOX.h;
  node.setAttribute('aria-hidden', 'true');
  let shown = '';
  const show = (set, i) => {
    const list = sets[set]?.length ? sets[set] : sets.idle;
    const src = list?.[Math.floor(i) % list.length];
    const im = src && loadFrame(src);
    const lead = src && loadFrame(list[0]);           // the whole set stands where its first frame does
    if (!im || src === shown || !im.complete || !im.naturalWidth || !lead.complete || !lead.naturalWidth) return;
    shown = src;
    const g = node.getContext('2d');
    g.clearRect(0, 0, node.width, node.height);
    g.drawImage(im, (KITTEN_BOX.w - im.naturalWidth) / 2 - middleOf(list[0], lead), KITTEN_BOX.h - im.naturalHeight);
  };
  const first = sets.idle?.[0];
  if (first) { const im = loadFrame(first, true); if (im.complete && im.naturalWidth) show('idle', 0); else im.addEventListener('load', () => { if (!shown) show('idle', 0); }); }
  return { node, show };
}

/** Puts kids in a node, leaving out the missing ones (replaceChildren would show them as "null"). */
function fill(node, ...kids) {
  node.replaceChildren(...kids.filter((k) => k !== null && k !== undefined && k !== false));
}

/** The places of the valley in their order, each with its own map (map.js has where everything is on them). */
export const DEFAULT_PLACES = [
  { id: 'kashta', name: 'Къщата', image: 'images/karta-kashta.webp' },
  { id: 'gradina', name: 'Градината', image: 'images/karta-gradina.webp' },
  { id: 'most', name: 'Мостът', image: 'images/karta-most.webp' },
  { id: 'gora', name: 'Горичката', image: 'images/karta-gora.webp' },
  { id: 'skali', name: 'Скалите', image: 'images/karta-skali.webp' },
].map((p) => ({ ...p, levels: [] }));

/**
 * The room's buttons over the room scene (the room itself is a level played in the editor's player): the fish,
 * the lessons, the kitten, the shop, the inventory and the settings at the top right; the map at the top left, to go and play; at the bottom a notice and, while things are being moved, "Готово",
 * "Прибери" for a picked thing and "Отвори ковчежето" for the chest. The editor calls update() when its state changes.
 *   kittens: [{ id, name, idle, need }]  need: how many passed levels open the kitten (0: open from the start)
 *   items: what is sold for the room (with a picture); tools: what is sold to play with (the laser)
 *   passed(): how many levels are passed; kitten(): the kitten in the room
 *   onEdit(): moving things starts; onDone(): it ends; onPutIn(item), onPutAway(id), onKitten(id), onMap(), onSettings(), onLesson(id)
 *   opened: the panel open at the start ('lessons' after a lesson)
 *   mapArt: the big map's picture, on its button
 */
export function roomHud(el, { kittens = [], icons = {}, progress, items, tools = [], passed = () => 0, kitten, mapArt, opened = '', onMap, onSettings, onLesson, onKitten, onEdit, onDone, onPutIn, onPutAway }) {
  const node = el('section', { class: 'gs-room gs-room-hud', 'aria-label': 'Котешката стая' });
  let drawer = opened;             // the panel open from the top: 'lessons', 'kittens', 'shop', 'inventory' or none
  let notice = '';
  /** @type {{ editing: boolean, selected: string | null }} */
  let state = { editing: false, selected: null };
  const say = (text) => { notice = text; render(); };
  const toggle = (name) => {
    const things = (d) => d === 'shop' || d === 'inventory';
    const before = drawer;
    drawer = drawer === name ? '' : name;
    notice = '';
    // putting things in the room is moving things; with another panel, or none, the room is played in again
    if (things(drawer)) onEdit?.(); else if (things(before)) onDone?.();
    render();
  };
  /** The money: fish, with the fish's picture. */
  const fish = () => (icons.fish ? el('img', { class: 'gs-fish', src: icons.fish, alt: 'рибки' }) : '🐟');
  const locked = (k) => passed() < (k.need || 0) && k.id !== kitten()?.id;   // the kitten in the room is the child's already

  function render() {
    const owned = items.filter((item) => progress.owned(item.id));
    const inventory = owned.filter((item) => !progress.placed(item.id));   // the inventory: what is not in the room
    const shop = [...tools, ...items].filter((item) => !progress.owned(item.id));
    const chosen = owned.find((item) => item.id === state.selected);
    const current = kitten();
    const iconButton = (name, label, content) => el('button', { type: 'button', class: 'gs-icon-btn', title: label, 'aria-label': label,
      'aria-pressed': String(drawer === name), onclick: () => toggle(name), html: typeof content === 'string' ? content : undefined },
    typeof content === 'string' ? null : content);
    /** A thing as a card: its picture, its name and, in the shop, its price. */
    const itemCard = (item, price, onclick) => el('button', { type: 'button', class: 'gs-item', disabled: price > progress.coins(), onclick },
      el('img', { src: item.image, alt: '', draggable: 'false' }), el('b', {}, item.label),
      price ? el('span', {}, String(price), fish()) : null, item.fragile ? el('small', {}, 'чупливо') : null);
    const nextLesson = LESSONS.find((l) => !progress.learned(l.id));
    const panels = {
      lessons: () => [el('h2', {}, 'Научи се да играеш'), el('div', { class: 'gs-lessons' },
        ...LESSONS.map((l, i) => el('button', { type: 'button', class: `gs-lesson${progress.learned(l.id) ? ' learned' : l === nextLesson ? ' next' : ''}`, onclick: () => onLesson?.(l.id) },
          el('i', {}, progress.learned(l.id) ? '✓' : String(i + 1)),
          el('span', {}, el('b', {}, l.label), el('small', {}, l.text)))))],
      kittens: () => [el('h2', {}, 'Избери коте'), el('div', { class: 'gs-kittens' },
        ...kittens.map((k) => {
          const closed = locked(k);
          const left = (k.need || 0) - passed();
          return el('button', { type: 'button', class: `gs-pick${closed ? ' locked' : ''}`, disabled: closed, 'aria-pressed': String(k.id === current?.id),
            title: closed ? `Мини още ${left} ${left === 1 ? 'ниво' : 'нива'}` : k.name,
            onclick: () => { onKitten?.(k.id); drawer = ''; say(`${k.name} е в стаята.`); } },
          el('img', { src: k.idle[0] || '', alt: '', draggable: 'false' }),
          el('span', {}, closed ? `🔒 ${left} ${left === 1 ? 'ниво' : 'нива'}` : k.name));
        }))],
      inventory: () => [el('h2', {}, 'Инвентар'), el('div', { class: 'gs-room-items' },
        ...(inventory.length ? inventory.map((item) => itemCard(item, 0, () => { drawer = ''; onPutIn?.(item); say('Влачи го, където искаш.'); }))
          : [el('p', {}, owned.length ? 'Всичко е в стаята. Докосни нещо там, за да го прибереш.' : 'Още няма предмети. Купи си от магазина.')]))],
      shop: () => [el('h2', {}, 'Магазин'), el('div', { class: 'gs-room-items' },
        ...(shop.length ? shop.map((item) => itemCard(item, item.price, () => {
            progress.buy(item);
            drawer = '';
            if (item.tool) { onDone?.(); say('Лазерчето е твое! Докосни някъде и котето скача там.'); return; }
            onPutIn?.(item);
            say('Купено! Влачи го, където искаш.');
          })) : [el('p', {}, 'Имаш всичко от магазина.')]))],
    };
    fill(node,
      el('button', { type: 'button', class: 'gs-room-map', title: 'Към картата', 'aria-label': 'Играй: към картата', onclick: onMap },
        el('img', { src: mapArt, alt: '', draggable: 'false' }), el('b', {}, 'Играй')),
      el('div', { class: 'gs-room-tools' },
        el('strong', { class: 'gs-coins', title: 'Рибки' }, fish(), String(progress.coins())),
        // until the first lesson is done the button calls for attention
        el('button', { type: 'button', class: `gs-icon-btn gs-learn${progress.learned(LESSONS[0].id) ? '' : ' call'}`, title: 'Научи се да играеш', 'aria-label': 'Уроци: научи се да играеш',
          'aria-pressed': String(drawer === 'lessons'), onclick: () => toggle('lessons'), html: icons.learn }),
        kittens.length > 1 ? iconButton('kittens', 'Смени котето', current?.idle[0] ? el('img', { src: current.idle[0], alt: '', draggable: 'false' }) : '?') : null,
        iconButton('shop', 'Магазин', icons.store || '🏪'),
        iconButton('inventory', 'Инвентар', icons.bag || '🎒'),
        el('button', { type: 'button', class: 'gs-icon-btn', title: 'Настройки', 'aria-label': 'Настройки', onclick: onSettings, html: icons.gear })),
      drawer && panels[drawer] ? el('div', { class: 'gs-room-drawer' }, ...panels[drawer]()) : null,
      el('div', { class: 'gs-room-bottom' },
        notice ? el('p', { class: 'gs-room-notice', 'aria-live': 'polite' }, notice)
          : state.editing && !state.selected && !drawer ? el('p', { class: 'gs-room-notice' }, 'Влачи нещата, където искаш.') : null,
        el('div', { class: 'gs-chest-actions' },
          state.selected === CHEST ? el('button', { type: 'button', class: 'gs-ok', onclick: () => {
            const gift = progress.dailyGift(items);
            state.selected = null;
            say(gift ? (gift.coins ? `Вече имаш „${gift.item.label}“. Получаваш ${gift.coins} рибки.` : `Получаваш „${gift.item.label}“ в инвентара!`) : 'Днес вече отвори ковчежето. Утре пак!');
          } }, 'Отвори ковчежето') : null,
          // a placed thing that was picked: put it away (a fragile one breaks only when the kitten knocks it over)
          state.editing && chosen && progress.placed(chosen.id) ? el('button', { type: 'button', class: 'gs-back', onclick: () => {
            onPutAway?.(chosen.id); say('Прибрано в инвентара.');
          } }, 'Прибери') : null,
          state.editing && !drawer ? el('button', { type: 'button', class: 'gs-ok', onclick: () => { drawer = ''; notice = ''; onDone?.(); } }, 'Готово') : null)));
  }
  render();
  return {
    node,
    /** The editor's state changed: moving things or not, what is picked; a text to show (or '' to clear it). */
    update(next, text) {
      if (('editing' in next && next.editing !== state.editing) || ('selected' in next && next.selected !== state.selected)) notice = '';
      state = { ...state, ...next };
      if (text !== undefined) notice = text;
      if (!state.editing && (drawer === 'shop' || drawer === 'inventory')) drawer = '';
      render();
    },
    say,
  };
}
