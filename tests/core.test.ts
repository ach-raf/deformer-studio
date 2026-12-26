import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync } from 'fflate';
import { encodeWav, exportFilename, renderMixdown, renderStemPack, bytesToBase64 } from '../src/lib/wav';
import {
  clamp,
  formatBytes,
  formatTime,
  gainToDb,
  sanitizeFilename,
  semitonesToRate,
  transposeLabel,
} from '../src/lib/format';
import { normalizeEngineUrl } from '../src/lib/storage';
import { downloadPercent, downloadSummary, isDownloadActive } from '../src/lib/downloads';
import { buildActivityItems } from '../src/lib/activity';
import { isJobActive, jobStatusLabel, jobTimestamp, sortJobsByRecent } from '../src/lib/jobs';
import { estimateSeparation } from '../src/lib/eta';
import type { EngineJob, MixState, ModelDownloadState, SessionData, StemName } from '../src/types';

function fakeBuffer(samplesPerChannel: number[][], sampleRate = 1000): AudioBuffer {
  const channels = samplesPerChannel.map((data) => Float32Array.from(data));
  const length = channels[0].length;
  return {
    numberOfChannels: channels.length,
    length,
    sampleRate,
    duration: length / sampleRate,
    getChannelData: (channel: number) => channels[channel],
  } as unknown as AudioBuffer;
}

function readFloat(wav: Uint8Array, byteOffset: number): number {
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  return view.getFloat32(byteOffset, true);
}

function readInt16(wav: Uint8Array, byteOffset: number): number {
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  return view.getInt16(byteOffset, true);
}

function makeMix(overrides: Partial<Record<StemName, Partial<MixState[StemName]>>> = {}): MixState {
  const stems: StemName[] = [
    'drums', 'bass', 'vocals', 'piano', 'ac_guitar', 'e_guitar',
    'wind', 'pitched_perc', 'keys', 'sitar', 'sfx', 'strings',
  ];
  return Object.fromEntries(
    stems.map((stem) => [stem, { volume: 1, pan: 0, muted: false, solo: false, ...(overrides[stem] ?? {}) }]),
  ) as MixState;
}

function makeSession(buffers: Partial<Record<StemName, AudioBuffer>>, duration = 0.01, sampleRate = 1000): SessionData {
  return {
    id: 'test',
    title: 'Test Song / One',
    subtitle: '',
    source: 'demo',
    modelLabel: 'Demo session',
    duration,
    sampleRate,
    bpm: 100,
    musicalKey: '—',
    stems: Object.keys(buffers) as StemName[],
    buffers,
    peaks: {},
    createdAt: 0,
  };
}

