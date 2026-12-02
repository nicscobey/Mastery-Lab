// The lab radio: background music in several styles, all composed here and
// generated in the browser (Web Audio), so nothing is downloaded or copied.
// Each channel is a small generative piece: a chord progression and song
// form, played by simple synthesized instruments (plucked strings, electric
// piano, drums from filtered noise and swept sines, and so on), with enough
// variation that it doesn't loop obviously.
//
// Browsers only allow sound after the user clicks or presses a key; the
// radio starts silent and resumes at the first such event if it has to.

export type ChannelId =
  | "off"
  | "lab-mix"
  | "deep-space"
  | "night-drive"
  | "still-water"
  | "alpha-waves"
  | "front-porch"
  | "garage-rock"
  | "full-volume"
  | "slow-jams"
  | "boom-bap"
  | "lofi-study";

export const CHANNELS: { id: ChannelId; name: string; style: string }[] = [
  { id: "off", name: "Off", style: "No music" },
  { id: "lab-mix", name: "Lab Mix", style: "Mellow synth" },
  { id: "deep-space", name: "Deep Space", style: "Dark sci-fi ambient" },
  { id: "night-drive", name: "Night Drive", style: "Dark synthwave" },
  { id: "still-water", name: "Still Water", style: "Meditative tones" },
  { id: "alpha-waves", name: "Alpha Waves", style: "Calm pads" },
  { id: "front-porch", name: "Front Porch", style: "Gentle guitar and piano" },
  { id: "garage-rock", name: "Garage Rock", style: "Melodic rock" },
  { id: "full-volume", name: "Full Volume", style: "Hard rock" },
  { id: "slow-jams", name: "Slow Jams", style: "R&B" },
  { id: "boom-bap", name: "Boom Bap", style: "Instrumental hip hop" },
  { id: "lofi-study", name: "Lo-fi Study", style: "Lo-fi beats" },
];

export const isChannel = (v: unknown): v is ChannelId => CHANNELS.some((c) => c.id === v);

const midi = (n: number) => 440 * 2 ** ((n - 69) / 12);
const pick = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];

// ---------------------------------------------------------------- output and instruments

/** Where a channel's notes go: its own bus (faded in and out), plus reverb and echo sends. */
type Out = {
  ctx: BaseAudioContext;
  bus: AudioNode;
  reverb: AudioNode;
  echo: AudioNode;
  noise: AudioBuffer;
  cache: Map<string, AudioBuffer>;
};

/** A gain node routed to the bus, and (optionally) to the reverb and echo. */
function voice(o: Out, level: number, reverb = 0, echo = 0) {
  const g = o.ctx.createGain();
  g.gain.value = level;
  g.connect(o.bus);
  if (reverb > 0) g.connect(gain(o, reverb)).connect(o.reverb);
  if (echo > 0) g.connect(gain(o, echo)).connect(o.echo);
  return g;
}
function gain(o: Out, v: number) {
  const g = o.ctx.createGain();
  g.gain.value = v;
  return g;
}
function osc(o: Out, type: OscillatorType, freq: number, t: number, end: number, dest: AudioNode, detune = 0) {
  const x = o.ctx.createOscillator();
  x.type = type;
  x.frequency.value = freq;
  x.detune.value = detune;
  x.connect(dest);
  x.start(t);
  x.stop(end);
  return x;
}
function filter(o: Out, type: BiquadFilterType, freq: number, q = 0.7) {
  const f = o.ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  return f;
}
/** An envelope: rise to `peak` over `attack`, fall toward `hold` (time constant `decay`), release at `off`. */
function env(o: Out, t: number, peak: number, attack: number, hold: number, decay: number, off: number, release = 0.08) {
  const g = o.ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(peak, t + attack);
  g.gain.setTargetAtTime(hold, t + attack, decay);
  g.gain.setTargetAtTime(0, off, release);
  return g;
}
function noiseBurst(o: Out, t: number, length: number, dest: AudioNode) {
  const s = o.ctx.createBufferSource();
  s.buffer = o.noise;
  s.connect(dest);
  if (length + 0.2 > o.noise.duration) {
    // Longer than the buffer: loop it.
    s.loop = true;
    s.start(t);
    s.stop(t + length + 0.05);
  } else {
    s.start(t, Math.random() * (o.noise.duration - length - 0.1), length + 0.05);
  }
  // The node it plays into, so a chain can carry on from there.
  return dest;
}
function playBuffer(o: Out, buffer: AudioBuffer, t: number, dest: AudioNode, detune = 0) {
  const s = o.ctx.createBufferSource();
  s.buffer = buffer;
  s.detune.value = detune;
  s.connect(dest);
  s.start(t);
  return s;
}
function cached(o: Out, key: string, make: () => AudioBuffer) {
  let b = o.cache.get(key);
  if (!b) {
    b = make();
    o.cache.set(key, b);
  }
  return b;
}

// --- drums

function kick(o: Out, t: number, v = 1, dest = voice(o, 1)) {
  const e = env(o, t, 0.55 * v, 0.003, 0, 0.12, t + 0.4);
  e.connect(dest);
  const x = osc(o, "sine", 150, t, t + 0.5, e);
  x.frequency.setValueAtTime(150, t);
  x.frequency.exponentialRampToValueAtTime(44, t + 0.12);
}
function snare(o: Out, t: number, v = 1, reverb = 0.25, tone = 1800) {
  const out = voice(o, 1, reverb);
  const e = env(o, t, 0.24 * v, 0.002, 0, 0.06, t + 0.25);
  noiseBurst(o, t, 0.3, filter(o, "bandpass", tone, 0.8)).connect(e).connect(out);
  const b = env(o, t, 0.12 * v, 0.002, 0, 0.04, t + 0.15);
  osc(o, "triangle", 190, t, t + 0.2, b);
  b.connect(out);
}
function hat(o: Out, t: number, v = 1, open = false, tone = 7500) {
  const e = env(o, t, 0.06 * v, 0.001, 0, open ? 0.12 : 0.025, t + (open ? 0.4 : 0.1));
  noiseBurst(o, t, open ? 0.45 : 0.12, filter(o, "highpass", tone)).connect(e).connect(voice(o, 1, 0.05));
}
function snap(o: Out, t: number, v = 1) {
  const e = env(o, t, 0.16 * v, 0.001, 0, 0.025, t + 0.12);
  noiseBurst(o, t, 0.15, filter(o, "bandpass", 2400, 2)).connect(e).connect(voice(o, 1, 0.5));
}
function crash(o: Out, t: number, v = 1) {
  const e = env(o, t, 0.06 * v, 0.002, 0, 0.7, t + 2.5, 0.4);
  noiseBurst(o, t, 2.6, filter(o, "highpass", 5000)).connect(e).connect(voice(o, 1, 0.3));
}

// --- tones

