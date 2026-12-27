// The game's own screens, shown when the editor runs as the game (a ?play link with no scene named, or a built
// game): who plays (name, birthday, their kitten), the start screen and the settings. They are what the child
// sees, so the texts are in Bulgarian. What is typed stays on the device (localStorage), nothing is sent anywhere.

import { kittenPicture, loadFrame } from './campaign.js';
import { loadMaps, placeMap, valleyMap, valleyStage } from './map.js';

const PLAYER = 'ak-player';
const MONTHS = ['януари', 'февруари', 'март', 'април', 'май', 'юни', 'юли', 'август', 'септември', 'октомври', 'ноември', 'декември'];

/** The opening: one picture a screen, each with one short line; at: the part that stays in sight when the picture is cut (% from the top). */
const INTRO = [
  { at: 62, text: 'Щом никой не гледа…' },
  { at: 48, text: '…котетата тръгват на приключение!' },
  { at: 40, text: 'Избери ъгъл и скочи.' },
  { at: 88, text: 'Малко пакости не вредят.' },
  { at: 40, text: 'Докъде ще стигнеш?' },
];
export const INTRO_ART = INTRO.map((_, i) => `images/intro-${i + 1}.webp`);

/** Who plays: { name, day, month (1-12), year, kitten (a character's id) }; what is not known yet is missing. */
export function readPlayer() {
  try { return JSON.parse(localStorage.getItem(PLAYER) || '{}') || {}; } catch { return {}; }
}
function writePlayer(p) {
  try { localStorage.setItem(PLAYER, JSON.stringify(p)); } catch { /* a private window: only until it closes */ }
}
function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v === null || v === undefined) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'html') e.innerHTML = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.filter((k) => k !== null && k !== undefined && k !== false));
  return e;
}

/**
 * The screens, in `host`. `game` is what they need from the game:
 *   intro: [picture urls]                 the opening's pictures
 *   kittens: [{ id, name, fps, need, idle: [picture urls], }]   the kittens the child can choose
 *   passed(): how many levels are passed (a kitten opens when it is at least its need)
 *   openRoom(back): the room, a scene to play in; back shows the screen it came from again
 *   levels(): [{ id, n, name, stars, unlocked }]   the levels in order
 *   places(): the valley's places, with their levels (map.js)
 *   valley: [picture urls]               the valley, for every place that is open
 *   backdrop(): a picture's url or null  the room behind the screens
 *   play()                               start that level
 *   playLesson(id)                       start that lesson
 *   muted(), setMuted(on), sound(name)   the sound
 *   chosen(player)                       the child saved who plays
 *   icons: { gear, store, bag }          small pictures for the buttons (HTML)
 * Returns { open(), openMap(), openRoom({ hello, opened }), setKitten(id), close(), shown }.
 */
