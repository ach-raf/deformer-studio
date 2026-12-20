import { useState } from 'react';
import {
  CircleAlert,
  CirclePlay,
  Clock,
  FileAudio,
  HardDrive,
  Layers,
  LoaderCircle,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { STEMS } from '../data/stems';
import { cx, formatBytes, formatDurationShort, formatRelativeTime } from '../lib/format';
import type { EngineJob } from '../types';

interface Props {
  jobs: EngineJob[];
  loading: boolean;
  error: string | null;
  engineOnline: boolean;
  openingJobId: string | null;
  onRefresh: () => void;
  onOpenJob: (job: EngineJob) => void;
  onDeleteJob: (job: EngineJob) => Promise<void>;
  onOpenDemo: () => void;
  onGoModels: () => void;
  lastJobsUpdated: number | null;
}

function jobTimestamp(job: EngineJob): number {
  return (job.finished_at ?? job.created_at) * 1000;
}

const ACTIVE: EngineJob['status'][] = ['queued', 'loading', 'separating', 'finalizing'];

export function LibraryView({
  jobs,
  loading,
  error,
  engineOnline,
  openingJobId,
  onRefresh,
  onOpenJob,
  onDeleteJob,
  onOpenDemo,
  onGoModels,
  lastJobsUpdated,
}: Props) {
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const handleDelete = async (job: EngineJob) => {
    setDeletingId(job.id);
    try {
      await onDeleteJob(job);
      setConfirmId(null);
    } catch (error) {
      // The parent already surfaced a toast; keep the confirmation open so the user can retry.
      console.error('[deformer-studio] Delete job failed in library view.', error);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="page library-page">
      <header className="page-head">
        <div>
          <p className="eyebrow-sm">Library</p>
          <h1>Everything you&apos;ve pulled apart.</h1>
          <p className="page-lede">
            Finished separations live on your machine inside the local engine&apos;s job folder. Open one again without re-running DeFormer; delete one when you&apos;re done with it.
          </p>
        </div>
        <div className="page-head-actions">
          <button type="button" className="btn btn-secondary" onClick={onRefresh} disabled={loading || !engineOnline}>
            {loading ? <LoaderCircle size={16} className="spin" /> : <RefreshCw size={16} />}
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
          <button type="button" className="btn btn-primary" onClick={onOpenDemo}>
            <CirclePlay size={16} /> Open demo session
          </button>
        </div>
      </header>

      <div className="library-summary">
        <div className="summary-tile">
          <span className="mini-label">Local jobs</span>
          <strong>{engineOnline ? jobs.length : '—'}</strong>
          <small>{engineOnline ? `${jobs.filter((job) => job.status === 'done').length} ready to reopen` : 'Connect the local engine to list jobs'}</small>
        </div>
        <div className="summary-tile">
          <span className="mini-label">Storage</span>
          <strong>This computer</strong>
          <small>Stems stay in your local engine data folder — never uploaded.</small>
        </div>
        <div className="summary-tile">
          <span className="mini-label">Last refreshed</span>
          <strong>{lastJobsUpdated ? new Date(lastJobsUpdated).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}</strong>
          <small>{engineOnline ? 'Library reflects the engine on 127.0.0.1' : 'The engine is offline right now'}</small>
        </div>
      </div>

      {!engineOnline ? (
        <div className="inline-banner" role="status">
          <HardDrive size={18} />
          <div>
            <strong>The local engine isn&apos;t connected.</strong>
            <p>Start it to see saved jobs here. The built-in demo session is always available on this device.</p>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onGoModels}>Engine setup</button>
        </div>
      ) : null}

      {error ? (
        <div className="inline-banner is-error" role="alert">
          <CircleAlert size={18} />
          <div><strong>Could not read the library</strong><p>{error}</p></div>
        </div>
      ) : null}

      <div className="job-list">
        <article className="job-card job-card-demo">
          <div className="job-icon job-icon-demo"><Layers size={20} /></div>
          <div className="job-main">
            <div className="job-title-row">
              <h2>Twelvefold Drive</h2>
              <span className="status-chip is-demo">Built-in demo</span>
            </div>
            <p className="job-desc">20-second original piece synthesized in the browser into twelve clean stems. No separation needed — open it and explore every control.</p>
            <div className="job-meta">
              <span><Clock size={13} /> 0:20</span>
              <span><Layers size={13} /> 12 stems</span>
              <span>96 BPM · D minor</span>
            </div>
          </div>
          <div className="job-actions">
            <button type="button" className="btn btn-secondary" onClick={onOpenDemo}><CirclePlay size={15} /> Open in Studio</button>
          </div>
        </article>

        {engineOnline && jobs.length === 0 && !loading ? (
          <div className="empty-card">
            <span className="empty-icon"><FileAudio size={24} /></span>
            <h2>No local separations yet</h2>
            <p>Use <strong>Import audio</strong> in the top bar to separate a song. When the engine finishes, it will wait for you here with all of its stems.</p>
          </div>
        ) : null}

        {jobs.map((job) => {
          const isActive = ACTIVE.includes(job.status);
          const done = job.status === 'done';
          const failed = job.status === 'error';
          const stems = job.stems ?? [];
          const confirming = confirmId === job.id;
          return (
            <article key={job.id} className={cx('job-card', failed && 'is-error', isActive && 'is-active')}>
              <div className={cx('job-icon', done && 'is-done', failed && 'is-error')}>
                {isActive ? <LoaderCircle size={20} className="spin" /> : failed ? <CircleAlert size={20} /> : <FileAudio size={20} />}
              </div>
              <div className="job-main">
                <div className="job-title-row">
                  <h2>{job.title}</h2>
                  <span className={cx('status-chip', done && 'is-done', failed && 'is-error', isActive && 'is-active', job.status === 'cancelled' && 'is-muted')}>
                    {done ? 'Ready' : failed ? 'Failed' : job.status === 'cancelled' ? 'Cancelled' : job.stage}
                  </span>
                </div>
                <p className="job-desc">
                  {failed
                    ? job.error ?? 'The separation failed without a message.'
                    : isActive
                      ? `${job.stage} · ${Math.round(job.progress)}%`
                      : `${job.filename} · separated with ${job.model_label}${job.device === 'cuda' ? ' on GPU' : ' on CPU'}.`}
                </p>
                <div className="job-meta">
                  <span><Clock size={13} /> {job.duration ? formatDurationShort(job.duration) : isActive ? `${Math.round(job.progress)}%` : '—'}</span>
                  <span><Layers size={13} /> {done ? `${stems.length} stems` : isActive ? `${job.windows_done ?? 0}/${job.windows_total ?? '…'} windows` : `${stems.length} requested`}</span>
                  {job.bytes ? <span><HardDrive size={13} /> {formatBytes(job.bytes)} input</span> : null}
                  <span>{formatRelativeTime(jobTimestamp(job))}</span>
                </div>
                {done && stems.length > 0 ? (
                  <div className="job-stems" aria-label="Stems in this job">
                    {stems.slice(0, 12).map((stem) => (
                      <span key={stem} className="job-stem-dot" style={{ background: STEMS[stem]?.color ?? '#888' }} title={STEMS[stem]?.label ?? stem} />
                    ))}
                    <span className="job-stems-label">{stems.map((stem) => STEMS[stem]?.label ?? stem).join(' · ')}</span>
                  </div>
                ) : null}
                {isActive ? (
                  <div className="job-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(job.progress)} aria-label={`${job.title} separation progress`}>
                    <span style={{ width: `${Math.max(2, job.progress)}%` }} />
                  </div>
                ) : null}
              </div>
              <div className="job-actions">
                {confirming ? (
                  <div className="confirm-delete" role="group" aria-label="Confirm delete">
                    <span>Delete job and files?</span>
                    <div>
                      <button type="button" className="btn btn-danger btn-sm" onClick={() => void handleDelete(job)} disabled={deletingId === job.id}>
                        {deletingId === job.id ? <LoaderCircle size={14} className="spin" /> : <Trash2 size={14} />} Delete
                      </button>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmId(null)} disabled={deletingId === job.id}>Keep</button>
                    </div>
                  </div>
                ) : (
                  <>
                    {done ? (
                      <button type="button" className="btn btn-secondary" onClick={() => onOpenJob(job)} disabled={openingJobId === job.id}>
                        {openingJobId === job.id ? <LoaderCircle size={15} className="spin" /> : <CirclePlay size={15} />}
                        {openingJobId === job.id ? 'Loading stems…' : 'Open in Studio'}
                      </button>
                    ) : null}
                    {!isActive ? (
                      <button type="button" className="icon-btn icon-btn-danger" onClick={() => setConfirmId(job.id)} aria-label={`Delete ${job.title}`} title="Delete job and its stem files">
                        <Trash2 size={16} />
                      </button>
                    ) : null}
                  </>
                )}
              </div>
            </article>
          );
        })}
      </div>

      <p className="page-footnote">Jobs are stored in your local engine data folder. Deleting a job removes its stems from disk immediately. Demo sessions are generated fresh each time and take no space.</p>
    </div>
  );
}
