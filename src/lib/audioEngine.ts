import { STEM_ORDER } from '../data/stems';
import type { MixState, SessionData, StemName } from '../types';
import { clamp, semitonesToRate } from './format';

export interface AudioEngineEvents {
  onTransport?: (position: number, playing: boolean) => void;
  onMeters?: (levels: Record<StemName, number>, master: number) => void;
  onEnded?: () => void;
}

interface StemNodes {
  gain: GainNode;
  pan: StereoPannerNode;
  analyser: AnalyserNode;
}

const METER_FFT = 256;
const MIN_LOOP = 0.3;

function makeEmptyMeters(): Record<StemName, number> {
  return Object.fromEntries(STEM_ORDER.map((stem) => [stem, 0])) as Record<StemName, number>;
}

/**
 * One Web Audio transport for the whole 12-stem session.
 * All stem sources start on the same audio clock and share a playbackRate, so
 * they stay sample-aligned through seeking, rate changes, and loop points.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private session: SessionData | null = null;
  private mix: MixState | null = null;
  private masterGain: GainNode | null = null;
  private masterAnalyser: AnalyserNode | null = null;
  private nodes = new Map<StemName, StemNodes>();
  private sources = new Map<StemName, AudioBufferSourceNode>();

  private playing = false;
  private position = 0; // buffer seconds, valid while paused
  private anchorPos = 0;
  private anchorTime = 0;
  private anchorLoop = false;

  private speed = 1;
  private semitones = 0;
  private rateValue = 1;
  private loopEnabled = false;
  private loopStart = 0;
  private loopEnd = 0;
  private metronome = false;
  private bpm = 96;
  private lastBeat = -1;

  private raf = 0;
  private lastEmit = 0;
  private timeBuf = new Float32Array(METER_FFT);
  private events: AudioEngineEvents = {};

  setEvents(events: AudioEngineEvents): void {
    this.events = events;
  }

  getContext(): AudioContext | null {
    return this.ctx;
  }

  isPlaying(): boolean {
    return this.playing;
  }

  getRate(): number {
    return this.rateValue;
  }

  getPosition(): number {
    if (!this.session) return 0;
    if (!this.playing || !this.ctx) return this.position;
    const elapsed = Math.max(0, this.ctx.currentTime - this.anchorTime) * this.rateValue;
    if (this.anchorLoop) {
      const length = this.loopEnd - this.loopStart;
      const offset = (((this.anchorPos - this.loopStart + elapsed) % length) + length) % length;
      return this.loopStart + offset;
    }
    return Math.min(this.session.duration, this.anchorPos + elapsed);
  }

  private async ensureContext(): Promise<AudioContext> {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      console.info('[deformer-studio] AudioContext created at', this.ctx.sampleRate, 'Hz');
    }
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    return this.ctx;
  }

  async loadSession(session: SessionData, mix: MixState): Promise<void> {
    this.teardownGraph();
    this.session = session;
    this.mix = mix;
    this.speed = 1;
    this.semitones = 0;
    this.rateValue = 1;
    this.playing = false;
    this.position = 0;
    this.loopEnabled = false;
    this.loopStart = 0;
    this.loopEnd = session.duration;
    this.metronome = false;
    this.bpm = session.bpm;
    this.lastBeat = -1;

    // Build the graph even if the browser keeps the context suspended until the next gesture.
    // Nothing here awaits resume(), otherwise a suspended context would block the whole session from loading.
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      console.info('[deformer-studio] AudioContext created at', this.ctx.sampleRate, 'Hz');
    }
    const ctx = this.ctx;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch((error) => console.info('[deformer-studio] AudioContext will resume on the first Play gesture.', error));
    }
    this.buildGraph(ctx, session);
    this.applyMix();
    this.events.onTransport?.(this.position, false);
  }

  private buildGraph(ctx: AudioContext, session: SessionData): void {
    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 1;
    this.masterAnalyser = ctx.createAnalyser();
    this.masterAnalyser.fftSize = METER_FFT;
    this.masterAnalyser.smoothingTimeConstant = 0.5;
    this.masterGain.connect(this.masterAnalyser);
    this.masterAnalyser.connect(ctx.destination);

    for (const stem of STEM_ORDER) {
      const buffer = session.buffers[stem];
      if (!buffer) continue;
      const gain = ctx.createGain();
      const pan = ctx.createStereoPanner();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = METER_FFT;
      analyser.smoothingTimeConstant = 0.4;
      gain.gain.value = 0;
      pan.pan.value = 0;
      gain.connect(pan);
      pan.connect(analyser);
      analyser.connect(this.masterGain);
      this.nodes.set(stem, { gain, pan, analyser });
    }
  }

  private teardownGraph(): void {
    this.stopSources();
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    for (const node of this.nodes.values()) {
      node.gain.disconnect();
      node.pan.disconnect();
      node.analyser.disconnect();
    }
    this.nodes.clear();
    if (this.masterGain) this.masterGain.disconnect();
    if (this.masterAnalyser) this.masterAnalyser.disconnect();
    this.masterGain = null;
    this.masterAnalyser = null;
    this.playing = false;
  }

  close(): void {
    this.teardownGraph();
    if (this.ctx) {
      void this.ctx.close().catch((error) => console.warn('[deformer-studio] AudioContext close failed.', error));
      this.ctx = null;
    }
    this.session = null;
  }

  setMix(mix: MixState): void {
    this.mix = mix;
    this.applyMix();
  }

  private applyMix(): void {
    if (!this.ctx || !this.mix) return;
    const now = this.ctx.currentTime;
    const anySolo = STEM_ORDER.some((stem) => this.mix![stem].solo && !!this.session?.buffers[stem]);
    for (const [stem, nodes] of this.nodes) {
      const state = this.mix[stem];
      const audible = !state.muted && state.volume > 0.0005 && (!anySolo || state.solo);
      const target = audible ? state.volume : 0;
      nodes.gain.gain.setTargetAtTime(target, now, 0.012);
      nodes.pan.pan.setTargetAtTime(clamp(state.pan, -1, 1), now, 0.012);
    }
  }

  private stopSources(): void {
    for (const source of this.sources.values()) {
      try {
        source.stop();
      } catch (error) {
        console.debug('[deformer-studio] Source was already stopped.', error);
      }
      source.disconnect();
    }
    this.sources.clear();
  }

  private startSources(at: number): void {
    const ctx = this.ctx;
    const session = this.session;
    if (!ctx || !session) return;
    this.stopSources();
    const startAt = this.loopEnabled ? clamp(at, this.loopStart, Math.max(this.loopStart, this.loopEnd - 0.001)) : clamp(at, 0, Math.max(0, session.duration - 0.001));
    const when = ctx.currentTime + 0.025;
    this.anchorPos = startAt;
    this.anchorTime = when;
    this.anchorLoop = this.loopEnabled;

    for (const stem of STEM_ORDER) {
      const buffer = session.buffers[stem];
      const nodes = this.nodes.get(stem);
      if (!buffer || !nodes) continue;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = this.rateValue;
      if (this.loopEnabled) {
        source.loop = true;
        source.loopStart = this.loopStart;
        source.loopEnd = this.loopEnd;
      }
      source.connect(nodes.gain);
      source.start(when, Math.min(startAt, Math.max(0, buffer.duration - 0.001)));
      this.sources.set(stem, source);
    }
    this.lastBeat = -1;
  }

  async play(): Promise<void> {
    const session = this.session;
    if (!session) return;
    const ctx = await this.ensureContext();
    if (this.playing) return;

    let startAt = this.position;
    if (this.loopEnabled) {
      if (startAt < this.loopStart || startAt >= this.loopEnd - 0.01) startAt = this.loopStart;
    } else if (startAt >= session.duration - 0.01) {
      startAt = 0;
    }
    this.position = startAt;
    this.startSources(startAt);
    this.playing = true;
    this.emitTransport(true);
    this.startTicker();
    console.info('[deformer-studio] Playback started.', { at: startAt, rate: this.rateValue, ctxState: ctx.state });
  }

  pause(): void {
    if (!this.playing) return;
    const pos = this.getPosition();
    this.position = pos;
    this.playing = false;
    this.stopSources();
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.emitTransport(true);
    this.events.onMeters?.(makeEmptyMeters(), 0);
    console.info('[deformer-studio] Playback paused at', pos.toFixed(2));
  }

  toggle(): void {
    if (this.playing) this.pause();
    else void this.play();
  }

  seek(target: number): void {
    const session = this.session;
    if (!session) return;
    const pos = clamp(target, 0, session.duration);
    if (this.playing) {
      let startAt = pos;
      if (this.loopEnabled && (startAt < this.loopStart || startAt >= this.loopEnd - 0.01)) startAt = this.loopStart;
      this.position = startAt;
      this.startSources(startAt);
      this.emitTransport(true);
    } else {
      this.position = pos;
      this.emitTransport(false);
    }
  }

  rewind(): void {
    this.seek(0);
  }

  setRate(speed: number, semitones: number): void {
    const nextSpeed = clamp(speed, 0.4, 1.5);
    const nextSemi = clamp(semitones, -7, 7);
    const nextRate = clamp(nextSpeed * semitonesToRate(nextSemi), 0.25, 2.5);
    if (nextRate === this.rateValue && nextSpeed === this.speed && nextSemi === this.semitones) return;
    if (this.playing && this.ctx) {
      const current = this.getPosition();
      const now = this.ctx.currentTime;
      this.speed = nextSpeed;
      this.semitones = nextSemi;
      this.rateValue = nextRate;
      for (const source of this.sources.values()) source.playbackRate.setValueAtTime(nextRate, now);
      this.anchorPos = this.anchorLoop ? current : Math.min(current, this.session?.duration ?? current);
      if (this.anchorLoop) {
        if (this.anchorPos >= this.loopEnd) this.anchorPos = this.loopStart;
        if (this.anchorPos < this.loopStart) this.anchorPos = this.loopStart;
      }
      this.anchorTime = now;
    } else {
      this.speed = nextSpeed;
      this.semitones = nextSemi;
      this.rateValue = nextRate;
    }
    this.emitTransport(this.playing);
  }

  setLoop(enabled: boolean, start: number, end: number): void {
    const session = this.session;
    if (!session) return;
    const previous = this.playing ? this.getPosition() : this.position;
    const a = clamp(Math.min(start, end), 0, session.duration);
    const b = clamp(Math.max(start, end), 0, session.duration);
    const fixedStart = a;
    const fixedEnd = Math.max(b, Math.min(session.duration, a + MIN_LOOP));
    this.loopEnabled = enabled && fixedEnd - fixedStart >= MIN_LOOP * 0.9;
    this.loopStart = fixedStart;
    this.loopEnd = fixedEnd;

    if (this.playing) {
      let target = previous;
      if (this.loopEnabled && (target < this.loopStart || target >= this.loopEnd - 0.01)) target = this.loopStart;
      this.position = target;
      this.startSources(target);
    } else if (this.loopEnabled && (this.position < this.loopStart || this.position > this.loopEnd)) {
      this.position = this.loopStart;
    }
    this.emitTransport(this.playing);
  }

  setMetronome(enabled: boolean, bpm?: number): void {
    this.metronome = enabled;
    if (typeof bpm === 'number' && Number.isFinite(bpm)) this.bpm = clamp(bpm, 40, 240);
    this.lastBeat = -1;
  }

  private click(accent: boolean): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = accent ? 'triangle' : 'sine';
    osc.frequency.value = accent ? 1320 : 880;
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(accent ? 0.3 : 0.18, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.07);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };
  }

  private tick = (): void => {
    if (!this.playing) return;
    const pos = this.getPosition();
    this.position = pos;

    if (this.metronome) {
      const beatDuration = 60 / this.bpm;
      const beat = Math.floor((pos + 0.012) / beatDuration);
      if (beat !== this.lastBeat) {
        this.lastBeat = beat;
        this.click(beat % 4 === 0);
      }
    }

    this.emitTransport(true);
    this.emitMeters();

    if (!this.loopEnabled && this.session && pos >= this.session.duration - 0.005) {
      this.finishPlayback();
      return;
    }
    this.raf = requestAnimationFrame(this.tick);
  };

  private startTicker(): void {
    cancelAnimationFrame(this.raf);
    this.lastEmit = 0;
    this.raf = requestAnimationFrame(this.tick);
  }

  private finishPlayback(): void {
    const session = this.session;
    this.playing = false;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.stopSources();
    this.position = session?.duration ?? 0;
    this.emitTransport(true);
    this.events.onMeters?.(makeEmptyMeters(), 0);
    this.events.onEnded?.();
    console.info('[deformer-studio] Playback reached the end of the session.');
  }

  private emitTransport(force: boolean): void {
    const now = performance.now();
    if (!force && now - this.lastEmit < 28) return;
    this.lastEmit = now;
    this.events.onTransport?.(this.position, this.playing);
  }

  private emitMeters(): void {
    if (!this.ctx || !this.events.onMeters) return;
    const levels = makeEmptyMeters();
    for (const [stem, nodes] of this.nodes) {
      nodes.analyser.getFloatTimeDomainData(this.timeBuf);
      levels[stem] = rmsToMeter(this.timeBuf);
    }
    if (this.masterAnalyser) {
      this.masterAnalyser.getFloatTimeDomainData(this.timeBuf);
      this.events.onMeters(levels, rmsToMeter(this.timeBuf));
    }
  }
}

function rmsToMeter(samples: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < samples.length; i += 1) sum += samples[i] * samples[i];
  const rms = Math.sqrt(sum / samples.length);
  return clamp(rms * 5.2, 0, 1);
}
