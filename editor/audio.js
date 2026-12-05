// Sound while playing: effects and a calm tune that keeps changing, all made in the browser (no sound files).
// The browser allows sound only after a click or a key, so the first sound starts it; mute is remembered.
//
// Effects sound like what happens: a landing on a sofa is a soft thump, on a table a knock, on the fridge a clang
// (the item says what it sounds like: item.sound), the kitten meows, and no two jumps sound exactly the same.
// The music is made bar by bar from the level's name: each level has its own key, speed and theme.

/** What an item can sound like when it is hit, landed on or broken (item.sound; wood when not set). */
export const SOUNDS = [['wood', 'wood'], ['soft', 'soft: cushion, cloth, plush'], ['metal', 'metal'], ['glass', 'glass'],
  ['ceramic', 'ceramic, clay'], ['paper', 'cardboard, paper']];

const MUSIC_VOL = 0.38;
/** @type {AudioContext | null} */
let ctx = null;
/** @type {GainNode | null} */
let master = null;
/** @type {GainNode | null} */
let sfxBus = null;
/** @type {GainNode | null} */
let musicBus = null;
/** @type {GainNode | null} */
let room = null;                                    // what is sent here rings a little, like in a room
/** @type {AudioBuffer | null} */
let hiss = null;                                    // two seconds of noise, shared by all the noisy sounds
let muted = false;
try { muted = localStorage.getItem('ak-sound') === 'off'; } catch { /* default: on */ }

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
/** A value a few percent off, so a sound repeated is never quite the same. */
const near = (x, part = 0.06) => x * (1 + (Math.random() * 2 - 1) * part);

/** A group of sounds with its own volume, a part of it sent to the room. */
function bus(vol, send) {
  const c = /** @type {AudioContext} */ (ctx);
  const g = c.createGain();
  g.gain.value = vol;
  g.connect(/** @type {GainNode} */ (master));
  const s = c.createGain();
  s.gain.value = send;
  g.connect(s).connect(/** @type {GainNode} */ (room));
  return g;
}
function start() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return true; }
  try { ctx = new AudioContext(); } catch { return false; }
  // loud moments (a break during the tune) are held back instead of crackling
  const limit = ctx.createDynamicsCompressor();
  limit.threshold.value = -12;
  limit.knee.value = 10;
  limit.ratio.value = 10;
  limit.attack.value = 0.003;
  limit.release.value = 0.2;
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 1;
  master.connect(limit).connect(ctx.destination);
  // the room: noise that dies away in a second and a bit, a little darker each moment
  const len = Math.ceil(ctx.sampleRate * 1.3);
  const echo = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = echo.getChannelData(ch);
    let low = 0;
    for (let i = 0; i < len; i++) {
      low += (Math.random() * 2 - 1 - low) * 0.35;
      d[i] = low * (1 - i / len) ** 3;
    }
  }
  const conv = ctx.createConvolver();
  conv.buffer = echo;
  room = ctx.createGain();
  room.connect(conv).connect(master);
  sfxBus = bus(1.5, 0.1);
  musicBus = bus(MUSIC_VOL, 0.28);
  hiss = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = hiss.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return true;
}

export const isMuted = () => muted;
export function setMuted(on) {
  muted = on;
  try { localStorage.setItem('ak-sound', on ? 'off' : 'on'); } catch { /* fine */ }
  if (master && ctx) master.gain.setTargetAtTime(on ? 0 : 1, ctx.currentTime, 0.05);
}