describe('WAV encoder', () => {
  it('writes a valid 16-bit PCM RIFF header and little-endian samples', () => {
    const wav = encodeWav([Float32Array.from([0, 0.5, -0.5, 1, -1])], 44100, 16);
    const view = new DataView(wav.buffer);
    expect(String.fromCharCode(...wav.slice(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...wav.slice(8, 12))).toBe('WAVE');
    expect(String.fromCharCode(...wav.slice(12, 16))).toBe('fmt ');
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(1); // mono
    expect(view.getUint32(24, true)).toBe(44100);
    expect(view.getUint16(34, true)).toBe(16);
    expect(String.fromCharCode(...wav.slice(36, 40))).toBe('data');
    expect(view.getUint32(40, true)).toBe(10);
    expect(wav.length).toBe(44 + 10);
    expect(readInt16(wav, 44)).toBe(0);
    expect(readInt16(wav, 46)).toBe(Math.round(0.5 * 32767));
    expect(readInt16(wav, 48)).toBe(Math.round(-0.5 * 32767));
    expect(readInt16(wav, 50)).toBe(32767);
    expect(readInt16(wav, 52)).toBe(-32767);
  });

  it('writes 24-bit PCM with three bytes per sample', () => {
    const wav = encodeWav([Float32Array.from([0.5, -0.25])], 48000, 24);
    expect(wav.length).toBe(44 + 6);
    expect(readInt16(wav, 34)).toBe(24);
    const sample0 = wav[44] | (wav[45] << 8) | (wav[46] << 16);
    // 0.5 * 8388607 ≈ 4194304; sign bit is 0
    expect(sample0).toBe(Math.round(0.5 * 8388607));
    let sample1 = wav[47] | (wav[48] << 8) | (wav[49] << 16);
    if (sample1 & 0x800000) sample1 -= 0x1000000;
    expect(sample1).toBe(Math.round(-0.25 * 8388607));
  });

  it('writes 32-bit IEEE float WAVs', () => {
    const wav = encodeWav([Float32Array.from([0.25, -0.75]), Float32Array.from([1.25, -1.25])], 44100, 32);
    const view = new DataView(wav.buffer);
    expect(view.getUint16(20, true)).toBe(3); // IEEE float
    expect(view.getUint16(22, true)).toBe(2);
    expect(view.getUint16(32, true)).toBe(8); // block align
    expect(view.getUint16(34, true)).toBe(32);
    expect(readFloat(wav, 44)).toBeCloseTo(0.25, 6);
    expect(readFloat(wav, 48)).toBeCloseTo(1.25, 6);
    expect(readFloat(wav, 52)).toBeCloseTo(-0.75, 6);
    expect(readFloat(wav, 56)).toBeCloseTo(-1.25, 6);
  });

  it('rejects channels of different lengths and empty input', () => {
    expect(() => encodeWav([], 44100, 16)).toThrow(/at least one channel/);
    expect(() => encodeWav([Float32Array.from([0, 1]), Float32Array.from([0])], 44100, 16)).toThrow(/same frame count/);
  });
});

describe('mixdown and stem pack rendering', () => {
  it('mixes audible stems, respects mute and solo, and normalises when asked', () => {
    const session = makeSession({
      drums: fakeBuffer([Array(10).fill(0.2), Array(10).fill(0.2)]),
      bass: fakeBuffer([Array(10).fill(0.3), Array(10).fill(0.3)]),
    });
    const range = { start: 0, end: 0.01 };

    const both = renderMixdown(session, makeMix(), range, 32, false);
    expect(readFloat(both.bytes, 44)).toBeCloseTo(0.5, 5);
    expect(readFloat(both.bytes, 48)).toBeCloseTo(0.5, 5);

    const muted = renderMixdown(session, makeMix({ bass: { muted: true } }), range, 32, false);
    expect(readFloat(muted.bytes, 44)).toBeCloseTo(0.2, 5);

    const solo = renderMixdown(session, makeMix({ bass: { solo: true } }), range, 32, false);
    expect(readFloat(solo.bytes, 44)).toBeCloseTo(0.3, 5);

    const half = renderMixdown(session, makeMix({ drums: { volume: 0.5 } }), range, 32, false);
    expect(readFloat(half.bytes, 44)).toBeCloseTo(0.4, 5);

    const panned = renderMixdown(session, makeMix({ bass: { muted: true }, drums: { pan: -1 } }), range, 32, false);
    expect(readFloat(panned.bytes, 44)).toBeCloseTo(0.2, 5);
    expect(readFloat(panned.bytes, 48)).toBe(0);

    const quiet = makeSession({ drums: fakeBuffer([Array(10).fill(0.02), Array(10).fill(0.02)]) });
    const normalised = renderMixdown(quiet, makeMix(), range, 32, true);
    expect(readFloat(normalised.bytes, 44)).toBeCloseTo(0.891, 3);
  });

  it('clips samples that exceed full scale for fixed-point output', () => {
    const session = makeSession({ drums: fakeBuffer([Array(10).fill(2), Array(10).fill(-2)]) });
    const result = renderMixdown(session, makeMix(), { start: 0, end: 0.01 }, 16, false);
    expect(readInt16(result.bytes, 44)).toBe(32767);
    expect(readInt16(result.bytes, 46)).toBe(-32767);
  });

  it('builds a stem pack ZIP with one WAV per selected stem plus a session-info sheet', () => {
    const session = makeSession({
      drums: fakeBuffer([Array(10).fill(0.2), Array(10).fill(0.2)]),
      bass: fakeBuffer([Array(10).fill(0.3), Array(10).fill(0.3)]),
    });
    const pack = renderStemPack(session, makeMix(), ['drums', 'bass'], { start: 0, end: 0.01 }, 16);
    expect(pack.count).toBe(2);
    const files = unzipSync(pack.bytes);
    const names = Object.keys(files).sort();
    expect(names).toEqual(['Test Song One_bass.wav', 'Test Song One_drums.wav', 'Test Song One_session-info.txt']);
    const info = new TextDecoder().decode(files['Test Song One_session-info.txt']);
    expect(info).toContain('DeFormer Studio stem pack');
    expect(info).toContain('Built-in demo session (synthesized, not DeFormer output)');
    expect(files['Test Song One_drums.wav'].length).toBe(44 + 10 * 2 * 2);
    expect(files['Test Song One_bass.wav'].length).toBe(44 + 10 * 2 * 2);
    // Stem packs ignore mute/solo, keeping fader levels.
    const pack2 = renderStemPack(session, makeMix({ drums: { muted: true, solo: false } }), ['drums'], { start: 0, end: 0.01 }, 16);
    const files2 = unzipSync(pack2.bytes);
    const drumSamples = files2['Test Song One_drums.wav'];
    const first = new DataView(drumSamples.buffer, drumSamples.byteOffset).getInt16(44, true);
    expect(first).toBe(Math.round(0.2 * 32767));
  });
});

describe('formatting and utility helpers', () => {
  it('formats time as clock strings', () => {
    expect(formatTime(0)).toBe('0:00');
    expect(formatTime(65)).toBe('1:05');
    expect(formatTime(3661)).toBe('1:01:01');
    expect(formatTime(12.34, true)).toBe('0:12.3');
    expect(formatTime(-5)).toBe('0:00');
  });

  it('formats bytes, gain and semitones', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
    expect(gainToDb(1)).toBe('0.0 dB');
    expect(gainToDb(0.5)).toBe('−6.0 dB');
    expect(gainToDb(0)).toBe('−∞ dB');
    expect(semitonesToRate(12)).toBeCloseTo(2, 6);
    expect(semitonesToRate(0)).toBe(1);
    expect(transposeLabel(0)).toBe('Original key');
    expect(transposeLabel(-3)).toBe('−3 semitones');
    expect(transposeLabel(1)).toBe('+1 semitone');
  });

  it('sanitises file names, clamps numbers and normalises engine URLs', () => {
    expect(sanitizeFilename('My: Song / Take 2?.wav')).toBe('My Song Take 2');
    expect(sanitizeFilename('???')).toBe('deformer-session');
    expect(exportFilename({ title: 'A/B: Test' } as SessionData, 'mixdown')).toBe('A B Test - mixdown.wav');
    expect(clamp(5, 0, 1)).toBe(1);
    expect(clamp(-2, 0, 1)).toBe(0);
    expect(normalizeEngineUrl('127.0.0.1:8765/')).toBe('http://127.0.0.1:8765');
    expect(normalizeEngineUrl('https://engine.example/')).toBe('https://engine.example');
    expect(normalizeEngineUrl('   ')).toBe('http://127.0.0.1:8765');
  });

  it('encodes bytes as base64', () => {
    expect(bytesToBase64(Uint8Array.from([72, 105, 33]))).toBe('SGkh');
  });
});

