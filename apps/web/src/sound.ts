/** Tiny synthesized UI sounds (no audio assets). Only plays when unmuted; AudioContext is created lazily after a user gesture. */
let ctx: AudioContext | null = null;
function beep(freq: number, dur: number, type: OscillatorType = 'sine', gain = 0.05, when = 0) {
  try {
    ctx ??= new AudioContext(); if (ctx.state === 'suspended') void ctx.resume();
    const o = ctx.createOscillator(); const g = ctx.createGain(); o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0, ctx.currentTime + when); g.gain.linearRampToValueAtTime(gain, ctx.currentTime + when + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + when + dur);
    o.connect(g).connect(ctx.destination); o.start(ctx.currentTime + when); o.stop(ctx.currentTime + when + dur + 0.02);
  } catch { /* audio unavailable */ }
}
export const sfx = {
  message: () => beep(720, 0.07, 'triangle', 0.025),
  alert: () => { beep(660, 0.12, 'sine', 0.06); beep(880, 0.16, 'sine', 0.06, 0.13); },
  success: () => { beep(523, 0.1, 'sine', 0.05); beep(659, 0.1, 'sine', 0.05, 0.1); beep(784, 0.2, 'sine', 0.05, 0.2); },
  error: () => { beep(220, 0.25, 'sawtooth', 0.04); },
};
