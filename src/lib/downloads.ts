import { formatBytes } from './format';
import type { ModelDownloadState, ModelDownloadStatus } from '../types';

export const ACTIVE_DOWNLOAD_STATUSES: ModelDownloadStatus[] = ['queued', 'downloading', 'verifying'];

export function isDownloadActive(state: ModelDownloadState | null | undefined): boolean {
  return !!state && ACTIVE_DOWNLOAD_STATUSES.includes(state.status);
}

export function downloadPercent(state: ModelDownloadState | null | undefined): number {
  if (!state) return 0;
  if (state.status === 'installed') return 100;
  const value = Number.isFinite(state.progress) ? state.progress : 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

/** One-line status for a checkpoint download: progress with byte counts, verifying, installed, error, or the plain size. */
export function downloadSummary(state: ModelDownloadState | null | undefined, fallbackBytes = 0): string {
  if (!state || state.status === 'idle') return fallbackBytes > 0 ? formatBytes(fallbackBytes) : '';
  const pct = downloadPercent(state);
  const have = state.downloaded_bytes ?? 0;
  const total = state.total_bytes ?? 0;
  switch (state.status) {
    case 'queued':
      return 'Queued…';
    case 'downloading':
      return total > 0 ? `${pct}% · ${formatBytes(have)} of ${formatBytes(total)}` : `${pct}% · ${formatBytes(have)}`;
    case 'verifying':
      return 'Verifying checksum…';
    case 'installed':
      return 'Installed';
    case 'cancelled':
      return 'Download cancelled';
    case 'error':
      return state.error ? `Download failed: ${state.error}` : 'Download failed';
    default:
      return '';
  }
}
