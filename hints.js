// @ts-check
// Angle Kittens: the hint book (the 💡 button). Each page is one idea with a small drawing: what the kinds of angles
// are, how to see 45° as half of 90°, how to read a protractor, why a triangle makes 180°. hintIds(recipe) says which
// pages belong to a level, so the book opens on the pages for the level the child is on and grows as they play.

const INK = '#3a2219', BLUE = '#1b6fd1', ORANGE = '#ff6b2c', RED = '#d9483b', GREEN = '#2f9e57', SOFT = '#9fb3c8';
const RAD = Math.PI / 180;
const pt = (cx, cy, r, deg) => [+(cx + Math.cos(deg * RAD) * r).toFixed(1), +(cy - Math.sin(deg * RAD) * r).toFixed(1)];

/** A wedge of an angle from a0 to a1 degrees (counted from the floor forward, upwards), filled and outlined. */
function wedge(cx, cy, r, a0, a1, color, opacity = 0.18) {
  const [x0, y0] = pt(cx, cy, r, a0), [x1, y1] = pt(cx, cy, r, a1), big = a1 - a0 > 180 ? 1 : 0;
  return `<path d="M${cx} ${cy} L${x0} ${y0} A${r} ${r} 0 ${big} 0 ${x1} ${y1} Z" fill="${color}" fill-opacity="${opacity}"/>`
    + `<path d="M${x0} ${y0} A${r} ${r} 0 ${big} 0 ${x1} ${y1}" fill="none" stroke="${color}" stroke-width="2.5"/>`;
}
function ray(cx, cy, len, deg, color, label = '', { dash = false, width = 4, at = 1.12 } = {}) {
  const [x, y] = pt(cx, cy, len, deg), [lx, ly] = pt(cx, cy, len * at, deg);
  return `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="${color}" stroke-width="${width}" stroke-linecap="round"${dash ? ' stroke-dasharray="7 7"' : ''}/>`
    + (label ? `<text x="${lx}" y="${ly + 5}" fill="${color}" text-anchor="middle">${label}</text>` : '');
}
/** The floor (forward to the right, back to the left) with the kitten's spot. */
function floor(cx, cy, len, back = true) {
  return `<line x1="${back ? cx - len : cx}" y1="${cy}" x2="${cx + len}" y2="${cy}" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>`
    + `<circle cx="${cx}" cy="${cy}" r="6" fill="${ORANGE}"/>`;
}
const corner = (cx, cy, s = 14) => `<path d="M${cx + s} ${cy} V${cy - s} H${cx}" fill="none" stroke="${BLUE}" stroke-width="2.5"/>`;
const svg = (body, h = 170) => `<svg viewBox="0 0 300 ${h}" role="img" aria-hidden="true" font-family="inherit" font-size="15" font-weight="800">${body}</svg>`;
const txt = (x, y, s, color = INK, anchor = 'middle') => `<text x="${x}" y="${y}" fill="${color}" text-anchor="${anchor}">${s}</text>`;

/** A triangle (or other figure) from points, with angle labels at its corners. */
const poly = (pts, color = BLUE) => `<polygon points="${pts.map((p) => p.join(',')).join(' ')}" fill="${color}" fill-opacity=".1" stroke="${color}" stroke-width="3" stroke-linejoin="round"/>`;

const CX = 150, CY = 150;