function makeJob(patch: Partial<EngineJob> & { id: string }): EngineJob {
  return {
    status: 'done',
    stage: 'Done',
    progress: 100,
    filename: `${patch.id}.mp3`,
    title: patch.id,
    model: 'deformer_s',
    model_label: 'DeFormer-S',
    created_at: 1000,
    ...patch,
  };
}

describe('saved takes helpers', () => {
  it('orders jobs by finish time, falling back to creation time, without mutating the input', () => {
    const jobs = [
      makeJob({ id: 'old', created_at: 100, finished_at: 200 }),
      makeJob({ id: 'new', created_at: 900, finished_at: 950 }),
      makeJob({ id: 'running', created_at: 800, status: 'separating', stage: 'Separating', progress: 40.4 }),
    ];
    const sorted = sortJobsByRecent(jobs);
    expect(sorted.map((job) => job.id)).toEqual(['new', 'running', 'old']);
    expect(jobs.map((job) => job.id)).toEqual(['old', 'new', 'running']);
    expect(jobTimestamp(sorted[0])).toBe(950_000);
  });

  it('labels job states for chips and flags active work', () => {
    expect(jobStatusLabel(makeJob({ id: 'done' }))).toBe('Ready');
    expect(jobStatusLabel(makeJob({ id: 'err', status: 'error' }))).toBe('Failed');
    expect(jobStatusLabel(makeJob({ id: 'stop', status: 'cancelled' }))).toBe('Cancelled');
    expect(jobStatusLabel(makeJob({ id: 'run', status: 'separating', stage: 'Separating', progress: 41.6 }))).toBe('Separating · 42%');
    expect(isJobActive(makeJob({ id: 'q', status: 'queued' }))).toBe(true);
    expect(isJobActive(makeJob({ id: 'done' }))).toBe(false);
  });
});