/** Soft saw pluck (two detuned saws, the filter closing after each note). */
function pluck(o: Out, n: number, t: number, len: number, v = 1, dest = voice(o, 1, 0.15, 0.9), bright = 2400) {
  const f = filter(o, "lowpass", bright * v + 600, 2);
  f.frequency.setValueAtTime(bright * v + 600, t);
  f.frequency.exponentialRampToValueAtTime(420, t + 0.45);
  const e = env(o, t, 0.05 * v, 0.012, 0.018 * v, 0.18, t + len);
  f.connect(e).connect(dest);
  for (const c of [-7, 7]) osc(o, "sawtooth", midi(n), t, t + len + 0.6, f, c);
}
/** Round sub bass: a sine with a little triangle. */
function sub(o: Out, n: number, t: number, len: number, level = 0.16, dest = voice(o, 1)) {
  const e = env(o, t, level, 0.02, level * 0.7, 0.4, t + len - 0.06, 0.05);
  e.connect(dest);
  osc(o, "sine", midi(n), t, t + len + 0.3, e);
  const tri = gain(o, 0.25);
  tri.connect(e);
  osc(o, "triangle", midi(n), t, t + len + 0.3, tri);
}
/** Warm pad: detuned saws (or triangles), heavily filtered, slow swell. */
function pad(o: Out, notes: number[], t: number, len: number, level = 0.012, cutoff = 900, type: OscillatorType = "sawtooth", reverb = 0.5, dest?: AudioNode) {
  const f = filter(o, "lowpass", cutoff);
  const attack = Math.min(1.5, len * 0.3);
  const e = env(o, t, level, attack, level, 1, t + len - 0.2, 0.5);
  f.connect(e).connect(dest ?? voice(o, 1, reverb, 0.2));
  for (const n of notes) for (const c of [-9, 9]) osc(o, type, midi(n), t, t + len + 2, f, c);
  return f;
}
/** A bell: sine plus a faint octave, slow decay. */
function bell(o: Out, n: number, t: number, level = 0.035, decay = 0.9, reverb = 0.4, echo = 1) {
  const e = env(o, t, level, 0.008, 0, decay, t + decay * 5);
  e.connect(voice(o, 1, reverb, echo));
  osc(o, "sine", midi(n), t, t + decay * 5 + 0.2, e);
  const octave = gain(o, 0.18);
  octave.connect(e);
  osc(o, "sine", midi(n) * 2, t, t + decay * 5 + 0.2, octave);
}
/** A plucked string (Karplus–Strong, rendered once per note and kept). */
function stringBuffer(o: Out, n: number, bright: number) {
  return cached(o, `ks:${n}:${bright}`, () => {
    const rate = o.ctx.sampleRate;
    const len = Math.floor(rate * 2.4);
    const buf = o.ctx.createBuffer(1, len, rate);
    const data = buf.getChannelData(0);
    const period = rate / midi(n);
    const p = Math.max(2, Math.round(period));
    const line = new Float32Array(p);
    for (let i = 0; i < p; i += 1) line[i] = Math.random() * 2 - 1;
    // Soften the attack's noise (a pick, not a scrape).
    for (let k = 0; k < 2; k += 1) for (let i = 1; i < p; i += 1) line[i] = line[i] * bright + line[i - 1] * (1 - bright);
    let prev = 0;
    const damp = 0.996 - 0.0006 * Math.max(0, n - 50) * 0.1;
    for (let i = 0; i < len; i += 1) {
      const idx = i % p;
      const cur = line[idx];
      const next = damp * 0.5 * (cur + prev);
      prev = cur;
      line[idx] = next;
      data[i] = cur;
    }
    return buf;
  });
}
/** A piano-ish key: harmonics with their own decays (rendered once per note and kept). */
function keyBuffer(o: Out, n: number) {
  return cached(o, `key:${n}`, () => {
    const rate = o.ctx.sampleRate;
    const len = Math.floor(rate * 3);
    const buf = o.ctx.createBuffer(1, len, rate);
    const data = buf.getChannelData(0);
    const f = midi(n);
    for (let h = 1; h <= 8; h += 1) {
      if (f * h > 9000) break;
      const amp = 1 / h ** 1.6;
      const decay = 2.2 / (1 + h * 0.6);
      const w = (2 * Math.PI * f * h * (1 + h * h * 0.0004)) / rate;
      for (let i = 0; i < len; i += 1) data[i] += amp * Math.sin(w * i) * Math.exp(-i / rate / decay);
    }
    for (let i = 0; i < 64; i += 1) data[i] *= i / 64;
    return buf;
  });
}
function key(o: Out, n: number, t: number, len: number, level = 0.06, dest = voice(o, 1, 0.3), detune = 0) {
  const e = env(o, t, level, 0.002, level, 10, t + len, 0.15);
  e.connect(dest);
  playBuffer(o, keyBuffer(o, n), t, e, detune);
}
/** Electric piano: FM (a sine modulating a sine), the bark fading as the note sustains. */
function rhodes(o: Out, n: number, t: number, len: number, level = 0.05, dest = voice(o, 1, 0.3, 0.2)) {
  const f = midi(n);
  const e = env(o, t, level, 0.004, level * 0.5, 0.8, t + len, 0.25);
  e.connect(dest);
  const carrier = osc(o, "sine", f, t, t + len + 1.5, e);
  const depth = o.ctx.createGain();
  depth.gain.setValueAtTime(f * 1.8, t);
  depth.gain.setTargetAtTime(f * 0.25, t, 0.25);
  depth.connect(carrier.frequency);
  osc(o, "sine", f, t, t + len + 1.5, depth);
  // A faint high tine.
  const tine = env(o, t, level * 0.12, 0.001, 0, 0.12, t + 0.6);
  tine.connect(dest);
  osc(o, "sine", f * 7, t, t + 0.7, tine);
}
/** A guitar-like lead or chord through a soft-clipping overdrive. */
function overdrive(o: Out, amount: number) {
  const curve = new Float32Array(1024);
  for (let i = 0; i < 1024; i += 1) {
    const x = (i / 1023) * 2 - 1;
    curve[i] = Math.tanh(x * amount) / Math.tanh(amount);
  }
  const s = o.ctx.createWaveShaper();
  s.curve = curve;
  s.oversample = "2x";
  return s;
}
function powerChord(o: Out, root: number, t: number, len: number, level = 0.05, muted = false, gain_ = 6) {
  const drive = overdrive(o, gain_);
  const tone = filter(o, "lowpass", muted ? 1300 : gain_ > 8 ? 3200 : 2600, 0.9);
  const e = env(o, t, level, 0.004, muted ? 0 : level * 0.75, muted ? 0.07 : 1.5, t + len, 0.06);
  drive.connect(tone).connect(e).connect(voice(o, 1, 0.12));
  const pre = gain(o, 0.6);
  pre.connect(drive);
  for (const [n, c] of [
    [root, -6],
    [root + 7, 5],
    [root + 12, -3],
  ]) {
    osc(o, "sawtooth", midi(n), t, t + len + 0.2, pre, c);
  }
}
function lead(o: Out, n: number, t: number, len: number, level = 0.045, kind: "rock" | "whistle" = "rock") {
  const rock = kind === "rock";
  const out = voice(o, 1, rock ? 0.3 : 0.35, rock ? 0.5 : 0.3);
  const e = env(o, t, level, rock ? 0.01 : 0.06, level * 0.8, 1.2, t + len, 0.12);
  e.connect(out);
  // Rock: overdriven saw. Whistle: a soft triangle.
  const tone = filter(o, "lowpass", rock ? 3200 : 2600);
  tone.connect(e);
  let into: AudioNode = tone;
  if (rock) {
    into = overdrive(o, 8);
    into.connect(tone);
  }
  const x = osc(o, rock ? "sawtooth" : "triangle", midi(n), t, t + len + 0.6, into);
  // Vibrato that comes in as the note holds.
  const vib = gain(o, 0);
  vib.gain.setValueAtTime(0, t);
  vib.gain.linearRampToValueAtTime(rock ? 14 : 10, t + Math.min(len, 0.5));
  vib.connect(x.detune);
  osc(o, "sine", rock ? 5.5 : 5, t, t + len + 0.6, vib);
}

