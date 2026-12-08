// Tiny synthesised sounds — no audio files to ship.
let ac: AudioContext | null = null;
let muted = localStorage.getItem('together.muted') === '1';

export const isMuted = () => muted;
export function setMuted(m: boolean) {
  muted = m;
  localStorage.setItem('together.muted', m ? '1' : '0');
}

/** Call from a tap so browsers allow audio later. */
export function unlockAudio() {
  try {
    ac ??= new AudioContext();
    if (ac.state === 'suspended') void ac.resume();
  } catch {
    /* no audio */
  }
}

function tone(freq: number, dur: number, type: OscillatorType, gain: number) {
  if (muted || !ac || ac.state !== 'running') return;
  const t = ac.currentTime;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ac.destination);
  o.start(t);
  o.stop(t + dur);
}

export const beep = (last = false) => tone(last ? 1320 : 880, 0.12, 'sine', 0.18);

export function shutter() {
  if (muted || !ac || ac.state !== 'running') return;
  const t = ac.currentTime;
  const len = Math.floor(ac.sampleRate * 0.09);
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
  const src = ac.createBufferSource(), g = ac.createGain();
  src.buffer = buf;
  g.gain.setValueAtTime(0.45, t);
  src.connect(g).connect(ac.destination);
  src.start(t);
  tone(2400, 0.05, 'square', 0.04);
}
