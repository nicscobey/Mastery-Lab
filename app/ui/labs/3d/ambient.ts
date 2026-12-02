// Calm background music for the lab, generated in the browser (Web Audio).
// A mellow, modern synth loop: a soft filtered-saw "pluck" plays a repeating
// pattern over each chord (Cmaj7 – Am7 – Fmaj7 – G), with a round sub bass,
// a slow warm pad and a gentle stereo echo. Nothing is downloaded. Browsers
// only allow sound after the user clicks or presses a key, so start() is
// called from such an event.

const midi = (n: number) => 440 * 2 ** ((n - 69) / 12);

const BPM = 80;
const BEAT = 60 / BPM;
const EIGHTH = BEAT / 2;

const PROGRESSION = [
  { bass: 36, pad: [55, 59, 64, 67], pattern: [60, 64, 67, 71, 72, 71, 67, 64] }, // Cmaj7
  { bass: 33, pad: [55, 60, 64, 69], pattern: [57, 60, 64, 67, 69, 67, 64, 60] }, // Am7
  { bass: 41, pad: [57, 60, 64, 69], pattern: [57, 60, 65, 69, 72, 69, 65, 64] }, // Fmaj7
  { bass: 43, pad: [55, 59, 62, 67], pattern: [55, 59, 62, 67, 71, 67, 62, 59] }, // G
];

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
    master.gain.linearRampToValueAtTime(volume, ctx.currentTime + 2.5);
    // A gentle overall warmth: roll off the very top.
    const warmth = ctx.createBiquadFilter();
    warmth.type = "lowpass";
    warmth.frequency.value = 5200;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -16;
    limiter.ratio.value = 3;
    master.connect(warmth).connect(limiter).connect(ctx.destination);
    this.master = master;

    // Stereo ping-pong echo (dotted-eighth), quiet and darkened.
    const echoIn = ctx.createGain();
    echoIn.gain.value = 0.28;
    const left = ctx.createDelay(2);
    const right = ctx.createDelay(2);
    left.delayTime.value = EIGHTH * 1.5;
    right.delayTime.value = EIGHTH * 1.5;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.32;
    const dark = ctx.createBiquadFilter();
    dark.type = "lowpass";
    dark.frequency.value = 2200;
    const merger = ctx.createChannelMerger(2);
    echoIn.connect(left);
    left.connect(dark).connect(right);
    right.connect(feedback).connect(left);
    left.connect(merger, 0, 0);
    right.connect(merger, 0, 1);
    merger.connect(master);
    const out = (node: AudioNode, echo: number) => {
      node.connect(master);
      if (echo > 0) {
        const g = ctx.createGain();
        g.gain.value = echo;
        node.connect(g).connect(echoIn);
      }
    };

    // Lead: two detuned saws through a low-pass whose cutoff falls after each note.
    const pluck = (n: number, when: number, velocity: number) => {
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.Q.value = 2;
      filter.frequency.setValueAtTime(2400 * velocity + 600, when);
      filter.frequency.exponentialRampToValueAtTime(420, when + 0.45);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0, when);
      env.gain.linearRampToValueAtTime(0.05 * velocity, when + 0.012);
      env.gain.setTargetAtTime(0.018 * velocity, when + 0.05, 0.18);
      env.gain.setTargetAtTime(0, when + EIGHTH * 1.6, 0.12);
      filter.connect(env);
      out(env, 0.9);
      for (const cents of [-7, 7]) {
        const o = ctx.createOscillator();
        o.type = "sawtooth";
        o.frequency.value = midi(n);
        o.detune.value = cents;
        o.connect(filter);
        o.start(when);
        o.stop(when + EIGHTH * 3);
      }
    };

    // Sub bass: a rounded sine with a little triangle for definition.
    const bass = (n: number, when: number, length: number) => {
      const env = ctx.createGain();
      env.gain.setValueAtTime(0, when);
      env.gain.linearRampToValueAtTime(0.16, when + 0.03);
      env.gain.setTargetAtTime(0.11, when + 0.15, 0.4);
      env.gain.setTargetAtTime(0, when + length - 0.12, 0.06);
      out(env, 0);
      for (const [type, level] of [
        ["sine", 1],
        ["triangle", 0.25],
      ] as const) {
        const o = ctx.createOscillator();
        o.type = type;
        o.frequency.value = midi(n);
        const g = ctx.createGain();
        g.gain.value = level;
        o.connect(g).connect(env);
        o.start(when);
        o.stop(when + length + 0.3);
      }
    };

    // Pad: soft detuned saws, heavily filtered, slow swell.
    const pad = (notes: number[], when: number, length: number) => {
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 900;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0, when);
      env.gain.linearRampToValueAtTime(0.012, when + 1.2);
      env.gain.setTargetAtTime(0, when + length - 0.4, 0.35);
      filter.connect(env);
      out(env, 0.4);
      for (const n of notes) {
        for (const cents of [-9, 9]) {
          const o = ctx.createOscillator();
          o.type = "sawtooth";
          o.frequency.value = midi(n);
          o.detune.value = cents;
          o.connect(filter);
          o.start(when);
          o.stop(when + length + 0.6);
        }
      }
    };

    let bar = 0;
    let nextBar = ctx.currentTime + 0.4;
    const barSeconds = BEAT * 4;
    const schedule = () => {
      if (!this.ctx) return;
      while (nextBar < ctx.currentTime + 1.5) {
        const chord = PROGRESSION[bar % PROGRESSION.length];
        bass(chord.bass, nextBar, barSeconds);
        pad(chord.pad, nextBar, barSeconds);
        chord.pattern.forEach((n, i) => {
          // Lighter on the off-beats; rest the last two notes every fourth bar.
          if (bar % 4 === 3 && i >= 6) return;
          const accent = i === 0 ? 1 : i % 2 === 0 ? 0.75 : 0.55;
          pluck(n, nextBar + i * EIGHTH, accent);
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
