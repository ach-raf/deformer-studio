import { STEM_ORDER } from '../data/stems';
import type { SessionData, StemName } from '../types';
import { computePeaks } from './waveform';

/**
 * "Twelvefold Drive" — an original 20-second, 96 BPM loop in D minor, composed and
 * synthesized here entirely with the Web Audio API. Each of the twelve DeFormer
 * stems is rendered in its own OfflineAudioContext so the demo Studio exercises
 * the same buffers, peaks, mixer, transport and export code as a real DeFormer job.
 * It is a demo session, not DeFormer output, and is always labeled that way.
 */
export const DEMO_SAMPLE_RATE = 44100;
export const DEMO_BPM = 96;
export const DEMO_DURATION = 20;
const SR = DEMO_SAMPLE_RATE;
const BEAT = 60 / DEMO_BPM;
const BAR = BEAT * 4;
const CHORD_LEN = BAR * 2;
const EIGHTH = BEAT / 2;
const SIXTEENTH = BEAT / 4;

interface DemoNote {
  beat: number;
  len: number;
  midi: number;
}

interface DemoChord {
  name: string;
  bass: number;
  voicing: number[];
  keys: number[];
  strings: number[];
  wind: number[];
  sitar: number[];
  melody: DemoNote[];
}

const CHORDS: DemoChord[] = [
  {
    name: 'Dm9',
    bass: 38,
    voicing: [50, 53, 57, 60, 64],
    keys: [53, 57, 60, 64],
    strings: [62, 65, 69, 76],
    wind: [69, 76],
    sitar: [62, 65, 69, 72, 76],
    melody: [
      { beat: 0, len: 1.5, midi: 69 },
      { beat: 1.5, len: 0.5, midi: 72 },
      { beat: 2, len: 1, midi: 74 },
      { beat: 3, len: 0.5, midi: 72 },
      { beat: 3.5, len: 1.5, midi: 69 },
      { beat: 5, len: 1, midi: 65 },
      { beat: 6, len: 0.75, midi: 64 },
      { beat: 6.75, len: 0.75, midi: 67 },
    ],
  },
  {
    name: 'Bbmaj7',
    bass: 34,
    voicing: [46, 50, 53, 57, 62],
    keys: [53, 57, 62, 65],
    strings: [58, 62, 65, 69],
    wind: [65, 74],
    sitar: [58, 62, 65, 69, 74],
    melody: [
      { beat: 0, len: 1.5, midi: 65 },
      { beat: 1.5, len: 0.5, midi: 69 },
      { beat: 2, len: 1.5, midi: 74 },
      { beat: 3.5, len: 0.5, midi: 72 },
      { beat: 4, len: 1, midi: 70 },
      { beat: 5, len: 1, midi: 69 },
      { beat: 6, len: 1, midi: 65 },
      { beat: 7, len: 1, midi: 62 },
    ],
  },
  {
    name: 'Fmaj9',
    bass: 41,
    voicing: [48, 53, 57, 60, 64],
    keys: [53, 57, 60, 64],
    strings: [60, 65, 69, 72],
    wind: [69, 76],
    sitar: [60, 65, 69, 72, 76],
    melody: [
      { beat: 0, len: 1, midi: 72 },
      { beat: 1, len: 0.5, midi: 69 },
      { beat: 1.5, len: 0.5, midi: 72 },
      { beat: 2, len: 1, midi: 74 },
      { beat: 3, len: 1.5, midi: 77 },
      { beat: 4.5, len: 0.5, midi: 76 },
      { beat: 5, len: 0.5, midi: 74 },
      { beat: 5.5, len: 0.5, midi: 72 },
      { beat: 6, len: 1, midi: 69 },
      { beat: 7, len: 1, midi: 72 },
    ],
  },
  {
    name: 'C6/9',
    bass: 36,
    voicing: [48, 52, 55, 57, 62],
    keys: [52, 55, 57, 62],
    strings: [60, 64, 67, 72],
    wind: [67, 76],
    sitar: [60, 64, 67, 72, 74],
    melody: [
      { beat: 0, len: 1, midi: 67 },
      { beat: 1, len: 1, midi: 72 },
      { beat: 2, len: 1, midi: 76 },
      { beat: 3, len: 0.5, midi: 74 },
      { beat: 3.5, len: 0.5, midi: 72 },
      { beat: 4, len: 1, midi: 69 },
      { beat: 5, len: 0.5, midi: 72 },
      { beat: 5.5, len: 0.5, midi: 74 },
      { beat: 6, len: 1, midi: 72 },
      { beat: 7, len: 1, midi: 69 },
    ],
  },
];

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function midiHz(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

function makeNoiseBuffer(ctx: BaseAudioContext, seconds: number, seed: number): AudioBuffer {
  const length = Math.ceil(seconds * SR);
  const buffer = ctx.createBuffer(1, length, SR);
  const data = buffer.getChannelData(0);
  const rand = mulberry32(seed);
  for (let i = 0; i < length; i += 1) data[i] = rand() * 2 - 1;
  return buffer;
}

function expEnv(param: AudioParam, t: number, peak: number, attack: number, decay: number): void {
  param.setValueAtTime(0.0001, t);
  param.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + attack);
  param.exponentialRampToValueAtTime(0.0001, t + attack + decay);
}

function asrEnv(param: AudioParam, t: number, peak: number, attack: number, holdEnd: number, release: number): void {
  const safePeak = Math.max(peak, 0.0002);
  const end = Math.max(t + attack + 0.02, holdEnd);
  param.setValueAtTime(0.0001, t);
  param.exponentialRampToValueAtTime(safePeak, t + attack);
  param.setValueAtTime(safePeak, Math.max(t + attack, end - 0.01));
  param.exponentialRampToValueAtTime(0.0001, end + release);
}

