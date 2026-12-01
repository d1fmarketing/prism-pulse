let ctx: AudioContext | null = null;
let muted = false;

try {
  muted = window.localStorage.getItem('pp:muted') === '1';
} catch {
  muted = false;
}

const getCtx = (): AudioContext | null => {
  if (muted) return null;
  try {
    if (!ctx) ctx = new window.AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
};

const tone = (
  audio: AudioContext,
  freq: number,
  start: number,
  duration: number,
  type: OscillatorType,
  volume: number
): void => {
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, audio.currentTime + start);
  gain.gain.setValueAtTime(0.0001, audio.currentTime + start);
  gain.gain.exponentialRampToValueAtTime(volume, audio.currentTime + start + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + start + duration);
  osc.connect(gain).connect(audio.destination);
  osc.start(audio.currentTime + start);
  osc.stop(audio.currentTime + start + duration + 0.05);
};

export const isMuted = (): boolean => muted;

export const setMuted = (value: boolean): void => {
  muted = value;
  try {
    window.localStorage.setItem('pp:muted', value ? '1' : '0');
  } catch {
    // storage unavailable (sandboxed iframe) - ignore
  }
};

export const playRotate = (): void => {
  const a = getCtx();
  if (!a) return;
  tone(a, 1800, 0, 0.05, 'triangle', 0.08);
  tone(a, 1200, 0.02, 0.08, 'sine', 0.05);
};

const PENTATONIC = [523.25, 587.33, 659.25, 783.99, 880, 1046.5];

export const playTargetLit = (index: number): void => {
  const a = getCtx();
  if (!a) return;
  const f = PENTATONIC[index % PENTATONIC.length] ?? 659.25;
  tone(a, f, 0, 0.5, 'sine', 0.12);
  tone(a, f * 2, 0, 0.3, 'sine', 0.04);
};

export const playStageClear = (): void => {
  const a = getCtx();
  if (!a) return;
  [523.25, 659.25, 783.99].forEach((f) => tone(a, f, 0, 0.9, 'sine', 0.09));
  tone(a, 1046.5, 0.12, 0.9, 'triangle', 0.05);
};

export const playDailyVictory = (): void => {
  const a = getCtx();
  if (!a) return;
  [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) =>
    tone(a, f, i * 0.11, 0.7, 'triangle', 0.1)
  );
};