describe('separation ETA estimator', () => {
  const marks = (entries: Array<[number, number]>) => entries.map(([done, at]) => ({ done, at }));

  it('only estimates while a job is separating', () => {
    expect(estimateSeparation(null, 1000)).toBeNull();
    expect(estimateSeparation(makeJob({ id: 'q', status: 'queued' }), 1000)).toBeNull();
    expect(
      estimateSeparation(
        makeJob({ id: 'l', status: 'loading', windows_total: 10, windows_done: 0, window_timeline: marks([[0, 1000]]) }),
        1000,
      ),
    ).toBeNull();
    expect(
      estimateSeparation(
        makeJob({ id: 'f', status: 'finalizing', windows_total: 10, windows_done: 10, window_timeline: marks([[0, 1000]]) }),
        1020,
      ),
    ).toBeNull();
  });

  it('waits for the first completed window instead of inventing an estimate', () => {
    const job = makeJob({
      id: 'j',
      status: 'separating',
      windows_total: 106,
      windows_done: 0,
      stage: 'Separating · window 0 of 106',
      progress: 6,
      window_timeline: marks([[0, 1000]]),
    });
    expect(estimateSeparation(job, 1002)).toEqual({ kind: 'measuring' });
    expect(estimateSeparation(makeJob({ id: 'old', status: 'separating', windows_total: 106, windows_done: 1 }), 1002)).toEqual({
      kind: 'measuring',
    });
  });

  it('measures from the first separation mark and excludes upload and startup time', () => {
    // 3 min 33 s song = 106 windows at 2.8 s each; the job was created/started long before separating.
    const job = makeJob({
      id: 'j',
      status: 'separating',
      windows_total: 106,
      windows_done: 1,
      created_at: 100,
      started_at: 100,
      window_timeline: marks([[0, 1000], [1, 1002.8]]),
    });
    const estimate = estimateSeparation(job, 1002.8);
    expect(estimate?.kind).toBe('running');
    if (estimate?.kind === 'running') {
      expect(estimate.secondsPerWindow).toBeCloseTo(2.8, 6);
      expect(estimate.secondsLeft).toBeCloseTo(294, 6);
      expect(estimate.windowsLeft).toBe(105);
    }
    const ticking = estimateSeparation(job, 1004.8);
    expect(ticking?.kind).toBe('running');
    if (ticking?.kind === 'running') expect(ticking.secondsLeft).toBeCloseTo(292, 6);
  });

  it('uses the latest completed windows so a real slowdown is reflected', () => {
    // 8 windows at 2 s each, then 8 windows at 4 s each.
    const timeline = marks(Array.from({ length: 17 }, (_, done) => [done, done <= 8 ? done * 2 : 16 + (done - 8) * 4] as [number, number]));
    const job = makeJob({ id: 'j', status: 'separating', windows_total: 40, windows_done: 16, window_timeline: timeline });
    expect(estimateSeparation(job, 48)).toEqual({
      kind: 'running',
      secondsLeft: 96,
      secondsPerWindow: 4,
      windowsLeft: 24,
    });
  });

  it('handles batches that complete several windows at once', () => {
    const job = makeJob({
      id: 'j',
      status: 'separating',
      batch_size: 4,
      windows_total: 12,
      windows_done: 8,
      window_timeline: marks([[0, 10], [4, 21.2], [8, 32.4]]),
    });
    const estimate = estimateSeparation(job, 32.4);
    expect(estimate?.kind).toBe('running');
    if (estimate?.kind === 'running') {
      expect(estimate.secondsPerWindow).toBeCloseTo(2.8, 6);
      expect(estimate.windowsLeft).toBe(4);
      expect(estimate.secondsLeft).toBeCloseTo(11.2, 6);
    }
  });

  it('reports an overdue state instead of counting below zero when a window overruns', () => {
    const job = makeJob({
      id: 'j',
      status: 'separating',
      windows_total: 10,
      windows_done: 1,
      window_timeline: marks([[0, 1000], [1, 1002.8]]),
    });
    const estimate = estimateSeparation(job, 1100);
    expect(estimate?.kind).toBe('overdue');
    if (estimate?.kind === 'overdue') {
      expect(estimate.secondsPerWindow).toBeCloseTo(2.8, 6);
      expect(estimate.windowsLeft).toBe(9);
    }
  });
});

