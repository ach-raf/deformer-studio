export type StemName =
  | 'drums'
  | 'bass'
  | 'vocals'
  | 'piano'
  | 'ac_guitar'
  | 'e_guitar'
  | 'wind'
  | 'pitched_perc'
  | 'keys'
  | 'sitar'
  | 'sfx'
  | 'strings';

export type EngineModelId = 'deformer_m' | 'deformer_s' | 'deformer_paper' | 'deformer_paper_adv';

export interface StemMixState {
  volume: number; // 0..1.5 linear gain
  pan: number; // -1..1
  muted: boolean;
  solo: boolean;
}

export type MixState = Record<StemName, StemMixState>;

/** Live meter feed from the audio engine: per-stem levels and the master level, both 0..1. */
export type MeterSubscriber = (levels: Record<StemName, number>, master: number) => void;

export interface StemPeaks {
  min: Float32Array;
  max: Float32Array;
}

export interface SessionData {
  id: string;
  title: string;
  subtitle: string;
  source: 'demo' | 'deformer';
  modelLabel: string;
  duration: number;
  sampleRate: number;
  bpm: number;
  musicalKey: string;
  stems: StemName[];
  buffers: Partial<Record<StemName, AudioBuffer>>;
  peaks: Partial<Record<StemName, StemPeaks>>;
  jobId?: string;
  fileName?: string;
  createdAt: number;
}

export interface TransportState {
  playing: boolean;
  position: number; // buffer seconds
  loopEnabled: boolean;
  loopStart: number;
  loopEnd: number;
  rate: number; // combined speed * transpose factor
  speed: number; // tape speed multiplier
  semitones: number; // transpose in semitones (also moves with playbackRate)
  metronome: boolean;
}

export interface ExportOptions {
  scope: 'mix' | 'stems';
  bitDepth: 16 | 24 | 32;
  range: 'full' | 'loop';
  selected: StemName[];
  normalize: boolean;
}

export interface EngineModelInfo {
  id: EngineModelId;
  file: string;
  label: string;
  available: boolean;
  size_bytes?: number;
}

export type ModelDownloadStatus = 'idle' | 'queued' | 'downloading' | 'verifying' | 'installed' | 'error' | 'cancelled';

/** One checkpoint's download state as reported by the local engine (`/api/models/downloads`). */
export interface ModelDownloadState {
  id: EngineModelId;
  file: string;
  label: string;
  status: ModelDownloadStatus;
  progress: number; // 0..100
  downloaded_bytes?: number;
  total_bytes?: number | null;
  error?: string | null;
  started_at?: number | null;
  finished_at?: number | null;
}

export interface EngineHealth {
  status: 'ok';
  version: string;
  backend?: string;
  device: 'cuda' | 'cpu';
  gpu: string | null;
  vram_gb?: number | null;
  /** Rust engine version label, e.g. "deformer 0.1.1-rc.5". */
  runtime: string;
  /** CUDA runtime version label the Rust engine uses, e.g. "12.1 / cuDNN 9.1". */
  cuda: string | null;
  ffmpeg: boolean;
  stems: StemName[];
  allowed_origins?: string[];
  setup: {
    checkpoints_dir: string;
    data_dir: string;
    install?: string;
    start?: string;
    engine_binary?: string | null;
    engine_version?: string | null;
    cuda_ready?: boolean;
    cuda_cache_dir?: string;
  };
  models: EngineModelInfo[];
}

export type JobStatus = 'queued' | 'loading' | 'separating' | 'finalizing' | 'done' | 'error' | 'cancelled';

/** One-time NVIDIA CUDA runtime download reported by the Rust engine during a job. */
export interface EngineDownloadInfo {
  kind: string;
  label: string;
  action: 'downloading' | 'installing' | 'waiting';
  downloaded_bytes?: number | null;
  total_bytes?: number | null;
  progress?: number | null;
  detail?: string | null;
}

/** One measured separation checkpoint: `done` windows finished at server time `at` (epoch seconds). */
export interface JobWindowMark {
  done: number;
  at: number;
}

export interface EngineJob {
  id: string;
  status: JobStatus;
  stage: string;
  progress: number; // 0..100
  filename: string;
  title: string;
  model: EngineModelId;
  model_label: string;
  created_at: number;
  started_at?: number;
  finished_at?: number;
  duration?: number;
  sample_rate?: number;
  stems?: StemName[];
  peaks?: Partial<Record<StemName, { min: number[]; max: number[] }>>;
  error?: string | null;
  windows_total?: number;
  windows_done?: number;
  /** Timestamped completed-window marks recorded by the engine while separating (bounded to the latest ones). */
  window_timeline?: JobWindowMark[] | null;
  download?: EngineDownloadInfo | null;
  device?: string;
  overlap?: number;
  batch_size?: number;
  bytes?: number;
}

export interface EngineJobCreated {
  job_id: string;
}

export type ViewId = 'load' | 'mix' | 'takes' | 'engine' | 'manual';

export interface ToastMessage {
  id: number;
  tone: 'info' | 'success' | 'error';
  title: string;
  detail?: string;
}

export interface ProcessingState {
  phase: 'upload' | 'job' | 'loading';
  sourceName: string;
  startedAt: number;
  uploadProgress: number; // 0..1
  job: EngineJob | null;
  loadedStems?: number;
  totalStems?: number;
}