export function createGameScreens(host, game) {
  const root = el('div', { class: 'game-screens', hidden: true });
  host.append(root);
  let player = readPlayer();
  /** @type {number[]} */
  let timers = [];
  /** A kitten is open from the start or once enough levels are passed (need); the child's own kitten stays theirs. */
  const isOpen = (k) => (game.passed?.() ?? 0) >= (k.need || 0) || k.id === readPlayer().kitten;
  const kittenOf = (id) => game.kittens.find((k) => k.id === id && isOpen(k)) || null;
  const myKitten = () => kittenOf(player.kitten) || game.kittens[0];
  /** Without a choice of kittens (one or none) nothing has to be picked. */
  const ready = () => !!String(player.name || '').trim() && (game.kittens.length < 2 || !!kittenOf(player.kitten));

  /** A picture that goes through the frames, over and over. */
  function moving(frames, fps, cls) {
    const picture = kittenPicture(cls, { idle: frames });
    for (const src of frames) loadFrame(src);
    let i = 0;
    if (frames.length > 1) timers.push(window.setInterval(() => { i = (i + 1) % frames.length; picture.show('idle', i); }, 1000 / (fps || 8)));
    return picture.node;
  }
  function show(...kids) {
    for (const t of timers) clearInterval(t);
    timers = [];
    const room = game.backdrop();
    root.style.backgroundImage = room ? `url("${room}")` : '';
    root.replaceChildren(...kids);
    root.hidden = false;
  }

  /** The opening: a tap anywhere goes on, "Пропусни" goes straight to the game. */
  function intro() {
    let index = 0;
    let over = false;
    function finish() {
      if (over) return;
      over = true;
      player = { ...player, introSeen: true };
      writePlayer(player);
      if (ready()) home();
      else meet();
    }
    const pictures = game.intro.map((src, i) => el('img', { class: 'gs-intro-art', src, alt: '', draggable: 'false', style: `object-position:50% ${INTRO[i].at}%` }));
    const logo = el('h1', { class: 'gs-intro-logo' }, 'Angle Kittens');
    const line = el('p', { class: 'gs-intro-line', 'aria-live': 'polite' });
    const dots = el('div', { class: 'gs-intro-dots', 'aria-hidden': 'true' }, ...INTRO.map(() => el('i')));
    const next = el('button', { type: 'button', class: 'gs-intro-next', 'aria-label': 'Напред', html: game.icons.next });
    const play = el('button', { type: 'button', class: 'gs-ok' }, 'Играй');
    const skip = el('button', { type: 'button', class: 'gs-intro-skip', onclick: (e) => { e.stopPropagation(); finish(); } }, 'Пропусни');
    function render() {
      const last = index === INTRO.length - 1;
      pictures.forEach((im, i) => im.classList.toggle('on', i === index));
      [...dots.children].forEach((dot, i) => dot.classList.toggle('on', i === index));
      logo.hidden = index > 0;
      line.textContent = INTRO[index].text;
      line.style.animation = 'none';                  // the line comes in again with each picture
      void line.offsetWidth;
      line.style.animation = '';
      next.hidden = last;
      play.hidden = !last;
      skip.hidden = last;
      (last ? play : next).focus({ preventScroll: true });
    }
    show(el('section', { class: 'gs-intro', 'aria-label': 'Angle Kittens', onclick: () => {
      if (index === INTRO.length - 1) { finish(); return; }
      index += 1;
      game.sound('tick');
      render();
    } }, ...pictures, logo, skip, el('div', { class: 'gs-intro-foot' }, line, el('div', { class: 'gs-intro-go' }, dots, next, play))));
    render();
  }
  function isBirthday() {
    const now = new Date();
    return Number(player.day) === now.getDate() && Number(player.month) === now.getMonth() + 1;
  }

  // ---------- the maps: the valley, and each place's own
  let mapLocation = '';
  const playerName = () => String(player.name || '').trim();
  const mapBasics = () => ({ places: game.places(), kitten: myKitten(), name: playerName(), icons: game.icons, onRoom: () => home() });
  const placeWith = (places, level) => places.find((p) => p.levels.some((l) => l.id === level));
  /** The valley, on the place played in last; next: a place that has just opened, the mist clears from it. */
  function showValley(next) {
    const basics = mapBasics();
    const at = placeWith(basics.places, mapLocation) || basics.places.find((p) => p.levels.some((l) => l.unlocked && !l.stars));
    show(valleyMap(el, { ...basics, art: game.valley, at: at?.id, next, onPlace: (id) => showPlace(id) }));
  }
  /** In the room: the valley and the place to play in are loaded ahead. */
  function mapsAhead() {
    const places = game.places();
    const place = placeWith(places, mapLocation) || places.find((p) => p.levels.some((l) => l.unlocked && !l.stars)) || places[0];
    loadMaps([game.valley[valleyStage(places)], place.image]);
  }
  /** A place's map, on the level played last or the one to play; at: a level just passed, the view goes on to the next one. */
  function showPlace(id, at) {
    const basics = mapBasics();
    const place = basics.places.find((p) => p.id === id);
    if (!place?.levels.length) { showValley(); return; }
    const { levels } = place;
    const next = levels.findIndex((l) => l.unlocked && !l.stars);
    const from = [at, mapLocation].find((level) => levels.some((l) => l.id === level)) || levels[Math.max(0, next)].id;
    const on = at && next > 0 && levels[next - 1].id === from;
    mapLocation = from;
    show(placeMap(el, {
      ...basics, place, from, selected: on ? levels[next].id : from,
      onValley: () => showValley(),
      onPlace: (other) => showPlace(other),
      onEnter: async (level, free) => {
        mapLocation = level;
        if (await game.play(level, free)) close();
      },
    }));
  }
  /**
   * The map to play on, straight at the levels: the place of this level, or of the one to play next. just: the level was just
   * played; when it was the last one of its place and opened another, the valley shows the new place first.
   */
  function showMap(level, just = true) {
    const places = game.places();
    const place = placeWith(places, level) || places.find((p) => p.levels.some((l) => l.unlocked && !l.stars)) || places.find((p) => p.levels.length);
    if (!place) { showValley(); return; }
    if (!just || !level) { showPlace(place.id); return; }
    mapLocation = level;
    const after = places.slice(places.indexOf(place) + 1).find((p) => p.levels.length);
    const last = place.levels[place.levels.length - 1];
    if (last.id === level && last.stars && after?.unlocked && !after.levels.some((l) => l.stars)) showValley(after.id);
    else showPlace(place.id, level);
  }
  function close() {
    for (const t of timers) clearInterval(t);
    timers = [];
    root.replaceChildren();
    root.hidden = true;
  }

  // ---------- home: the kitten's room
  /** The room is where the game starts and comes back to: a scene the kitten plays in, so the screens close over it. */
  async function home({ hello = isBirthday() ? `Честит рожден ден, ${playerName()}! 🎂` : '', opened = '' } = {}) {
    if (root.hidden) show();                          // nothing half ready is seen while the scene opens
    if (await game.openRoom({ onMap: () => showMap(mapLocation || undefined, false), onSettings: () => form(false), onLesson: lesson, hello, opened })) { close(); mapsAhead(); }
    else showMap();
  }

  /** A lesson: a scene that teaches how to play; after it, the room again with the list of lessons. */
  async function lesson(id) {
    show();
    if (await game.playLesson(id)) close();
    else home();
  }

  // ---------- who plays: the first time two screens, the kitten and then, with it, the name and the birthday; later the settings
  /** The first time: the kitten first, when there is one to choose. */
  function meet() {
    if (game.kittens.length > 1) kittens(true, { ...player });
    else form(true);
  }
  /** A screen in the room: its picture, a kitten or all of them on its floor, and what is asked. */
  let roomPicture = null;                             // kept from screen to screen, so it does not load again
  function inRoom(cls, label, ...kids) {
    const src = game.backdrop();
    if (src && roomPicture?.getAttribute('src') !== src) roomPicture = el('img', { class: 'gs-who-room', src, alt: '', draggable: 'false' });
    show(el('section', { class: `gs-who ${cls}`, 'aria-label': label }, src ? roomPicture : null, ...kids));
  }
  const backButton = (to) => el('button', { type: 'button', class: 'gs-intro-next gs-who-back', 'aria-label': 'Назад', html: game.icons.next, onclick: () => { game.sound('tick'); to(); } });
  function save(draft) {
    player = { ...draft, name: String(draft.name || '').trim() };
    writePlayer(player);
    game.chosen(player);
    game.sound('right');
    home();
  }
  /** The name and the birthday; with first false these are the settings, with the sound, the opening and the kitten too. */
  function form(first, draft = { ...player }) {
    const many = game.kittens.length > 1;
    const now = new Date().getFullYear();
    const pick = (key, options, label) => {
      const s = el('select', { 'aria-label': label }, el('option', { value: '' }, label), ...options.map(([v, text]) => el('option', { value: v }, text)));
      s.value = draft[key] ? String(draft[key]) : '';
      s.addEventListener('change', () => { draft[key] = s.value ? Number(s.value) : null; s.classList.toggle('empty', !s.value); });
      s.classList.toggle('empty', !s.value);
      return s;
    };
    const nameBox = el('input', { type: 'text', maxlength: '16', autocomplete: 'off', autocapitalize: 'words', spellcheck: 'false', enterkeyhint: 'done', placeholder: 'Твоето име', value: draft.name || '' });
    const named = () => String(draft.name || '').trim();
    const says = el('p', { class: 'gs-who-says', 'aria-live': 'polite' });
    const greet = () => { says.textContent = named() ? `Здравей, ${named()}!` : 'Мяу! Кой си ти?'; };
    nameBox.addEventListener('input', () => { draft.name = nameBox.value; greet(); });
    nameBox.addEventListener('keydown', (e) => { if (e.key === 'Enter') nameBox.blur(); });
    /** Goes on only with a name; without one the box says where it is missing. */
    const go = (then) => () => {
      if (named()) { then(); return; }
      nameBox.classList.remove('missing');
      void nameBox.offsetWidth;
      nameBox.classList.add('missing');
      nameBox.focus();
    };
    const kitten = kittenOf(draft.kitten) || game.kittens[0];
    const sound = el('input', { type: 'checkbox' });
    sound.checked = !game.muted();
    sound.addEventListener('change', () => { game.setMuted(!sound.checked); game.sound('tick'); });
    inRoom(first ? 'gs-who-name' : 'gs-who-name gs-settings', first ? 'Кой ще играе?' : 'Настройки',
      el('div', { class: 'gs-who-kitten' }, first ? says : null),
      el('div', { class: 'gs-who-form' },
        first ? null : el('h1', {}, 'Настройки'),
        el('label', { class: 'gs-ask' }, el('span', {}, 'Как се казваш?'), nameBox),
        el('div', { class: 'gs-ask' }, el('span', {}, 'Кога е рожденият ти ден?'),
          el('div', { class: 'gs-date' },
            pick('day', Array.from({ length: 31 }, (_, i) => [i + 1, String(i + 1)]), 'ден'),
            pick('month', MONTHS.map((m, i) => [i + 1, m]), 'месец'),
            pick('year', Array.from({ length: 18 }, (_, i) => [now - 2 - i, String(now - 2 - i)]), 'година'))),
        first ? null : el('div', { class: 'gs-who-more' },
          el('label', { class: 'gs-switch' }, sound, el('i', {}), el('span', {}, 'Звук')),
          el('button', { type: 'button', class: 'gs-link', onclick: intro }, 'Историята')),
        el('div', { class: 'gs-who-foot' },
          first ? null : el('button', { type: 'button', class: 'gs-back', onclick: () => { game.sound('tick'); home(); } }, 'Назад'),
          first && many ? backButton(() => kittens(true, draft)) : null,
          el('button', { type: 'button', class: 'gs-ok', onclick: go(() => save(draft)) }, first ? 'Играй' : 'Запази'))));
    const spot = root.querySelector('.gs-who-kitten');
    if (kitten) spot.append(moving(kitten.idle, kitten.fps, 'gs-who-cat'));       // after show(), which stops the old pictures
    if (!first && many) spot.append(el('button', { type: 'button', class: 'gs-who-label', onclick: () => { game.sound('tick'); kittens(false, draft); } }, 'Смени котето'));
    greet();
    if (many) for (const k of game.kittens) loadFrame(k.idle[0], true);        // for the screen that comes next
  }
  /** All the kittens on the room's floor: a tap picks one, and only that one moves. The ones not open yet are shadows, with how many levels are left. */
  function kittens(first, draft) {
    if (!kittenOf(draft.kitten)) draft.kitten = game.kittens[0].id;
    const row = el('div', { class: 'gs-who-row', role: 'group', 'aria-label': 'Избери коте' });
    const on = () => { game.sound('tick'); form(first, draft); };
    inRoom('gs-who-kittens', 'Избери коте',
      el('h1', {}, 'Кое коте си ти?'), row,
      el('div', { class: 'gs-who-foot' },
        first ? el('button', { type: 'button', class: 'gs-intro-next', 'aria-label': 'Напред', html: game.icons.next, onclick: on })
          : el('button', { type: 'button', class: 'gs-ok', onclick: on }, 'Готово')));
    const mark = () => { for (const b of row.children) b.setAttribute('aria-pressed', String(b.getAttribute('data-id') === draft.kitten)); };
    for (const k of game.kittens) {
      const left = (k.need || 0) - (game.passed?.() ?? 0);
      const closed = !isOpen(k);
      const levels = `${left} ${left === 1 ? 'ниво' : 'нива'}`;
      const cat = kittenPicture('gs-who-cat', k);
      if (!closed) {
        let i = 0;
        timers.push(window.setInterval(() => {
          i = draft.kitten === k.id ? i + 1 : 0;      // only the chosen one moves: it wags its tail
          cat.show('idle', i);
        }, 1000 / (k.fps || 8)));
      }
      row.append(el('button', { type: 'button', class: `gs-who-pick${closed ? ' locked' : ''}`, 'data-id': k.id, 'aria-pressed': 'false', disabled: closed,
        'aria-label': closed ? `${k.name}: мини още ${levels}` : k.name,
        onclick: () => { draft.kitten = k.id; game.sound('pet'); mark(); } },
      cat.node, el('span', { class: 'gs-who-label' }, closed ? `🔒 ${levels}` : k.name)));
    }
    mark();
    // the frames of the ones that move, after every kitten's first one
    for (const k of game.kittens) if (isOpen(k)) for (const src of k.idle) loadFrame(src);
  }

  return {
    /** The introduction and who plays the first time; then always the room. */
    open() { if (!player.introSeen) intro(); else if (ready()) home(); else meet(); },
    openMap: showMap,
    openRoom: home,
    /** The kitten was changed in the room: it plays from now on. */
    setKitten(id) { player = { ...player, kitten: id }; writePlayer(player); game.chosen(player); },
    close,
    get shown() { return !root.hidden; },
  };
}