// ---------------------------------------------------------------- the voices
/** When a sound starts: `when` (the clock of the sound) or `at` seconds from now. */
const timeOf = (o) => o.when ?? /** @type {AudioContext} */ (ctx).currentTime + (o.at || 0);
/** Loud at once, then dying away over `len` seconds. */
function fade(g, t, vol, len, attack) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(vol, 0.0002), t + Math.min(attack, len / 2));
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
}
/** A note: a pitch that can slide to `to`, dying away over `len` seconds; `cut` takes the sharp top off. */
function tone(freq, len, o = {}) {
  if (!ctx) return;
  const { type = 'sine', vol = 0.1, to = freq, out = sfxBus, attack = 0.005, cut = 0 } = o;
  const t = timeOf(o);
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = /** @type {OscillatorType} */ (type);
  osc.frequency.setValueAtTime(freq, t);
  if (to !== freq) osc.frequency.exponentialRampToValueAtTime(to, t + len);
  fade(g, t, vol, len, attack);
  let last = /** @type {AudioNode} */ (osc);
  if (cut) {
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = cut;
    last = last.connect(f);
  }
  last.connect(g).connect(/** @type {GainNode} */ (out));
  osc.start(t);
  osc.stop(t + len + 0.03);
}
/** A burst of noise through a filter that can sweep from `freq` to `to`: thuds, swishes, cracks. */
function noise(len, o = {}) {
  if (!ctx || !hiss) return;
  const { vol = 0.1, filter = 'bandpass', freq = 2500, to = freq, q = 1, out = sfxBus, attack = 0.003 } = o;
  const t = timeOf(o);
  const src = ctx.createBufferSource();
  src.buffer = hiss;
  const f = ctx.createBiquadFilter();
  f.type = /** @type {BiquadFilterType} */ (filter);
  f.frequency.setValueAtTime(freq, t);
  if (to !== freq) f.frequency.exponentialRampToValueAtTime(to, t + len);
  f.Q.value = q;
  const g = ctx.createGain();
  fade(g, t, vol, len, attack);
  src.connect(f).connect(g).connect(/** @type {GainNode} */ (out));
  src.start(t, Math.random() * (2 - len - 0.05));
  src.stop(t + len + 0.03);
}
/** A little bell: the note and two quieter ones above it. */
function bell(freq, len, o = {}) {
  const vol = o.vol ?? 0.06;
  tone(freq, len, { ...o, vol });
  tone(freq * 2, len * 0.6, { ...o, vol: vol * 0.35 });
  tone(freq * 3.01, len * 0.35, { ...o, vol: vol * 0.15 });
}
/** A plucked string or a music box key: bright at the start, soft after. */
function pluck(freq, len, o = {}) {
  const vol = o.vol ?? 0.04;
  tone(freq, len, { type: 'triangle', cut: 2600, attack: 0.004, ...o, vol });
  tone(freq * 2, len * 0.4, { attack: 0.004, ...o, vol: vol * 0.3 });
}

const MEOWS = {
  // the pitch at the start, in the middle and at the end, and how long
  happy: { f: [540, 840, 760], len: 0.24 },          // "mrrp!"
  chirp: { f: [620, 980, 930], len: 0.15 },          // a short "mrr?"
  meow: { f: [560, 780, 470], len: 0.46 },           // "mi-aow"
  sad: { f: [520, 470, 350], len: 0.55 },            // a small falling "mew"
};
/** The kitten's voice: a buzzing note through a "mouth" that opens and closes (two filters that move). */
function meow(kind, o = {}) {
  if (!ctx) return;
  const { f, len } = MEOWS[kind] || MEOWS.meow;
  const t = timeOf(o);
  const vol = o.vol ?? 0.28;
  const pitch = near(1, 0.05);
  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(f[0] * pitch, t);
  osc.frequency.linearRampToValueAtTime(f[1] * pitch, t + len * 0.35);
  osc.frequency.linearRampToValueAtTime(f[2] * pitch, t + len);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + len * 0.25);
  g.gain.setValueAtTime(vol, t + len * 0.6);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  // the mouth: closed "m", open "ia", rounding to "ow"
  for (const [a, b, c, q] of [[700, 1250, 800, 5], [2300, 2000, 1300, 7]]) {
    const m = ctx.createBiquadFilter();
    m.type = 'bandpass';
    m.Q.value = q;
    m.frequency.setValueAtTime(a, t);
    m.frequency.linearRampToValueAtTime(b, t + len * 0.4);
    m.frequency.linearRampToValueAtTime(c, t + len);
    osc.connect(m).connect(g);
  }
  g.connect(/** @type {GainNode} */ (sfxBus));
  osc.start(t);
  osc.stop(t + len + 0.03);
}
/** Purring: a low rumble that flutters. */
function purr(len, o = {}) {
  if (!ctx || !hiss) return;
  const t = timeOf(o);
  const src = ctx.createBufferSource();
  src.buffer = hiss;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = 230;
  f.Q.value = 1.2;
  const flutter = ctx.createGain();
  flutter.gain.value = 0.55;
  const lfo = ctx.createOscillator();
  lfo.frequency.value = near(24, 0.08);
  const depth = ctx.createGain();
  depth.gain.value = 0.45;
  lfo.connect(depth).connect(flutter.gain);
  const g = ctx.createGain();
  fade(g, t, o.vol ?? 0.5, len, 0.12);
  src.connect(f).connect(flutter).connect(g).connect(/** @type {GainNode} */ (sfxBus));
  src.start(t, Math.random());
  src.stop(t + len + 0.03);
  lfo.start(t);
  lfo.stop(t + len + 0.03);
}

