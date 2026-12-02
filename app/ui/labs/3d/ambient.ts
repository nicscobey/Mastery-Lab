// Calm background music for the lab, generated in the browser (Web Audio).
// A steady, major-key loop: a nylon-string guitar picks a repeating pattern
// over each chord (C – F – Am – G), with a warm bass note and a quiet pad,
// and a light touch of reverb. The guitar is synthesized with the
// Karplus–Strong plucked-string method (a burst of noise through a short,
// damped delay loop), computed once per note into a buffer. Nothing is downloaded. Browsers only allow sound
// after the user clicks or presses a key, so start() is called from such an
// event.

const midi = (n: number) => 440 * 2 ** ((n - 69) / 12);

const BPM = 76;
const BEAT = 60 / BPM;
const EIGHTH = BEAT / 2;
const BARS_PER_CHORD = 1; // 4 beats

// I – IV – vi – V in C major: bass root, pad triad, marimba pattern (8 eighths).
const PROGRESSION = [
  { bass: 36, pad: [60, 64, 67], pattern: [60, 64, 67, 72, 67, 64, 67, 72] }, // C
  { bass: 41, pad: [60, 65, 69], pattern: [60, 65, 69, 72, 69, 65, 69, 72] }, // F
  { bass: 45, pad: [60, 64, 69], pattern: [57, 60, 64, 69, 64, 60, 64, 69] }, // Am
  { bass: 43, pad: [59, 62, 67], pattern: [59, 62, 67, 71, 67, 62, 67, 71] }, // G
];

function impulse(ctx: AudioContext, seconds: number, decay: number) {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch += 1) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** decay;
  }
  return buffer;
}

export class AmbientSound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private timer: number | null = null;

  get running() {
    return this.ctx !== null;
  }

  start(volume = 0.5) {
    if (this.ctx || typeof window === "undefined") return;
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = 0;
    master.gain.linearRampToValueAtTime(volume, ctx.currentTime + 2);
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -16;
    limiter.ratio.value = 3;
    master.connect(limiter).connect(ctx.destination);
    this.master = master;

    // A small, short room: just enough to soften the notes.
    const reverb = ctx.createConvolver();
    reverb.buffer = impulse(ctx, 1.6, 3.5);
    const wet = ctx.createGain();
    wet.gain.value = 0.22;
    reverb.connect(wet).connect(master);
    const out = (node: AudioNode, send: number) => {
      node.connect(master);
      const g = ctx.createGain();
      g.gain.value = send;
      node.connect(g).connect(reverb);
    };

    // Nylon guitar: Karplus–Strong plucks, cached per note.
    const plucks = new Map<number, AudioBuffer>();
    const pluckBuffer = (n: number) => {
      const cached = plucks.get(n);
      if (cached) return cached;
      const rate = ctx.sampleRate;
      const seconds = 2.2;
      const buffer = ctx.createBuffer(1, Math.floor(rate * seconds), rate);
      const data = buffer.getChannelData(0);
      const period = Math.max(2, Math.round(rate / midi(n)));
      // A soft pluck: noise smoothed a little (finger, not pick) …
      const line = new Float32Array(period);
      let prev = 0;
      for (let i = 0; i < period; i += 1) {
        prev = prev * 0.55 + (Math.random() * 2 - 1) * 0.45;
        line[i] = prev;
      }
      // … circulating through a damped averaging loop (the string).
      const damping = 0.996;
      for (let i = 0; i < data.length; i += 1) {
        const j = i % period;
        const next = line[(j + 1) % period];
        const v = line[j];
        data[i] = v;
        line[j] = damping * 0.5 * (v + next);
      }
      plucks.set(n, buffer);
      return buffer;
    };
    const guitar = (n: number, when: number, velocity: number) => {
      const src = ctx.createBufferSource();
      src.buffer = pluckBuffer(n);
      const body = ctx.createBiquadFilter(); // warm, wooden body
      body.type = "lowpass";
      body.frequency.value = 2600;
      body.Q.value = 0.6;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.5 * velocity, when);
      env.gain.setTargetAtTime(0, when + 1.4, 0.35);
      src.connect(body).connect(env);
      out(env, 0.3);
      src.start(when);
      src.stop(when + 2.2);
    };

    // Bass: a warm, rounded note held for the bar.
    const bass = (n: number, when: number, length: number) => {
      const o = ctx.createOscillator();
      o.type = "triangle";
      o.frequency.value = midi(n);
      const tone = ctx.createBiquadFilter();
      tone.type = "lowpass";
      tone.frequency.value = 420;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0, when);
      env.gain.linearRampToValueAtTime(0.11, when + 0.04);
      env.gain.setTargetAtTime(0.06, when + 0.2, 0.6);
      env.gain.setTargetAtTime(0, when + length - 0.15, 0.08);
      o.connect(tone).connect(env);
      out(env, 0.1);
      o.start(when);
      o.stop(when + length + 0.3);
    };

    // Pad: a soft major triad under each bar.
    const pad = (notes: number[], when: number, length: number) => {
      const env = ctx.createGain();
      env.gain.setValueAtTime(0, when);
      env.gain.linearRampToValueAtTime(0.022, when + 0.6);
      env.gain.setTargetAtTime(0, when + length - 0.3, 0.25);
      const tone = ctx.createBiquadFilter();
      tone.type = "lowpass";
      tone.frequency.value = 1100;
      env.connect(tone);
      out(tone, 0.4);
      for (const n of notes) {
        for (const cents of [-5, 5]) {
          const o = ctx.createOscillator();
          o.type = "triangle";
          o.frequency.value = midi(n);
          o.detune.value = cents;
          o.connect(env);
          o.start(when);
          o.stop(when + length + 0.5);
        }
      }
    };

    // Schedule a little ahead, bar by bar.
    let bar = 0;
    let nextBar = ctx.currentTime + 0.4;
    const barSeconds = BEAT * 4 * BARS_PER_CHORD;
    const schedule = () => {
      if (!this.ctx) return;
      while (nextBar < ctx.currentTime + 1.5) {
        const chord = PROGRESSION[bar % PROGRESSION.length];
        bass(chord.bass, nextBar, barSeconds);
        pad(chord.pad, nextBar, barSeconds);
        // The pattern rests every fourth bar's second half, for breathing room.
        chord.pattern.forEach((n, i) => {
          if (bar % 4 === 3 && i >= 6) return;
          const accent = i === 0 ? 1 : i % 2 === 0 ? 0.8 : 0.6;
          // A touch of human timing.
          guitar(n - 12, nextBar + i * EIGHTH + Math.random() * 0.012, accent);
        });
        nextBar += barSeconds;
        bar += 1;
      }
    };
    schedule();
    this.timer = window.setInterval(schedule, 250);
  }

  stop() {
    const ctx = this.ctx;
    if (!ctx) return;
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    const now = ctx.currentTime;
    if (this.master) {
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setValueAtTime(this.master.gain.value, now);
      this.master.gain.linearRampToValueAtTime(0, now + 0.6);
    }
    window.setTimeout(() => void ctx.close(), 700);
    this.ctx = null;
    this.master = null;
  }
}
