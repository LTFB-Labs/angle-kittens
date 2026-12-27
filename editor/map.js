// The game's maps, on parchment: the valley with its five places, where the mist clears as they open, and each place's own
// map with its levels along a winding trail. The design is the "Карти на долината" study: its
// pictures are images/karta-*.webp, and the trails, the shields and their colours are from there.

/** The valley's picture for every place that is open: the first one shows only the house, the last one all of it. */
export const VALLEY_ART = [1, 2, 3, 4, 5].map((n) => `images/karta-dolina-${n}.webp`);
const VALLEY = { w: 1450, h: 943 };
/** A place's map is drawn in these units; the trail and the stops are given in them. */
const PLACE = { w: 600, h: 400 };

/**
 * The places. In the valley (% of the picture): at, where the place is, and sign, where its name is. In the place's own map:
 * edge, the colour around the picture; trail, the path between the levels; stops, where the nine levels are on it. icon: the piece
 * of the picture on the round button at the top.
 */
const SPOTS = {
  kashta: { at: [18.6, 72.5], sign: [13, 91], icon: '53% 66%', edge: '#f3e7d5',
    stops: [[85, 340], [85, 248], [91, 150], [230, 144], [413, 141], [270, 266], [212, 341], [470, 325], [540, 83]],
    trail: 'M85 340 Q76 298 85 248 C104 227 126 197 91 150 Q144 172 182 151 L230 144 Q268 135 320 155 Q365 164 413 141 C451 181 385 216 389 253 L389 300 Q347 320 318 307 Q281 295 270 266 C225 254 234 317 212 341 Q270 354 317 342 C348 338 339 321 380 319 Q407 348 470 325 Q546 352 546 288 L523 258 Q470 176 516 134 Q541 111 540 83' },
  gradina: { at: [27, 61], sign: [30, 71], icon: '58% 24%', edge: '#fbeed2',
    stops: [[122, 329], [205, 300], [273, 237], [271, 177], [209, 135], [284, 83], [370, 89], [449, 130], [508, 59]],
    trail: 'M122 329 Q183 330 205 300 Q227 258 273 237 Q313 199 271 177 Q209 164 209 135 Q215 91 284 83 Q332 73 370 89 Q420 142 449 130 Q490 120 508 59' },
  most: { at: [51, 58.5], sign: [51, 72], icon: '42% 47%', edge: '#f5e5cc',
    stops: [[53, 326], [46, 226], [133, 189], [217, 181], [302, 182], [396, 189], [459, 161], [511, 117], [532, 53]],
    trail: 'M53 326 C141 275 14 287 46 226 Q67 192 133 189 L217 181 Q260 179 302 182 L396 189 Q484 211 459 161 C448 148 541 151 511 117 C451 75 476 74 532 53' },
  gora: { at: [70, 41.5], sign: [66, 54], icon: '46% 34%', edge: '#ead9b4',
    stops: [[57, 339], [144, 296], [238, 273], [241, 211], [328, 189], [416, 188], [458, 132], [531, 102], [544, 40]],
    trail: 'M57 339 Q83 295 144 296 Q225 301 238 273 C260 246 203 237 241 211 Q278 180 328 189 Q388 211 416 188 C440 174 406 146 458 132 Q525 126 531 102 C539 81 462 70 544 40' },
  skali: { at: [87.5, 21], sign: [86, 34], icon: '60% 22%', edge: '#f8e9d2',
    stops: [[65, 354], [191, 327], [143, 272], [244, 249], [324, 215], [248, 168], [361, 144], [376, 95], [498, 35]],
    trail: 'M65 354 C105 320 156 354 191 327 C222 295 94 310 143 272 Q159 249 244 249 Q350 241 324 215 C311 180 221 200 248 168 Q268 127 361 144 C485 146 450 95 376 95 C317 85 406 71 421 65 Q441 31 498 35' },
};
const spotOf = (place) => SPOTS[place.id] || SPOTS.gradina;