/**
 * A soft, warm pluck (nylon guitar played with the thumb): a triangle and a
 * quiet sine an octave up, rounded off by a low-pass, a gentle decay. None
 * of a plucked string's bright attack, so no twang.
 */
function softPluck(o: Out, n: number, t: number, level: number, dest: AudioNode, decay = 1.1) {
  const f = midi(n);
  const e = env(o, t, level, 0.006, 0, decay, t + decay * 4, 0.2);
  e.connect(dest);
  const tone = filter(o, "lowpass", Math.min(2200, 500 + f * 2.2), 0.4);
  tone.connect(e);
  osc(o, "triangle", f, t, t + decay * 4 + 0.3, tone);
  const octave = gain(o, 0.18);
  octave.connect(tone);
  osc(o, "sine", f * 2, t, t + decay * 4 + 0.3, octave);
}

/**
 * Electric guitar: real plucked strings (one per note) through an amp's
 * distortion and a speaker cabinet's tone. Palm-muted: choked short and darker.
 */
function guitar(o: Out, notes: number[], t: number, len: number, level: number, drive: number, muted = false, dest = voice(o, 1, 0.12)) {
  const pre = gain(o, 1.4);
  const amp = overdrive(o, drive);
  const lowCut = filter(o, "highpass", 90, 0.7);
  const cab = filter(o, "lowpass", muted ? 1500 : 3600, 0.9);
  const e = env(o, t, level, 0.002, muted ? 0 : level * 0.85, muted ? 0.08 : 2.2, t + len, 0.05);
  pre.connect(amp).connect(lowCut).connect(cab).connect(e).connect(dest);
  // Strings struck a few milliseconds apart, as a pick goes across them.
  notes.forEach((n, i) => playBuffer(o, stringBuffer(o, n, 0.92), t + i * 0.004, pre));
}
/** Bass guitar: a low plucked string, warm and round. */
function bassGuitar(o: Out, n: number, t: number, len: number, level = 0.2, dest = voice(o, 1, 0.03)) {
  const g = env(o, t, level, 0.003, level * 0.9, 1.5, t + len, 0.05);
  const drive = overdrive(o, 1.8);
  g.connect(drive).connect(filter(o, "lowpass", 900, 0.8)).connect(dest);
  playBuffer(o, stringBuffer(o, n, 0.7), t, g);
}
/** A lead guitar line: one string at a time, distorted, singing. */
function leadGuitar(o: Out, n: number, t: number, len: number, level = 0.05) {
  guitar(o, [n], t, len, level, 14, false, voice(o, 1, 0.3, 0.45));
}

// ---------------------------------------------------------------- channels

/** A playing channel: schedules one bar at a time. */
type Player = { barSeconds: number; bar: (t0: number, n: number) => void; start?: (t: number) => () => void };
type Chord = { bass: number; notes: number[] };
const ch = (bass: number, notes: number[]): Chord => ({ bass, notes });

function labMix(o: Out): Player {
  const BEAT = 60 / 66;
  const E = BEAT / 2;
  const C = ch(36, [60, 64, 67, 71]);
  const Am = ch(33, [57, 60, 64, 67]);
  const F = ch(41, [57, 60, 65, 69]);
  const G = ch(43, [55, 59, 62, 67]);
  const Em = ch(40, [55, 59, 64, 67]);
  const Dm = ch(38, [57, 60, 62, 65]);
  const Gs = ch(43, [55, 60, 62, 67]);
  const FORM: { chords: Chord[]; plucks: "full" | "sparse" | "none"; bell: boolean }[] = [
    { chords: [C, Am, F, G, C, Am, F, G], plucks: "full", bell: false },
    { chords: [F, G, Em, Am, Dm, Em, F, Gs], plucks: "full", bell: false },
    { chords: [Am, F, C, G], plucks: "sparse", bell: true },
    { chords: [C, Am, F, G, C, Am, Dm, G], plucks: "full", bell: true },
    { chords: [F, C, Dm, Gs], plucks: "none", bell: false },
  ];
  const PATTERNS = [
    [0, 1, 2, 3, 4, 3, 2, 1],
    [0, 2, 1, 3, 2, 4, 3, 2],
    [0, 1, 2, 1, 3, 2, 4, null],
    [4, 3, 2, 1, 0, 1, 2, 3],
    [0, null, 2, 3, null, 2, 4, null],
  ];
  const SPARSE = [
    [0, null, 2, null, 3, null, 2, null],
    [null, null, 1, null, 3, null, null, 2],
  ];
  const BELLS: [number, number][][] = [[[0, 4], [4, 3]], [[0, 3], [3, 4], [6, 2]], [[2, 2], [4, 3]], [[0, 4]]];
  let section = 0;
  let inSection = 0;
  let pattern = PATTERNS[0];
  const tone = (c: Chord, i: number) => (i === 4 ? c.notes[0] + 12 : c.notes[i]);
  return {
    barSeconds: BEAT * 4,
    bar(t0) {
      const part = FORM[section];
      const c = part.chords[inSection];
      const last = inSection === part.chords.length - 1;
      sub(o, c.bass, t0, BEAT * 4);
      pad(o, [c.bass + 19, ...c.notes.slice(1)], t0, BEAT * 4, 0.012, 900, "sawtooth", 0.4);
      if (inSection % 2 === 0) pattern = pick(part.plucks === "sparse" ? SPARSE : PATTERNS);
      if (part.plucks !== "none") {
        pattern.forEach((idx, i) => {
          if (idx === null || (last && i >= 5)) return;
          const accent = i === 0 ? 1 : i % 2 === 0 ? 0.72 : 0.52;
          pluck(o, tone(c, idx), t0 + i * E, E * 1.6, accent * (part.plucks === "sparse" ? 0.8 : 1));
        });
      }
      if (part.bell) for (const [e, idx] of pick(BELLS)) bell(o, tone(c, idx) + 12, t0 + e * E);
      inSection += 1;
      if (inSection >= part.chords.length) {
        inSection = 0;
        section = (section + 1) % FORM.length;
      }
    },
  };
}