function makeDownload(patch: Partial<ModelDownloadState>): ModelDownloadState {
  return {
    id: 'deformer_s',
    file: 'deformer_s.pt',
    label: 'DeFormer-S',
    status: 'idle',
    progress: 0,
    ...patch,
  };
}

describe('checkpoint download helpers', () => {
  it('treats queued, downloading and verifying as active states', () => {
    expect(isDownloadActive(makeDownload({ status: 'downloading' }))).toBe(true);
    expect(isDownloadActive(makeDownload({ status: 'verifying' }))).toBe(true);
    expect(isDownloadActive(makeDownload({ status: 'idle' }))).toBe(false);
    expect(isDownloadActive(makeDownload({ status: 'error' }))).toBe(false);
    expect(isDownloadActive(null)).toBe(false);
  });

  it('rounds and clamps progress, with installed pinned at 100', () => {
    expect(downloadPercent(makeDownload({ status: 'downloading', progress: 42.6 }))).toBe(43);
    expect(downloadPercent(makeDownload({ status: 'downloading', progress: 140 }))).toBe(100);
    expect(downloadPercent(makeDownload({ status: 'downloading', progress: -3 }))).toBe(0);
    expect(downloadPercent(makeDownload({ status: 'installed', progress: 0 }))).toBe(100);
    expect(downloadPercent(undefined)).toBe(0);
  });

  it('summarises each download state for the UI', () => {
    expect(downloadSummary(makeDownload({ status: 'downloading', progress: 50, downloaded_bytes: 1024 * 1024 * 291, total_bytes: 1024 * 1024 * 582 }))).toBe(
      '50% · 291 MB of 582 MB',
    );
    expect(downloadSummary(makeDownload({ status: 'downloading', progress: 12, downloaded_bytes: 2048 }))).toBe('12% · 2.0 KB');
    expect(downloadSummary(makeDownload({ status: 'verifying', progress: 100 }))).toBe('Verifying checksum…');
    expect(downloadSummary(makeDownload({ status: 'installed', progress: 100 }))).toBe('Installed');
    expect(downloadSummary(makeDownload({ status: 'error', error: 'Checksum mismatch' }))).toBe('Download failed: Checksum mismatch');
    expect(downloadSummary(makeDownload({ status: 'cancelled' }))).toBe('Download cancelled');
    expect(downloadSummary(undefined, 582 * 1024 * 1024)).toBe('582 MB');
  });
});

