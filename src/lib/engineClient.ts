import type {
  EngineHealth,
  EngineJob,
  EngineJobCreated,
  EngineModelId,
  ModelDownloadState,
  SessionData,
  StemName,
} from '../types';
import { STEM_ORDER } from '../data/stems';
import { computePeaks } from './waveform';
import { normalizeEngineUrl } from './storage';

export class EngineError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = 'EngineError';
    this.status = status;
  }
}

export interface CreateJobOptions {
  model: EngineModelId;
  overlap: number;
  batchSize: number;
  stems?: StemName[] | null;
}

function friendlyFetchError(error: unknown, url: string): EngineError {
  if (error instanceof EngineError) return error;
  if (error instanceof DOMException && error.name === 'AbortError') {
    return new EngineError(`The local engine at ${url} did not answer in time. Is it running?`);
  }
  return new EngineError(
    `Could not reach the local engine at ${url}. Start it from the Models page or with scripts/start-engine.ps1.`,
  );
}

export class EngineClient {
  readonly baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = normalizeEngineUrl(baseUrl);
  }

  private async request<T>(path: string, init?: RequestInit, timeoutMs = 12000): Promise<T> {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        signal: controller.signal,
        cache: 'no-store',
      });
      if (!response.ok) {
        let detail = `${response.status} ${response.statusText}`;
        try {
          const payload = (await response.json()) as { detail?: string; error?: string };
          detail = payload.detail ?? payload.error ?? detail;
        } catch (parseError) {
          console.warn('[deformer-studio] Engine returned a non-JSON error body.', parseError);
        }
        throw new EngineError(detail, response.status);
      }
      return (await response.json()) as T;
    } catch (error) {
      throw friendlyFetchError(error, this.baseUrl);
    } finally {
      window.clearTimeout(timer);
    }
  }

  async health(timeoutMs = 4500): Promise<EngineHealth> {
    const health = await this.request<EngineHealth>('/api/health', undefined, timeoutMs);
    if (health.status !== 'ok') throw new EngineError('The engine answered, but reported it is not healthy.');
    return health;
  }

  async listJobs(): Promise<EngineJob[]> {
    const payload = await this.request<{ jobs: EngineJob[] }>('/api/jobs');
    return payload.jobs ?? [];
  }

  /** Checkpoint download states for all four checkpoints. Throws EngineError(status 404) on engine < 0.2.0. */
  async listModelDownloads(): Promise<ModelDownloadState[]> {
    const payload = await this.request<{ downloads: ModelDownloadState[] }>('/api/models/downloads', undefined, 4000);
    return payload.downloads ?? [];
  }

  /** Ask the local engine to download a checkpoint from Hugging Face (idempotent while running or installed). */
  async startModelDownload(modelId: EngineModelId): Promise<ModelDownloadState> {
    return this.request<ModelDownloadState>(`/api/models/${encodeURIComponent(modelId)}/download`, { method: 'POST' });
  }

  async cancelModelDownload(modelId: EngineModelId): Promise<ModelDownloadState> {
    const payload = await this.request<{ download: ModelDownloadState }>(
      `/api/models/${encodeURIComponent(modelId)}/download/cancel`,
      { method: 'POST' },
    );
    return payload.download;
  }

  async getJob(jobId: string): Promise<EngineJob> {
    return this.request<EngineJob>(`/api/jobs/${encodeURIComponent(jobId)}`);
  }

  async cancelJob(jobId: string): Promise<EngineJob> {
    return this.request<EngineJob>(`/api/jobs/${encodeURIComponent(jobId)}/cancel`, { method: 'POST' });
  }

  async deleteJob(jobId: string): Promise<void> {
    await this.request<{ ok: boolean }>(`/api/jobs/${encodeURIComponent(jobId)}`, { method: 'DELETE' });
  }

  stemUrl(jobId: string, stem: StemName): string {
    return `${this.baseUrl}/api/jobs/${encodeURIComponent(jobId)}/stems/${encodeURIComponent(stem)}.wav`;
  }

  /** Upload a song and open a separation job. Uses XHR so the UI gets real upload progress. */
  createJob(
    file: File,
    options: CreateJobOptions,
    onUploadProgress?: (fraction: number) => void,
  ): Promise<EngineJobCreated> {
    const form = new FormData();
    form.append('file', file, file.name);
    form.append('model', options.model);
    form.append('overlap', String(options.overlap));
    form.append('batch_size', String(options.batchSize));
    if (options.stems && options.stems.length > 0) form.append('stems', JSON.stringify(options.stems));

    return new Promise<EngineJobCreated>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${this.baseUrl}/api/jobs`);
      xhr.timeout = 30 * 60 * 1000;
      xhr.responseType = 'text';
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && onUploadProgress) onUploadProgress(event.loaded / event.total);
      };
      xhr.onerror = () => reject(new EngineError(`Upload to the local engine at ${this.baseUrl} failed. Is it still running?`));
      xhr.ontimeout = () => reject(new EngineError('The upload to the local engine timed out.'));
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            resolve(JSON.parse(xhr.responseText) as EngineJobCreated);
          } catch (error) {
            console.error('[deformer-studio] Engine returned invalid JSON for job creation.', error, xhr.responseText);
            reject(new EngineError('The local engine returned an unreadable response. Check the engine log.'));
          }
          return;
        }
        let message = `The engine rejected the upload (${xhr.status}).`;
        try {
          const payload = JSON.parse(xhr.responseText) as { detail?: string };
          if (payload.detail) message = payload.detail;
        } catch (error) {
          console.warn('[deformer-studio] Could not parse engine upload error.', error);
        }
        reject(new EngineError(message, xhr.status));
      };
      xhr.send(form);
    });
  }

  /**
   * Fetch every stem WAV of a finished job, decode it for Web Audio, compute peaks,
   * and return a session ready for the Studio view. If stemUrls is supplied (for
   * example from a custom engine endpoint), those URLs are used instead.
   */
  async loadSession(job: EngineJob, onProgress?: (loaded: number, total: number) => void): Promise<SessionData> {
    if (job.status !== 'done') throw new EngineError(`Job ${job.id} is not finished yet (status: ${job.status}).`);
    const stems = (job.stems?.length ? job.stems : STEM_ORDER).filter((stem): stem is StemName => STEM_ORDER.includes(stem));
    const sampleRate = Math.max(8000, Math.round(job.sample_rate ?? 44100));
    const decodeContext = new OfflineAudioContext(2, 1, sampleRate);
    const buffers: Partial<Record<StemName, AudioBuffer>> = {};
    const peaks: SessionData['peaks'] = {};
    let loaded = 0;

    for (const stem of stems) {
      let response: Response;
      try {
        response = await fetch(this.stemUrl(job.id, stem));
      } catch (error) {
        console.error('[deformer-studio] Stem download failed.', stem, error);
        throw new EngineError(`Could not download the ${stem} stem from the local engine.`);
      }
      if (!response.ok) throw new EngineError(`The engine returned ${response.status} for the ${stem} stem.`);
      const raw = await response.arrayBuffer();
      let decoded: AudioBuffer;
      try {
        // decodeAudioData detaches the buffer, so hand it a copy.
        decoded = await decodeContext.decodeAudioData(raw.slice(0));
      } catch (error) {
        console.error('[deformer-studio] Stem decode failed.', stem, error);
        throw new EngineError(`The ${stem} stem could not be decoded by this browser.`);
      }
      buffers[stem] = decoded;
      peaks[stem] = computePeaks(decoded, 1400);
      loaded += 1;
      onProgress?.(loaded, stems.length);
    }

    return {
      id: `job-${job.id}`,
      title: job.title || job.filename,
      subtitle: 'Separated by DeFormer',
      source: 'deformer',
      modelLabel: job.model_label,
      duration: buffers[stems[0]]?.duration ?? job.duration ?? 0,
      sampleRate,
      bpm: 100,
      musicalKey: '—',
      stems,
      buffers,
      peaks,
      jobId: job.id,
      fileName: job.filename,
      createdAt: (job.finished_at ?? Date.now() / 1000) * 1000,
    };
  }
}