function deepSpace(o: Out): Player {
  const BAR = 4.8;
  const chords = [ch(38, [50, 53, 57, 64]), ch(34, [50, 53, 57, 62]), ch(31, [50, 53, 58, 57]), ch(33, [49, 52, 57, 62])];
  return {
    barSeconds: BAR,
    start(t) {
      // A low drone, its filter slowly breathing.
      const f = filter(o, "lowpass", 160, 3);
      const lfo = gain(o, 70);
      lfo.connect(f.frequency);
      const out = voice(o, 0, 0.3);
      out.gain.setValueAtTime(0, t);
      out.gain.linearRampToValueAtTime(0.06, t + 6);
      f.connect(out);
      const nodes = [osc(o, "sine", 0.04, t, t + 3600, lfo), osc(o, "sawtooth", midi(26), t, t + 3600, f, -5), osc(o, "sawtooth", midi(38), t, t + 3600, f, 6)];
      return () => nodes.forEach((x) => x.stop());
    },
    bar(t0, n) {
      const c = chords[Math.floor(n / 2) % chords.length];
      if (n % 2 === 0) {
        const f = pad(o, c.notes, t0, BAR * 2, 0.011, 500, "sawtooth", 0.9);
        f.frequency.setValueAtTime(380, t0);
        f.frequency.linearRampToValueAtTime(900, t0 + BAR);
        f.frequency.linearRampToValueAtTime(420, t0 + BAR * 2);
      }
      // Distant, shimmering tones.
      if (Math.random() < 0.7) bell(o, pick(c.notes) + 24, t0 + Math.random() * BAR * 0.6, 0.018, 1.6, 1, 1);
      // Now and then, a slow wash of filtered noise, like wind past a hull.
      if (n % 8 === 4) {
        const e = env(o, t0, 0.05, BAR * 0.8, 0, 1.4, t0 + BAR * 1.2, 1.2);
        const bp = filter(o, "bandpass", 300, 1.5);
        bp.frequency.setValueAtTime(250, t0);
        bp.frequency.exponentialRampToValueAtTime(1400, t0 + BAR * 1.4);
        noiseBurst(o, t0, BAR * 2.4, bp).connect(e).connect(voice(o, 1, 0.8));
      }
    },
  };
}

function nightDrive(o: Out): Player {
  const BEAT = 60 / 96;
  const S = BEAT / 4;
  const prog = [ch(33, [57, 60, 64]), ch(29, [57, 60, 65]), ch(26, [57, 62, 65]), ch(28, [56, 59, 64])];
  const ARPS = [
    [0, 1, 2, 1, 0, 1, 2, 3, 0, 1, 2, 1, 0, 2, 3, 2],
    [0, 2, 1, 2, 0, 2, 1, 3, 0, 2, 1, 2, 3, 2, 1, 2],
  ];
  // Song form, in bars: intro, verse, breakdown, verse.
  const FORM = ["intro", "intro", "intro", "intro", ...Array(16).fill("full"), "break", "break", "break", "break", ...Array(8).fill("full")];
  let arp = ARPS[0];
  return {
    barSeconds: BEAT * 4,
    bar(t0, n) {
      const part = FORM[n % FORM.length];
      const c = prog[n % prog.length];
      const drums = part === "full";
      // Pad, ducking on every beat (the kick "pumps" it).
      const duck = gain(o, 1);
      duck.connect(voice(o, 1, 0.3, 0.2));
      if (drums) {
        for (let b = 0; b < 4; b += 1) {
          duck.gain.setValueAtTime(0.25, t0 + b * BEAT);
          duck.gain.linearRampToValueAtTime(1, t0 + b * BEAT + BEAT * 0.7);
        }
      }
      pad(o, c.notes.map((x) => x - 12), t0, BEAT * 4, 0.014, 1100, "sawtooth", 0.5, duck);
      // Bass: driving eighths, with an octave lift at the end of the bar.
      if (part !== "intro" || n % 2 === 1) {
        for (let i = 0; i < 8; i += 1) {
          const note = c.bass + 12 + (i === 6 ? 12 : 0);
          const bf = filter(o, "lowpass", 600, 4);
          const t = t0 + i * 2 * S;
          bf.frequency.setValueAtTime(900, t);
          bf.frequency.exponentialRampToValueAtTime(200, t + 0.18);
          const e = env(o, t, 0.09, 0.004, 0.04, 0.1, t + S * 1.7, 0.03);
          bf.connect(e).connect(voice(o, 1));
          osc(o, "sawtooth", midi(note), t, t + S * 2 + 0.1, bf);
        }
      }
      if (n % 4 === 0) arp = pick(ARPS);
      if (part !== "intro") arp.forEach((idx, i) => pluck(o, (idx === 3 ? c.notes[0] + 12 : c.notes[idx]) + 12, t0 + i * S, S * 1.4, i % 4 === 0 ? 0.7 : 0.45, undefined, 3200));
      if (drums) {
        for (let b = 0; b < 4; b += 1) {
          kick(o, t0 + b * BEAT, 0.9);
          hat(o, t0 + b * BEAT + BEAT / 2, 0.9, b === 3);
          if (b % 2 === 1) snare(o, t0 + b * BEAT, 0.9, 0.45, 1500);
        }
      }
    },
  };
}