/** @type {Record<string, { title: string, text: string, pic: string }>} */
export const HINT_PAGES = {
  kinds: {
    title: 'Три вида ъгли',
    text: '<b>Остър</b> ъгъл е по-малък от 90°: котето скача напред и нагоре. <b>Прав</b> ъгъл е точно 90°: право нагоре, с квадратче в ъгъла. <b>Тъп</b> ъгъл е по-голям от 90°: котето скача назад.',
    pic: svg(floor(CX, CY, 130) + corner(CX, CY) + ray(CX, CY, 110, 40, GREEN, 'остър') + ray(CX, CY, 110, 90, BLUE, 'прав') + ray(CX, CY, 110, 140, RED, 'тъп'), 175),
  },
  floor: {
    title: 'Откъде се мери',
    text: 'Ъгълът тръгва от <b>пода напред</b>. Право напред по пода е 0°, право нагоре е 90°, а право назад по пода е 180°: цялата права линия.',
    pic: svg(floor(CX, CY, 130) + wedge(CX, CY, 70, 0, 180, BLUE, 0.08) + txt(CX + 128, CY - 10, '0°', GREEN) + txt(CX, CY - 122, '90°', BLUE) + txt(CX - 128, CY - 10, '180°', RED) + ray(CX, CY, 105, 90, BLUE, '', { dash: true, width: 3 }), 175),
  },
  half45: {
    title: '45° е половината от 90°',
    text: 'Представи си право нагоре и право напред. Точно <b>по средата</b> между тях е 45°. Така минава диагоналът на квадратна плочка: от единия ъгъл до срещуположния. Половин прав ъгъл = 90° : 2 = 45°.',
    pic: svg(`<rect x="${CX}" y="${CY - 110}" width="110" height="110" fill="${BLUE}" fill-opacity=".07" stroke="${SOFT}" stroke-width="2"/>` + floor(CX, CY, 130) + ray(CX, CY, 110, 90, BLUE, '90°') + wedge(CX, CY, 46, 0, 45, ORANGE, 0.25) + wedge(CX, CY, 34, 45, 90, GREEN, 0.25) + ray(CX, CY, 156, 45, ORANGE, '45°', { at: 1.08 }), 175),
  },
  thirds: {
    title: '30° и 60°',
    text: 'Раздели правия ъгъл на <b>три равни парчета</b>. Първата черта от пода е 30°: ниско, близо до пода. Втората е 60°: стръмно, близо до право нагоре. Всяко парче е 90° : 3 = 30°.',
    pic: svg(floor(CX, CY, 130) + wedge(CX, CY, 60, 0, 30, GREEN, 0.2) + wedge(CX, CY, 60, 30, 60, ORANGE, 0.2) + wedge(CX, CY, 60, 60, 90, BLUE, 0.2) + ray(CX, CY, 115, 30, GREEN, '30°') + ray(CX, CY, 115, 60, ORANGE, '60°') + ray(CX, CY, 115, 90, BLUE, '90°'), 175),
  },
  estimate: {
    title: 'Как да прецениш на око',
    text: 'Първо реши: <b>напред или назад</b>? Напред е под 90°, назад е над 90°. После сравни с <b>45°</b>, средата: по-ниско от нея е между 0° и 45°, по-стръмно е между 45° и 90°. Накрая сравни с 30° и 60°.',
    pic: svg(floor(CX, CY, 130) + wedge(CX, CY, 95, 0, 45, GREEN, 0.15) + wedge(CX, CY, 95, 45, 90, ORANGE, 0.15) + ray(CX, CY, 120, 45, INK, '45°', { dash: true, width: 3 }) + ray(CX, CY, 120, 90, BLUE, '90°', { width: 3 }) + txt(CX + 95, CY - 18, 'по-ниско', GREEN) + txt(CX + 40, CY - 100, 'по-стръмно', ORANGE), 175),
  },
  back: {
    title: 'Тъпи ъгли: назад',
    text: 'Над 90° минаваш право нагоре и <b>продължаваш назад</b>. 120° = 90° + 30°. 135° е средата между право нагоре и право назад (90° + 45°). 150° = 90° + 60°: почти легнал назад по пода.',
    pic: svg(floor(CX, CY, 130) + corner(CX, CY) + ray(CX, CY, 110, 90, BLUE, '90°', { width: 3 }) + ray(CX, CY, 110, 120, ORANGE, '120°') + ray(CX, CY, 110, 135, RED, '135°') + ray(CX, CY, 110, 150, GREEN, '150°') + wedge(CX, CY, 40, 90, 150, RED, 0.12), 175),
  },
  range: {
    title: 'Между … и …',
    text: 'Когато котката каже „между 40° и 80°“, цели се в <b>средата</b>: (40 + 80) : 2 = 60°. Средата е най-сигурна, защото и малко повече, и малко по-малко пак стават.',
    pic: svg(floor(CX, CY, 130) + wedge(CX, CY, 112, 40, 80, GREEN, 0.2) + ray(CX, CY, 112, 40, SOFT, '40°', { width: 2 }) + ray(CX, CY, 112, 80, SOFT, '80°', { width: 2 }) + ray(CX, CY, 125, 60, ORANGE, '60°'), 175),
  },
  lamp: {
    title: 'Лампата пречи',
    text: 'Ако по пътя виси лампа, тя закрива <b>стръмната</b> част от ъглите (по-близо до право нагоре). Избери ъгъл от другата страна на обхвата: по-близо до пода.',
    pic: svg(floor(CX, CY, 130) + wedge(CX, CY, 112, 30, 50, GREEN, 0.22) + wedge(CX, CY, 112, 50, 70, RED, 0.12) + `<g transform="translate(${pt(CX, CY, 90, 62).join(',')})"><line x1="0" y1="-60" x2="0" y2="-12" stroke="${INK}" stroke-width="2"/><path d="M-14 0 L14 0 L8 -14 L-8 -14 Z" fill="#ffd23f" stroke="${INK}" stroke-width="2"/></g>` + ray(CX, CY, 125, 40, ORANGE, 'тук'), 175),
  },
  minus: {
    title: 'Прав ъгъл минус …',
    text: '„Прав ъгъл минус 30°“ значи 90° − 30° = <b>60°</b>. Тръгни от право нагоре и слез с 30° към пода. Колкото повече вадиш, толкова по-ниско скача котето.',
    pic: svg(floor(CX, CY, 130) + corner(CX, CY) + ray(CX, CY, 110, 90, BLUE, '90°', { width: 3 }) + wedge(CX, CY, 70, 60, 90, RED, 0.2) + txt(CX + 22, CY - 84, '−30°', RED) + ray(CX, CY, 120, 60, ORANGE, '60°'), 175),
  },
  plus: {
    title: 'С … повече от прав',
    text: '„С 20° повече от прав ъгъл“ значи 90° + 20° = <b>110°</b>. От право нагоре продължи още малко назад. Всичко над 90° е тъп ъгъл.',
    pic: svg(floor(CX, CY, 130) + corner(CX, CY) + ray(CX, CY, 110, 90, BLUE, '90°', { width: 3 }) + wedge(CX, CY, 70, 90, 110, GREEN, 0.25) + txt(CX - 52, CY - 70, '+20°', GREEN) + ray(CX, CY, 120, 110, ORANGE, '110°'), 175),
  },
  clock: {
    title: 'Стрелките на часовника',
    text: 'Целият кръг е 360°, а числата на часовника са 12. Между две съседни числа има 360° : 12 = <b>30°</b>. В 1 часа стрелките правят 30°, в 2 часа 60°, в 3 часа 90°, в 4 часа 120°, в 5 часа 150°.',
    pic: svg(`<circle cx="${CX}" cy="85" r="72" fill="#fff8e8" stroke="${INK}" stroke-width="3"/>` + Array.from({ length: 12 }, (_, k) => { const [x, y] = pt(CX, 85, 58, 90 - k * 30); return txt(x, y + 5, k || 12, k === 2 ? ORANGE : INK); }).join('') + wedge(CX, 85, 30, 30, 90, ORANGE, 0.3) + ray(CX, 85, 46, 90, INK, '', { width: 5 }) + ray(CX, 85, 38, 30, INK, '', { width: 5 }) + `<circle cx="${CX}" cy="85" r="5" fill="${INK}"/>` + txt(8, 22, '2 часа = 60°', ORANGE, 'start'), 170),
  },
  prev: {
    title: 'С повече от предишния',
    text: 'Запомни ъгъла на <b>предишния скок</b>. Ако беше 40° и котката каже „с 20° повече“, скачай под 40° + 20° = 60°: малко по-стръмно от преди.',
    pic: svg(floor(CX, CY, 130) + ray(CX, CY, 110, 40, SOFT, '40°', { width: 3 }) + wedge(CX, CY, 70, 40, 60, GREEN, 0.25) + ray(CX, CY, 120, 60, ORANGE, '60°'), 175),
  },
  'lock-words': {
    title: 'Катинарът с думите',
    text: 'За всеки ъгъл избери дума: <b>остър</b> (по-малък от 90°), <b>прав</b> (точно 90°, има квадратче) или <b>тъп</b> (по-голям от 90°). Сравни с право нагоре: накъде е наклонена линията?',
    pic: svg(floor(CX, CY, 130) + corner(CX, CY) + ray(CX, CY, 110, 90, BLUE, 'прав', { dash: true, width: 3 }) + ray(CX, CY, 105, 55, GREEN, 'остър') + ray(CX, CY, 105, 125, RED, 'тъп'), 175),
  },
  protractor: {
    title: 'Как се мери с транспортир',
    text: 'Средата на транспортира (малката точка) е <b>при котето</b>, във върха на ъгъла. Правият ръб лежи <b>по пода</b>. Гледай къде линията към целта пресича скалата и прочети числото там.',
    pic: protractorPic(50),
  },
  scales: {
    title: 'Коя редица числа',
    text: 'Транспортирът има две редици числа: отвън и отвътре. Чети тази, която започва от <b>0° откъм посоката напред</b>. Провери се: скок напред е под 90°, скок назад е над 90°.',
    pic: protractorPic(130, true),
  },
  tens: {
    title: 'На десетици',
    text: 'Дългите черти на транспортира са през <b>10°</b>. Броѝ ги от 0°: 10, 20, 30… Там, където минава линията, е отговорът.',
    pic: protractorPic(70),
  },
  fives: {
    title: 'На петици',
    text: 'Между две десетици има по-дълга чертичка <b>по средата</b>: тя е 5. Ако линията минава точно там, ъгълът е 35°, 45°, 55° и т.н.',
    pic: protractorPic(65),
  },
  'lock-eye': {
    title: 'Катинарът „на око“',
    text: '90° има квадратче. <b>60°</b> е стръмен, <b>30°</b> е нисък, близо до пода. 120° и 150° са назад: 150° е почти легнал по пода. Сравни всеки ъгъл с право нагоре и със средата 45°.',
    pic: svg(floor(CX, CY, 130) + [30, 60, 90, 120, 150].map((a) => ray(CX, CY, 108, a, a === 90 ? BLUE : a < 90 ? GREEN : RED, `${a}°`, { width: 3 })).join('') + corner(CX, CY), 175),
  },
  'lock-protractor': {
    title: 'Катинарът с транспортира',
    text: 'Сложи наум транспортира върху всеки ъгъл: точката във върха, правия ръб по долната линия. Числата на катинара са през <b>5°</b>, затова гледай и средните чертички.',
    pic: protractorPic(115),
  },
  'fig-rect': {
    title: 'Правоъгълникът',
    text: 'Всички ъгли на правоъгълника са <b>прави, по 90°</b>. Диагоналът дели ъгъла на две части, които заедно правят 90°. Значи търсената част е 90° − дадената.',
    pic: svg(poly([[60, 150], [240, 150], [240, 50], [60, 50]]) + `<line x1="60" y1="150" x2="240" y2="50" stroke="${ORANGE}" stroke-width="3"/>` + corner(60, 150, 13) + wedge(60, 150, 42, 0, 29, ORANGE, 0.3) + wedge(60, 150, 30, 29, 90, GREEN, 0.25) + txt(118, 140, '?', ORANGE) + txt(80, 100, '60°', GREEN) + txt(150, 30, '90° − 60° = 30°', INK), 170),
  },
  'fig-line': {
    title: 'Правата линия',
    text: 'Двата ъгъла до една <b>права линия</b> правят заедно <b>180°</b>. Ако единият е 130°, другият е 180° − 130° = 50°.',
    pic: svg(floor(CX, CY - 20, 130) + wedge(CX, CY - 20, 46, 0, 50, ORANGE, 0.3) + wedge(CX, CY - 20, 36, 50, 180, GREEN, 0.2) + ray(CX, CY - 20, 115, 50, ORANGE, '') + txt(CX + 60, CY - 32, '?', ORANGE) + txt(CX - 45, CY - 50, '130°', GREEN) + txt(CX, CY + 12, '? + 130° = 180°', INK), 170),
  },
  triangle: {
    title: 'Триъгълникът прави 180°',
    text: 'Трите ъгъла на всеки триъгълник правят заедно <b>180°</b>. Ако знаеш два, третият е 180° − първия − втория. Например 180° − 70° − 50° = 60°.',
    pic: svg(poly([[50, 150], [250, 150], [170, 30]]) + wedge(50, 150, 34, 0, 37, ORANGE, 0.3) + wedge(250, 150, 30, 124, 180, GREEN, 0.25) + wedge(170, 30, 26, 236, 304, BLUE, 0.25) + txt(98, 142, '?', ORANGE) + txt(222, 142, '70°', GREEN) + txt(170, 72, '50°', BLUE), 170),
  },
  'fig-right': {
    title: 'Правоъгълен триъгълник',
    text: 'Единият ъгъл е <b>прав (90°)</b>. Другите два заедно правят 180° − 90° = <b>90°</b>. Значи търсеният е 90° − другия остър ъгъл.',
    pic: svg(poly([[50, 150], [240, 150], [240, 40]]) + `<path d="M227 150 V137 H240" fill="none" stroke="${BLUE}" stroke-width="2.5"/>` + wedge(50, 150, 44, 0, 30, ORANGE, 0.3) + wedge(240, 40, 30, 240, 270, GREEN, 0.25) + txt(108, 142, '?', ORANGE) + txt(226, 92, '60°', GREEN) + txt(150, 30, '90° − 60° = 30°', INK), 170),
  },
  'fig-external': {
    title: 'Външният ъгъл',
    text: 'Външният ъгъл и вътрешният до него са до една права линия, затова правят <b>180°</b>. Първо сметни вътрешния: 180° − външния. После продължи както в правоъгълния триъгълник.',
    pic: svg(`<line x1="20" y1="150" x2="280" y2="150" stroke="${INK}" stroke-width="3"/>` + poly([[150, 150], [225, 150], [225, 20]]) + `<path d="M212 150 V137 H225" fill="none" stroke="${BLUE}" stroke-width="2.5"/>` + wedge(150, 150, 40, 60, 180, RED, 0.18) + wedge(150, 150, 30, 0, 60, GREEN, 0.3) + txt(108, 128, '120°', RED) + txt(190, 140, '?', GREEN) + txt(8, 22, '180° − 120° = 60°', INK, 'start'), 170),
  },
  'fig-isosceles': {
    title: 'Равнобедрен триъгълник',
    text: 'Две от страните са равни, затова <b>ъглите при основата са равни</b>. Извади горния ъгъл от 180° и раздели на 2: (180° − 80°) : 2 = 50°.',
    pic: svg(poly([[60, 150], [240, 150], [150, 40]]) + wedge(60, 150, 36, 0, 50, ORANGE, 0.3) + wedge(240, 150, 36, 130, 180, ORANGE, 0.3) + wedge(150, 40, 26, 230, 310, BLUE, 0.25) + txt(108, 142, '?', ORANGE) + txt(194, 142, '?', ORANGE) + txt(150, 82, '80°', BLUE) + `<path d="M100 92 l8 6 M196 92 l-8 6" stroke="${INK}" stroke-width="3"/>`, 170),
  },
  'fig-equilateral': {
    title: 'Равностранен триъгълник',
    text: 'Всички страни са равни и <b>всички ъгли са равни</b>. Трите правят 180°, значи всеки е 180° : 3 = <b>60°</b>. Тук нищо не се мери!',
    pic: svg(poly([[70, 150], [230, 150], [150, 11]]) + [[70, 150, 0, 60], [230, 150, 120, 180], [150, 11, 240, 300]].map(([x, y, a, b]) => wedge(x, y, 28, a, b, GREEN, 0.25)).join('') + txt(150, 112, '60° + 60° + 60°', INK) + txt(150, 132, '= 180°', INK), 165),
  },
};

