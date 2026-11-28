// @ts-check
// Angle Kittens: the 65 levels (20 + 25 + 20; the last 5 before the end of each part have 3 jumps). A level is a recipe, not fixed numbers: the angles are drawn again on every replay
// (the first play of a level is always the same, so it can be explained calmly). main.js turns a recipe into a level.
//
// mode: 'follow' (the helper cat says the angle), 'measure' (no helper: measure with the protractor), 'calc' (no
// protractor: work the angle out from a rectangle or a triangle), 'lock' (a door with 3 padlocks).
// start: where the kitten starts, x and height above the floor.
// steps: the jumps, in order. Each jump starts where the last one landed: the kitten goes from place to place.
//   ask: what is asked
//     { kind: 'acute' | 'right' | 'obtuse' }                    say the kind of angle
//     { range: width, min, max }                                a range in degrees, somewhere between min and max
//     { clue: 'minus' | 'half' | 'plus' | 'clock' | 'prev' }    a clue with a little sum, ±5°
//     { measure: step, min, max }                               an angle to measure, a multiple of step (10, 5, 1)
//     { figure: 'rect' | 'line' | 'right' | 'external' | 'any' | 'isosceles' | 'equilateral', back?: true }
//   to: where the target is: { dx, dy } for the kinds, { d, drop } along the line of the angle for the rest
//   target: 'cloth' (the tablecloth on a table) or a platform style ('fridge', 'shelf', 'cabinet', 'treehouse'…)
//   item: what stands on the target and falls when the kitten lands ('cup', 'vase', 'jar', 'books', 'plant', 'ball')
//   goal: the end of the level ('jar', 'cage')
//   block: a lamp blocks this many degrees of the range on its steep side
// fish: a bonus fish hangs on the path of the best angle (the third star)
// scene / after: a short scene before / after the level (see SCENES in main.js)
// woman: the woman of the house comes and scolds after the tablecloth
// dog: the neighbours' dog sleeps at this x; a fall wakes it

const F = 'follow';
const M = 'measure';
const C = 'calc';