/** Something hits something: the kitten lands on it (`heavy`: lower and fuller) or a thing is knocked. */
function hit(material, p, heavy) {
  const v = heavy ? 1.7 : 1;
  const up = heavy ? 1 : 1.9;
  const thump = (k = 1) => tone(near(150 * up), 0.15, { to: 58 * up, vol: (0.1 + 0.12 * p) * v * k });
  switch (material) {
    case 'soft':                                    // a cushion: a puff of air, no knock
      noise(0.2, { vol: (0.07 + 0.09 * p) * v, filter: 'lowpass', freq: 420 * up, to: 160 * up, attack: 0.012 });
      tone(near(95 * up), 0.14, { to: 55 * up, vol: (0.05 + 0.06 * p) * v });
      break;
    case 'metal':                                   // a hollow clang that rings on
      thump(0.6);
      [1, 2.63, 4.21].forEach((k, i) => tone(near(heavy ? 310 : 620, 0.03) * k, 0.42 - i * 0.1, { vol: ((0.035 + 0.035 * p) * v) / (i + 1) }));
      break;
    case 'glass':
      thump(0.4);
      tone(near(2500), 0.12, { vol: 0.035 * v });
      tone(near(3700), 0.08, { vol: 0.018 * v });
      break;
    case 'ceramic':
      thump(0.5);
      tone(near(1500), 0.1, { vol: 0.04 * v });
      tone(near(2300), 0.06, { vol: 0.02 * v });
      break;
    case 'paper':                                   // a cardboard box: a dull flat slap
      noise(0.1, { vol: (0.13 + 0.13 * p) * v, freq: 520 * up, q: 0.8 });
      tone(near(180 * up), 0.08, { to: 110 * up, vol: 0.08 * v });
      break;
    default:                                        // wood: a knock
      thump();
      noise(0.05, { vol: (0.05 + 0.07 * p) * v, freq: near(950 * up), q: 3 });
  }
}
/** A thing breaks. */
function crash(material, p) {
  const tinkles = (n, lo, hi) => { for (let i = 0; i < n; i++) tone(lo + Math.random() * (hi - lo), 0.2, { at: 0.02 + i * near(0.045, 0.4), vol: 0.035 }); };
  if (material === 'glass') {                       // a bright crash and little tinkles
    noise(0.32, { vol: 0.2, filter: 'highpass', freq: 3200 });
    tinkles(6, 2400, 5200);
  } else if (material === 'ceramic') {              // lower and shorter: a pot
    noise(0.25, { vol: 0.2, freq: 1900, q: 0.8 });
    tone(near(700), 0.12, { to: 300, vol: 0.07 });
    tinkles(4, 1300, 2600);
  } else {                                          // wood and the rest: a crack and a low knock
    noise(0.22, { vol: 0.22 * p + 0.1, freq: 1100, q: 0.7 });
    tone(120, 0.2, { to: 50, vol: 0.17 });
    tone(near(420), 0.05, { at: 0.06, vol: 0.07 });
  }
}

