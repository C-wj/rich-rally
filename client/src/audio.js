let audioCtx = null;
let soundOn = true;

export function isSoundOn() {
  return soundOn;
}

export function toggleSound() {
  soundOn = !soundOn;
  return soundOn;
}

function tone(f, d = 0.08, type = 'triangle', v = 0.07, delay = 0) {
  if (!soundOn) return;
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, audioCtx.currentTime + delay);
    g.gain.setValueAtTime(v, audioCtx.currentTime + delay);
    g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + delay + d);
    o.connect(g);
    g.connect(audioCtx.destination);
    o.start(audioCtx.currentTime + delay);
    o.stop(audioCtx.currentTime + delay + d);
  } catch {
    // Ignore autoplay restrictions
  }
}

export const sfx = {
  hop: () => tone(580, 0.05, 'triangle', 0.06),
  dice: () => { tone(360, 0.05, 'square', 0.04); tone(520, 0.05, 'square', 0.04, 0.06); },
  coin: () => { tone(880, 0.07, 'sine', 0.07); tone(1320, 0.14, 'sine', 0.07, 0.065); },
  build: () => { tone(523, 0.07, 'triangle', 0.08); tone(659, 0.07, 'triangle', 0.08, 0.065); tone(880, 0.14, 'triangle', 0.08, 0.13); },
  pay: () => { tone(310, 0.09, 'sawtooth', 0.045); tone(220, 0.12, 'sawtooth', 0.045, 0.075); },
  win: () => [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.15, 'triangle', 0.08, i * 0.085))
};
