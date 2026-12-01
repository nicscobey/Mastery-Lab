// Ambient sound for the lab, generated in the browser (Web Audio): a quiet
// room hum (filtered brown noise) and a slow, soft pad cycling through four
// chords. Nothing is downloaded. Browsers only allow sound after the user
// clicks or presses a key, so start() is called from such an event.

type Nodes = { ctx: AudioContext; master: GainNode; stop: () => void };

const CHORDS = [
  [220.0, 277.18, 329.63, 415.3], // Amaj7
  [184.997, 246.94, 293.66, 369.99], // F#m7
  [146.83, 220.0, 277.18, 329.63], // Dmaj9 (no root doubling)
  [164.81, 246.94, 311.13, 369.99], // E6/9-ish
];

export class AmbientSound {
  private nodes: Nodes | null = null;

  get running() {
    return this.nodes !== null;
  }

  start(volume = 0.5) {
    if (this.nodes || typeof window === "undefined") return;
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const master = ctx.createGain();
    master.gain.value = 0;
    master.gain.linearRampToValueAtTime(volume, ctx.currentTime + 2.5);
    master.connect(ctx.destination);

    // Room tone: brown noise through a low-pass filter.
    const seconds = 4;
    const buffer = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i += 1) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      data[i] = last * 3.2;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;
    const hushed = ctx.createBiquadFilter();
    hushed.type = "lowpass";
    hushed.frequency.value = 420;
    const noiseGain = ctx.createGain();
    noiseGain.gain.value = 0.1;
    noise.connect(hushed).connect(noiseGain).connect(master);
    noise.start();

    // Pad: four voices, each two slightly detuned triangle waves, gently filtered.
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = "lowpass";
    padFilter.frequency.value = 900;
    const padGain = ctx.createGain();
    padGain.gain.value = 0.05;
    padFilter.connect(padGain).connect(master);
    const voices = Array.from({ length: 4 }, () => {
      const gain = ctx.createGain();
      gain.gain.value = 0.25;
      gain.connect(padFilter);
      const oscs = [-4, 4].map((cents) => {
        const o = ctx.createOscillator();
        o.type = "triangle";
        o.detune.value = cents;
        o.connect(gain);
        o.start();
        return o;
      });
      return { gain, oscs };
    });
    const step = 8; // seconds per chord
    let chord = 0;
    const play = () => {
      const now = ctx.currentTime;
      CHORDS[chord % CHORDS.length].forEach((f, i) => {
        voices[i].oscs.forEach((o) => o.frequency.setTargetAtTime(f, now, 1.2));
      });
      chord += 1;
    };
    play();
    const timer = window.setInterval(play, step * 1000);

    this.nodes = {
      ctx,
      master,
      stop: () => {
        window.clearInterval(timer);
        const now = ctx.currentTime;
        master.gain.cancelScheduledValues(now);
        master.gain.setValueAtTime(master.gain.value, now);
        master.gain.linearRampToValueAtTime(0, now + 0.6);
        window.setTimeout(() => void ctx.close(), 700);
      },
    };
  }

  stop() {
    this.nodes?.stop();
    this.nodes = null;
  }
}
