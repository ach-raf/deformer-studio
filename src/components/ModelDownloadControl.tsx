import { CircleAlert, Download, LoaderCircle, X } from 'lucide-react';
import type { ModelMeta } from '../data/stems';
import { downloadPercent, downloadSummary, isDownloadActive } from '../lib/downloads';
import type { ModelDownloadState } from '../types';

interface Props {
  model: ModelMeta;
  state: ModelDownloadState | null | undefined;
  online: boolean;
  /** False when the connected engine predates the download API (v0.1.0). */
  supported: boolean;
  variant?: 'panel' | 'inline';
  onDownload: () => void;
  onCancel: () => void;
}

/**
 * Download key + live progress for one checkpoint that is not installed on the local engine.
 * Panel variant lives in the LOAD checkpoint module; inline variant sits in an ENGINE row.
 */
export function ModelDownloadControl({ model, state, online, supported, variant = 'panel', onDownload, onCancel }: Props) {
  if (!online || !supported) return null;

  const active = isDownloadActive(state);
  const status = state?.status ?? 'idle';
  const pct = downloadPercent(state);
  const failed = status === 'error' || status === 'cancelled';
  const summary = downloadSummary(state, 0);
  const downloadingLabel = status === 'verifying' ? 'Verifying checksum…' : status === 'queued' ? 'Queued…' : `Downloading ${model.label}…`;

  if (variant === 'inline') {
    if (active) {
      const shortLabel = status === 'verifying' ? 'Verifying…' : status === 'queued' ? 'Queued…' : 'Downloading…';
      return (
        <div className="dl-inline" role="status" aria-live="polite">
          <div className="dl-inline-top">
            <span className="dl-inline-label" title={downloadingLabel}>{shortLabel}</span>
            <span className="dl-pct">{pct}%</span>
          </div>
          <div className="dl-inline-row">
            <div
              className="dl-bar"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pct}
              aria-label={`${model.label} download progress`}
            >
              <span style={{ width: `${Math.max(2, pct)}%` }} />
            </div>
            <button
              type="button"
              className="dl-cancel"
              onClick={onCancel}
              aria-label={`Cancel ${model.label} download`}
              title="Cancel download"
            >
              <X size={13} aria-hidden="true" />
            </button>
          </div>
        </div>
      );
    }
    return (
      <button
        type="button"
        className="hkey sm signal dl-start"
        onClick={onDownload}
        title={`Download ${model.file} from Hugging Face (${model.size})`}
      >
        <Download size={13} aria-hidden="true" />
        {failed ? 'Retry' : 'Download'}
      </button>
    );
  }

  if (active) {
    return (
      <div className="dl-box" role="status" aria-live="polite">
        <div className="dl-row">
          <span className="dl-label">
            <LoaderCircle size={13} className="spin" aria-hidden="true" /> {downloadingLabel}
          </span>
          <span className="dl-pct">{pct}%</span>
        </div>
        <div
          className="dl-bar"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
          aria-label={`${model.label} download progress`}
        >
          <span style={{ width: `${Math.max(2, pct)}%` }} />
        </div>
        <div className="dl-row dl-sub">
          <span>{summary}</span>
          <button type="button" className="text-btn" onClick={onCancel} disabled={status === 'verifying'}>
            Cancel
          </button>
        </div>
      </div>
    );
  }

  if (failed) {
    return (
      <div className="dl-box is-error" role="alert">
        <p className="dl-err">
          <CircleAlert size={13} aria-hidden="true" />
          <span>{status === 'cancelled' ? 'Download cancelled — nothing was saved.' : state?.error ?? 'The download failed.'}</span>
        </p>
        <button
          type="button"
          className="hkey sm signal dl-start"
          onClick={onDownload}
          title={`Download ${model.file} from Hugging Face (${model.size})`}
        >
          <Download size={13} aria-hidden="true" /> Retry download · {model.size}
        </button>
      </div>
    );
  }

  return (
    <div className="dl-box">
      <div className="dl-row">
        <span className="dl-label dl-missing-label">
          <CircleAlert size={13} aria-hidden="true" /> {model.label} is not installed
        </span>
        <span className="dl-size">{model.size}</span>
      </div>
      <button
        type="button"
        className="hkey sm signal dl-start"
        onClick={onDownload}
        title={`Download ${model.file} from Hugging Face (${model.size})`}
      >
        <Download size={13} aria-hidden="true" /> Download {model.label}
      </button>
    </div>
  );
}