/** Karplus-Strong plucked string rendered into a reusable mono AudioBuffer. */
function createPluckBuffer(
  ctx: BaseAudioContext,
  freq: number,
  seconds: number,
  options: { brightness?: number; damping?: number; seed?: number; buzz?: number } = {},
): AudioBuffer {
  const brightness = options.brightness ?? 0.8;
  const damping = options.damping ?? 0.9955;
  const buzz = options.buzz ?? 0;
  const rand = mulberry32(options.seed ?? 1);
  const length = Math.ceil(seconds * SR);
  const buffer = ctx.createBuffer(1, length, SR);
  const out = buffer.getChannelData(0);
  const delayLength = Math.max(2, Math.round(SR / freq - 0.5));
  const ring = new Float32Array(delayLength);
  let smoothed = 0;
  for (let i = 0; i < delayLength; i += 1) {
    const white = rand() * 2 - 1;
    smoothed += brightness * (white - smoothed);
    ring[i] = smoothed;
  }
  let index = 0;
  const drive = 1 + buzz * 3;
  for (let i = 0; i < length; i += 1) {
    const a = ring[index];
    const b = ring[(index + 1) % delayLength];
    let value = damping * 0.5 * (a + b);
    if (buzz > 0) value = Math.tanh(value * drive) / drive;
    ring[index] = value;
    index = (index + 1) % delayLength;
    out[i] = value * Math.min(1, i / (SR * 0.002)) * 0.85;
  }
  return buffer;
}

function schedulePluck(
  ctx: BaseAudioContext,
  destination: AudioNode,
  buffer: AudioBuffer,
  time: number,
  gainPeak: number,
  pan: number,
  decay: number,
  options: { bendFrom?: number; bendTime?: number; lowpass?: number } = {},
): void {
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  if (options.bendFrom) {
    source.playbackRate.setValueAtTime(options.bendFrom, time);
    source.playbackRate.exponentialRampToValueAtTime(1, time + (options.bendTime ?? 0.08));
  }
  let tail: AudioNode = source;
  if (options.lowpass) {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = options.lowpass;
    tail.connect(filter);
    tail = filter;
  }
  const gain = ctx.createGain();
  expEnv(gain.gain, time, gainPeak, 0.005, decay);
  const panner = ctx.createStereoPanner();
  panner.pan.value = pan;
  tail.connect(gain);
  gain.connect(panner);
  panner.connect(destination);
  source.start(time);
  source.stop(time + decay + 0.12);
}

