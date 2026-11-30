// Sound while playing: short effects and one calm music loop, all made in the browser (no sound files).
// The browser allows sound only after a click or a key, so the first sound starts it; mute is remembered.

/** @type {AudioContext | null} */
let ctx = null;
/** @type {GainNode | null} */
let master = null;
/** @type {GainNode | null} */
let musicBus = null;
let muted = false;
try { muted = localStorage.getItem('ak-sound') === 'off'; } catch { /* default: on */ }

function start() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return true; }
  try { ctx = new AudioContext(); } catch { return false; }
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 1;
  master.connect(ctx.destination);
  musicBus = ctx.createGain();
  musicBus.gain.value = 0.55;
  musicBus.connect(master);
  return true;
}

export const isMuted = () => muted;
export function setMuted(on) {
  muted = on;
  try { localStorage.setItem('ak-sound', on ? 'off' : 'on'); } catch { /* fine */ }
  if (master && ctx) master.gain.setTargetAtTime(on ? 0 : 1, ctx.currentTime, 0.05);
}

/** A note: a frequency that slides to `to`, fading out over `len` seconds, `at` seconds from now. */
function tone(freq, len, { type = 'sine', vol = 0.1, to = freq, at = 0, out = master, attack = 0.005 } = {}) {
  if (!ctx || !out) return;
  const t = ctx.currentTime + at;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = /** @type {OscillatorType} */ (type);
  osc.frequency.setValueAtTime(freq, t);
  if (to !== freq) osc.frequency.exponentialRampToValueAtTime(to, t + len);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  osc.connect(g).connect(out);
  osc.start(t);
  osc.stop(t + len + 0.02);
}
/** A burst of filtered noise: thuds, cracks, hisses. */
function noise(len, { vol = 0.12, filter = 'bandpass', freq = 2500, q = 1, at = 0 } = {}) {
  if (!ctx || !master) return;
  const t = ctx.currentTime + at;
  const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * len), ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = /** @type {BiquadFilterType} */ (filter);
  f.frequency.value = freq;
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  src.connect(f).connect(g).connect(master);
  src.start(t);
}

/**
 * An effect by name. `power` (0..1) makes landings and breaks louder.
 * jump, land, break, glass, fall, star, lost, bonus, pet, wake, miss, say, tick, right, wrong, win
 */
export function sfx(name, power = 0.5) {
  if (!start()) return;
  const p = Math.max(0.15, Math.min(1, power));
  switch (name) {
    case 'jump': tone(280, 0.18, { type: 'triangle', to: 640, vol: 0.09 }); break;
    case 'land': tone(150, 0.16, { to: 55, vol: 0.12 + 0.14 * p }); noise(0.08, { vol: 0.03 + 0.05 * p, filter: 'lowpass', freq: 700 }); break;
    case 'fall': tone(330, 0.25, { type: 'triangle', to: 160, vol: 0.06 }); break;
    case 'break':                                   // wood or clay: a crack and a low knock
      noise(0.22, { vol: 0.16 * p + 0.05, freq: 1200, q: 0.7 });
      tone(120, 0.2, { to: 50, vol: 0.12 });
      break;
    case 'glass':                                   // glass: a bright crash and little tinkles
      noise(0.3, { vol: 0.16, filter: 'highpass', freq: 3000 });
      [2600, 3500, 3000, 4200, 3300].forEach((f, i) => tone(f, 0.22, { at: 0.03 + i * 0.045, vol: 0.035 }));
      break;
    case 'star': [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.22, { type: 'triangle', at: i * 0.07, vol: 0.08 })); break;
    case 'lost': [392, 311].forEach((f, i) => tone(f, 0.25, { type: 'triangle', at: i * 0.15, vol: 0.07 })); break;
    case 'bonus': [1319, 1568, 2093].forEach((f, i) => tone(f, 0.14, { at: i * 0.05, vol: 0.06 })); break;
    case 'pet':                                     // a little purr and a meow
      tone(620, 0.15, { type: 'triangle', to: 960, vol: 0.07 });
      tone(960, 0.25, { type: 'triangle', to: 540, vol: 0.07, at: 0.14 });
      break;
    case 'wake': tone(700, 0.12, { type: 'triangle', to: 1100, vol: 0.06 }); break;
    case 'miss': tone(440, 0.35, { type: 'triangle', to: 300, vol: 0.06 }); break;
    case 'say': tone(880, 0.06, { vol: 0.04 }); tone(1175, 0.07, { vol: 0.035, at: 0.07 }); break;
    case 'tick': tone(1400, 0.025, { type: 'square', vol: 0.012 }); break;
    case 'right': tone(784, 0.15, { type: 'triangle', vol: 0.08 }); tone(1175, 0.25, { type: 'triangle', vol: 0.08, at: 0.1 }); break;
    case 'wrong': tone(260, 0.22, { type: 'square', to: 200, vol: 0.035 }); break;
    case 'win': [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.3, { type: 'triangle', at: i * 0.09, vol: 0.09 })); break;
    default: break;
  }
}