describe('activity strip model', () => {
  const base = {
    processing: null,
    setupStatus: null,
    engineStarting: false,
    engineMessage: null,
    engineState: 'online' as const,
    modelDownloads: {},
  };

  it('is empty when nothing is running', () => {
    expect(buildActivityItems(base)).toEqual([]);
  });

  it('describes first-run setup and legacy cleanup progress', () => {
    const items = buildActivityItems({
      ...base,
      engineState: 'offline',
      setupStatus: {
        state: 'installing',
        stage: 'cleanup',
        message: 'Removing old Python/PyTorch engine files (4120 MB)...',
        progress: 4,
      },
    });
    expect(items).toHaveLength(1);
    expect(items[0].label).toBe('Cleaning old engine files');
    expect(items[0].detail).toContain('4120 MB');
    expect(items[0].percent).toBe(4);
    expect(items[0].actions[0]).toEqual({ kind: 'open-engine', label: 'Engine' });
  });

  it('shows active checkpoint downloads with a cancel action', () => {
    const items = buildActivityItems({
      ...base,
      modelDownloads: {
        deformer_m: makeDownload({
          id: 'deformer_m',
          label: 'DeFormer-M',
          status: 'downloading',
          progress: 42.6,
          downloaded_bytes: 247_463_936,
          total_bytes: 582_000_000,
        }),
        deformer_s: makeDownload({ status: 'installed', progress: 100 }),
      },
    });
    expect(items).toHaveLength(1);
    expect(items[0].label).toBe('Downloading DeFormer-M');
    expect(items[0].percent).toBe(43);
    expect(items[0].actions.map((action) => action.kind)).toEqual(['open-engine', 'cancel-download']);
  });

  it('surfaces the one-time CUDA runtime download with its own percent', () => {
    const job = makeJob({ id: 'j1', status: 'loading', stage: 'Downloading CUDA runtime · cuDNN 44 / 732 MiB', progress: 2.8 });
    job.download = {
      kind: 'cuda',
      label: 'cuDNN',
      action: 'downloading',
      progress: 36.2,
      detail: '264 / 732 MiB',
    };
    const items = buildActivityItems({
      ...base,
      processing: { phase: 'job', sourceName: 'song.wav', startedAt: 0, uploadProgress: 1, job },
    });
    expect(items).toHaveLength(1);
    expect(items[0].label).toBe('Downloading CUDA runtime · cuDNN');
    expect(items[0].detail).toContain('264 / 732 MiB');
    expect(items[0].detail).toContain('one-time');
    expect(items[0].percent).toBe(36);
    expect(items[0].actions.map((action) => action.kind)).toEqual(['open-mix']);
  });

  it('shows a running separation with view and cancel actions', () => {
    const job = makeJob({ id: 'j2', status: 'separating', stage: 'Separating · window 5 of 20', progress: 27.5, windows_total: 20, windows_done: 5 });
    const items = buildActivityItems({
      ...base,
      processing: { phase: 'job', sourceName: 'song.wav', startedAt: 0, uploadProgress: 1, job },
    });
    expect(items).toHaveLength(1);
    expect(items[0].label).toBe('Separating stems');
    expect(items[0].percent).toBe(28);
    expect(items[0].actions.map((action) => action.kind)).toEqual(['open-mix', 'cancel-job']);
  });

  it('nudges an existing install to update to the Rust engine when offline', () => {
    const items = buildActivityItems({
      ...base,
      engineState: 'offline',
      engineMessage: 'Engine update needed: click Start engine to switch to the fast Rust CUDA engine.',
    });
    expect(items).toHaveLength(1);
    expect(items[0].kind).toBe('notice');
    expect(items[0].label).toBe('Engine update ready');
    expect(items[0].actions[0]).toEqual({ kind: 'open-engine', label: 'Update in Engine' });
  });
});

describe('PowerShell scripts', () => {
  it('are ASCII or UTF-8 with BOM so Windows PowerShell 5.1 parses them the same way', () => {
    // Windows PowerShell 5.1 reads BOM-less .ps1 files as ANSI; a UTF-8 em dash turns into
    // a smart quote and breaks parsing before the script can write setup-status.json.
    const dir = join(process.cwd(), 'scripts');
    const scripts = readdirSync(dir).filter((name) => name.endsWith('.ps1'));
    expect(scripts.length).toBeGreaterThan(0);
    for (const name of scripts) {
      const bytes = readFileSync(join(dir, name));
      const hasBom = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
      const body = hasBom ? bytes.subarray(3) : bytes;
      const nonAscii = [...body].filter((byte) => byte > 0x7f).length;
      expect(
        nonAscii === 0 || hasBom,
        `scripts/${name} contains non-ASCII bytes without a UTF-8 BOM; Windows PowerShell 5.1 will misread it`,
      ).toBe(true);
    }
  });
});