function stillWater(o: Out): Player {
  // Tuned so 963 Hz (three octaves up) belongs to the chord. Only consonant
  // intervals over the drone (root, major third, fifth, sixth, octave), pure
  // tones with harmonic overtones, nothing beating fast enough to sound rough.
  const ROOT = 963 / 8;
  const CHIMES = [1, 5 / 4, 3 / 2, 5 / 3, 2, 5 / 2, 3];
  /** A soft chime: a sine with quiet whole-number overtones, a long fade. */
  const chime = (f: number, t: number, level: number) => {
    const out = voice(o, 1, 0.7, 0.15);
    for (const [ratio, amp, decay] of [
      [1, 1, 6],
      [2, 0.25, 3],
      [3, 0.06, 1.5],
    ]) {
      const e = env(o, t, level * amp, 0.04, 0, decay, t + decay * 4, 1);
      e.connect(out);
      osc(o, "sine", f * ratio, t, t + decay * 4 + 1, e);
    }
  };
  return {
    barSeconds: 4,
    start(t) {
      const out = voice(o, 0, 0.6);
      out.gain.setValueAtTime(0, t);
      out.gain.linearRampToValueAtTime(1, t + 8);
      const nodes: OscillatorNode[] = [];
      for (const [f, level] of [
        [ROOT, 0.05],
        [ROOT * 1.5, 0.022],
        [ROOT * 2, 0.016],
        [963, 0.0025],
      ]) {
        const g = gain(o, level);
        // Each layer swells and fades on its own slow cycle.
        const lfo = gain(o, level * 0.5);
        lfo.connect(g.gain);
        nodes.push(osc(o, "sine", 0.03 + Math.random() * 0.04, t, t + 3600, lfo));
        g.connect(out);
        // A very slow shimmer (one beat every several seconds), not a buzz.
        nodes.push(osc(o, "sine", f, t, t + 3600, g), osc(o, "sine", f + 0.12, t, t + 3600, g));
      }
      return () => nodes.forEach((x) => x.stop());
    },
    bar(t0, n) {
      if (n % 2 === 0) chime(ROOT * 2 * pick(CHIMES), t0 + Math.random() * 1.5, 0.024);
      if (n % 5 === 3) chime(ROOT * 4 * pick(CHIMES.slice(0, 5)), t0 + 2, 0.01);
    },
  };
}

function alphaWaves(o: Out): Player {
  const BAR = 60 / 56 * 4;
  const chords = [ch(36, [55, 59, 62, 66]), ch(33, [55, 59, 60, 64]), ch(29, [57, 60, 64, 67]), ch(31, [55, 59, 62, 64])];
  return {
    barSeconds: BAR,
    start(t) {
      // A quiet binaural beat (200 and 210 Hz, one in each ear: a 10 Hz pulse in headphones).
      const nodes: AudioScheduledSourceNode[] = [];
      const ctx = o.ctx;
      for (const [f, pan] of [
        [200, -1],
        [210, 1],
      ]) {
        const g = gain(o, 0);
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(0.025, t + 8);
        const p = ctx.createStereoPanner();
        p.pan.value = pan;
        g.connect(p).connect(o.bus);
        nodes.push(osc(o, "sine", f, t, t + 3600, g));
      }
      // Soft surf: low-passed noise, rising and falling.
      const surf = gain(o, 0.04);
      const lfo = gain(o, 0.035);
      lfo.connect(surf.gain);
      nodes.push(osc(o, "sine", 0.09, t, t + 3600, lfo));
      const s = ctx.createBufferSource();
      s.buffer = o.noise;
      s.loop = true;
      s.connect(filter(o, "lowpass", 500)).connect(surf).connect(voice(o, 1, 0.3));
      s.start(t);
      nodes.push(s);
      return () => nodes.forEach((x) => x.stop());
    },
    bar(t0, n) {
      const c = chords[Math.floor(n / 2) % chords.length];
      if (n % 2 === 0) pad(o, c.notes, t0, BAR * 2, 0.016, 1300, "triangle", 0.8);
      if (n % 2 === 0) sub(o, c.bass + 12, t0, BAR * 2, 0.07);
      for (let i = 0; i < 2; i += 1) if (Math.random() < 0.6) key(o, pick(c.notes) + 12, t0 + i * (BAR / 2) + Math.random() * 0.4, 2.5, 0.03, voice(o, 1, 0.7, 0.4));
    },
  };
}

function frontPorch(o: Out): Player {
  const BEAT = 60 / 80;
  const E = BEAT / 2;
  // Gentle piano with a soft, warm fingerpicked guitar under it (no bright
  // string attack, so no twang). Chords: bass and three treble notes.
  const G = { bass: 43, top: [59, 62, 67] };
  const Cadd9 = { bass: 48, top: [62, 64, 67] };
  const Em7 = { bass: 40, top: [59, 62, 67] };
  const Dsus = { bass: 50, top: [62, 67, 69] };
  const prog = [G, Cadd9, Em7, Dsus, G, Cadd9, Dsus, G];
  // Piano melody (beat, length in beats, note), a phrase per bar.
  const TUNE: [number, number, number][][] = [
    [[0, 1.5, 74], [1.5, 0.5, 71], [2, 2, 79]],
    [[0, 1, 76], [1, 1, 79], [2, 2, 76]],
    [[0, 1.5, 71], [1.5, 0.5, 74], [2, 2, 79]],
    [[0, 1, 78], [1, 1, 76], [2, 2, 74]],
    [[0, 1.5, 74], [1.5, 0.5, 71], [2, 2, 67]],
    [[0, 1, 72], [1, 1, 76], [2, 2, 79]],
    [[0, 2, 78], [2, 1, 76], [3, 1, 74]],
    [[0, 4, 79]],
  ];
  const guitar = voice(o, 1, 0.4, 0.08);
  const piano = voice(o, 1, 0.45, 0.15);
  return {
    barSeconds: BEAT * 4,
    bar(t0, n) {
      const i8 = n % 8;
      const c = prog[i8];
      const section = Math.floor(n / 8) % 3; // piano arpeggios; piano melody; held piano chords
      // Soft fingerpicking: bass on 1 and 3, treble notes rolling between.
      [0, 2, 1, 2, 0, 2, 1, 2].forEach((k, i) => {
        const t = t0 + i * E + (i % 2 ? E * 0.05 : 0);
        if (i === 0 || i === 4) softPluck(o, c.bass, t, 0.075, guitar, 1.6);
        softPluck(o, c.top[k], t + 0.012, i % 2 ? 0.03 : 0.038, guitar);
      });
      if (section === 0) {
        // Broken chords up the keyboard.
        [c.bass + 12, ...c.top.map((x) => x + 12)].forEach((x, i) => key(o, x, t0 + i * BEAT * 0.5 + BEAT * 2, BEAT * 2, 0.028, piano));
      }
      if (section === 1) for (const [b, len, note] of TUNE[i8]) key(o, note, t0 + b * BEAT, len * BEAT, 0.048, piano);
      if (section === 2) {
        c.top.forEach((x, i) => key(o, x + 12, t0 + i * 0.03, BEAT * 3.5, 0.028, piano));
        if (i8 % 2 === 1) key(o, c.top[2] + 24, t0 + BEAT * 2.5, BEAT, 0.022, voice(o, 1, 0.6, 0.3));
      }
    },
  };
}

