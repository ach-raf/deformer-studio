import { ArrowRight, CircleAlert, Clock, FileAudio, Layers, LoaderCircle } from 'lucide-react';
import { STEMS } from '../data/stems';
import { cx, formatDurationShort, formatRelativeTime, formatTime } from '../lib/format';
import { isJobActive, jobStatusLabel, jobTimestamp, sortJobsByRecent } from '../lib/jobs';
import type { EngineJob, SessionData } from '../types';

export interface CurrentSessionSummary {
  id: string;
  title: string;
  source: SessionData['source'];
  duration: number;
  stems: number;
  modelLabel: string;
}

interface Props {
  jobs: EngineJob[];
  loading: boolean;
  error: string | null;
  engineOnline: boolean;
  openingJobId: string | null;
  currentSession: CurrentSessionSummary | null;
  onOpenCurrent: () => void;
  onOpenJob: (job: EngineJob) => void;
  onOpenTakes: () => void;
}

const MAX_RECENT_JOBS = 3;

/**
 * "Recent takes" tray on the LOAD face: the session on the platter plus the newest saved
 * separations from the local engine, each one click away from the MIX face.
 */
export function RecentTakes({
  jobs,
  loading,
  error,
  engineOnline,
  openingJobId,
  currentSession,
  onOpenCurrent,
  onOpenJob,
  onOpenTakes,
}: Props) {
  // Failed and cancelled jobs stay in TAKES; the LOAD tray only lists takes you can open or watch finish.
  const ordered = sortJobsByRecent(jobs.filter((job) => job.status === 'done' || isJobActive(job)));
  const visible = ordered.slice(0, MAX_RECENT_JOBS);
  const hasRows = !!currentSession || visible.length > 0;
  const readyCount = ordered.filter((job) => job.status === 'done').length;

  let emptyCopy: string;
  if (loading) emptyCopy = 'Reading saved takes from the local engine…';
  else if (!engineOnline) emptyCopy = 'The local engine is offline. Start it from Engine and your saved takes show up here.';
  else if (error) emptyCopy = `Could not read saved takes: ${error}`;
  else emptyCopy = 'No saved takes yet — drop a song on the platter and it lands here when the engine finishes.';

  return (
    <section className="recent-bay" aria-label="Recent takes">
      <div className="recent-head">
        <span className="recent-title">Recent takes</span>
        <span className="recent-sub">
          {engineOnline ? `${readyCount} ready on this machine` : 'Local engine offline'}
        </span>
        <button type="button" className="recent-all" onClick={onOpenTakes}>
          All takes <ArrowRight size={12} aria-hidden="true" />
        </button>
      </div>

      <div className="recent-list">
        {currentSession ? (
          <button
            type="button"
            className="recent-card is-current"
            onClick={onOpenCurrent}
            title={`Back to the MIX face — ${currentSession.title}`}
          >
            <span className="recent-icon is-current" aria-hidden="true">
              <Layers size={16} />
            </span>
            <span className="recent-text">
              <b>{currentSession.title}</b>
              <small>
                {formatTime(currentSession.duration)} · {currentSession.stems} stems ·{' '}
                {currentSession.source === 'demo' ? 'Demo edition' : currentSession.modelLabel}
              </small>
            </span>
            <span className="status-chip is-current">On the platter</span>
            <span className="recent-go">
              Open in Mix <ArrowRight size={12} aria-hidden="true" />
            </span>
          </button>
        ) : null}

        {visible.map((job) => {
          const done = job.status === 'done';
          const active = isJobActive(job);
          const failed = job.status === 'error';
          const stems = job.stems ?? [];
          const opening = openingJobId === job.id;
          const meta = (
            <>
              <span>
                <Clock size={11} aria-hidden="true" /> {job.duration ? formatDurationShort(job.duration) : active ? 'Working' : '—'}
              </span>
              <span>
                <Layers size={11} aria-hidden="true" /> {done ? `${stems.length} stems` : active ? `${Math.round(job.progress)}%` : `${stems.length} requested`}
              </span>
              <span>{job.model_label}{job.device === 'cuda' ? ' · GPU' : ''}</span>
              <span>{formatRelativeTime(jobTimestamp(job))}</span>
            </>
          );

          if (!done) {
            return (
              <div key={job.id} className={cx('recent-card', 'is-static', active && 'is-active', failed && 'is-error')}>
                <span className={cx('recent-icon', active && 'is-active', failed && 'is-error')} aria-hidden="true">
                  {active ? <LoaderCircle size={16} className="spin" /> : <CircleAlert size={16} />}
                </span>
                <span className="recent-text">
                  <b>{job.title}</b>
                  <small className="recent-meta">{meta}</small>
                </span>
                <span className={cx('status-chip', active && 'is-active', failed && 'is-error', job.status === 'cancelled' && 'is-muted')}>
                  {jobStatusLabel(job)}
                </span>
                <span className="recent-go is-muted">{failed ? 'See in Takes' : 'In progress'}</span>
              </div>
            );
          }

          return (
            <button
              key={job.id}
              type="button"
              className="recent-card"
              disabled={!engineOnline || opening}
              onClick={() => onOpenJob(job)}
              title={
                engineOnline
                  ? `Open “${job.title}” in the MIX face — ${stems.length} saved stems`
                  : 'Start the local engine to reopen this take'
              }
            >
              <span className="recent-icon" aria-hidden="true">
                {opening ? <LoaderCircle size={16} className="spin" /> : <FileAudio size={16} />}
              </span>
              <span className="recent-text">
                <b>{job.title}</b>
                <small className="recent-meta">{meta}</small>
              </span>
              {stems.length > 0 ? (
                <span className="recent-dots" aria-hidden="true">
                  {stems.slice(0, 12).map((stem) => (
                    <i key={stem} style={{ background: STEMS[stem]?.color ?? '#888' }} />
                  ))}
                </span>
              ) : null}
              <span className="recent-go">
                {opening ? 'Loading stems…' : 'Open in Mix'} <ArrowRight size={12} aria-hidden="true" />
              </span>
            </button>
          );
        })}

        {!hasRows ? (
          <p className={cx('recent-empty', error && 'is-error')} role="status">
            {loading ? <LoaderCircle size={14} className="spin" aria-hidden="true" /> : null}
            {emptyCopy}
          </p>
        ) : null}
      </div>

      {hasRows && ordered.length > MAX_RECENT_JOBS ? (
        <p className="recent-more">
          +{ordered.length - MAX_RECENT_JOBS} more saved take{ordered.length - MAX_RECENT_JOBS === 1 ? '' : 's'} in Takes
        </p>
      ) : null}
    </section>
  );
}