function distortionCurve(amount: number, length = 2048): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(new ArrayBuffer(length * 4));
  for (let i = 0; i < length; i += 1) {
    const x = (i / (length - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * amount);
  }
  return curve;
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. Drums
// ─────────────────────────────────────────────────────────────────────────────
function buildDrums(ctx: OfflineAudioContext): void {
  const rand = mulberry32(11);
  const master = ctx.createGain();
  master.gain.value = 0.86;
  master.connect(ctx.destination);

  const noise = makeNoiseBuffer(ctx, 1.5, 101);
  const kick = (t: number, level = 1): void => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(155, t);
    osc.frequency.exponentialRampToValueAtTime(46, t + 0.12);
    expEnv(gain.gain, t, 0.95 * level, 0.004, 0.3);
    osc.connect(gain);
    gain.connect(master);
    osc.start(t);
    osc.stop(t + 0.38);
  };
  const snare = (t: number, level = 1): void => {
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 1900;
    band.Q.value = 0.7;
    const gain = ctx.createGain();
    expEnv(gain.gain, t, 0.5 * level, 0.002, 0.17);
    src.connect(band);
    band.connect(gain);
    gain.connect(master);
    src.start(t, rand() * 0.4, 0.32);

    const body = ctx.createOscillator();
    body.type = 'triangle';
    body.frequency.setValueAtTime(195, t);
    body.frequency.exponentialRampToValueAtTime(150, t + 0.08);
    const bodyGain = ctx.createGain();
    expEnv(bodyGain.gain, t, 0.18 * level, 0.002, 0.11);
    body.connect(bodyGain);
    bodyGain.connect(master);
    body.start(t);
    body.stop(t + 0.2);
  };
  const hat = (t: number, open: boolean, level: number, pan: number): void => {
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const high = ctx.createBiquadFilter();
    high.type = 'highpass';
    high.frequency.value = open ? 6800 : 8200;
    const gain = ctx.createGain();
    expEnv(gain.gain, t, level, 0.002, open ? 0.17 : 0.032);
    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    src.connect(high);
    high.connect(gain);
    gain.connect(panner);
    panner.connect(master);
    src.start(t, rand() * 0.6, open ? 0.3 : 0.12);
  };

  for (let bar = 0; bar < 8; bar += 1) {
    const t0 = bar * BAR;
    const odd = bar % 2 === 1;
    const kicks = odd ? [0, 6, 8, 14] : [0, 6, 10];
    for (const step of kicks) kick(t0 + step * SIXTEENTH, step === 0 ? 1 : 0.82);
    for (const step of [4, 12]) snare(t0 + step * SIXTEENTH, 1);
    if (odd) snare(t0 + 15 * SIXTEENTH, 0.28);
    for (let step = 0; step < 16; step += 1) {
      const t = t0 + step * SIXTEENTH;
      if (odd && step === 10) {
        hat(t, true, 0.14, 0.18);
        continue;
      }
      if (step % 4 === 0) hat(t, false, 0.17, -0.14);
      else if (step % 2 === 0) hat(t, false, 0.1, 0.16);
      else hat(t, false, 0.05, -0.06);
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. Bass
// ─────────────────────────────────────────────────────────────────────────────
function buildBass(ctx: OfflineAudioContext): void {
  const master = ctx.createGain();
  master.gain.value = 0.9;
  master.connect(ctx.destination);
  const pattern: Array<number | null> = [0, 0, 12, 0, null, 0, 7, 0, 0, 0, 12, 0, null, 10, 7, 12];

  CHORDS.forEach((chord) => {
    const chordStart = CHORDS.indexOf(chord) * CHORD_LEN;
    pattern.forEach((offset, step) => {
      if (offset === null) return;
      const t = chordStart + step * EIGHTH;
      const freq = midiHz(chord.bass + offset);
      const length = EIGHTH * 0.88;

      const saw = ctx.createOscillator();
      saw.type = 'sawtooth';
      saw.frequency.value = freq;
      const sine = ctx.createOscillator();
      sine.type = 'sine';
      sine.frequency.value = freq;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = 1.3;
      filter.frequency.setValueAtTime(760, t);
      filter.frequency.exponentialRampToValueAtTime(240, t + 0.24);

      const sawGain = ctx.createGain();
      sawGain.gain.value = 0.55;
      const subGain = ctx.createGain();
      subGain.gain.value = 0.85;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.exponentialRampToValueAtTime(0.3, t + 0.01);
      env.gain.exponentialRampToValueAtTime(0.18, t + 0.16);
      env.gain.setValueAtTime(0.18, t + length);
      env.gain.exponentialRampToValueAtTime(0.0001, t + length + 0.07);

      saw.connect(filter);
      filter.connect(sawGain);
      sawGain.connect(env);
      sine.connect(subGain);
      subGain.connect(env);
      env.connect(master);

      saw.start(t);
      sine.start(t);
      saw.stop(t + length + 0.1);
      sine.stop(t + length + 0.1);
    });
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. Vocals
// ─────────────────────────────────────────────────────────────────────────────
type Vowel = 'ah' | 'oh' | 'oo' | 'ee';
const FORMANTS: Record<Vowel, [number, number, number]> = {
  ah: [800, 1180, 2800],
  oh: [480, 820, 2750],
  oo: [340, 720, 2500],
  ee: [320, 2250, 2950],
};

function buildVocals(ctx: OfflineAudioContext): void {
  const out = ctx.createGain();
  out.gain.value = 0.9;
  out.connect(ctx.destination);

  const dry = ctx.createGain();
  dry.gain.value = 0.95;
  dry.connect(out);

  const delay = ctx.createDelay(1.2);
  delay.delayTime.value = 0.39;
  const feedback = ctx.createGain();
  feedback.gain.value = 0.24;
  const damp = ctx.createBiquadFilter();
  damp.type = 'lowpass';
  damp.frequency.value = 2400;
  const wet = ctx.createGain();
  wet.gain.value = 0.2;
  delay.connect(damp);
  damp.connect(feedback);
  feedback.connect(delay);
  damp.connect(wet);
  wet.connect(out);

  const sing = (
    time: number,
    midi: number,
    duration: number,
    vowel: Vowel,
    peak: number,
    pan: number,
    options: { attack?: number; release?: number; vibrato?: number; send?: number } = {},
  ): void => {
    const freq = midiHz(midi);
    const attack = options.attack ?? 0.07;
    const release = options.release ?? 0.16;
    const vibDepth = options.vibrato ?? 16;
    const end = time + duration;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.exponentialRampToValueAtTime(peak, time + attack);
    env.gain.setValueAtTime(peak * 0.86, Math.max(time + attack + 0.02, end - 0.03));
    env.gain.exponentialRampToValueAtTime(0.0001, end + release);

    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    env.connect(panner);
    panner.connect(dry);
    if ((options.send ?? 0.2) > 0) {
      const send = ctx.createGain();
      send.gain.value = options.send ?? 0.2;
      env.connect(send);
      send.connect(delay);
    }

    const mix = ctx.createGain();
    mix.gain.value = 1;
    mix.connect(env);

    const formants = FORMANTS[vowel];
    const qs = [7, 9, 11];
    const gains = [1.25, 0.65, 0.3];
    const oscA = ctx.createOscillator();
    oscA.type = 'sawtooth';
    oscA.frequency.setValueAtTime(freq * 0.984, time);
    oscA.frequency.exponentialRampToValueAtTime(freq, time + 0.065);
    formants.forEach((f, index) => {
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = f;
      band.Q.value = qs[index];
      const g = ctx.createGain();
      g.gain.value = gains[index];
      oscA.connect(band);
      band.connect(g);
      g.connect(mix);
    });

    const body = ctx.createBiquadFilter();
    body.type = 'lowpass';
    body.frequency.value = 520;
    const bodyGain = ctx.createGain();
    bodyGain.gain.value = 0.32;
    oscA.connect(body);
    body.connect(bodyGain);
    bodyGain.connect(mix);

    const oscB = ctx.createOscillator();
    oscB.type = 'triangle';
    oscB.frequency.value = freq;
    oscB.detune.value = 6;
    const oscBGain = ctx.createGain();
    oscBGain.gain.value = 0.12;
    oscB.connect(oscBGain);
    oscBGain.connect(mix);

    const lfo = ctx.createOscillator();
    lfo.frequency.value = 5.15;
    const lfoGain = ctx.createGain();
    lfoGain.gain.setValueAtTime(0, time);
    lfoGain.gain.linearRampToValueAtTime(vibDepth, time + Math.min(0.35, duration * 0.5));
    lfo.connect(lfoGain);
    lfoGain.connect(oscA.detune);
    lfoGain.connect(oscB.detune);

    for (const osc of [oscA, oscB, lfo]) {
      osc.start(time);
      osc.stop(end + release + 0.05);
    }
  };

  const vowels: Vowel[] = ['ah', 'oh', 'oo', 'ee', 'ah', 'oh', 'ah', 'ee'];
  CHORDS.forEach((chord, chordIndex) => {
    const chordStart = chordIndex * CHORD_LEN;
    // Lead melody
    chord.melody.forEach((note, i) => {
      const t = chordStart + note.beat * BEAT;
      const duration = Math.max(0.16, note.len * BEAT - 0.04);
      sing(t, note.midi, duration, vowels[i % vowels.length], 0.3, 0, { send: 0.22 });
    });
    // Two soft "ooh" harmony voices per chord
    sing(chordStart + 0.04, chord.voicing[2] + 12, CHORD_LEN - 0.35, 'oo', 0.056, -0.42, {
      attack: 0.35,
      release: 0.45,
      vibrato: 9,
      send: 0.3,
    });
    sing(chordStart + 0.04, chord.voicing[4] + 7, CHORD_LEN - 0.35, 'oo', 0.044, 0.42, {
      attack: 0.45,
      release: 0.45,
      vibrato: 9,
      send: 0.3,
    });
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. Piano
// ─────────────────────────────────────────────────────────────────────────────
function buildPiano(ctx: OfflineAudioContext): void {
  const bus = ctx.createGain();
  bus.gain.value = 0.92;
  const tone = ctx.createBiquadFilter();
  tone.type = 'lowpass';
  tone.frequency.value = 4200;
  bus.connect(tone);
  tone.connect(ctx.destination);
  const rand = mulberry32(404);

  const note = (t: number, midi: number, peak: number, pan: number, duration: number): void => {
    const freq = midiHz(midi);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(peak, t + 0.006);
    env.gain.exponentialRampToValueAtTime(peak * 0.32, t + 0.22);
    env.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    env.connect(panner);
    panner.connect(bus);

    const partials: Array<[number, OscillatorType, number, number]> = [
      [1, 'sine', 0.7, 1],
      [2, 'sine', 0.22, 0.65],
      [3, 'triangle', 0.11, 0.45],
      [4.02, 'sine', 0.06, 0.32],
    ];
    for (const [ratio, type, level, decayFactor] of partials) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = freq * ratio;
      osc.detune.value = (rand() - 0.5) * 4;
      const g = ctx.createGain();
      g.gain.value = level;
      const partialEnv = ctx.createGain();
      partialEnv.gain.setValueAtTime(0.0001, t);
      partialEnv.gain.exponentialRampToValueAtTime(1, t + 0.006);
      partialEnv.gain.exponentialRampToValueAtTime(0.0001, t + duration * decayFactor + 0.2);
      osc.connect(g);
      g.connect(partialEnv);
      partialEnv.connect(env);
      osc.start(t);
      osc.stop(t + duration + 0.3);
    }
  };

  const arp = [0, 1, 2, 3, 4, 3, 2, 1, 0, 1, 2, 4, 3, 2, 1, 2];
  CHORDS.forEach((chord, chordIndex) => {
    const chordStart = chordIndex * CHORD_LEN;
    arp.forEach((noteIndex, step) => {
      if (step === 4 || step === 12) return; // breathe on beat 3
      const t = chordStart + step * EIGHTH;
      const midi = chord.voicing[noteIndex % chord.voicing.length] + 12;
      const accent = step % 4 === 0 ? 1 : 0.76;
      note(t, midi, 0.12 * accent, step % 2 === 0 ? -0.26 : 0.26, 1.5);
      if (step === 0) {
        // Left-hand root an octave below the voicing for weight
        note(t, chord.voicing[0], 0.1, 0.08, 2.4);
      }
    });
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. Acoustic guitar
// ─────────────────────────────────────────────────────────────────────────────
function buildAcousticGuitar(ctx: OfflineAudioContext): void {
  const bus = ctx.createGain();
  bus.gain.value = 0.95;
  bus.connect(ctx.destination);
  const rand = mulberry32(55);
  const cache = new Map<number, AudioBuffer>();
  const pick = (midi: number): AudioBuffer => {
    const cached = cache.get(midi);
    if (cached) return cached;
    const buffer = createPluckBuffer(ctx, midiHz(midi), 2.4, {
      brightness: 0.88,
      damping: 0.9958,
      seed: 500 + midi * 7,
    });
    cache.set(midi, buffer);
    return buffer;
  };
  const pickPattern = [0, 2, 1, 3, 2, 4, 1, 3, 0, 2, 1, 4, 3, 2, 1, 2];

  CHORDS.forEach((chord, chordIndex) => {
    const start = chordIndex * CHORD_LEN;
    // Full strums on beats 1 and 3, with a small roll across the strings.
    for (const beat of [0, 4]) {
      chord.voicing.forEach((midi, i) => {
        const t = start + beat * BEAT + i * 0.021;
        schedulePluck(ctx, bus, pick(midi + 12), t, 0.15 - i * 0.01, -0.32 + i * 0.09, 1.9, { lowpass: 3600 });
      });
    }
    // Fingerpicked off-beats
    [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4.5, 5, 5.5, 6, 6.5, 7, 7.5].forEach((beat, i) => {
      const midi = chord.voicing[pickPattern[i] % chord.voicing.length] + 12;
      const t = start + beat * BEAT;
      schedulePluck(ctx, bus, pick(midi), t, 0.095 + (rand() - 0.5) * 0.014, rand() * 0.5 - 0.1, 1.35, { lowpass: 3600 });
    });
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// 6. Electric guitar
// ─────────────────────────────────────────────────────────────────────────────
function buildElectricGuitar(ctx: OfflineAudioContext): void {
  const pre = ctx.createGain();
  pre.gain.value = 0.55;
  const shaper = ctx.createWaveShaper();
  shaper.curve = distortionCurve(3.6);
  shaper.oversample = '2x';
  const lowpass = ctx.createBiquadFilter();
  lowpass.type = 'lowpass';
  lowpass.frequency.value = 2050;
  lowpass.Q.value = 0.8;
  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.value = 115;
  const post = ctx.createGain();
  post.gain.value = 0.42;
  const panner = ctx.createStereoPanner();
  panner.pan.value = 0.3;
  pre.connect(shaper);
  shaper.connect(lowpass);
  lowpass.connect(highpass);
  highpass.connect(post);
  post.connect(panner);
  panner.connect(ctx.destination);

  const hits: Array<[number, number]> = [
    [0, 1],
    [0.75, 0.66],
    [1.5, 0.82],
    [2.25, 0.62],
    [3.0, 0.78],
    [3.5, 0.6],
    [4.0, 1],
    [4.75, 0.66],
    [5.5, 0.82],
    [6.25, 0.62],
    [7.0, 0.78],
    [7.5, 0.62],
  ];

  CHORDS.forEach((chord, chordIndex) => {
    const start = chordIndex * CHORD_LEN;
    const root = chord.bass + 24;
    const chordNotes = [root, root + 7, root + 12];
    hits.forEach(([beat, accent], hitIndex) => {
      const t = start + beat * BEAT;
      const sustain = hitIndex === 0 || hitIndex === 6 ? 0.34 : 0.19;
      chordNotes.forEach((midi, noteIndex) => {
        const freq = midiHz(midi);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, t);
        env.gain.exponentialRampToValueAtTime(0.075 * accent, t + 0.007);
        env.gain.exponentialRampToValueAtTime(0.0001, t + sustain + 0.1);
        env.connect(pre);
        for (const [type, detune] of [
          ['sawtooth', 5],
          ['square', -4],
        ] as Array<[OscillatorType, number]>) {
          const osc = ctx.createOscillator();
          osc.type = type;
          osc.frequency.value = freq;
          osc.detune.value = detune + noteIndex * 1.5;
          const g = ctx.createGain();
          g.gain.value = type === 'sawtooth' ? 0.6 : 0.3;
          osc.connect(g);
          g.connect(env);
          osc.start(t);
          osc.stop(t + sustain + 0.16);
        }
      });
    });
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// 7. Wind (brass / woodwind hybrid)
// ─────────────────────────────────────────────────────────────────────────────
function buildWind(ctx: OfflineAudioContext): void {
  const bus = ctx.createGain();
  bus.gain.value = 0.92;
  bus.connect(ctx.destination);
  const noise = makeNoiseBuffer(ctx, 5.2, 707);

  CHORDS.forEach((chord, chordIndex) => {
    const start = chordIndex * CHORD_LEN + 0.06;
    const duration = CHORD_LEN - 0.38;
    chord.wind.forEach((midi, voiceIndex) => {
      const freq = midiHz(midi);
      const peak = voiceIndex === 0 ? 0.105 : 0.08;
      const pan = voiceIndex === 0 ? -0.26 : 0.28;
      const env = ctx.createGain();
      asrEnv(env.gain, start, peak, 0.32, start + duration, 0.5);
      const panner = ctx.createStereoPanner();
      panner.pan.value = pan;
      env.connect(panner);
      panner.connect(bus);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = 0.8;
      filter.frequency.setValueAtTime(900, start);
      filter.frequency.linearRampToValueAtTime(1700, start + 0.7);
      filter.frequency.linearRampToValueAtTime(1200, start + duration);
      filter.connect(env);

      const lfo = ctx.createOscillator();
      lfo.frequency.value = 5.1 + voiceIndex * 0.18;
      const lfoGain = ctx.createGain();
      lfoGain.gain.setValueAtTime(0, start);
      lfoGain.gain.linearRampToValueAtTime(7, start + 0.6);
      lfo.connect(lfoGain);

      for (const [type, detune, level] of [
        ['sawtooth', 0, 0.55],
        ['triangle', 6, 0.45],
      ] as Array<[OscillatorType, number, number]>) {
        const osc = ctx.createOscillator();
        osc.type = type;
        osc.frequency.value = freq;
        osc.detune.value = detune;
        lfoGain.connect(osc.detune);
        const g = ctx.createGain();
        g.gain.value = level;
        osc.connect(g);
        g.connect(filter);
        osc.start(start);
        osc.stop(start + duration + 0.58);
      }
      lfo.start(start);
      lfo.stop(start + duration + 0.58);

      // Breathy air layer
      const breath = ctx.createBufferSource();
      breath.buffer = noise;
      breath.loop = true;
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = Math.min(5200, freq * 3.1);
      band.Q.value = 1.1;
      const breathEnv = ctx.createGain();
      asrEnv(breathEnv.gain, start, 0.024, 0.34, start + duration, 0.45);
      breath.connect(band);
      band.connect(breathEnv);
      breathEnv.connect(panner);
      breath.start(start, (chordIndex * 0.7 + voiceIndex * 0.4) % 4, duration + 0.5);
    });
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// 8. Pitched percussion (mallet / celesta)
// ─────────────────────────────────────────────────────────────────────────────
function buildPitchedPerc(ctx: OfflineAudioContext): void {
  const bus = ctx.createGain();
  bus.gain.value = 0.9;
  bus.connect(ctx.destination);

  const mallet = (t: number, midi: number, peak: number, pan: number, decay: number): void => {
    const freq = midiHz(midi);
    const carrier = ctx.createOscillator();
    carrier.type = 'sine';
    carrier.frequency.value = freq;
    const modulator = ctx.createOscillator();
    modulator.type = 'sine';
    modulator.frequency.value = freq * 4.0;
    const modGain = ctx.createGain();
    modGain.gain.setValueAtTime(freq * 1.7, t);
    modGain.gain.exponentialRampToValueAtTime(freq * 0.04, t + decay * 0.45);
    modulator.connect(modGain);
    modGain.connect(carrier.frequency);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(peak, t + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    carrier.connect(env);
    env.connect(panner);
    panner.connect(bus);

    const octave = ctx.createOscillator();
    octave.type = 'sine';
    octave.frequency.value = freq * 2;
    const octaveGain = ctx.createGain();
    expEnv(octaveGain.gain, t, peak * 0.22, 0.003, decay * 0.5);
    octave.connect(octaveGain);
    octaveGain.connect(panner);

    carrier.start(t);
    modulator.start(t);
    octave.start(t);
    carrier.stop(t + decay + 0.05);
    modulator.stop(t + decay + 0.05);
    octave.stop(t + decay + 0.05);
  };

  const pattern = [0, 2, 1, 3, 4, 2, 3, 1, 0, 2, 1, 3, 4, 3, 2, 1];
  CHORDS.forEach((chord, chordIndex) => {
    const start = chordIndex * CHORD_LEN;
    const scale = chord.voicing.map((m) => m + 12);
    pattern.forEach((scaleIndex, step) => {
      const t = start + step * EIGHTH;
      const accent = step % 4 === 0 ? 1 : step % 2 === 0 ? 0.82 : 0.66;
      mallet(t, scale[scaleIndex % scale.length], 0.082 * accent, step % 2 === 0 ? -0.38 : 0.38, step % 4 === 0 ? 0.85 : 0.55);
    });
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// 9. Keys (warm tremolo pad / electric piano)
// ─────────────────────────────────────────────────────────────────────────────
function buildKeys(ctx: OfflineAudioContext): void {
  const bus = ctx.createGain();
  bus.gain.value = 0.78;
  const lowpass = ctx.createBiquadFilter();
  lowpass.type = 'lowpass';
  lowpass.frequency.value = 1650;
  lowpass.Q.value = 0.6;
  bus.connect(lowpass);
  lowpass.connect(ctx.destination);

  const tremolo = ctx.createOscillator();
  tremolo.frequency.value = 4.6;
  const tremoloDepth = ctx.createGain();
  tremoloDepth.gain.value = 0.09;
  tremolo.connect(tremoloDepth);
  tremoloDepth.connect(bus.gain);
  tremolo.start(0);
  tremolo.stop(DEMO_DURATION);

  CHORDS.forEach((chord, chordIndex) => {
    for (let bar = 0; bar < 2; bar += 1) {
      const start = chordIndex * CHORD_LEN + bar * BAR;
      const holdEnd = start + BAR - 0.16;
      chord.keys.forEach((midi, noteIndex) => {
        const freq = midiHz(midi);
        const env = ctx.createGain();
        asrEnv(env.gain, start, 0.062, 0.1, holdEnd, 0.55);
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 1150;
        filter.Q.value = 0.7;
        filter.connect(env);
        env.connect(bus);

        for (const [detune, type] of [
          [-6, 'sawtooth'],
          [6, 'sawtooth'],
        ] as Array<[number, OscillatorType]>) {
          const osc = ctx.createOscillator();
          osc.type = type;
          osc.frequency.value = freq;
          osc.detune.value = detune + (noteIndex - 1.5) * 0.8;
          const g = ctx.createGain();
          g.gain.value = 0.5;
          osc.connect(g);
          g.connect(filter);
          osc.start(start);
          osc.stop(holdEnd + 0.62);
        }
        // A sine body keeps the keys warm rather than buzzy.
        const body = ctx.createOscillator();
        body.type = 'sine';
        body.frequency.value = freq;
        const bodyGain = ctx.createGain();
        bodyGain.gain.value = 0.34;
        body.connect(bodyGain);
        bodyGain.connect(filter);
        body.start(start);
        body.stop(holdEnd + 0.62);
      });
    }
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// 10. Sitar
// ─────────────────────────────────────────────────────────────────────────────
function buildSitar(ctx: OfflineAudioContext): void {
  const pre = ctx.createGain();
  pre.gain.value = 0.8;
  const shaper = ctx.createWaveShaper();
  shaper.curve = distortionCurve(1.7);
  shaper.oversample = '2x';
  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.value = 140;
  const lowpass = ctx.createBiquadFilter();
  lowpass.type = 'lowpass';
  lowpass.frequency.value = 4600;
  const panner = ctx.createStereoPanner();
  panner.pan.value = 0.16;
  pre.connect(shaper);
  shaper.connect(highpass);
  highpass.connect(lowpass);
  lowpass.connect(panner);
  panner.connect(ctx.destination);

  const times = [0, 0.5, 0.75, 1.5, 2, 2.5, 3.25, 3.5, 4, 4.5, 4.75, 5.5, 6, 6.5, 7.25, 7.5];
  const indices = [0, 1, 2, 1, 3, 2, 1, 0, 2, 3, 4, 3, 2, 1, 0, 1];
  CHORDS.forEach((chord, chordIndex) => {
    const start = chordIndex * CHORD_LEN;
    const drone = createPluckBuffer(ctx, midiHz(chord.bass + 12), CHORD_LEN, {
      brightness: 0.9,
      damping: 0.9972,
      seed: 900 + chordIndex,
      buzz: 0.35,
    });
    schedulePluck(ctx, pre, drone, start, 0.04, 0, CHORD_LEN - 0.15, { bendFrom: 0.97, bendTime: 0.12 });

    times.forEach((beat, i) => {
      const midi = chord.sitar[indices[i] % chord.sitar.length];
      const t = start + beat * BEAT;
      const buffer = createPluckBuffer(ctx, midiHz(midi), 1.9, {
        brightness: 0.93,
        damping: 0.9968,
        seed: 1200 + chordIndex * 37 + i * 11,
        buzz: 0.5,
      });
      schedulePluck(ctx, pre, buffer, t, beat % 1 === 0 ? 0.125 : 0.095, 0, 1.3, {
        bendFrom: 0.955,
        bendTime: 0.085,
      });
    });
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// 11. SFX (air, risers, sub drops, shimmer, foley)
// ─────────────────────────────────────────────────────────────────────────────
function buildSfx(ctx: OfflineAudioContext): void {
  const bus = ctx.createGain();
  bus.gain.value = 0.92;
  bus.connect(ctx.destination);
  const rand = mulberry32(77);

  // Continuous air bed
  const air = ctx.createBufferSource();
  air.buffer = makeNoiseBuffer(ctx, DEMO_DURATION, 808);
  const airLow = ctx.createBiquadFilter();
  airLow.type = 'lowpass';
  airLow.frequency.value = 520;
  const airHigh = ctx.createBiquadFilter();
  airHigh.type = 'highpass';
  airHigh.frequency.value = 90;
  const airGain = ctx.createGain();
  airGain.gain.setValueAtTime(0.0001, 0);
  airGain.gain.linearRampToValueAtTime(0.035, 0.8);
  airGain.gain.setValueAtTime(0.035, DEMO_DURATION - 0.8);
  airGain.gain.linearRampToValueAtTime(0.0001, DEMO_DURATION - 0.05);
  air.connect(airLow);
  airLow.connect(airHigh);
  airHigh.connect(airGain);
  airGain.connect(bus);
  air.start(0);

  // Sub drops at chord changes to add weight
  for (const t of [0, 5, 10, 15]) {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(90, t);
    osc.frequency.exponentialRampToValueAtTime(37, t + 0.45);
    const env = ctx.createGain();
    expEnv(env.gain, t, 0.22, 0.012, 0.5);
    osc.connect(env);
    env.connect(bus);
    osc.start(t);
    osc.stop(t + 0.6);
  }

  // Filtered-noise risers into each chord change
  const riser = (endTime: number, startTime: number, peak: number, panFrom: number, panTo: number): void => {
    const duration = endTime - startTime;
    const src = ctx.createBufferSource();
    src.buffer = makeNoiseBuffer(ctx, duration + 0.1, 820 + Math.floor(endTime * 13));
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.Q.value = 0.8;
    band.frequency.setValueAtTime(380, startTime);
    band.frequency.exponentialRampToValueAtTime(6200, endTime);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.exponentialRampToValueAtTime(peak, endTime - 0.04);
    env.gain.exponentialRampToValueAtTime(0.0001, endTime + 0.015);
    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(panFrom, startTime);
    panner.pan.linearRampToValueAtTime(panTo, endTime);
    src.connect(band);
    band.connect(env);
    env.connect(panner);
    panner.connect(bus);
    src.start(startTime);
    src.stop(endTime + 0.05);
  };
  riser(5, 4.05, 0.14, -0.65, 0.65);
  riser(10, 9.05, 0.15, 0.65, -0.65);
  riser(15, 14.05, 0.14, -0.65, 0.65);
  riser(19.96, 18.95, 0.13, 0.6, -0.5);
  // Opening sweep right at the top of the loop
  riser(1.1, 0.02, 0.12, -0.7, 0.7);

  // Shimmer pings
  const pings = [1318.5, 1760, 1567.98, 2093, 1174.66, 1760, 1396.91, 2349.32];
  pings.forEach((freq, i) => {
    const t = i * 2.5 + 0.12;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = freq;
    const env = ctx.createGain();
    expEnv(env.gain, t, 0.03, 0.005, 0.9);
    const panner = ctx.createStereoPanner();
    panner.pan.value = i % 2 === 0 ? -0.68 : 0.68;
    osc.connect(env);
    env.connect(panner);
    panner.connect(bus);
    osc.start(t);
    osc.stop(t + 1.1);
  });

  // Little foley ticks and breaths
  for (const [i, t] of [2.5, 3.75, 7.5, 8.75, 12.5, 13.75, 17.5, 18.75].entries()) {
    const src = ctx.createBufferSource();
    src.buffer = makeNoiseBuffer(ctx, 0.12, 900 + i);
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 2400 + rand() * 1800;
    band.Q.value = 2.4;
    const env = ctx.createGain();
    expEnv(env.gain, t, 0.07, 0.004, 0.07);
    const panner = ctx.createStereoPanner();
    panner.pan.value = i % 2 === 0 ? 0.55 : -0.55;
    src.connect(band);
    band.connect(env);
    env.connect(panner);
    panner.connect(bus);
    src.start(t);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 12. Strings
// ─────────────────────────────────────────────────────────────────────────────
function buildStrings(ctx: OfflineAudioContext): void {
  const bus = ctx.createGain();
  bus.gain.value = 0.92;
  bus.connect(ctx.destination);

  const vibrato = ctx.createOscillator();
  vibrato.frequency.value = 4.9;
  const vibratoDepth = ctx.createGain();
  vibratoDepth.gain.value = 4.5;
  vibrato.connect(vibratoDepth);
  vibrato.start(0);
  vibrato.stop(DEMO_DURATION);

  CHORDS.forEach((chord, chordIndex) => {
    const start = chordIndex * CHORD_LEN + 0.05;
    const duration = CHORD_LEN - 0.15;
    const holdEnd = start + duration - 0.1;
    chord.strings.forEach((midi, noteIndex) => {
      const freq = midiHz(midi);
      for (const [pan, detune, level] of [
        [-0.55, -7, 0.5],
        [0.55, 7, 0.5],
      ] as Array<[number, number, number]>) {
        const env = ctx.createGain();
        const peak = 0.047 * (noteIndex === 0 ? 1.15 : 1);
        env.gain.setValueAtTime(0.0001, start);
        env.gain.exponentialRampToValueAtTime(peak, start + 0.5);
        env.gain.setValueAtTime(peak * 0.86, Math.max(start + 0.5, holdEnd - 0.05));
        env.gain.exponentialRampToValueAtTime(0.0001, holdEnd + 0.55);
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 2250;
        filter.Q.value = 0.6;
        const panner = ctx.createStereoPanner();
        panner.pan.value = pan;
        filter.connect(env);
        env.connect(panner);
        panner.connect(bus);

        for (const [type, extra, gainLevel] of [
          ['sawtooth', 0, 0.62],
          ['triangle', 0, 0.38],
        ] as Array<[OscillatorType, number, number]>) {
          const osc = ctx.createOscillator();
          osc.type = type;
          osc.frequency.value = freq;
          osc.detune.value = detune + extra;
          vibratoDepth.connect(osc.detune);
          const g = ctx.createGain();
          g.gain.value = gainLevel * level * 2;
          osc.connect(g);
          g.connect(filter);
          osc.start(start);
          osc.stop(holdEnd + 0.62);
        }
      }
    });
  });
}

const BUILDERS: Record<StemName, (ctx: OfflineAudioContext) => void> = {
  drums: buildDrums,
  bass: buildBass,
  vocals: buildVocals,
  piano: buildPiano,
  ac_guitar: buildAcousticGuitar,
  e_guitar: buildElectricGuitar,
  wind: buildWind,
  pitched_perc: buildPitchedPerc,
  keys: buildKeys,
  sitar: buildSitar,
  sfx: buildSfx,
  strings: buildStrings,
};

function stemRms(buffer: AudioBuffer): number {
  let sum = 0;
  let count = 0;
  for (let c = 0; c < buffer.numberOfChannels; c += 1) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < data.length; i += 97) {
      sum += data[i] * data[i];
      count += 1;
    }
  }
  return 20 * Math.log10(Math.sqrt(sum / Math.max(1, count)) + 1e-9);
}

// After synthesis each stem is trimmed to a target RMS so the demo is balanced out of the box.
const DEMO_TARGET_RMS_DB: Record<StemName, number> = {
  drums: -20.5,
  bass: -21.5,
  vocals: -23.5,
  piano: -27.0,
  ac_guitar: -28.0,
  e_guitar: -27.5,
  wind: -26.5,
  pitched_perc: -27.5,
  keys: -25.5,
  sitar: -29.0,
  sfx: -28.0,
  strings: -25.5,
};

function calibrateStem(buffer: AudioBuffer, targetDb: number): { rawDb: number; trimDb: number; rmsDb: number; peak: number } {
  const rawDb = stemRms(buffer);
  let trimDb = Math.max(-12, Math.min(24, targetDb - rawDb));
  let gain = 10 ** (trimDb / 20);
  let peak = 0.0001;
  for (let c = 0; c < buffer.numberOfChannels; c += 1) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < data.length; i += 1) {
      const value = data[i] * gain;
      data[i] = value;
      const abs = Math.abs(value);
      if (abs > peak) peak = abs;
    }
  }
  if (peak > 0.96) {
    // Keep a little headroom so a single stem never clips before the mixer fader.
    const correction = 0.96 / peak;
    for (let c = 0; c < buffer.numberOfChannels; c += 1) {
      const data = buffer.getChannelData(c);
      for (let i = 0; i < data.length; i += 1) data[i] *= correction;
    }
    trimDb += 20 * Math.log10(correction);
    peak = 0.96;
  }
  return { rawDb, trimDb, rmsDb: stemRms(buffer), peak };
}

let cachedDemo: SessionData | null = null;
let cachedPromise: Promise<SessionData> | null = null;

export async function buildDemoSession(
  onProgress?: (label: string, fraction: number) => void,
  forceRebuild = false,
): Promise<SessionData> {
  if (cachedDemo && !forceRebuild) {
    onProgress?.('Demo session ready', 1);
    return cachedDemo;
  }
  if (cachedPromise && !forceRebuild) return cachedPromise;

  cachedPromise = (async () => {
    const started = performance.now();
    const buffers: Partial<Record<StemName, AudioBuffer>> = {};
    const peaks: SessionData['peaks'] = {};
    const frames = Math.round(SR * DEMO_DURATION);
    console.info('[deformer-studio] Rendering built-in demo session "Twelvefold Drive" (12 synthesized stems).');

    for (const [index, stem] of STEM_ORDER.entries()) {
      onProgress?.(`Shaping ${stem.replace('_', ' ')}`, index / STEM_ORDER.length);
      // Yield to the event loop so the loading animation can paint between renders.
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
      const ctx = new OfflineAudioContext(2, frames, SR);
      BUILDERS[stem](ctx);
      const buffer = await ctx.startRendering();
      const calibration = calibrateStem(buffer, DEMO_TARGET_RMS_DB[stem]);
      buffers[stem] = buffer;
      peaks[stem] = computePeaks(buffer, 1400);
      console.info(
        `[deformer-studio] Demo stem ready: ${stem} (raw ${calibration.rawDb.toFixed(1)} dBFS, trim ${calibration.trimDb >= 0 ? '+' : ''}${calibration.trimDb.toFixed(1)} dB → ${calibration.rmsDb.toFixed(1)} dBFS RMS, peak ${calibration.peak.toFixed(2)})`,
      );
    }

    const session: SessionData = {
      id: 'demo-twelvefold-drive',
      title: 'Twelvefold Drive',
      subtitle: 'Built-in demo session · 96 BPM · D minor',
      source: 'demo',
      modelLabel: 'Demo session',
      duration: DEMO_DURATION,
      sampleRate: SR,
      bpm: DEMO_BPM,
      musicalKey: 'D minor',
      stems: [...STEM_ORDER],
      buffers,
      peaks,
      createdAt: Date.now(),
    };
    cachedDemo = session;
    onProgress?.('Demo session ready', 1);
    console.info(`[deformer-studio] Demo session rendered in ${Math.round(performance.now() - started)} ms.`);
    return session;
  })();

  try {
    return await cachedPromise;
  } catch (error) {
    cachedPromise = null;
    console.error('[deformer-studio] Demo session synthesis failed.', error);
    throw error;
  }
}