function garageRock(o: Out): Player {
  const BEAT = 60 / 126;
  const E = BEAT / 2;
  const prog = [40, 36, 43, 38]; // E, C, G, D (power chords)
  const PHRASES: [number, number, number][][] = [
    [[0, 1.5, 71], [1.5, 0.5, 74], [2, 2, 76]],
    [[0, 1, 76], [1, 1, 74], [2, 2, 72]],
    [[0, 1.5, 74], [1.5, 0.5, 71], [2, 2, 67]],
    [[0, 2, 69], [2, 1, 71], [3, 1, 74]],
    [[0, 1, 79], [1, 1, 76], [2, 1.5, 74], [3.5, 0.5, 76]],
    [[0, 2, 76], [2, 2, 72]],
    [[0, 1, 74], [1, 1, 76], [2, 2, 79]],
    [[0, 3, 78], [3, 1, 76]],
  ];
  // Intro 4, verse 8, chorus 8, bridge 4, chorus 8.
  const FORM = [...Array(4).fill("intro"), ...Array(8).fill("verse"), ...Array(8).fill("chorus"), ...Array(4).fill("bridge"), ...Array(8).fill("chorus")];
  return {
    barSeconds: BEAT * 4,
    bar(t0, n) {
      const at = n % FORM.length;
      const part = FORM[at];
      const prev = FORM[(at + FORM.length - 1) % FORM.length];
      const root = prog[n % 4];
      if (part !== prev) crash(o, t0, 0.8);
      if (part === "intro" || part === "bridge") powerChord(o, root, t0, BEAT * 4 - 0.05, 0.045);
      else if (part === "verse") for (let i = 0; i < 8; i += 1) powerChord(o, root, t0 + i * E, E * 0.9, i % 4 === 0 ? 0.05 : 0.035, true);
      else {
        powerChord(o, root, t0, BEAT * 2.5, 0.042);
        powerChord(o, root, t0 + BEAT * 2.5, BEAT * 1.5, 0.042);
      }
      if (part === "chorus") for (const [b, len, note] of PHRASES[(at % 8)]) lead(o, note, t0 + b * BEAT, len * BEAT * 0.95, 0.032);
      if (part !== "intro") {
        for (let i = 0; i < 8; i += 1) {
          const t = t0 + i * E;
          sub(o, root - 12 + (i === 7 ? 7 : 0), t, E * 0.9, 0.12);
          hat(o, t, i % 2 ? 0.6 : 0.9, part === "chorus" && i % 2 === 1, 8000);
        }
        const half = part === "bridge";
        kick(o, t0, 1);
        if (!half) kick(o, t0 + BEAT * 2, 1);
        kick(o, t0 + BEAT * 2.5, 0.8);
        snare(o, t0 + BEAT * (half ? 2 : 1), 1, 0.2);
        if (!half) snare(o, t0 + BEAT * 3, 1, 0.2);
      }
    },
  };
}

function fullVolume(o: Out): Player {
  const BEAT = 60 / 144;
  const E = BEAT / 2;
  // A band, no synths: two distorted guitars (rhythm and lead), bass guitar
  // and drums. E minor riff: palm-muted chugs on low E with power-chord hits.
  const RIFF: (number | null)[] = [40, 40, null, 40, 43, 40, 45, 43];
  const CHORUS = [40, 48, 43, 50]; // E5 C5 G5 D5
  const SOLO: [number, number, number][][] = [
    [[0, 0.5, 76], [0.5, 0.5, 79], [1, 0.5, 81], [1.5, 0.5, 79], [2, 2, 83]],
    [[0, 0.5, 81], [0.5, 0.5, 79], [1, 0.5, 76], [1.5, 0.5, 74], [2, 2, 76]],
    [[0, 1, 79], [1, 0.5, 81], [1.5, 0.5, 83], [2, 1, 86], [3, 1, 83]],
    [[0, 0.5, 83], [0.5, 0.5, 81], [1, 0.5, 79], [1.5, 0.5, 78], [2, 2, 76]],
  ];
  const five = (root: number) => [root, root + 7, root + 12];
  const rhythm = voice(o, 1, 0.1);
  // Intro riff 4, verse riff 8, chorus 8, solo 8.
  const FORM = [...Array(4).fill("intro"), ...Array(8).fill("riff"), ...Array(8).fill("chorus"), ...Array(8).fill("solo")];
  return {
    barSeconds: BEAT * 4,
    bar(t0, n) {
      const at = n % FORM.length;
      const part = FORM[at];
      const prev = FORM[(at + FORM.length - 1) % FORM.length];
      if (part !== prev || at % 4 === 0) crash(o, t0, 1);
      if (part === "riff" || part === "intro") {
        RIFF.forEach((note, i) => {
          if (note === null) return;
          const muted = note === 40;
          guitar(o, five(note), t0 + i * E, muted ? E * 0.8 : E * 1.6, muted ? 0.05 : 0.06, 16, muted, rhythm);
          if (part === "riff") bassGuitar(o, note - 12, t0 + i * E, E * 0.85);
        });
      } else {
        const root = CHORUS[at % 4];
        guitar(o, five(root), t0, BEAT * 2 - 0.03, 0.055, 16, false, rhythm);
        guitar(o, five(root), t0 + BEAT * 2, BEAT * 2 - 0.03, 0.055, 16, false, rhythm);
        for (let i = 0; i < 8; i += 1) bassGuitar(o, root - 12, t0 + i * E, E * 0.85);
        if (part === "solo") for (const [b, len, note] of SOLO[at % 4]) leadGuitar(o, note, t0 + b * BEAT, len * BEAT * 0.92);
      }
      if (part === "intro") return;
      // Drums: driving eighth-note kicks in the chorus and solo, snare on 2 and 4.
      for (let i = 0; i < 8; i += 1) {
        const t = t0 + i * E;
        if (part === "riff" ? i % 4 === 0 || i === 3 : true) kick(o, t, i % 2 ? 0.75 : 1);
        hat(o, t, i % 2 ? 0.6 : 0.95, part !== "riff" && i % 2 === 1, 8500);
      }
      snare(o, t0 + BEAT, 1.1, 0.22);
      snare(o, t0 + BEAT * 3, 1.1, 0.22);
    },
  };
}

