// Plop-inspired procedural Web Audio tactile synthesizer (zero external audio files)
// Synthesizes soft marimba/bubble plops, wooden dice knocks, celesta coins, and algorithmic room reverb.

let audioCtx = null;
let masterGain = null;
let dryBus = null;
let wetSend = null;
let noiseBuffer = null;
let soundOn = true;

// Pentatonic hop pitch-climb state (resets after a pause between turns/moves)
const PENTATONIC = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51];
let hopCombo = 0;
let lastHopAt = 0;

export function isSoundOn() {
  return soundOn;
}

export function toggleSound() {
  soundOn = !soundOn;
  if (soundOn) sfx.click();
  return soundOn;
}

function buildRoomImpulse(ctx, seconds = 1.15) {
  const rate = ctx.sampleRate;
  const len = Math.max(1, Math.round(rate * seconds));
  const buf = ctx.createBuffer(2, len, rate);
  const lp = 1 - Math.exp((-2 * Math.PI * 3400) / rate);
  const hp = 1 - Math.exp((-2 * Math.PI * 220) / rate);
  const decaySlow = Math.exp(-1 / (rate * 0.28));
  const decayFast = Math.exp(-1 / (rate * 0.04));

  for (let ch = 0; ch < 2; ch++) {
    const out = buf.getChannelData(ch);
    let seed = 65537 + ch * 99771;
    let s = 0;
    let h = 0;
    let eSlow = 1;
    let eFast = 1;
    const preDelay = Math.round(rate * (ch ? 0.018 : 0.014));
    for (let i = preDelay; i < len; i++) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      const white = seed / 2147483648 - 1;
      s += lp * (white - s);
      h += hp * (s - h);
      const shaped = (s - h) * (0.68 * eSlow + 0.32 * eFast);
      out[i] = shaped * 0.42;
      eSlow *= decaySlow;
      eFast *= decayFast;
    }
  }
  return buf;
}

function buildNoiseBuffer(ctx) {
  const len = Math.round(ctx.sampleRate * 0.35);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let seed = 2463534242;
  for (let i = 0; i < len; i++) {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    data[i] = ((seed >>> 0) / 2147483648) - 1;
  }
  return buf;
}

function ensureAudio() {
  if (!soundOn) return null;
  try {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      audioCtx = new AC();

      const comp = audioCtx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 18;
      comp.ratio.value = 4;
      comp.attack.value = 0.004;
      comp.release.value = 0.14;

      masterGain = audioCtx.createGain();
      masterGain.gain.value = 0.88;

      dryBus = audioCtx.createGain();
      dryBus.gain.value = 0.92;

      wetSend = audioCtx.createGain();
      wetSend.gain.value = 0.22;

      const convolver = audioCtx.createConvolver();
      convolver.buffer = buildRoomImpulse(audioCtx);

      dryBus.connect(comp);
      wetSend.connect(convolver);
      convolver.connect(comp);
      comp.connect(masterGain);
      masterGain.connect(audioCtx.destination);

      noiseBuffer = buildNoiseBuffer(audioCtx);
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  } catch {
    return null;
  }
}

function playPlopTone({
  fStart,
  fEnd,
  dur = 0.12,
  type = 'sine',
  vol = 0.14,
  delay = 0,
  wet = 0.3,
  attack = 0.004,
  overtone = 0
}) {
  const ctx = ensureAudio();
  if (!ctx) return;
  const t0 = ctx.currentTime + delay;

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(Math.max(40, fStart), t0);
  if (fEnd && fEnd !== fStart) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, fEnd), t0 + dur * 0.85);
  }

  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(vol, t0 + attack);
  gain.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);

  osc.connect(gain);
  gain.connect(dryBus);
  if (wet > 0) {
    const send = ctx.createGain();
    send.gain.value = wet;
    gain.connect(send);
    send.connect(wetSend);
  }

  osc.start(t0);
  osc.stop(t0 + dur + 0.02);

  if (overtone > 0) {
    const o2 = ctx.createOscillator();
    const g2 = ctx.createGain();
    o2.type = 'triangle';
    o2.frequency.setValueAtTime(fStart * 2.0, t0);
    if (fEnd && fEnd !== fStart) {
      o2.frequency.exponentialRampToValueAtTime(fEnd * 2.0, t0 + dur * 0.7);
    }
    g2.gain.setValueAtTime(0.0001, t0);
    g2.gain.linearRampToValueAtTime(vol * overtone, t0 + attack);
    g2.gain.exponentialRampToValueAtTime(0.0005, t0 + dur * 0.65);
    o2.connect(g2);
    g2.connect(dryBus);
    o2.start(t0);
    o2.stop(t0 + dur * 0.7 + 0.02);
  }
}