// ---------- music: a slow, soft loop in C major (four chords, a music-box tune over them)
const BEAT = 60 / 72;                               // 72 beats a minute
const CHORDS = [[48, 55, 64], [45, 52, 60], [41, 48, 57], [43, 50, 59]];   // C, Am, F, G (MIDI notes)
// the tune: [beat in the 16-beat loop, note, length in beats]
const TUNE = [[0, 76, 1], [1, 79, 1], [2, 76, 2], [4, 72, 1], [5, 74, 1], [6, 76, 2],
  [8, 77, 1], [9, 76, 1], [10, 74, 2], [12, 71, 1], [13, 72, 1], [14, 74, 2]];
const hz = (m) => 440 * 2 ** ((m - 69) / 12);
let musicOn = false;
let nextBar = 0;                                    // when the next loop starts (AudioContext time)
let timer = 0;
function scheduleLoop(t0) {
  CHORDS.forEach((ch, i) => {
    const at = t0 + i * 4 * BEAT - (ctx?.currentTime || 0);
    for (const m of ch) tone(hz(m), 4 * BEAT * 0.98, { type: 'sine', vol: 0.025, at, out: musicBus, attack: 0.4 });
    tone(hz(ch[0] - 12), 4 * BEAT * 0.9, { type: 'triangle', vol: 0.03, at, out: musicBus, attack: 0.05 });
  });
  for (const [b, m, len] of TUNE) tone(hz(m), len * BEAT * 0.9, { type: 'triangle', vol: 0.03, at: t0 + b * BEAT - (ctx?.currentTime || 0), out: musicBus, attack: 0.01 });
}
function pump() {
  if (!musicOn || !ctx) return;
  // keep about one loop ahead
  while (nextBar < ctx.currentTime + 2) { scheduleLoop(nextBar); nextBar += 16 * BEAT; }
}
export function startMusic() {
  if (musicOn || !start() || !ctx || !musicBus) return;
  musicOn = true;
  musicBus.gain.cancelScheduledValues(ctx.currentTime);
  musicBus.gain.setValueAtTime(0.55, ctx.currentTime);
  nextBar = ctx.currentTime + 0.3;
  pump();
  timer = window.setInterval(pump, 500);
}
export function stopMusic() {
  if (!musicOn || !ctx || !musicBus) return;
  musicOn = false;
  clearInterval(timer);
  // fade out what is already scheduled, then a fresh bus for the next start
  const old = musicBus;
  old.gain.setTargetAtTime(0, ctx.currentTime, 0.15);
  setTimeout(() => old.disconnect(), 1500);
  musicBus = ctx.createGain();
  musicBus.gain.value = 0.55;
  musicBus.connect(/** @type {GainNode} */ (master));
}