/** Instrumental hip hop (boom bap): a hard, swung beat, a dusty looped piano, deep bass. */
function boomBap(o: Out): Player {
  const BEAT = 60 / 88;
  const S = BEAT / 4;
  const SWING = 0.22;
  const st = (i: number) => i * S + (i % 2 ? SWING * S : 0);
  // A minor-key loop: Am9, Fmaj7, Dm9, E7(b9) colors, kept soft.
  const prog = [ch(45, [60, 64, 67, 71]), ch(41, [57, 60, 64, 69]), ch(38, [57, 60, 65, 69]), ch(40, [56, 59, 62, 68])];
  // The sample: a short piano phrase over each chord (sixteenth, note index), like a chopped loop.
  const CHOP: [number, number][] = [
    [0, 0], [3, 2], [6, 1], [8, 3], [11, 2], [14, 1],
  ];
  // Kick and snare: the boom and the bap.
  const KICK = [0, 7, 10];
  const dust = filter(o, "lowpass", 2600, 0.5);
  dust.connect(o.bus);
  const sampled: Out = { ...o, bus: dust };
  return {
    barSeconds: BEAT * 4,
    start(t) {
      // Record crackle under everything.
      const ctx = o.ctx;
      const len = ctx.sampleRate * 3;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i += 1) d[i] = (Math.random() * 2 - 1) * 0.03 + (Math.random() < 0.0003 ? (Math.random() * 2 - 1) * 0.8 : 0);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.connect(filter(o, "bandpass", 2800, 0.5)).connect(gain(o, 0.2)).connect(o.bus);
      src.start(t);
      return () => src.stop();
    },
    bar(t0, n) {
      const c = prog[Math.floor(n / 2) % prog.length];
      const wow = -8 + Math.sin(n * 1.7) * 5;
      for (const [six, k] of CHOP) key(sampled, c.notes[k], t0 + st(six), S * 3, 0.042, voice(sampled, 1, 0.25), wow);
      if (n % 2 === 0) c.notes.forEach((x, i) => key(sampled, x - 12, t0 + i * 0.015, BEAT * 2, 0.026, voice(sampled, 1, 0.3), wow));
      // Deep bass following the kick.
      sub(o, c.bass - 12, t0, BEAT * 1.6, 0.17);
      sub(o, c.bass - 12, t0 + st(10), BEAT * 1.2, 0.15);
      if (n % 8 === 0) return; // a breath every eight bars: just the loop
      for (const k of KICK) kick(o, t0 + st(k), k === 0 ? 1.1 : 0.9);
      if (n % 2 === 1) kick(o, t0 + st(15), 0.6);
      for (const b of [1, 3]) {
        snare(o, t0 + b * BEAT, 1.1, 0.18, 1700);
        snap(o, t0 + b * BEAT, 0.5);
      }
      for (let i = 0; i < 16; i += 2) hat(o, t0 + st(i), i % 4 ? 0.5 : 0.8, false, 7000);
      if (n % 4 === 3) hat(o, t0 + st(14), 0.6, true, 7000);
    },
  };
}

function slowJams(o: Out): Player {
  const BEAT = 60 / 70;
  const S = BEAT / 4;
  const SWING = 0.18;
  const st = (i: number) => i * S + (i % 2 ? SWING * S : 0);
  const prog = [ch(41, [57, 60, 64, 67]), ch(40, [55, 59, 62, 67]), ch(38, [53, 57, 60, 64]), ch(43, [53, 57, 60, 65])];
  const KICK = [0, 7, 10];
  const HATS = [1, 0.4, 0.7, 0.4, 1, 0.4, 0.7, 0.5, 1, 0.4, 0.7, 0.4, 1, 0.5, 0.8, 0.5];
  return {
    barSeconds: BEAT * 4,
    bar(t0, n) {
      const c = prog[n % prog.length];
      const intro = n % 16 < 2;
      // Electric piano: a held chord on 1, a short stab on the "and" of 2.
      c.notes.forEach((x, i) => rhodes(o, x, t0 + i * 0.012, BEAT * 1.6, 0.032));
      c.notes.slice(1).forEach((x) => rhodes(o, x, t0 + st(6), S * 1.5, 0.022));
      if (n % 2 === 1) rhodes(o, c.notes[3] + 12, t0 + st(14), S * 2, 0.02);
      pad(o, c.notes.map((x) => x - 12), t0, BEAT * 4, 0.006, 700, "triangle", 0.4);
      // Bass: root on 1, the octave on the "and" of 2, a passing note at the end.
      sub(o, c.bass - 12, t0, BEAT * 1.4, 0.15);
      sub(o, c.bass, t0 + st(6), S * 2, 0.11);
      sub(o, c.bass - 12, t0 + BEAT * 2.5, BEAT * 1.2, 0.14);
      if (intro) return;
      for (const k of KICK) kick(o, t0 + st(k), 0.85);
      for (const b of [1, 3]) {
        snap(o, t0 + b * BEAT, 0.9);
        snare(o, t0 + b * BEAT, 0.5, 0.4, 2200);
      }
      HATS.forEach((v, i) => hat(o, t0 + st(i), v * 0.7, i === 15 && n % 4 === 3, 9000));
    },
  };
}

function lofiStudy(o: Out): Player {
  const BEAT = 60 / 78;
  const E = BEAT / 2;
  const SWING = 0.16;
  const et = (i: number) => i * E + (i % 2 ? SWING * E : 0);
  const prog = [ch(38, [53, 57, 60, 64]), ch(43, [53, 59, 64]), ch(36, [52, 55, 59, 62]), ch(45, [55, 58, 61, 64])];
  // Everything through one dusty filter (a worn tape or record).
  const dust = filter(o, "lowpass", 2400, 0.5);
  dust.connect(o.bus);
  const out: Out = { ...o, bus: dust };
  return {
    barSeconds: BEAT * 4,
    start(t) {
      // Vinyl crackle: sparse clicks over a quiet hiss, looped.
      const ctx = o.ctx;
      const len = ctx.sampleRate * 3;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i += 1) d[i] = (Math.random() * 2 - 1) * 0.04 + (Math.random() < 0.0004 ? (Math.random() * 2 - 1) * 0.9 : 0);
      const s = ctx.createBufferSource();
      s.buffer = buf;
      s.loop = true;
      s.connect(filter(o, "bandpass", 3000, 0.5)).connect(gain(o, 0.25)).connect(o.bus);
      s.start(t);
      return () => s.stop();
    },
    bar(t0, n) {
      const c = prog[n % prog.length];
      // A slightly detuned, rolled chord, re-struck on the "and" of 2.
      const wow = (Math.random() - 0.5) * 14;
      c.notes.forEach((x, i) => key(out, x, t0 + i * 0.02, BEAT * 1.8, 0.05, voice(out, 1, 0.35), wow));
      c.notes.slice(1).forEach((x) => key(out, x, t0 + et(3), BEAT * 1.2, 0.035, voice(out, 1, 0.35), wow));
      // A few melody notes on top.
      if (n % 2 === 1) [0, 2].forEach((k) => Math.random() < 0.7 && key(out, pick(c.notes) + 12, t0 + et(4 + k), BEAT, 0.035, voice(out, 1, 0.5, 0.3), wow));
      sub(out, c.bass, t0, BEAT * 1.5, 0.16);
      sub(out, c.bass, t0 + et(5), BEAT * 1.2, 0.12);
      if (n % 8 < 1) return;
      kick(out, t0, 0.95);
      kick(out, t0 + et(3), 0.6);
      kick(out, t0 + et(5), 0.8);
      snare(out, t0 + BEAT, 0.8, 0.3, 1400);
      snare(out, t0 + BEAT * 3, 0.8, 0.3, 1400);
      for (let i = 0; i < 8; i += 1) hat(out, t0 + et(i), i % 2 ? 0.55 : 0.9, false, 6000);
    },
  };
}