function playNoiseTap({
  freq = 1200,
  q = 2.2,
  dur = 0.045,
  vol = 0.09,
  delay = 0,
  filterType = 'bandpass'
}) {
  const ctx = ensureAudio();
  if (!ctx || !noiseBuffer) return;
  const t0 = ctx.currentTime + delay;

  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;

  const filter = ctx.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.setValueAtTime(freq, t0);
  filter.Q.value = q;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(vol, t0 + 0.003);
  gain.gain.exponentialRampToValueAtTime(0.0006, t0 + dur);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(dryBus);
  src.start(t0, Math.random() * 0.12, dur + 0.02);
}

export const sfx = {
  // Soft rubbery bubble-marimba hop that climbs a pentatonic scale on consecutive steps
  hop: () => {
    const now = performance.now();
    if (now - lastHopAt > 560) hopCombo = 0;
    else hopCombo = Math.min(PENTATONIC.length - 1, hopCombo + 1);
    lastHopAt = now;

    const note = PENTATONIC[hopCombo];
    playPlopTone({ fStart: note * 0.78, fEnd: note * 1.06, dur: 0.095, type: 'sine', vol: 0.13, wet: 0.35, overtone: 0.28 });
    playNoiseTap({ freq: 1750, q: 3.2, dur: 0.024, vol: 0.032 });
  },

  // Wooden toy dice tumble (triple organic knock + hollow pop)
  dice: () => {
    const taps = [
      { delay: 0, freq: 920, tone: 410, vol: 0.11 },
      { delay: 0.055, freq: 1280, tone: 510, vol: 0.095 },
      { delay: 0.115, freq: 1520, tone: 620, vol: 0.085 }
    ];
    taps.forEach(tp => {
      playNoiseTap({ freq: tp.freq, q: 2.6, dur: 0.036, vol: tp.vol, delay: tp.delay });
      playPlopTone({ fStart: tp.tone * 1.25, fEnd: tp.tone * 0.72, dur: 0.065, type: 'triangle', vol: 0.09, delay: tp.delay, wet: 0.25 });
    });
  },

  // Bright celesta bell coin chime with harmonic shimmer
  coin: () => {
    playPlopTone({ fStart: 987.77, fEnd: 1046.5, dur: 0.16, type: 'sine', vol: 0.13, wet: 0.5, overtone: 0.35 });
    playPlopTone({ fStart: 1318.51, fEnd: 1396.91, dur: 0.24, type: 'sine', vol: 0.13, delay: 0.065, wet: 0.65, overtone: 0.4 });
  },

  // Warm bouncy marimba triad + soft wooden thump for constructing/upgrading
  build: () => {
    playNoiseTap({ freq: 680, q: 1.8, dur: 0.045, vol: 0.09 });
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      playPlopTone({
        fStart: f * 0.9,
        fEnd: f,
        dur: i === 3 ? 0.26 : 0.13,
        type: 'triangle',
        vol: 0.115,
        delay: i * 0.055,
        wet: 0.48,
        overtone: 0.25
      });
    });
  },

  // Soft squishy downward "bwomp" instead of harsh buzzing sawtooth
  pay: () => {
    playPlopTone({ fStart: 370, fEnd: 235, dur: 0.14, type: 'triangle', vol: 0.13, wet: 0.3 });
    playPlopTone({ fStart: 255, fEnd: 165, dur: 0.18, type: 'sine', vol: 0.13, delay: 0.085, wet: 0.35 });
    playNoiseTap({ freq: 520, q: 1.4, dur: 0.05, vol: 0.05, delay: 0.02 });
  },

  // Joyful pentatonic celesta victory fanfare
  win: () => {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    notes.forEach((f, i) => {
      playPlopTone({
        fStart: f * 0.96,
        fEnd: f,
        dur: i === notes.length - 1 ? 0.55 : 0.22,
        type: 'sine',
        vol: 0.13,
        delay: i * 0.085,
        wet: 0.72,
        overtone: 0.42
      });
    });
  },

  // Soft UI button pop (Plop-like tactile click)
  click: () => {
    playPlopTone({ fStart: 520, fEnd: 740, dur: 0.052, type: 'sine', vol: 0.085, wet: 0.2 });
    playNoiseTap({ freq: 2200, q: 3.5, dur: 0.016, vol: 0.022 });
  },

  // Crisp paper-card flick + soft chime when playing a card
  card: () => {
    playNoiseTap({ freq: 2400, q: 1.5, dur: 0.048, vol: 0.065, filterType: 'highpass' });
    playPlopTone({ fStart: 620, fEnd: 880, dur: 0.09, type: 'triangle', vol: 0.095, delay: 0.015, wet: 0.35 });
  }
};