const NS = 'http://www.w3.org/2000/svg';
/** The maps' big pictures (url → the picture on the page), kept from map to map; one that did not load is asked for again. */
const pictures = new Map();
function pictureOf(src, tries = 3) {
  if (!pictures.has(src)) {
    const im = new Image();
    let left = tries;
    im.alt = '';
    im.draggable = false;
    im.addEventListener('error', () => { if (left-- > 0) window.setTimeout(() => { im.src = src; }, 700); });
    im.src = src;
    pictures.set(src, im);
  }
  return pictures.get(src);
}
/** Loads a map's pictures ahead, so that it opens drawn. */
export function loadMaps(srcs) { for (const src of srcs) pictureOf(src); }
/** The picture for a map, seen at once or (on: false) hidden until its class says so. */
function mapPicture(src, on = true) {
  const im = pictureOf(src);
  im.className = `gs-map-picture${on ? ' on' : ''}`;
  return im;
}
const open = (p) => p.unlocked && p.levels.length > 0;
const passed = (p) => p.levels.filter((l) => l.stars > 0).length;
/** What opens a closed place, for the child. */
function opens(p, places) {
  const before = places.slice(0, places.indexOf(p)).reverse().find((q) => q.levels.length);
  return p.levels.length && before ? `Отваря се след „${before.name}“` : 'Скоро';
}

// ---------------------------------------------------------------- the levels' shields
// Each state has a colour that is not on the maps, and all have a cream edge around them, so they stand out on wood, grass,
// water and rock: green when passed, golden and bigger for the one to play, pale with a padlock when locked.
const DEFS = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
  <linearGradient id="ak-star-fill" x2=".3" y2="1"><stop stop-color="#fff0a0"/><stop offset=".55" stop-color="#ffc933"/><stop offset="1" stop-color="#f0a51c"/></linearGradient>
  <linearGradient id="ak-passed" x2="0" y2="1"><stop style="stop-color:var(--go1)"/><stop offset="1" style="stop-color:var(--go3)"/></linearGradient>
  <linearGradient id="ak-now" x2="0" y2="1"><stop stop-color="#ffe27a"/><stop offset="1" stop-color="#ffbb1f"/></linearGradient>
  <linearGradient id="ak-locked" x2="0" y2="1"><stop stop-color="#f3ead9"/><stop offset="1" stop-color="#d9ccb4"/></linearGradient>
  <radialGradient id="ak-light"><stop offset=".45" stop-color="#fff3b8"/><stop offset="1" stop-color="#fff3b8" stop-opacity="0"/></radialGradient>
  <path id="ak-shield" d="M-16 -16 Q0 -21 16 -16 V2 Q16 13 0 20 Q-16 13 -16 2Z"/>
  <path id="ak-star" d="M0 -5 1.5 -1.6 5 -1.5 2.3 1 3.2 4.5 0 2.5 -3.2 4.5 -2.3 1 -5 -1.5 -1.5 -1.6Z"/>
