import { downloadPercent, downloadSummary, isDownloadActive } from './downloads';
import type { NativeEngineSetupStatus } from './tauri';
import type {
  EngineDownloadInfo,
  EngineJob,
  EngineModelId,
  ModelDownloadState,
  ProcessingState,
} from '../types';

export type ActivityActionKind = 'open-engine' | 'open-mix' | 'cancel-job' | 'cancel-download';

export interface ActivityAction {
  kind: ActivityActionKind;
  label: string;
  modelId?: EngineModelId;
}

export interface ActivityItem {
  id: string;
  kind: 'setup' | 'download' | 'job' | 'notice';
  label: string;
  detail: string;
  /** 0-100, or null for an indeterminate step. Omitted from notices. */
  percent: number | null;
  actions: ActivityAction[];
}

export interface ActivityInput {
  processing: ProcessingState | null;
  setupStatus: NativeEngineSetupStatus | null;
  engineStarting: boolean;
  engineMessage: string | null;
  engineState: 'checking' | 'online' | 'offline';
  modelDownloads: Record<string, ModelDownloadState>;
}

const ACTIVE_JOB_STATUSES: EngineJob['status'][] = ['queued', 'loading', 'separating', 'finalizing'];

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function downloadActivity(info: EngineDownloadInfo): { label: string; detail: string; percent: number | null } {
  if (info.action === 'installing') {
    return {
      label: `Installing CUDA runtime · ${info.label}`,
      detail: 'Extracting NVIDIA libraries (one-time setup)',
      percent: null,
    };
  }
  if (info.action === 'waiting') {
    return {
      label: 'Waiting for the CUDA runtime setup',
      detail: 'Another DeFormer process is installing the NVIDIA libraries',
      percent: null,
    };
  }
  const detailParts = [info.detail || 'Downloading NVIDIA libraries', 'one-time CUDA runtime, first separation only'];
  return {
    label: `Downloading CUDA runtime · ${info.label}`,
    detail: detailParts.join(' · '),
    percent: typeof info.progress === 'number' && Number.isFinite(info.progress) ? clampPercent(info.progress) : null,
  };
}

function setupLabel(stage: string): string {
  switch (stage) {
    case 'cleanup':
      return 'Cleaning old engine files';
    case 'model':
      return 'Downloading DeFormer checkpoint';
    case 'verify':
      return 'Verifying the engine';
    case 'python':
    case 'runtime':
      return 'Installing the engine runtime';
    case 'preparing':
      return 'Preparing the engine';
    default:
      return 'Setting up the engine';
  }
}

/**
 * Pure description of every active background task for the persistent bottom activity strip.
 * Covers first-run setup/migration, checkpoint downloads, the one-time CUDA runtime download
 * reported on a job, and the running separation itself.
 */
export function buildActivityItems(input: ActivityInput): ActivityItem[] {
  const items: ActivityItem[] = [];

  if (input.setupStatus?.state === 'installing') {
    const status = input.setupStatus;
    items.push({
      id: 'setup',
      kind: 'setup',
      label: setupLabel(status.stage),
      detail: status.message || 'Preparing the local engine…',
      percent: typeof status.progress === 'number' && Number.isFinite(status.progress) ? clampPercent(status.progress) : null,
      actions: [{ kind: 'open-engine', label: 'Engine' }],
    });
  } else if (input.engineStarting) {
    items.push({
      id: 'engine-start',
      kind: 'setup',
      label: 'Starting the local engine',
      detail: input.engineMessage ?? 'Waiting for the engine to answer…',
      percent: null,
      actions: [{ kind: 'open-engine', label: 'Engine' }],
    });
  } else if (
    input.engineState === 'offline' &&
    input.engineMessage &&
    /update needed|not installed yet/i.test(input.engineMessage)
  ) {
    const update = /update needed/i.test(input.engineMessage);
    items.push({
      id: 'engine-notice',
      kind: 'notice',
      label: update ? 'Engine update ready' : 'Local engine not set up',
      detail: input.engineMessage,
      percent: null,
      actions: [{ kind: 'open-engine', label: update ? 'Update in Engine' : 'Set up in Engine' }],
    });
  }

  const downloads = Object.values(input.modelDownloads)
    .filter((state) => isDownloadActive(state))
    .sort((a, b) => a.id.localeCompare(b.id));
  for (const state of downloads) {
    const verifying = state.status === 'verifying';
    const queued = state.status === 'queued';
    const summary = downloadSummary(state, 0);
    items.push({
      id: `download-${state.id}`,
      kind: 'download',
      label: verifying ? `Verifying ${state.label}` : `Downloading ${state.label}`,
      detail: queued ? 'Waiting to start — from Hugging Face' : verifying ? `${state.file} · checking SHA-256` : summary || 'From Hugging Face',
      percent: downloadPercent(state),
      actions: [
        { kind: 'open-engine', label: 'Engine' },
        { kind: 'cancel-download', label: 'Cancel', modelId: state.id },
      ],
    });
  }

  const processing = input.processing;
  if (processing) {
    const { phase, job } = processing;
    if (phase === 'upload') {
      items.push({
        id: 'job',
        kind: 'job',
        label: 'Uploading song',
        detail: `${processing.sourceName} → local engine (127.0.0.1)`,
        percent: clampPercent(processing.uploadProgress * 100),
        actions: [{ kind: 'open-mix', label: 'View' }],
      });
    } else if (phase === 'loading') {
      const loaded = processing.loadedStems ?? 0;
      const total = Math.max(1, processing.totalStems ?? 1);
      items.push({
        id: 'job',
        kind: 'job',
        label: 'Loading stems into the mixer',
        detail: `Decoding stem ${loaded} of ${total} · ${processing.sourceName}`,
        percent: clampPercent(96 + (loaded / total) * 4),
        actions: [{ kind: 'open-mix', label: 'View' }],
      });
    } else if (phase === 'job' && job && ACTIVE_JOB_STATUSES.includes(job.status)) {
      if (job.download) {
        const info = downloadActivity(job.download);
        items.push({
          id: 'job',
          kind: 'job',
          label: info.label,
          detail: info.detail,
          percent: info.percent,
          actions: [{ kind: 'open-mix', label: 'View' }],
        });
      } else {
        const labels: Record<EngineJob['status'], string> = {
          queued: 'Queued on the local engine',
          loading: 'Starting the Rust engine',
          separating: 'Separating stems',
          finalizing: 'Writing stems',
          done: 'Done',
          error: 'Failed',
          cancelled: 'Cancelled',
        };
        const detail = job.windows_total
          ? `${job.stage} · ${job.model_label} · ${processing.sourceName}`
          : `${job.stage || 'Waiting for the engine'} · ${job.model_label} · ${processing.sourceName}`;
        items.push({
          id: 'job',
          kind: 'job',
          label: labels[job.status],
          detail,
          percent: clampPercent(job.progress),
          actions: [
            { kind: 'open-mix', label: 'View' },
            { kind: 'cancel-job', label: 'Cancel' },
          ],
        });
      }
    }
  }

  return items;
}