const MAKE: Record<Exclude<ChannelId, "off">, (o: Out) => Player> = {
  "lab-mix": labMix,
  "deep-space": deepSpace,
  "night-drive": nightDrive,
  "still-water": stillWater,
  "alpha-waves": alphaWaves,
  "front-porch": frontPorch,
  "garage-rock": garageRock,
  "full-volume": fullVolume,
  "slow-jams": slowJams,
  "boom-bap": boomBap,
  "lofi-study": lofiStudy,
};
/**
 * Each channel's level, measured offline (measureChannel): the beat channels
 * about as loud as Lab Mix, the calm ones a little quieter.
 */
const LEVEL: Record<Exclude<ChannelId, "off">, number> = {
  "lab-mix": 1,
  "deep-space": 1.58,
  "night-drive": 1,
  "still-water": 1.13,
  "alpha-waves": 1.38,
  "front-porch": 1.8,
  "garage-rock": 0.81,
  "full-volume": 0.6,
  "slow-jams": 0.9,
  "boom-bap": 0.73,
  "lofi-study": 0.9,
};

// ---------------------------------------------------------------- the radio

/** The shared output: master level, a gentle limiter, reverb and a ping-pong echo. */
function output(ctx: BaseAudioContext, volume: number) {
  const master = ctx.createGain();
  master.gain.value = volume;
  const warmth = ctx.createBiquadFilter();
  warmth.type = "lowpass";
  warmth.frequency.value = 9000;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -14;
  limiter.ratio.value = 4;
  master.connect(warmth).connect(limiter).connect(ctx.destination);

  // Reverb: a convolver with a decaying noise impulse.
  const reverb = ctx.createConvolver();
  const len = Math.floor(ctx.sampleRate * 3.2);
  const ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c += 1) {
    const d = ir.getChannelData(c);
    for (let i = 0; i < len; i += 1) d[i] = (Math.random() * 2 - 1) * Math.exp((-i / ctx.sampleRate) * 2.2);
  }
  reverb.buffer = ir;
  const reverbIn = ctx.createGain();
  reverbIn.gain.value = 0.5;
  reverbIn.connect(reverb).connect(master);

  // Echo: stereo ping-pong, darkened.
  const echoIn = ctx.createGain();
  echoIn.gain.value = 0.25;
  const left = ctx.createDelay(2);
  const right = ctx.createDelay(2);
  left.delayTime.value = 0.34;
  right.delayTime.value = 0.34;
  const feedback = ctx.createGain();
  feedback.gain.value = 0.3;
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

  const noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
  const nd = noise.getChannelData(0);
  for (let i = 0; i < nd.length; i += 1) nd[i] = Math.random() * 2 - 1;
  return { master, reverb: reverbIn, echo: echoIn, noise, cache: new Map<string, AudioBuffer>() };
}

/** Starts a channel on its own bus at time t; returns how to schedule ahead and how to fade it out. */
function play(ctx: BaseAudioContext, shared: ReturnType<typeof output>, id: Exclude<ChannelId, "off">, t: number) {
  const bus = ctx.createGain();
  bus.gain.setValueAtTime(0, t);
  bus.gain.linearRampToValueAtTime(LEVEL[id], t + 1.5);
  bus.connect(shared.master);
  const reverb = ctx.createGain();
  reverb.connect(shared.reverb);
  const echo = ctx.createGain();
  echo.connect(shared.echo);
  const o: Out = { ctx, bus, reverb, echo, noise: shared.noise, cache: shared.cache };
  const player = MAKE[id](o);
  const stopLayers = player.start?.(t);
  let next = t + 0.1;
  let n = 0;
  return {
    /** Schedules bars up to `until`. */
    ahead(until: number) {
      while (next < until) {
        player.bar(next, n);
        next += player.barSeconds;
        n += 1;
      }
    },
    fadeOut(at: number) {
      for (const g of [bus, reverb, echo]) {
        g.gain.cancelScheduledValues(at);
        g.gain.setValueAtTime(g.gain.value, at);
        g.gain.linearRampToValueAtTime(0, at + 0.8);
      }
      stopLayers?.();
      setTimeout(() => {
        bus.disconnect();
        reverb.disconnect();
        echo.disconnect();
      }, 1500);
    },
  };
}

export class LabRadio {
  private ctx: AudioContext | null = null;
  private shared: ReturnType<typeof output> | null = null;
  private current: { id: ChannelId; playing: ReturnType<typeof play> } | null = null;
  private timer: number | null = null;
  private resume = () => void this.ctx?.resume();

  /** Plays a channel (or "off": silence). Call from a click or key press where possible. */
  tune(id: ChannelId) {
    if (typeof window === "undefined") return;
    if (this.current?.id === id) return;
    if (id === "off") return this.stop();
    const ctx = this.ensure();
    if (!ctx || !this.shared) return;
    const now = ctx.currentTime;
    this.current?.playing.fadeOut(now);
    this.current = { id, playing: play(ctx, this.shared, id, now + 0.05) };
    this.current.playing.ahead(now + 1.5);
    if (this.timer === null) this.timer = window.setInterval(() => this.ctx && this.current?.playing.ahead(this.ctx.currentTime + 1.5), 250);
  }

  /** Fades out and stops (the audio context is kept for next time). */
  stop() {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    if (this.ctx && this.current) this.current.playing.fadeOut(this.ctx.currentTime);
    this.current = null;
  }

  /** Stops for good (the page is going away). */
  close() {
    this.stop();
    window.removeEventListener("pointerdown", this.resume);
    window.removeEventListener("keydown", this.resume);
    const ctx = this.ctx;
    this.ctx = null;
    this.shared = null;
    if (ctx) window.setTimeout(() => void ctx.close(), 1000);
  }

  private ensure() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") void this.ctx.resume();
      return this.ctx;
    }
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    this.ctx = new Ctx();
    this.shared = output(this.ctx, 0.5);
    // Started outside a click or key press, it's held until the next one.
    if (this.ctx.state === "suspended") {
      window.addEventListener("pointerdown", this.resume);
      window.addEventListener("keydown", this.resume);
    }
    return this.ctx;
  }
}

/** For checks: renders a channel offline and reports its loudness (RMS and peak). */
export async function measureChannel(id: Exclude<ChannelId, "off">, seconds: number) {
  const ctx = new OfflineAudioContext(2, Math.floor(44100 * seconds), 44100);
  const shared = output(ctx, 0.5);
  const playing = play(ctx, shared, id, 0);
  playing.ahead(seconds);
  const buf = await ctx.startRendering();
  let sum = 0;
  let peak = 0;
  let bad = 0;
  for (let c = 0; c < 2; c += 1) {
    const d = buf.getChannelData(c);
    for (let i = Math.floor(44100 * 2); i < d.length; i += 1) {
      const v = d[i];
      if (!Number.isFinite(v)) bad += 1;
      sum += v * v;
      peak = Math.max(peak, Math.abs(v));
    }
  }
  return { rms: Math.sqrt(sum / (2 * (buf.length - 44100 * 2))), peak, bad };
}