</defs></svg>`;
const SHIELD = { passed: { line: '#2c2018', text: '#ffffff' }, now: { line: '#7a4a08', text: '#4b2a05' }, locked: { line: '#8a7b66', text: '#7a6a55' } };
/** A level's shield as an SVG's markup, its middle on the stop; the stars it has are under it. */
function shield(kind, number, stars) {
  const { line, text } = SHIELD[kind];
  const size = kind === 'now' ? 1.22 : 1;
  const inside = kind === 'locked'
    ? `<path d="M-5 -3V-6a5 5 0 0 1 10 0V-3" stroke="${text}" fill="none" stroke-width="2.8"/><rect x="-7.5" y="-4" width="15" height="11.5" rx="2" fill="${text}"/>`
    : `<text y="7.6" text-anchor="middle" font-size="${number > 9 ? 19 : 23}" font-weight="800" fill="${text}">${number}</text>`;
  const row = stars ? [-1, 0, 1].map((k, j) => `<use href="#ak-star" transform="translate(${k * 12.5} ${k ? 20 : 23}) scale(1.35)" fill="${j < stars ? 'url(#ak-star-fill)' : '#efe4cf'}" stroke="#5a3a10" stroke-width="1" stroke-linejoin="round"/>`).join('') : '';
  return `<svg viewBox="-34 -34 68 68" aria-hidden="true">${kind === 'now' ? '<circle class="gs-map-glow" r="33" fill="url(#ak-light)"/>' : ''}<g class="gs-map-badge" transform="scale(${size})">
    <use href="#ak-shield" fill="#fffaf0" stroke="#fffaf0" stroke-width="7" stroke-linejoin="round"/>
    <use href="#ak-shield" fill="url(#ak-${kind})" stroke="${line}" stroke-width="2" stroke-linejoin="round"/>
    ${kind === 'locked' ? '' : '<path d="M-12.5 -13 Q0 -16.5 12.5 -13 V-6 Q0 -9 -12.5 -4Z" fill="#fff" opacity=".22"/>'}${inside}</g>${row}</svg>`;
}

// ---------------------------------------------------------------- what both maps share: the view that is dragged, and the top bar
/**
 * A map on the whole screen. size: the picture in its units; focus: the point of it ([x, y]) the view opens on.
 * Returns { screen, land, look(point) (the view glides there), show(), say(text) }.
 */
function mapScreen(el, { cls, label, size, focus, bar }) {
  const land = el('div', { class: 'gs-map-land' });
  const viewport = el('div', { class: 'gs-map-viewport', tabindex: '0', role: 'region', 'aria-label': label }, land);
  const screen = el('section', { class: `gs-map ${cls}`, 'aria-label': label }, el('div', { html: DEFS }), viewport, ...bar);
  let glideFrame = 0;
  const scrollTo = ([x, y]) => { viewport.scrollLeft = x; viewport.scrollTop = y; };
  /** Where the view is with this point in its middle, as far as the picture goes. */
  const over = ([x, y]) => {
    const unit = land.offsetWidth / size.w;
    return [Math.max(0, Math.min(viewport.scrollWidth - viewport.clientWidth, x * unit - viewport.clientWidth * 0.5)),
      Math.max(0, Math.min(viewport.scrollHeight - viewport.clientHeight, y * unit - viewport.clientHeight * 0.5))];
  };
  function look(point) {
    cancelAnimationFrame(glideFrame);
    const from = [viewport.scrollLeft, viewport.scrollTop];
    const to = over(point);
    const t0 = performance.now();
    const glide = (now) => {
      const k = Math.max(0, Math.min(1, (now - t0) / 800));
      const f = k * k * (3 - 2 * k);
      scrollTo([from[0] + (to[0] - from[0]) * f, from[1] + (to[1] - from[1]) * f]);
      if (k < 1 && viewport.isConnected) glideFrame = requestAnimationFrame(glide);
    };
    glideFrame = requestAnimationFrame(glide);
  }

  // the view: a finger or the mouse drags it, the wheel scrolls it; after a drag the tap is not a tap on a level
  let drag = null;
  let suppressClick = false;
  viewport.addEventListener('pointerdown', (e) => {
    if (e.button || !e.isPrimary) return;
    cancelAnimationFrame(glideFrame);
    suppressClick = false;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, left: viewport.scrollLeft, top: viewport.scrollTop, moved: false, vx: 0, vy: 0, t: performance.now() };
  });
  viewport.addEventListener('pointermove', (e) => {
    if (drag?.id !== e.pointerId) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 7) return;
    if (!drag.moved) { drag.moved = true; viewport.setPointerCapture(e.pointerId); viewport.classList.add('dragging'); }
    const now = performance.now();
    const [left, top] = [viewport.scrollLeft, viewport.scrollTop];
    scrollTo([drag.left - dx, drag.top - dy]);
    const dt = Math.max(1, now - drag.t);
    drag.vx = (viewport.scrollLeft - left) / dt;
    drag.vy = (viewport.scrollTop - top) / dt;
    drag.t = now;
  });
  const letGo = (e) => {
    if (drag?.id !== e.pointerId) return;
    let { moved, vx, vy } = drag;
    drag = null;
    viewport.classList.remove('dragging');
    if (!moved) return;
    suppressClick = true;
    if (e.type === 'pointercancel') return;
    const glide = () => {
      vx *= 0.94;
      vy *= 0.94;
      if (Math.hypot(vx, vy) < 0.02 || !viewport.isConnected) return;
      viewport.scrollLeft += vx * 16;
      viewport.scrollTop += vy * 16;
      glideFrame = requestAnimationFrame(glide);
    };
    glideFrame = requestAnimationFrame(glide);
  };
  viewport.addEventListener('pointerup', letGo);
  viewport.addEventListener('pointercancel', letGo);
  viewport.addEventListener('click', (e) => {
    if (!suppressClick || !e.detail) return;
    e.stopPropagation();
    e.preventDefault();
    suppressClick = false;
  }, { capture: true });
  viewport.addEventListener('wheel', (e) => { if (!e.ctrlKey) cancelAnimationFrame(glideFrame); }, { passive: true });

  let toastTimer = 0;
  return {
    screen, land, look,
    /** Once on the page: the view on its point. */
    show(then) {
      requestAnimationFrame(() => {
        if (!screen.isConnected) return;
        scrollTo(over(focus));
        then?.();
      });
      return screen;
    },
    say(text) {
      screen.querySelector('.gs-map-toast')?.remove();
      const toast = el('div', { class: 'gs-map-toast', role: 'status' }, text);
      screen.append(toast);
      clearTimeout(toastTimer);
      toastTimer = window.setTimeout(() => toast.remove(), 1900);
    },
  };
}
/** The top bar: back to the valley (in a place), the name, the round pictures of the places with how much of each is done, and the room. */
function topBar(el, { title, back, places, here, kitten, name, icons, onPlace, onRoom }) {
  return [
    back ? el('button', { type: 'button', class: 'gs-map-back', title: 'Към долината', 'aria-label': 'Към долината', html: icons.map, onclick: back }) : '',
    el('div', { class: `gs-map-title${back ? ' beside' : ''}` }, title),
    el('div', { class: 'gs-map-stops' }, ...places.map((p) => el('button', { type: 'button', class: `gs-map-stop${open(p) ? '' : ' shut'}${p === here ? ' here' : ''}`,
      title: p.name, 'aria-label': `${p.name}${open(p) ? `, ${passed(p)} от ${p.levels.length} нива` : ', още е затворено'}`, onclick: () => onPlace(p),
      style: `--done:${p.levels.length ? (100 * passed(p)) / p.levels.length : 0}` },
    el('i', { style: `background-image:url("${p.image}");background-position:${spotOf(p).icon}` }), open(p) ? null : el('span', { html: icons.lock || '' })))),
    el('button', { type: 'button', class: 'gs-profile gs-map-room', onclick: onRoom, title: name ? `Стаята на ${name}` : 'Моята стая', 'aria-label': 'Моята стая' },
      el('span', { class: 'gs-profile-pic' }, kitten?.idle[0] ? el('img', { src: kitten.idle[0], alt: '', draggable: 'false' }) : null),
      el('span', {}, 'Моята стая')),
  ];
}

// ---------------------------------------------------------------- the valley
/** Which of the valley's pictures these open places need. */
export const valleyStage = (places) => Math.max(0, places.findLastIndex(open));
/**
 * The valley: a tap on an open place goes in. The places not open yet are in the mist.
 *   places: [{ id, name, image, unlocked, levels: [{ id, n, name, unlocked, stars }] }]; art: the valley's pictures (VALLEY_ART)
 *   at: the place to play in; next: a place that has just opened: the mist clears from it
 */
export function valleyMap(el, { places, art, at, next = null, kitten, name, icons, onRoom, onPlace }) {
  const fresh = places.find((p) => p.id === next && open(p)) || null;
  const here = fresh || places.find((p) => p.id === at) || places.find(open) || places[0];
  const stage = Math.min(art.length - 1, valleyStage(places));
  const first = fresh ? Math.min(art.length - 1, valleyStage(places.slice(0, places.indexOf(fresh)))) : stage;
  let leaving = false;
  const go = (p) => {
    if (leaving) return;
    if (!open(p)) { map.say(opens(p, places)); return; }
    leaving = true;
    map.screen.classList.add('into');
    window.setTimeout(() => onPlace(p.id), 260);
  };
  const map = mapScreen(el, { cls: 'gs-valley', label: 'Долината', size: VALLEY, focus: [(spotOf(here).at[0] * VALLEY.w) / 100, (spotOf(here).at[1] * VALLEY.h) / 100],
    bar: topBar(el, { title: 'Долината', places, here, kitten, name, icons, onPlace: go, onRoom }) });
  const { land } = map;
  const stages = art.map((src, i) => (i === stage || i === first ? mapPicture(src, i === first) : null));
  land.append(...stages.filter(Boolean));
  for (const p of places) {
    const [x, y] = spotOf(p).sign;
    const kind = !open(p) ? 'shut' : p === here ? 'now' : 'passed';
    land.append(el('button', { type: 'button', class: `gs-map-sign ${kind}`, style: `left:${x}%;top:${y}%`, onclick: () => go(p) },
      el('b', {}, p.name), open(p) ? el('small', {}, `${passed(p)} от ${p.levels.length}`) : el('small', { html: icons.lock })));
  }
  return map.show(() => {
    if (fresh) window.setTimeout(() => { for (const [i, im] of stages.entries()) im?.classList.toggle('on', i === stage); }, 500);
  });
}

// ---------------------------------------------------------------- a place
/**
 * A place's map: a tap on a level goes in (a level with three stars asks: again, or free play).
 *   from: the level the view opens on; selected: the one it then goes to
 */
export function placeMap(el, { places, place, kitten, name, from, selected, icons, onRoom, onValley, onPlace, onEnter }) {
  const spot = spotOf(place);
  const { levels } = place;

  // where the levels are, numbered from 1 in every place: nine have their own stops, any other number is spread along the trail
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', spot.trail);
  const total = path.getTotalLength();
  const stops = levels.length === spot.stops.length ? spot.stops
    : levels.map((_, i) => { const p = path.getPointAtLength(total * (levels.length === 1 ? 0.5 : i / (levels.length - 1))); return [p.x, p.y]; });
  const next = levels.findIndex((l) => l.unlocked && !l.stars);
  const indexOf = (id) => levels.findIndex((l) => l.id === id);
  const first = indexOf(from) >= 0 ? indexOf(from) : Math.max(0, next);

  const map = mapScreen(el, { cls: 'gs-place', label: place.name, size: PLACE, focus: stops[first],
    bar: topBar(el, { title: `${place.name} · ${passed(place)}/${levels.length}`, back: onValley, places, here: place, kitten, name, icons, onRoom,
      onPlace: (p) => { if (p === place) map.look(stops[Math.max(0, next)]); else if (open(p)) onPlace(p.id); else map.say(opens(p, places)); } }) });
  const { land, screen } = map;
  screen.style.setProperty('--edge', spot.edge);
  land.append(mapPicture(place.image),
    el('div', { class: 'gs-map-trail', 'aria-hidden': 'true', html: `<svg viewBox="0 0 ${PLACE.w} ${PLACE.h}"><path stroke="#fff1c4" stroke-width="5" opacity=".66" d="${spot.trail}"/><path stroke="#573320" stroke-width="3.3" stroke-linecap="round" stroke-dasharray="5 6" d="${spot.trail}"/></svg>` }));
  let pop = null;
  const closePop = () => { pop?.remove(); pop = null; };
  let entering = false;
  const nodes = levels.map((level, i) => {
    const [x, y] = stops[i];
    const kind = !level.unlocked ? 'locked' : i === next ? 'now' : 'passed';
    const node = el('button', { type: 'button', class: `gs-map-level ${kind}`, style: `left:${(100 * x) / PLACE.w}%;top:${(100 * y) / PLACE.h}%`, title: level.name,
      'aria-label': `Ниво ${i + 1}. ${level.name}${level.unlocked ? `, ${level.stars} от 3 звезди` : ', заключено'}`, html: shield(kind, i + 1, level.stars), onclick: () => tap(i) });
    land.append(node);
    return node;
  });
  function tap(i) {
    if (entering) return;
    closePop();
    if (!levels[i].unlocked) { map.say(`Първо мини ниво ${Math.max(1, i)}`); return; }
    if (levels[i].stars < 3) { enter(i, false); return; }
    const [x, y] = stops[i];
    const low = y < 110;                               // near the top it opens under the level
    pop = el('div', { class: `gs-map-pop${low ? ' low' : ''}`, style: `left:${Math.max(24, Math.min(76, (100 * x) / PLACE.w))}%;top:${(100 * (low ? y + 34 : y - 26)) / PLACE.h}%` },
      el('button', { type: 'button', class: 'gs-ok', onclick: () => { closePop(); enter(i, false); } }, 'Играй пак'),
      el('button', { type: 'button', class: 'gs-back', onclick: () => { closePop(); enter(i, true); } }, 'Свободна игра'));
    land.append(pop);
  }
  async function enter(i, free) {
    if (entering) return;
    entering = true;
    nodes[i].classList.add('going');                   // its pictures are loading
    try { await onEnter(levels[i].id, free); }
    finally { entering = false; nodes[i].classList.remove('going'); }
  }
  return map.show(() => { const to = indexOf(selected); if (to >= 0 && to !== first) map.look(stops[to]); });
}
