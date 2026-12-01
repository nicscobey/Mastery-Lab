// Gentle ambient music for the lab, generated in the browser (Web Audio):
// a soft pad moving slowly through four chords, and sparse electric-piano
// notes chosen from each chord's pentatonic notes, all through a spacious
// reverb. Nothing is downloaded. Browsers only allow sound after the user
// clicks or presses a key, so start() is called from such an event.

const midi = (n: number) => 440 * 2 ** ((n - 69) / 12);

// Cmaj9 → Am9 → Fmaj9 → G6/9: pad voicings and melody notes (MIDI).
const PROGRESSION = [
  { pad: [48, 55, 64, 71, 74], melody: [72, 74, 76, 79, 81, 84] },
  { pad: [45, 52, 60, 67, 71], melody: [69, 72, 74, 76, 79, 81] },
  { pad: [41, 48, 57, 64, 67], melody: [69, 72, 74, 76, 77, 81] },
  { pad: [43, 50, 59, 64, 69], melody: [71, 74, 76, 79, 81, 83] },
];
const CHORD_SECONDS = 9;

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
  private timers: number[] = [];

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
    master.gain.linearRampToValueAtTime(volume, ctx.currentTime + 3);
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -18;
    limiter.ratio.value = 4;
    master.connect(limiter).connect(ctx.destination);
    this.master = master;

    const reverb = ctx.createConvolver();
    reverb.buffer = impulse(ctx, 4.5, 2.8);
    const wet = ctx.createGain();
    wet.gain.value = 0.55;
    reverb.connect(wet).connect(master);
    const dry = ctx.createGain();
    dry.gain.value = 0.6;
    dry.connect(master);
    const send = (node: AudioNode, amount: number) => {
      const g = ctx.createGain();
      g.gain.value = amount;
      node.connect(g).connect(reverb);
      node.connect(dry);
    };

    // Pad: each note two slightly detuned sines, gently filtered.
    const padBus = ctx.createGain();
    padBus.gain.value = 0.018;
    const padTone = ctx.createBiquadFilter();
    padTone.type = "lowpass";
    padTone.frequency.value = 1400;
    padBus.connect(padTone);
    send(padTone, 0.8);
    const padVoices = Array.from({ length: 5 }, () => {
      const oscs = [-6, 6].map((cents) => {
        const o = ctx.createOscillator();
        o.type = "sine";
        o.detune.value = cents;
        o.connect(padBus);
        o.start();
        return o;
      });
      return oscs;
    });

    let chord = 0;
    const setChord = () => {
      const now = ctx.currentTime;
      PROGRESSION[chord % PROGRESSION.length].pad.forEach((n, i) =>
        padVoices[i].forEach((o) => o.frequency.setTargetAtTime(midi(n), now, 1.6)),
      );
      chord += 1;
    };
    setChord();
    this.timers.push(window.setInterval(setChord, CHORD_SECONDS * 1000));

    // Electric-piano notes: a sine with a soft bell overtone, quick attack, long decay.
    const note = (n: number, when: number, velocity: number) => {
      const out = ctx.createGain();
      out.gain.setValueAtTime(0, when);
      out.gain.linearRampToValueAtTime(0.1 * velocity, when + 0.012);
      out.gain.exponentialRampToValueAtTime(0.0008, when + 3.2);
      send(out, 0.7);
      const parts: [number, number][] = [
        [1, 1],
        [2, 0.22],
        [3.01, 0.06],
      ];
      for (const [ratio, level] of parts) {
        const o = ctx.createOscillator();
        o.type = "sine";
        o.frequency.value = midi(n) * ratio;
        const g = ctx.createGain();
        g.gain.value = level;
        o.connect(g).connect(out);
        o.start(when);
        o.stop(when + 3.4);
      }
    };
    let nextAt = ctx.currentTime + 2.5;
    const tick = () => {
      if (!this.ctx) return;
      while (nextAt < ctx.currentTime + 0.5) {
        const notes = PROGRESSION[(chord + PROGRESSION.length - 1) % PROGRESSION.length].melody;
        const n = notes[Math.floor(Math.random() * notes.length)];
        note(n, nextAt, 0.6 + Math.random() * 0.4);
        if (Math.random() < 0.25) note(notes[Math.floor(Math.random() * notes.length)], nextAt + 0.18, 0.5);
        nextAt += 1.2 + Math.random() * 2.2;
      }
    };
    this.timers.push(window.setInterval(tick, 200));
  }

  stop() {
    const ctx = this.ctx;
    if (!ctx) return;
    this.timers.forEach((t) => window.clearInterval(t));
    this.timers = [];
    const now = ctx.currentTime;
    if (this.master) {
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setValueAtTime(this.master.gain.value, now);
      this.master.gain.linearRampToValueAtTime(0, now + 0.8);
    }
    window.setTimeout(() => void ctx.close(), 900);
    this.ctx = null;
    this.master = null;
  }
}