/**
 * An effect by name.
 * jump (power: how strong the jump is), land and knock (power: how hard; material: what it sounds like),
 * break (material), fall (a nail lets go), star, lost (a goal is gone), fail (the level is lost), bonus, pet, wake,
 * miss, say, tick (power: where on the arc the paw is, 0 low to 1 high), right, wrong, win.
 */
export function sfx(name, power = 0.5, material = 'wood') {
  if (!start()) return;
  const p = clamp(power, 0.15, 1);
  switch (name) {
    case 'jump':                                    // a little spring and the air: a stronger jump goes higher
      tone(near(300), 0.17, { type: 'triangle', to: near(500 + 320 * p), vol: 0.16, cut: 1800 });
      noise(0.16, { vol: 0.11, freq: 700, to: 2600, q: 1.2, attack: 0.03 });
      break;
    case 'land': hit(material, p, true); break;
    case 'knock': hit(material, p, false); break;
    case 'break': crash(material, p); break;
    case 'fall':                                    // the nail lets go: a snap, then it slides down
      noise(0.03, { vol: 0.16, freq: 2200, q: 4 });
      tone(620, 0.3, { type: 'triangle', to: 240, vol: 0.08, at: 0.03 });
      break;
    case 'star': [784, 1047, 1319, 1568].forEach((f, i) => bell(f, 0.5, { at: i * 0.07, vol: 0.055 })); break;
    case 'bonus':
      bell(1568, 0.25, { vol: 0.065 });
      bell(2093, 0.35, { at: 0.06, vol: 0.065 });
      noise(0.18, { vol: 0.02, filter: 'highpass', freq: 6000, attack: 0.02 });
      break;
    case 'lost':
      tone(392, 0.3, { type: 'triangle', vol: 0.07, cut: 1500 });
      tone(294, 0.45, { type: 'triangle', vol: 0.07, cut: 1500, at: 0.17 });
      break;
    case 'fail':
      [330, 262, 196].forEach((f, i) => tone(f, 0.5, { type: 'triangle', vol: 0.07, cut: 1400, at: i * 0.2 }));
      meow('sad', { at: 0.45, vol: 0.22 });
      break;
    case 'pet':
      purr(0.8);
      meow('happy', { at: 0.12 });
      break;
    case 'wake': meow('chirp'); break;
    case 'miss':                                    // "uh-oh"
      tone(370, 0.14, { type: 'triangle', vol: 0.07, cut: 1400 });
      tone(277, 0.24, { type: 'triangle', vol: 0.07, cut: 1400, at: 0.16 });
      break;
    case 'say':                                     // a speech bubble pops up
      tone(near(520), 0.07, { to: 880, vol: 0.1 });
      tone(near(1180), 0.05, { vol: 0.05, at: 0.06 });
      break;
    case 'tick':                                    // the paw on the arc: higher up sounds higher
      tone(700 + 900 * clamp(power, 0, 1), 0.03, { type: 'triangle', vol: 0.05 });
      noise(0.012, { vol: 0.03, freq: 3000, q: 2 });
      break;
    case 'right':
      bell(784, 0.3, { vol: 0.06 });
      bell(1175, 0.5, { at: 0.1, vol: 0.06 });
      break;
    case 'wrong':                                   // soft, not a buzzer: "bw-omp"
      tone(near(233), 0.2, { type: 'triangle', to: 175, vol: 0.08, cut: 900 });
      tone(near(175), 0.26, { type: 'triangle', to: 147, vol: 0.08, cut: 900, at: 0.13 });
      break;
    case 'win':                                     // the tune steps back for a little fanfare and a happy meow
      duck(2.4);
      [523, 659, 784, 1047].forEach((f, i) => bell(f, 0.4, { at: i * 0.11, vol: 0.06 }));
      [1047, 1319, 1568].forEach((f) => bell(f, 1, { at: 0.5, vol: 0.05 }));
      meow('happy', { at: 0.8 });
      break;
    default: break;
  }
}

