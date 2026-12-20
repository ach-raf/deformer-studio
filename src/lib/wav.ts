import { zipSync } from 'fflate';
import { STEM_ORDER, STEMS } from '../data/stems';
import type { MixState, SessionData, StemName } from '../types';
import { sanitizeFilename } from './format';

export type WavBitDepth = 16 | 24 | 32;

export interface TimeRange {
  start: number;
  end: number;
}

export interface EncodeResult {
  blob: Blob;
  bytes: Uint8Array;
  sampleRate: number;
  frames: number;
  channels: number;
}

/** Encode interleaved-or-planar float channels as a RIFF/WAVE file. 32-bit means IEEE float. */
export function encodeWav(channels: Float32Array[], sampleRate: number, bitDepth: WavBitDepth): Uint8Array {
  const channelCount = channels.length;
  if (channelCount === 0) throw new Error('encodeWav needs at least one channel.');
  const frames = channels[0].length;
  for (const channel of channels) {
    if (channel.length !== frames) throw new Error('All channels must have the same frame count.');
  }
  const bytesPerSample = bitDepth === 16 ? 2 : bitDepth === 24 ? 3 : 4;
  const isFloat = bitDepth === 32;
  const dataSize = frames * channelCount * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, isFloat ? 3 : 1, true);
  view.setUint16(22, channelCount, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channelCount * bytesPerSample, true);
  view.setUint16(32, channelCount * bytesPerSample, true);
  view.setUint16(34, bitDepth, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  const out = new Uint8Array(buffer);
  let offset = 44;
  for (let i = 0; i < frames; i += 1) {
    for (let c = 0; c < channelCount; c += 1) {
      const raw = channels[c][i];
      // 32-bit float WAVs keep values above 0 dBFS so headroom survives; integer PCM clips at full scale.
      const sample = isFloat ? (Number.isFinite(raw) ? raw : 0) : clampSample(raw, -1, 1);
      if (bitDepth === 16) {
        const v = Math.round(sample * 32767);
        view.setInt16(offset, v, true);
        offset += 2;
      } else if (bitDepth === 24) {
        const v = Math.max(-8388608, Math.min(8388607, Math.round(sample * 8388607)));
        out[offset] = v & 0xff;
        out[offset + 1] = (v >> 8) & 0xff;
        out[offset + 2] = (v >> 16) & 0xff;
        offset += 3;
      } else {
        view.setFloat32(offset, sample, true);
        offset += 4;
      }
    }
  }
  return out;
}

function clampSample(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
}

export function resolveRange(session: SessionData, range: 'full' | 'loop', loop: TimeRange): TimeRange {
  if (range === 'full') return { start: 0, end: session.duration };
  const start = Math.max(0, Math.min(loop.start, session.duration));
  const end = Math.max(start + 0.05, Math.min(loop.end, session.duration));
  return { start, end };
}

function isAudible(mix: MixState, stem: StemName, anySolo: boolean): boolean {
  const state = mix[stem];
  return !state.muted && state.volume > 0.0005 && (!anySolo || state.solo);
}

function channelData(buffer: AudioBuffer): [Float32Array, Float32Array] {
  if (buffer.numberOfChannels === 1) {
    const mono = buffer.getChannelData(0);
    return [mono, mono];
  }
  return [buffer.getChannelData(0), buffer.getChannelData(1)];
}

/** Balance-style pan gains: 0 = centred, -1 = left only, +1 = right only. */
function panGains(pan: number): [number, number] {
  const p = Math.max(-1, Math.min(1, pan));
  return [p > 0 ? 1 - p : 1, p < 0 ? 1 + p : 1];
}

function sliceChannels(
  buffer: AudioBuffer,
  range: TimeRange,
  gain: number,
  pan: number,
): [Float32Array, Float32Array] {
  const sampleRate = buffer.sampleRate;
  const startFrame = Math.max(0, Math.min(buffer.length, Math.floor(range.start * sampleRate)));
  const endFrame = Math.max(startFrame, Math.min(buffer.length, Math.ceil(range.end * sampleRate)));
  const frames = endFrame - startFrame;
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  const [srcL, srcR] = channelData(buffer);
  const [gl, gr] = panGains(pan);
  const lg = gain * gl;
  const rg = gain * gr;
  for (let i = 0; i < frames; i += 1) {
    left[i] = srcL[startFrame + i] * lg;
    right[i] = srcR[startFrame + i] * rg;
  }
  return [left, right];
}

function peakOf(channels: Float32Array[]): number {
  let peak = 0;
  for (const channel of channels) {
    for (let i = 0; i < channel.length; i += 1) {
      const v = Math.abs(channel[i]);
      if (v > peak) peak = v;
    }
  }
  return peak;
}

