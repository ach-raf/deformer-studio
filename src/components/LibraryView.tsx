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

/** TAKES panel: saved separations on the local engine, the demo card, reopen and delete. */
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
      console.error('[deformer-studio] Delete job failed in takes view.', error);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="service takes-service">
      <div className="service-head">
        <div>
          <h1>
            Takes <span>/ saved separations</span>
          </h1>
          <p>
            Finished separations live on this machine inside the local engine&apos;s job folder. Open one again without re-running DeFormer; delete it
            when you&apos;re done. The demo is always on board.
          </p>
        </div>
        <div className="svc-head-actions">
          <button type="button" className="hkey sm" onClick={onRefresh} disabled={loading || !engineOnline}>
            {loading ? <LoaderCircle size={14} className="spin" aria-hidden="true" /> : <RefreshCw size={14} aria-hidden="true" />}
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
          <button type="button" className="hkey sm orange" onClick={onOpenDemo}>
            <CirclePlay size={14} aria-hidden="true" /> Open demo
          </button>
        </div>
      </div>

      <div className="summary-row">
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
          <small>{engineOnline ? 'Reflects the engine on 127.0.0.1' : 'The engine is offline right now'}</small>
        </div>
      </div>

      {!engineOnline ? (
        <div className="svc-empty" role="status">
          <h2>The local engine is offline.</h2>
          <p>
            Connect the engine to list saved jobs here. Stems stay in the engine&apos;s local data folder — never uploaded. The built-in
            &ldquo;Twelvefold Drive&rdquo; demo works engine or not.
          </p>
          <div className="row">
            <button type="button" className="hkey sm" onClick={onGoModels}>
              Engine setup
            </button>
            <button type="button" className="hkey sm orange" onClick={onOpenDemo}>
              <CirclePlay size={14} aria-hidden="true" /> Open DM-12 demo
            </button>
          </div>
        </div>
      ) : (
        <>
          {error ? (
            <div className="inline-banner is-error" role="alert">
              <CircleAlert size={18} aria-hidden="true" />
              <div>
                <strong>Could not read the takes list</strong>
                <p>{error}</p>
              </div>
            </div>
          ) : null}

          <div className="job-list">
            <article className="job-card job-card-demo">
              <div className="job-icon job-icon-demo">
                <Layers size={20} aria-hidden="true" />
              </div>
              <div className="job-main">
                <div className="job-title-row">
                  <h2>Twelvefold Drive</h2>
                  <span className="status-chip is-demo">Built-in demo</span>
                </div>
                <p className="job-desc">
                  20-second original piece synthesized in the browser into twelve clean stems. No separation needed — open it and explore every control.
                </p>
                <div className="job-meta">
                  <span><Clock size={13} aria-hidden="true" /> 0:20</span>
                  <span><Layers size={13} aria-hidden="true" /> 12 stems</span>
                  <span>96 BPM · D minor</span>
                </div>
              </div>
              <div className="job-actions">
                <button type="button" className="btn btn-primary" onClick={onOpenDemo}>
                  <CirclePlay size={15} aria-hidden="true" /> Open in Mix
                </button>
              </div>
            </article>

            {jobs.length === 0 && !loading ? (
              <div className="empty-card">
                <span className="empty-icon" aria-hidden="true"><FileAudio size={24} /></span>
                <h2>No local separations yet</h2>
                <p>
                  Drop a song on the <strong>platter on the Load face</strong>. When the engine finishes, it waits for you here with all of its stems.
                </p>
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
                    {isActive ? (
                      <LoaderCircle size={20} className="spin" aria-hidden="true" />
                    ) : failed ? (
                      <CircleAlert size={20} aria-hidden="true" />
                    ) : (
                      <FileAudio size={20} aria-hidden="true" />
                    )}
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
                      <span><Clock size={13} aria-hidden="true" /> {job.duration ? formatDurationShort(job.duration) : isActive ? `${Math.round(job.progress)}%` : '—'}</span>
                      <span>
                        <Layers size={13} aria-hidden="true" /> {done ? `${stems.length} stems` : isActive ? `${job.windows_done ?? 0}/${job.windows_total ?? '…'} windows` : `${stems.length} requested`}
                      </span>
                      {job.bytes ? <span><HardDrive size={13} aria-hidden="true" /> {formatBytes(job.bytes)} input</span> : null}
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
                      <div
                        className="job-progress"
                        role="progressbar"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={Math.round(job.progress)}
                        aria-label={`${job.title} separation progress`}
                      >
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
                            {deletingId === job.id ? <LoaderCircle size={14} className="spin" aria-hidden="true" /> : <Trash2 size={14} aria-hidden="true" />} Delete
                          </button>
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmId(null)} disabled={deletingId === job.id}>
                            Keep
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        {done ? (
                          <button type="button" className="btn btn-secondary" onClick={() => onOpenJob(job)} disabled={openingJobId === job.id}>
                            {openingJobId === job.id ? <LoaderCircle size={15} className="spin" aria-hidden="true" /> : <CirclePlay size={15} aria-hidden="true" />}
                            {openingJobId === job.id ? 'Loading stems…' : 'Open in Mix'}
                          </button>
                        ) : null}
                        {!isActive ? (
                          <button
                            type="button"
                            className="icon-btn icon-btn-danger"
                            onClick={() => setConfirmId(job.id)}
                            aria-label={`Delete ${job.title}`}
                            title="Delete job and its stem files"
                          >
                            <Trash2 size={16} aria-hidden="true" />
                          </button>
                        ) : null}
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}

      <p className="page-footnote">
        Jobs are stored in your local engine data folder. Deleting a job removes its stems from disk immediately. Demo sessions are generated fresh each
        time and take no space.
      </p>
    </div>
  );
}