/** A protractor at the kitten with the line to the target at `deg`. */
function protractorPic(deg, both = false) {
  const cx = 150, cy = 152, r = 120;
  let ticks = '';
  for (let a = 0; a <= 180; a += 5) {
    const long = a % 10 === 0, [x0, y0] = pt(cx, cy, r, a), [x1, y1] = pt(cx, cy, r - (long ? 14 : 8), a);
    ticks += `<line x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}" stroke="${INK}" stroke-width="${long ? 2 : 1.2}"/>`;
    if (a % 30 === 0) { const [tx, ty] = pt(cx, cy, r - 26, a); ticks += `<text x="${tx}" y="${ty + 5}" fill="${BLUE}" font-size="12" text-anchor="middle">${a}</text>`; if (both) { const [ux, uy] = pt(cx, cy, r - 44, a); ticks += `<text x="${ux}" y="${uy + 4}" fill="${SOFT}" font-size="10" text-anchor="middle">${180 - a}</text>`; } }
  }
  return svg(`<path d="M${cx - r} ${cy} A${r} ${r} 0 0 1 ${cx + r} ${cy} Z" fill="#fff8e8" stroke="${INK}" stroke-width="2.5"/>` + ticks
    + `<line x1="${cx - r - 14}" y1="${cy}" x2="${cx + r + 14}" y2="${cy}" stroke="${INK}" stroke-width="3"/>` + wedge(cx, cy, 34, 0, deg, ORANGE, 0.3)
    + ray(cx, cy, r + 14, deg, ORANGE, '', { width: 3 }) + `<circle cx="${cx}" cy="${cy}" r="6" fill="${ORANGE}"/>` + txt(cx + 40, cy - 46, `${deg}°`, ORANGE), 165);
}