function normalizeTo(channels: Float32Array[], targetPeak: number): void {
  const peak = peakOf(channels);
  if (peak <= 0.000001) return;
  const factor = targetPeak / peak;
  if (Math.abs(factor - 1) < 0.001) return;
  for (const channel of channels) {
    for (let i = 0; i < channel.length; i += 1) channel[i] *= factor;
  }
}

function toBlob(bytes: Uint8Array): Blob {
  // Slice to get a plain ArrayBuffer-backed view for Blob's TypeScript signature.
  return new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], { type: 'audio/wav' });
}

/** Mix the audible stems in the browser, matching the current faders, pans, mutes and solos. */
export function renderMixdown(
  session: SessionData,
  mix: MixState,
  range: TimeRange,
  bitDepth: WavBitDepth,
  normalize: boolean,
): EncodeResult {
  const sampleRate = session.sampleRate;
  const frames = Math.max(1, Math.ceil((range.end - range.start) * sampleRate));
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  const anySolo = STEM_ORDER.some((stem) => mix[stem].solo && !!session.buffers[stem]);

  for (const stem of STEM_ORDER) {
    const buffer = session.buffers[stem];
    if (!buffer || !isAudible(mix, stem, anySolo)) continue;
    const state = mix[stem];
    const [partL, partR] = sliceChannels(buffer, range, state.volume, state.pan);
    const count = Math.min(frames, partL.length);
    for (let i = 0; i < count; i += 1) {
      left[i] += partL[i];
      right[i] += partR[i];
    }
  }

  if (normalize) normalizeTo([left, right], 0.891); // -1 dBFS
  const bytes = encodeWav([left, right], sampleRate, bitDepth);
  return { blob: toBlob(bytes), bytes, sampleRate, frames, channels: 2 };
}

/** Render one stem at the current fader/pan settings (no normalisation unless it would clip the encoder). */
export function renderStem(
  session: SessionData,
  stem: StemName,
  mix: MixState,
  range: TimeRange,
  bitDepth: WavBitDepth,
): EncodeResult {
  const buffer = session.buffers[stem];
  if (!buffer) throw new Error(`No audio buffer for stem "${stem}".`);
  const state = mix[stem];
  const [left, right] = sliceChannels(buffer, range, state.volume, state.pan);
  const bytes = encodeWav([left, right], buffer.sampleRate, bitDepth);
  return { blob: toBlob(bytes), bytes, sampleRate: buffer.sampleRate, frames: left.length, channels: 2 };
}

export function exportFilename(session: SessionData, suffix: string, ext = 'wav'): string {
  const base = sanitizeFilename(session.title);
  return `${base} - ${suffix}.${ext}`;
}

/** Build a DAW-ready zip with one WAV per selected stem plus a short session-info sheet. */
export function renderStemPack(
  session: SessionData,
  mix: MixState,
  stems: StemName[],
  range: TimeRange,
  bitDepth: WavBitDepth,
): { blob: Blob; bytes: Uint8Array; count: number } {
  const entries: Record<string, Uint8Array> = {};
  const base = sanitizeFilename(session.title);
  const used = stems.filter((stem) => !!session.buffers[stem]);
  for (const stem of used) {
    const result = renderStem(session, stem, mix, range, bitDepth);
    entries[`${base}_${stem}.wav`] = result.bytes;
  }
  const lines = [
    `DeFormer Studio stem pack`,
    `Session: ${session.title}`,
    `Source: ${session.source === 'demo' ? 'Built-in demo session (synthesized, not DeFormer output)' : `DeFormer · ${session.modelLabel}`}`,
    `Exported: ${new Date().toISOString()}`,
    `Range: ${range.start.toFixed(2)}s – ${range.end.toFixed(2)}s`,
    `Format: WAV ${bitDepth === 32 ? '32-bit float' : `${bitDepth}-bit PCM`}, ${session.sampleRate} Hz`,
    `Faders/pans applied: yes; muting/soloing ignored for stems`,
    '',
    'Stems:',
    ...used.map((stem) => `- ${stem} (${STEMS[stem].label})`),
    '',
    'DeFormer: https://github.com/facebookresearch/DeFormer · weights CC-BY-NC 4.0',
  ];
  entries[`${base}_session-info.txt`] = new TextEncoder().encode(lines.join('\n'));
  const bytes = zipSync(entries, { level: 0 });
  const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
    type: 'application/zip',
  });
  return { blob, bytes, count: used.length };
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  console.info('[deformer-studio] Download triggered in browser.', { filename, bytes: blob.size });
}

/** Convert bytes to base64 in chunks; used by the Tauri native save bridge. */
export function bytesToBase64(bytes: Uint8Array): string {
  const chunk = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunk) {
    const slice = bytes.subarray(i, Math.min(bytes.length, i + chunk));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}
