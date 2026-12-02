// Calm background music for the lab, generated in the browser (Web Audio).
// A slow, mellow synth piece: a soft filtered-saw "pluck" arpeggiates each
// chord over a round sub bass and a warm pad, with a gentle stereo echo.
// For variety it moves through a short song form (two chord progressions, a
// quiet breakdown and a section with a soft bell melody) and changes the
// arpeggio pattern every couple of bars. Nothing is downloaded. Browsers
// only allow sound after the user clicks or presses a key, so start() is
// called from such an event.

const midi = (n: number) => 440 * 2 ** ((n - 69) / 12);

const BPM = 66;
const BEAT = 60 / BPM;
const EIGHTH = BEAT / 2;

/** A chord: its bass note, pad voicing and four arpeggio tones (low to high). */
type Chord = { bass: number; pad: number[]; tones: number[] };
const C = { bass: 36, pad: [55, 59, 64, 67], tones: [60, 64, 67, 71] }; // Cmaj7
const Am = { bass: 33, pad: [55, 60, 64, 69], tones: [57, 60, 64, 67] }; // Am7
const F = { bass: 41, pad: [57, 60, 64, 69], tones: [57, 60, 65, 69] }; // Fmaj7
const G = { bass: 43, pad: [55, 59, 62, 67], tones: [55, 59, 62, 67] }; // G
const Em = { bass: 40, pad: [55, 59, 62, 67], tones: [55, 59, 64, 67] }; // Em7
const Dm = { bass: 38, pad: [57, 60, 62, 65], tones: [57, 60, 62, 65] }; // Dm7
const Gsus = { bass: 43, pad: [55, 60, 62, 67], tones: [55, 60, 62, 67] }; // Gsus4

type Section = { chords: Chord[]; plucks: "full" | "sparse" | "none"; bell: boolean };
/** The song form, repeated: about two minutes before it comes round again. */
const FORM: Section[] = [
  { chords: [C, Am, F, G, C, Am, F, G], plucks: "full", bell: false },
  { chords: [F, G, Em, Am, Dm, Em, F, Gsus], plucks: "full", bell: false },
  { chords: [Am, F, C, G], plucks: "sparse", bell: true },
  { chords: [C, Am, F, G, C, Am, Dm, G], plucks: "full", bell: true },
  { chords: [F, C, Dm, Gsus], plucks: "none", bell: false },
];

/** Arpeggio shapes over a bar of eighths: indexes into the chord tones (4 = top an octave up), null = rest. */
const PATTERNS: (number | null)[][] = [
  [0, 1, 2, 3, 4, 3, 2, 1],
  [0, 2, 1, 3, 2, 4, 3, 2],
  [0, 1, 2, 1, 3, 2, 4, null],
  [4, 3, 2, 1, 0, 1, 2, 3],
  [0, null, 2, 3, null, 2, 4, null],
];
const SPARSE: (number | null)[][] = [
  [0, null, 2, null, 3, null, 2, null],
  [null, null, 1, null, 3, null, null, 2],
];
/** Bell melody rhythms: [eighth, tone index] pairs within a bar. */
const BELL_RHYTHMS: [number, number][][] = [
  [[0, 4], [4, 3]],
  [[0, 3], [3, 4], [6, 2]],
  [[2, 2], [4, 3]],
  [[0, 4]],
];
const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)];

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

    // A soft bell for the melody: a sine with a faint octave, slow decay.
    const bell = (n: number, when: number) => {
      const env = ctx.createGain();
      env.gain.setValueAtTime(0, when);
      env.gain.linearRampToValueAtTime(0.035, when + 0.01);
      env.gain.setTargetAtTime(0, when + 0.02, 0.9);
      out(env, 1);
      for (const [mult, level] of [
        [1, 1],
        [2, 0.18],
      ] as const) {
        const o = ctx.createOscillator();
        o.type = "sine";
        o.frequency.value = midi(n) * mult;
        const g = ctx.createGain();
        g.gain.value = level;
        o.connect(g).connect(env);
        o.start(when);
        o.stop(when + 4);
      }
    };

    let section = 0;
    let barInSection = 0;
    let pattern = pick(PATTERNS);
    let nextBar = ctx.currentTime + 0.4;
    const barSeconds = BEAT * 4;
    const schedule = () => {
      if (!this.ctx) return;
      while (nextBar < ctx.currentTime + 1.5) {
        const part = FORM[section];
        const chord = part.chords[barInSection];
        const last = barInSection === part.chords.length - 1;
        bass(chord.bass, nextBar, barSeconds);
        pad(chord.pad, nextBar, barSeconds);
        // A new arpeggio shape every two bars.
        if (barInSection % 2 === 0) pattern = pick(part.plucks === "sparse" ? SPARSE : PATTERNS);
        if (part.plucks !== "none") {
          pattern.forEach((idx, i) => {
            if (idx === null) return;
            // Rest the end of each section's last bar, so it breathes.
            if (last && i >= 5) return;
            const n = idx === 4 ? chord.tones[0] + 12 : chord.tones[idx];
            const accent = i === 0 ? 1 : i % 2 === 0 ? 0.72 : 0.52;
            pluck(n, nextBar + i * EIGHTH, accent * (part.plucks === "sparse" ? 0.8 : 1));
          });
        }
        if (part.bell) {
          for (const [eighth, idx] of pick(BELL_RHYTHMS)) {
            const n = (idx === 4 ? chord.tones[0] + 12 : chord.tones[idx]) + 12;
            bell(n, nextBar + eighth * EIGHTH);
          }
        }
        nextBar += barSeconds;
        barInSection += 1;
        if (barInSection >= part.chords.length) {
          barInSection = 0;
          section = (section + 1) % FORM.length;
        }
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