/** @type {any[]} */
// world 2: from 2-3 the kitten is on tilted perches (tilt), from 2-10 it also hangs under them (hang)
export const LEVELS = [
  // ---------------------------------------------------------------- 1. Нашата къща (Слушай)
  { id: '1-1', world: 1, place: 'kids', mode: F, title: 'Остър ъгъл', scene: 'intro', tutorial: true,
    start: { x: 430, h: 150 }, steps: [{ ask: { kind: 'acute' }, item: 'ball' }] },
  { id: '1-2', world: 1, place: 'kids', mode: F, title: 'Прав ъгъл',
    start: { x: 430, h: 130 }, steps: [{ ask: { kind: 'right' }, to: { up: 130 }, item: 'books' }] },
  { id: '1-3', world: 1, place: 'kids', mode: F, title: 'Тъп ъгъл',
    start: { x: 430, h: 150 }, steps: [{ ask: { kind: 'obtuse' }, item: 'ball' }] },
  { id: '1-4', world: 1, place: 'living', mode: F, title: 'И трите',
    start: { x: 250, h: 0 },
    steps: [
      { ask: { kind: 'acute' }, item: 'cup' },
      { ask: { kind: 'right' }, to: { up: 130 }, item: 'plant' },
      { ask: { kind: 'obtuse' }, item: 'vase' },
    ] },
  { id: '1-5', world: 1, place: 'living', mode: F, title: 'Градуси', fish: true,
    start: { x: 150, h: 0 }, steps: [{ ask: { range: 40, min: 25, max: 80 }, to: { d: 240 }, item: 'cup' }] },
  { id: '1-6', world: 1, place: 'living', mode: F, title: 'Градуси назад', fish: true,
    start: { x: 700, h: 0 }, steps: [{ ask: { range: 30, min: 100, max: 160 }, to: { d: 240 }, item: 'vase' }] },
  { id: '1-7', world: 1, place: 'living', mode: F, title: 'Лампата',
    start: { x: 260, h: 0 }, steps: [{ ask: { range: 40, min: 30, max: 85 }, block: 20, to: { d: 260 }, item: 'plant' }] },
  { id: '1-8', world: 1, place: 'hall', mode: F, title: 'Сметни на ум', fish: true,
    start: { x: 160, h: 0 }, steps: [{ ask: { clue: 'minus' }, to: { d: 240 }, item: 'books' }] },
  { id: '1-9', world: 1, place: 'hall', mode: F, title: 'Половин и повече',
    start: { x: 480, h: 0 },
    steps: [
      { ask: { clue: 'half' }, to: { d: 230 }, item: 'cup' },
      { ask: { clue: 'plus' }, to: { d: 230 }, item: 'plant' },
    ] },
  { id: '1-10', world: 1, place: 'hall', mode: F, title: 'Малък лабиринт',
    start: { x: 110, h: 0 },
    steps: [
      { ask: { range: 30, min: 40, max: 80 }, to: { d: 200 } },
      { ask: { kind: 'right' }, to: { up: 130 } },
      { ask: { range: 30, min: 20, max: 60 }, to: { d: 200 }, goal: 'jar' },
    ] },
  { id: '1-11', world: 1, place: 'kitchen', mode: F, title: 'Покривката', fish: true, woman: true,
    start: { x: 110, h: 200 }, steps: [{ ask: { range: 30, min: 20, max: 80 }, target: 'cloth' }] },
  { id: '1-12', world: 1, place: 'kitchen', mode: F, title: 'Три неща',
    start: { x: 420, h: 0 },
    steps: [
      { ask: { range: 20, min: 30, max: 80 }, to: { d: 220 }, item: 'cup' },
      { ask: { range: 20, min: 100, max: 150 }, to: { d: 220 }, item: 'vase' },
      { ask: { range: 20, min: 55, max: 85 }, to: { d: 160 }, item: 'jar' },
    ] },
  { id: '1-13', world: 1, place: 'kitchen', mode: F, title: 'С повече от преди',
    start: { x: 130, h: 0 },
    steps: [
      { ask: { range: 20, min: 20, max: 50 }, to: { d: 220 }, item: 'cup' },
      { ask: { clue: 'prev' }, to: { d: 210 }, item: 'vase' },
    ] },
  { id: '1-14', world: 1, place: 'kitchen', mode: F, title: 'До буркана с бисквити', fish: true, woman: true,
    start: { x: 100, h: 0 },
    steps: [
      { ask: { range: 30, min: 40, max: 80 }, to: { d: 190 } },
      { ask: { range: 30, min: 30, max: 80 }, block: 15, to: { d: 200 } },
      { ask: { kind: 'right' }, to: { up: 120 }, target: 'fridge', goal: 'jar' },
    ] },
  { id: '1-15', world: 1, place: 'kitchen', mode: F, title: 'Три скока',
    start: { x: 90, h: 0 },
    steps: [
      { ask: { range: 20, min: 40, max: 80 }, to: { d: 190 } },
      { ask: { kind: 'right' }, to: { up: 110 } },
      { ask: { range: 20, min: 20, max: 60 }, to: { d: 200 }, item: 'cup' },
    ] },
  { id: '1-16', world: 1, place: 'kitchen', mode: F, title: 'Лампа по пътя', fish: true,
    start: { x: 90, h: 0 },
    steps: [
      { ask: { range: 30, min: 40, max: 80 }, to: { d: 190 } },
      { ask: { range: 40, min: 25, max: 80 }, block: 20, to: { d: 200 } },
      { ask: { range: 20, min: 20, max: 60 }, to: { d: 190 }, item: 'vase' },
    ] },
  { id: '1-17', world: 1, place: 'hall', mode: F, title: 'Три подсказки',
    start: { x: 480, h: 0 },
    steps: [
      { ask: { clue: 'minus' }, to: { d: 220 }, item: 'cup' },
      { ask: { clue: 'plus' }, to: { d: 220 }, item: 'plant' },
      { ask: { clue: 'clock' }, to: { d: 200 }, item: 'books' },
    ] },
  { id: '1-18', world: 1, place: 'living', mode: F, title: 'Напред и назад',
    start: { x: 330, h: 0 },
    steps: [
      { ask: { range: 20, min: 40, max: 80 }, to: { d: 200 } },
      { ask: { range: 20, min: 100, max: 145 }, to: { d: 200 } },
      { ask: { kind: 'right' }, to: { up: 110 }, item: 'plant' },
    ] },
  { id: '1-19', world: 1, place: 'kitchen', mode: F, title: 'Тесните ъгли', fish: true,
    start: { x: 90, h: 0 },
    steps: [
      { ask: { range: 15, min: 40, max: 80 }, to: { d: 190 } },
      { ask: { clue: 'prev' }, to: { d: 180 } },
      { ask: { range: 15, min: 20, max: 60 }, to: { d: 190 }, goal: 'jar' },
    ] },
  { id: '1-20', world: 1, place: 'kitchen', mode: 'lock', title: 'Катинарът на хладилника', lock: 'words', after: 'kidnap' },

  // ---------------------------------------------------------------- 2. Към съседната къща (Мери)
  { id: '2-1', world: 2, place: 'kids', mode: 'lock', title: 'Катинарът на детската стая', lock: 'eye' },
  { id: '2-2', world: 2, place: 'kids', mode: M, title: 'Тетрадката', scene: 'notebook', tutorial: true,
    start: { x: 160, h: 0 }, steps: [{ ask: { measure: 10, min: 30, max: 70 }, to: { d: 240 }, item: 'books' }] },
  { id: '2-3', world: 2, place: 'kids', mode: M, tilt: true, title: 'На десетици',
    start: { x: 460, h: 0 },
    steps: [
      { ask: { measure: 10, min: 30, max: 80 }, to: { d: 230 }, item: 'ball' },
      { ask: { measure: 10, min: 100, max: 150 }, to: { d: 230 }, item: 'plant' },
    ] },
  { id: '2-4', world: 2, place: 'front', mode: M, tilt: true, title: 'На петици', fish: true,
    start: { x: 150, h: 0 }, steps: [{ ask: { measure: 5, min: 25, max: 80 }, to: { d: 250 }, item: 'cup' }] },
  { id: '2-5', world: 2, place: 'front', mode: M, tilt: true, title: 'Към вратата',
    start: { x: 110, h: 0 },
    steps: [
      { ask: { measure: 5, min: 35, max: 75 }, to: { d: 200 } },
      { ask: { measure: 5, min: 20, max: 60 }, to: { d: 200 }, item: 'books' },
    ] },
  { id: '2-6', world: 2, place: 'front', mode: 'lock', title: 'Катинарът на входната врата', lock: 'protractor' },
  { id: '2-7', world: 2, place: 'garden', mode: M, tilt: true, title: 'В градината', fish: true,
    start: { x: 150, h: 0 }, steps: [{ ask: { measure: 5, min: 30, max: 80 }, to: { d: 260 }, item: 'plant' }] },
  { id: '2-8', world: 2, place: 'garden', mode: M, tilt: true, title: 'Две цели',
    start: { x: 480, h: 0 },
    steps: [
      { ask: { measure: 5, min: 30, max: 75 }, to: { d: 230 }, item: 'ball' },
      { ask: { measure: 5, min: 105, max: 150 }, to: { d: 230 }, item: 'plant' },
    ] },
  { id: '2-9', world: 2, place: 'garden', mode: M, tilt: true, title: 'Назад',
    start: { x: 760, h: 0 }, steps: [{ ask: { measure: 5, min: 100, max: 155 }, to: { d: 260 }, item: 'ball' }] },
  { id: '2-10', world: 2, place: 'fence', mode: M, tilt: true, hang: true, title: 'По оградата',
    start: { x: 90, h: 0 },
    steps: [
      { ask: { measure: 5, min: 40, max: 75 }, to: { d: 190 } },
      { ask: { measure: 5, min: 20, max: 60 }, to: { d: 190 } },
      { ask: { measure: 5, min: 30, max: 70 }, to: { d: 190 } },
    ] },
  { id: '2-11', world: 2, place: 'fence', mode: M, tilt: true, hang: true, title: 'Петици до оградата', fish: true,
    start: { x: 120, h: 0 },
    steps: [
      { ask: { measure: 5, min: 35, max: 75 }, to: { d: 210 } },
      { ask: { measure: 5, min: 20, max: 65 }, to: { d: 210 } },
    ] },
  { id: '2-12', world: 2, place: 'yard', mode: M, tilt: true, hang: true, title: 'Кучето спи', dog: 300,
    start: { x: 220, h: 0 }, steps: [{ ask: { measure: 5, min: 30, max: 75 }, to: { d: 260 }, item: 'ball' }] },
  { id: '2-13', world: 2, place: 'yard', mode: M, tilt: true, hang: true, title: 'Тихо!', dog: 330,
    start: { x: 480, h: 0 },
    steps: [
      { ask: { measure: 5, min: 30, max: 75 }, to: { d: 220 } },
      { ask: { measure: 5, min: 105, max: 150 }, to: { d: 220 } },
    ] },
  { id: '2-14', world: 2, place: 'yard', mode: M, tilt: true, hang: true, title: 'До прозореца', dog: 260, fish: true,
    start: { x: 210, h: 0 },
    steps: [
      { ask: { measure: 5, min: 40, max: 75 }, to: { d: 180 } },
      { ask: { measure: 5, min: 30, max: 70 }, to: { d: 180 } },
      { ask: { measure: 5, min: 25, max: 60 }, to: { d: 180 } },
    ] },
  { id: '2-15', world: 2, place: 'nroom', mode: M, tilt: true, hang: true, title: 'Бележката', note: true,
    start: { x: 150, h: 0 }, steps: [{ ask: { measure: 5, min: 30, max: 80 }, to: { d: 250 }, item: 'books' }] },
  { id: '2-16', world: 2, place: 'nroom', mode: M, tilt: true, hang: true, title: 'Из стаята',
    start: { x: 110, h: 0 },
    steps: [
      { ask: { measure: 5, min: 40, max: 75 }, to: { d: 200 } },
      { ask: { measure: 5, min: 20, max: 60 }, to: { d: 200 }, item: 'cup' },
    ] },
  { id: '2-17', world: 2, place: 'nroom', mode: M, tilt: true, hang: true, title: 'Напред и назад', fish: true,
    start: { x: 470, h: 0 },
    steps: [
      { ask: { measure: 5, min: 30, max: 75 }, to: { d: 220 }, item: 'plant' },
      { ask: { measure: 5, min: 105, max: 150 }, to: { d: 220 }, item: 'ball' },
    ] },
  { id: '2-18', world: 2, place: 'nroom', mode: M, tilt: true, hang: true, title: 'По рафтовете',
    start: { x: 100, h: 0 },
    steps: [
      { ask: { measure: 5, min: 45, max: 78 }, to: { d: 170 } },
      { ask: { measure: 5, min: 25, max: 65 }, to: { d: 180 } },
      { ask: { measure: 5, min: 35, max: 70 }, to: { d: 170 } },
    ] },
  { id: '2-19', world: 2, place: 'nroom', mode: M, tilt: true, hang: true, title: 'Обратно',
    start: { x: 780, h: 0 },
    steps: [
      { ask: { measure: 5, min: 105, max: 140 }, to: { d: 200 } },
      { ask: { measure: 5, min: 115, max: 160 }, to: { d: 200 }, item: 'books' },
    ] },
  { id: '2-20', world: 2, place: 'yard', mode: M, tilt: true, hang: true, title: 'Около кучето', dog: 520,
    start: { x: 90, h: 0 },
    steps: [
      { ask: { measure: 5, min: 40, max: 75 }, to: { d: 190 } },
      { ask: { measure: 5, min: 25, max: 65 }, to: { d: 190 } },
      { ask: { measure: 5, min: 30, max: 70 }, to: { d: 190 }, item: 'ball' },
    ] },
  { id: '2-21', world: 2, place: 'nroom', mode: M, tilt: true, hang: true, title: 'Нагоре и назад',
    start: { x: 330, h: 0 },
    steps: [
      { ask: { measure: 5, min: 45, max: 75 }, to: { d: 190 } },
      { ask: { measure: 5, min: 105, max: 140 }, to: { d: 190 } },
      { ask: { measure: 5, min: 40, max: 70 }, to: { d: 190 }, item: 'books' },
    ] },
  { id: '2-22', world: 2, place: 'nroom', mode: M, tilt: true, hang: true, title: 'Три бележки', note: true, fish: true,
    start: { x: 480, h: 0 },
    steps: [
      { ask: { measure: 5, min: 30, max: 75 }, to: { d: 220 }, item: 'cup' },
      { ask: { measure: 5, min: 105, max: 150 }, to: { d: 220 }, item: 'plant' },
      { ask: { measure: 5, min: 105, max: 135 }, to: { d: 180 }, item: 'ball' },
    ] },
  { id: '2-23', world: 2, place: 'nhall', mode: M, tilt: true, hang: true, title: 'Коридорът на съседите',
    start: { x: 90, h: 0 },
    steps: [
      { ask: { measure: 5, min: 35, max: 70 }, to: { d: 190 } },
      { ask: { measure: 5, min: 25, max: 60 }, to: { d: 190 } },
      { ask: { measure: 5, min: 35, max: 70 }, to: { d: 190 } },
    ] },
  { id: '2-24', world: 2, place: 'nroom', mode: M, tilt: true, hang: true, title: 'Почти до клетката', fish: true,
    start: { x: 760, h: 0 },
    steps: [
      { ask: { measure: 5, min: 105, max: 140 }, to: { d: 190 } },
      { ask: { measure: 5, min: 110, max: 150 }, to: { d: 190 } },
      { ask: { measure: 5, min: 40, max: 70 }, to: { d: 170 } },
    ] },
  { id: '2-25', world: 2, place: 'nroom', mode: M, tilt: true, hang: true, title: 'Спаси помощника!', after: 'fail',
    start: { x: 90, h: 0 },
    steps: [
      { ask: { measure: 5, min: 45, max: 78 }, to: { d: 170 } },
      { ask: { measure: 5, min: 25, max: 60 }, to: { d: 170 } },
      { ask: { measure: 5, min: 20, max: 60 }, to: { d: 170 }, goal: 'cage' },
    ] },

  // ---------------------------------------------------------------- 3. Къщичката на дървото (Сметни)
  // Round numbers (every 10°). The first level of each figure shows the sum to fill in (hint).
  { id: '3-1', world: 3, place: 'nhall', mode: C, title: 'Правоъгълникът', tutorial: true,
    start: { x: 160, h: 0 }, steps: [{ ask: { figure: 'rect', hint: true }, item: 'books' }] },
  { id: '3-2', world: 3, place: 'nhall', mode: C, title: 'Пак правоъгълник',
    start: { x: 160, h: 0 },
    steps: [
      { ask: { figure: 'rect', hint: true }, item: 'cup' },
      { ask: { figure: 'rect' }, item: 'plant' },
    ] },
  { id: '3-3', world: 3, place: 'attic', mode: C, title: 'Правоъгълен триъгълник',
    start: { x: 150, h: 0 }, steps: [{ ask: { figure: 'right', hint: true } }] },
  { id: '3-4', world: 3, place: 'attic', mode: C, title: 'Гредите на покрива',
    start: { x: 120, h: 0 },
    steps: [
      { ask: { figure: 'right', hint: true } },
      { ask: { figure: 'right' } },
    ] },
  { id: '3-5', world: 3, place: 'attic', mode: C, title: 'Правата линия',
    start: { x: 470, h: 0 }, steps: [{ ask: { figure: 'line', hint: true }, item: 'books' }] },
  { id: '3-6', world: 3, place: 'attic', mode: C, title: 'Линия и триъгълник',
    start: { x: 120, h: 0 },
    steps: [
      { ask: { figure: 'line' } },
      { ask: { figure: 'right' } },
    ] },
  { id: '3-7', world: 3, place: 'tree', mode: C, title: 'Всякакъв триъгълник',
    start: { x: 120, h: 0 }, steps: [{ ask: { figure: 'any', hint: true } }] },
  { id: '3-8', world: 3, place: 'tree', mode: C, title: 'Към стълба',
    start: { x: 100, h: 0 },
    steps: [
      { ask: { figure: 'any', hint: true } },
      { ask: { figure: 'any' } },
    ] },
  { id: '3-9', world: 3, place: 'tree', mode: C, title: 'Равнобедрен',
    start: { x: 140, h: 0 }, steps: [{ ask: { figure: 'isosceles', hint: true } }] },
  { id: '3-10', world: 3, place: 'shed', mode: C, title: 'Равностранен',
    start: { x: 110, h: 0 },
    steps: [
      { ask: { figure: 'equilateral', hint: true } },
      { ask: { figure: 'right' } },
    ] },
  { id: '3-11', world: 3, place: 'shed', mode: C, title: 'Към бараката',
    start: { x: 100, h: 0 },
    steps: [
      { ask: { figure: 'isosceles' } },
      { ask: { figure: 'rect' } },
    ] },
  { id: '3-12', world: 3, place: 'shed', mode: C, title: 'По покрива на бараката',
    start: { x: 90, h: 0 },
    steps: [
      { ask: { figure: 'rect' } },
      { ask: { figure: 'line' } },
      { ask: { figure: 'right' } },
    ] },
  { id: '3-13', world: 3, place: 'treehouse', mode: C, title: 'Клоните',
    start: { x: 90, h: 0 },
    steps: [
      { ask: { figure: 'any' } },
      { ask: { figure: 'right' } },
      { ask: { figure: 'isosceles' } },
    ] },
  { id: '3-14', world: 3, place: 'treehouse', mode: C, title: 'Почти горе',
    start: { x: 80, h: 0 },
    steps: [
      { ask: { figure: 'right' } },
      { ask: { figure: 'line' } },
      { ask: { figure: 'any' } },
    ] },
  { id: '3-15', world: 3, place: 'tree', mode: C, title: 'Три клона',
    start: { x: 90, h: 0 },
    steps: [
      { ask: { figure: 'rect' } },
      { ask: { figure: 'right' } },
      { ask: { figure: 'any' } },
    ] },
  { id: '3-16', world: 3, place: 'shed', mode: C, title: 'Барака и стълб',
    start: { x: 260, h: 0 },
    steps: [
      { ask: { figure: 'line' } },
      { ask: { figure: 'isosceles' } },
      { ask: { figure: 'right' } },
    ] },
  { id: '3-17', world: 3, place: 'attic', mode: C, title: 'Обратно през тавана',
    start: { x: 90, h: 0 },
    steps: [
      { ask: { figure: 'any' } },
      { ask: { figure: 'line' } },
      { ask: { figure: 'rect' } },
    ] },
  { id: '3-18', world: 3, place: 'tree', mode: C, title: 'Високо в клоните',
    start: { x: 80, h: 0 },
    steps: [
      { ask: { figure: 'equilateral' } },
      { ask: { figure: 'any' } },
      { ask: { figure: 'isosceles' } },
    ] },
  { id: '3-19', world: 3, place: 'treehouse', mode: C, title: 'Под къщичката',
    start: { x: 80, h: 0 },
    steps: [
      { ask: { figure: 'right' } },
      { ask: { figure: 'rect' } },
      { ask: { figure: 'line' } },
    ] },
  // five more three-jump mazes before the escape: every figure mixed
  { id: '3-20', world: 3, place: 'fence', mode: C, title: 'Покрай оградата',
    start: { x: 90, h: 0 },
    steps: [
      { ask: { figure: 'isosceles' } },
      { ask: { figure: 'right' } },
      { ask: { figure: 'line' } },
    ] },
  { id: '3-21', world: 3, place: 'shed', mode: C, title: 'Покривът на бараката',
    start: { x: 80, h: 60 },
    steps: [
      { ask: { figure: 'rect' } },
      { ask: { figure: 'any' } },
      { ask: { figure: 'equilateral' } },
    ] },
  { id: '3-22', world: 3, place: 'yard', mode: C, title: 'Скок от стълба',
    start: { x: 90, h: 0 },
    steps: [
      { ask: { figure: 'line' } },
      { ask: { figure: 'any' } },
      { ask: { figure: 'right' } },
    ] },
  { id: '3-23', world: 3, place: 'tree', mode: C, title: 'Клон след клон',
    start: { x: 80, h: 0 },
    steps: [
      { ask: { figure: 'any' } },
      { ask: { figure: 'isosceles' } },
      { ask: { figure: 'rect' } },
    ] },
  { id: '3-24', world: 3, place: 'treehouse', mode: C, title: 'Пред вратичката',
    start: { x: 80, h: 80 },
    steps: [
      { ask: { figure: 'equilateral' } },
      { ask: { figure: 'line' } },
      { ask: { figure: 'any' } },
    ] },
  { id: '3-25', world: 3, place: 'treehouse', mode: C, title: 'Бягството', after: 'escape',
    start: { x: 80, h: 0 },
    steps: [
      { ask: { figure: 'isosceles' } },
      { ask: { figure: 'rect' } },
      { ask: { figure: 'any' }, target: 'treehouse', goal: 'cage' },
    ] },
];

export const WORLDS = [
  { n: 1, name: 'Нашата къща', mode: 'Слушай' },
  { n: 2, name: 'Към съседната къща', mode: 'Мери' },
  { n: 3, name: 'Къщичката на дървото', mode: 'Сметни' },
];