// ---------------------------------------------------------------- the music
// A calm tune made as it goes, bar by bar. Eight parts of four bars, each bar on one chord; the first part (the
// theme) comes back between the others, which are new every time round. The tune walks up and down five notes that
// fit every chord, starting each bar on a note of its chord. The bass comes in with the second part, the plucked
// chords with the third, the shaker with the fourth. The level's name picks the key, the speed and the theme.
const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const FIVE = [0, 2, 4, 7, 9];                       // the five notes of the tune, from the key note
const KEYS = [72, 74, 65, 67, 69, 70];              // the key note of the tune (MIDI): C, D, F, G, A, B flat
const FORM = 'AABACABD';
const CHORDS = { A: [0, 5, 3, 4], B: [0, 2, 3, 4], C: [5, 3, 0, 4], D: [3, 4, 2, 5] };   // steps of the scale, 0 is the key
// where in the bar the notes of the tune fall: [beat, how long]
const RHYTHMS = [
  [[0, 1], [1, 1], [2, 2]],
  [[0, 1.5], [1.5, 0.5], [2, 1], [3, 1]],
  [[0, 0.5], [0.5, 0.5], [1, 1], [2, 2]],
  [[0, 2], [2, 1], [3, 1]],
  [[0, 1], [1, 0.5], [1.5, 0.5], [2, 1], [3, 1]],
  [[0, 1], [2, 1.5]],
];
const ENDINGS = [[[0, 1], [1, 1], [2, 2]], [[0, 3]], [[0, 1.5], [1.5, 2.5]]];
const STEPS = [-2, -1, -1, 1, 1, 2, 0];
const LOW = 0;
const HIGH = 8;
const hz = (m) => 440 * 2 ** ((m - 69) / 12);
const mod = (a, n) => ((a % n) + n) % n;
/** Numbers that look random but are the same for the same level. */
function dice(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash(text) {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}
/** The three notes of the chord on a step of the scale, in half tones above the key note. */
const chordOf = (deg) => [0, 2, 4].map((k) => MAJOR[(deg + k) % 7] + (deg + k >= 7 ? 12 : 0));
/** The nearest of the tune's notes (by its number) that belongs to the chord. */
function chordNote(pos, deg) {
  const tones = chordOf(deg).map((s) => s % 12);
  for (let d = 0; d <= HIGH; d++) {
    for (const i of [pos + d, pos - d]) if (i >= LOW && i <= HIGH && tones.includes(FIVE[mod(i, 5)])) return i;
  }
  return pos;
}
/** Two bars of tune: for each, a rhythm and the steps from note to note. */
function motif(rnd) {
  return [0, 1].map(() => {
    const rh = Math.floor(rnd() * RHYTHMS.length);
    return { rh, steps: RHYTHMS[rh].slice(1).map(() => STEPS[Math.floor(rnd() * STEPS.length)]) };
  });
}
/** The next four bars: the chords and the notes of the tune. Bars 1 and 3 share a motif, bar 4 comes to rest. */
function planPart(song) {
  const letter = FORM[song.part % FORM.length];
  const { rnd } = song;
  const m = letter === 'A' ? (song.theme ||= motif(rnd)) : motif(rnd);
  if (song.pos > 6) song.pos -= 2;                  // not stuck at the top
  if (song.pos < 2) song.pos += 2;
  const bars = CHORDS[letter].map((deg, b) => {
    const last = b === 3;
    const bar = m[b === 2 ? 0 : Math.min(b, 1)];
    const rh = last ? ENDINGS[Math.floor(rnd() * ENDINGS.length)] : RHYTHMS[bar.rh];
    song.pos = chordNote(song.pos, deg);
    const notes = rh.map(([at, len], i) => {
      if (i) song.pos = clamp(song.pos + (last ? (rnd() < 0.6 ? -1 : 1) : bar.steps[i - 1]), LOW, HIGH);
      if (last && i === rh.length - 1) song.pos = chordNote(song.pos, deg);
      return [at, song.key + FIVE[mod(song.pos, 5)] + 12 * Math.floor(song.pos / 5), len];
    });
    return { deg, notes };
  });
  return { letter, bars, n: song.part };
}
/** One bar, starting at `t0` on the clock of the sound. */
function playBar(song, plan, bar, t0) {
  const out = musicBus;
  const { beat } = song;
  const { deg, notes } = plan.bars[bar];
  const low = 48 + (song.key % 12);                 // the chords sit an octave or two under the tune
  const chord = chordOf(deg).map((s) => { const m = low + s; return m > low + 14 ? m - 12 : m; });
  const quiet = plan.letter === 'C';                // one part with only the chords and the tune
  // the chords: soft and slow, they fill the room
  for (const m of chord) tone(hz(m), 4 * beat * 1.05, { vol: 0.02, when: t0, out, attack: 0.5 });
  // the tune
  for (const [at, m, len] of notes) pluck(hz(m), Math.max(0.55, len * beat * 1.5), { vol: 0.045, when: t0 + at * beat, out });
  if (plan.n >= 1) {                                // the bass: the chord's own note, then its fifth
    const root = 36 + (song.key % 12) + chordOf(deg)[0] % 12;
    const b = root > 47 ? root - 12 : root;
    tone(hz(b), beat * 1.6, { type: 'triangle', cut: 500, vol: 0.07, when: t0, out, attack: 0.01 });
    if (!quiet) tone(hz(b + 7), beat * 1.2, { type: 'triangle', cut: 500, vol: 0.045, when: t0 + 2 * beat, out, attack: 0.01 });
  }
  if (plan.n >= 2 && !quiet) {                      // the chord, plucked between the beats
    [0.5, 1.5, 2.5, 3.5].forEach((at, i) => pluck(hz(chord[(i + bar) % 3] + 12), 0.4, { vol: 0.014, when: t0 + at * beat, out }));
  }
  if (plan.n >= 3 && !quiet) {                      // a shaker, a little louder on beats 2 and 4
    for (let i = 0; i < 8; i++) noise(0.04, { vol: i % 4 === 2 ? 0.012 : 0.005, filter: 'highpass', freq: 7000, when: t0 + (i * beat) / 2, out });
  }
}

/** @type {null | { key: number, beat: number, rnd: () => number, theme?: any, part: number, bar: number, plan: any, pos: number, next: number }} */
let song = null;
let timer = 0;
function pump() {
  if (!song || !ctx) return;
  if (song.next < ctx.currentTime) song.next = ctx.currentTime + 0.1;   // the tab slept: go on from now
  // keep two seconds ahead: a tab in the background is woken only once a second
  while (song.next < ctx.currentTime + 2) {
    if (!song.plan || song.bar >= 4) { song.plan = planPart(song); song.part++; song.bar = 0; }
    playBar(song, song.plan, song.bar, song.next);
    song.bar++;
    song.next += 4 * song.beat;
  }
}
/** The tune steps back for `seconds` (for the fanfare at the end), then returns. */
function duck(seconds) {
  if (!ctx || !musicBus) return;
  const t = ctx.currentTime;
  musicBus.gain.cancelScheduledValues(t);
  musicBus.gain.setTargetAtTime(MUSIC_VOL * 0.3, t, 0.05);
  musicBus.gain.setTargetAtTime(MUSIC_VOL, t + seconds, 0.4);
}
/** Starts the music. `name` (the level's id) picks the key, the speed and the theme, the same every time for a level. */
export function startMusic(name = '') {
  if (song || !start() || !ctx || !musicBus) return;
  const rnd = dice(hash(String(name)));
  const key = KEYS[Math.floor(rnd() * KEYS.length)];
  const beat = 60 / (84 + Math.floor(rnd() * 13));  // 84 to 96 beats a minute
  song = { key, beat, rnd, part: 0, bar: 0, plan: null, pos: 4, next: ctx.currentTime + 0.3 };
  pump();
  timer = window.setInterval(pump, 400);
}
export function stopMusic() {
  if (!song || !ctx || !musicBus) return;
  song = null;
  clearInterval(timer);
  // fade out what is already on its way, then a fresh bus for the next start
  const old = musicBus;
  old.gain.cancelScheduledValues(ctx.currentTime);
  old.gain.setTargetAtTime(0, ctx.currentTime, 0.15);
  setTimeout(() => old.disconnect(), 1500);
  musicBus = bus(MUSIC_VOL, 0.28);
}