/** Pages for the first worlds when a level asks nothing special. */
const WORLD_PAGES = { 1: ['kinds', 'floor', 'half45', 'thirds', 'estimate'], 2: ['protractor', 'scales', 'estimate'], 3: ['triangle'] };

/** The pages that belong to a level, most useful first. */
export function hintIds(recipe) {
  const ids = [];
  const add = (/** @type {string} */ id) => { if (id && HINT_PAGES[id] && !ids.includes(id)) ids.push(id); };
  if (recipe.mode === 'lock') {
    add(`lock-${recipe.lock}`);
    if (recipe.lock === 'words') { add('kinds'); add('floor'); }
    if (recipe.lock === 'eye') { add('thirds'); add('half45'); add('back'); }
    if (recipe.lock === 'protractor') { add('protractor'); add('fives'); }
  }
  for (const s of recipe.steps || []) {
    const a = s.ask || {};
    if (a.kind) { add('kinds'); add('floor'); }
    if (a.range) { add('range'); add(a.max > 90 ? 'back' : 'half45'); add('thirds'); add('estimate'); }
    if (s.block) add('lamp');
    if (a.clue) { add({ minus: 'minus', half: 'half45', plus: 'plus', clock: 'clock', prev: 'prev' }[a.clue]); if (a.clue === 'plus') add('back'); }
    if (a.measure) { add('protractor'); add(a.measure === 10 ? 'tens' : 'fives'); add('scales'); add('estimate'); }
    if (a.figure) {
      add(`fig-${a.figure}`);
      if (['any', 'isosceles', 'equilateral', 'right'].includes(a.figure)) add('triangle');
      if (a.figure === 'external') { add('fig-line'); add('fig-right'); }
      if (a.figure === 'right') add('fig-rect');
    }
  }
  (WORLD_PAGES[recipe.world] || []).forEach(add);
  return ids;
}
