// Synthesized sound: every effect is built from oscillators and filtered
// noise at runtime, so the game ships no audio files and stays offline.
// The context is created on the first user gesture (browser autoplay rules).

let ctx = null;
let master = null;
let muted = false;
let ambientNodes = null;

export function ensureAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.5;
  master.connect(ctx.destination);
}

export function setMuted(value) {
  muted = value;
  if (master) master.gain.value = muted ? 0 : 0.5;
  return muted;
}
export function isMuted() { return muted; }

function tone(freq, dur, { type = 'sine', gain = 0.2, slideTo = null, delay = 0 } = {}) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(gain, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(master);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

function noiseBurst(dur, { gain = 0.15, freq = 800, delay = 0 } = {}) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + delay;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = freq;
  filter.Q.value = 0.8;
  const g = ctx.createGain();
  g.gain.value = gain;
  src.connect(filter).connect(g).connect(master);
  src.start(t0);
}

export const sfx = {
  step() { noiseBurst(0.05, { gain: 0.045, freq: 320 + Math.random() * 160 }); },
  bump() { tone(90, 0.09, { type: 'triangle', gain: 0.10, slideTo: 55 }); },
  gem(n = 0) {
    const scale = [880, 1046.5, 1174.7, 1318.5, 1568, 1760];
    tone(scale[n % scale.length], 0.28, { type: 'sine', gain: 0.16 });
    tone(scale[n % scale.length] * 2, 0.18, { type: 'sine', gain: 0.05 });
  },
  key() {
    [659.3, 880, 1108.7].forEach((f, i) => tone(f, 0.35, { type: 'triangle', gain: 0.18, delay: i * 0.09 }));
    noiseBurst(0.2, { gain: 0.05, freq: 4200 });
  },
  gate() {
    tone(65, 0.9, { type: 'sawtooth', gain: 0.10, slideTo: 48 });
    noiseBurst(0.8, { gain: 0.10, freq: 180 });
    [523.3, 659.3, 784].forEach((f, i) => tone(f, 0.5, { type: 'triangle', gain: 0.13, delay: 0.25 + i * 0.12 }));
  },
  locked() { tone(180, 0.16, { type: 'square', gain: 0.06 }); tone(150, 0.2, { type: 'square', gain: 0.06, delay: 0.13 }); },
  hurt() { tone(420, 0.3, { type: 'sawtooth', gain: 0.14, slideTo: 130 }); noiseBurst(0.18, { gain: 0.12, freq: 900 }); },
  wispNear() { tone(1250, 0.4, { type: 'sine', gain: 0.035, slideTo: 1650 }); },
  levelClear() {
    [523.3, 659.3, 784, 1046.5].forEach((f, i) => tone(f, 0.45, { type: 'triangle', gain: 0.16, delay: i * 0.11 }));
  },
  win() {
    [523.3, 659.3, 784, 1046.5, 784, 1046.5, 1318.5].forEach((f, i) =>
      tone(f, 0.55, { type: 'triangle', gain: 0.17, delay: i * 0.14 }));
  },
  ui() { tone(740, 0.07, { type: 'triangle', gain: 0.08 }); },
};

/** A low, slow-breathing pad under the run; started once, kept quiet. */
export function startAmbient() {
  if (!ctx || ambientNodes) return;
  const g = ctx.createGain();
  g.gain.value = 0.028;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 420;
  const oscs = [110, 164.8, 220].map((f) => {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = f;
    o.connect(filter);
    o.start();
    return o;
  });
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 0.07;
  const lfoGain = ctx.createGain();
  lfoGain.gain.value = 140;
  lfo.connect(lfoGain).connect(filter.frequency);
  lfo.start();
  filter.connect(g).connect(master);
  ambientNodes = { oscs, lfo, g };
}
