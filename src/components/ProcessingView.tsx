import { useEffect, useState } from 'react';
import { ArrowLeft, CircleAlert, LoaderCircle, X } from 'lucide-react';
import { STEM_LIST, STEM_ORDER } from '../data/stems';
import { cx, formatTime } from '../lib/format';
import type { ProcessingState } from '../types';

interface Props {
  processing: ProcessingState;
  onCancel: () => void;
  onDismiss: () => void;
  onOpenEngine: () => void;
}

function useElapsed(startedAt: number, active: boolean): number {
  const [elapsed, setElapsed] = useState(() => Math.max(0, (Date.now() - startedAt) / 1000));
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setElapsed(Math.max(0, (Date.now() - startedAt) / 1000)), 500);
    return () => window.clearInterval(timer);
  }, [startedAt, active]);
  return elapsed;
}

export function ProcessingView({ processing, onCancel, onDismiss, onOpenEngine }: Props) {
  const { job, phase } = processing;
  const terminal = phase === 'job' && !!job && (job.status === 'error' || job.status === 'cancelled');
  const active = !terminal;
  const elapsed = useElapsed(processing.startedAt, active);

  let progress = 0;
  let stage = 'Uploading to the local engine';
  let headline = 'Uploading to the local engine';
  let detail = 'Your file is travelling over localhost — nothing leaves this machine.';

  if (phase === 'upload') {
    progress = processing.uploadProgress * 100;
  } else if (phase === 'loading') {
    progress = 96 + ((processing.loadedStems ?? 0) / Math.max(1, processing.totalStems ?? 1)) * 4;
    headline = 'Loading the stems into the studio';
    stage = `Decoding stem ${processing.loadedStems ?? 0} of ${processing.totalStems ?? 0}`;
    detail = 'Each WAV is decoded for Web Audio and its waveform peaks are measured.';
  } else if (job) {
    progress = job.progress;
    stage = job.stage || 'Waiting for the engine';
    headline = job.status === 'queued' ? 'Queued on the local engine' : job.status === 'loading' ? 'Waking up DeFormer' : job.status === 'finalizing' ? 'Writing the stems' : 'DeFormer is listening';
    detail = job.windows_total
      ? `Overlap-add separation · window ${job.windows_done ?? 0} of ${job.windows_total} · ${job.model_label}`
      : `${job.model_label} · ${Math.max(1, job.overlap ?? 0.5)}–overlap windows · 44.1 kHz stereo`;
    if (job.status === 'done') {
      progress = 100;
      headline = 'All twelve parts, separated';
      stage = 'Done';
    }
    if (job.status === 'error') {
      headline = 'That one didn’t separate.';
      stage = 'Failed';
    }
    if (job.status === 'cancelled') {
      headline = 'Separation cancelled';
      stage = 'Cancelled';
    }
  }

  const isError = job?.status === 'error';
  const isCancelled = job?.status === 'cancelled';
  const stems = job?.stems?.length ? job.stems : STEM_ORDER;
  const windowsLeft =
    job && job.status === 'separating' && job.windows_done && job.windows_total && job.windows_done < job.windows_total
      ? job.windows_total - job.windows_done
      : 0;
  const etaSeconds = windowsLeft > 0 && job?.windows_done ? Math.max(1, Math.round((elapsed / job.windows_done) * windowsLeft)) : null;

  return (
    <div className="processing">
      <div className="processing-card">
        <div className="processing-head">
          <span className="eyebrow-sm">
            {isError ? <CircleAlert size={14} /> : <LoaderCircle size={14} className={active ? 'spin' : undefined} />}
            Local engine · {phase === 'upload' ? 'upload' : job?.model_label ?? 'DeFormer'}
          </span>
          <h1>{headline}</h1>
          <p className="processing-file"><strong>{processing.sourceName}</strong> <span>·</span> elapsed {formatTime(elapsed, true)}</p>
        </div>

        {isError ? (
          <>
            <div className="processing-error" role="alert">
              <CircleAlert size={18} />
              <div>
                <strong>The engine reported an error</strong>
                <p>{job?.error ?? 'The separation failed without a detailed message. Check the engine log.'}</p>
              </div>
            </div>
            <div className="processing-actions">
              <button type="button" className="btn btn-secondary" onClick={onOpenEngine}>Open engine setup</button>
              <button type="button" className="btn btn-primary" onClick={onDismiss}>Back to the studio</button>
            </div>
          </>
        ) : isCancelled ? (
          <>
            <div className="processing-cancelled">
              <strong>No problem — the job was stopped and its temporary files were removed.</strong>
              <p>Your previous session is still here, and you can start another separation whenever you like.</p>
            </div>
            <div className="processing-actions">
              <button type="button" className="btn btn-primary" onClick={onDismiss}>Back to the studio</button>
            </div>
          </>
        ) : (
          <>
            <div
              className="processing-progress"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(progress)}
              aria-label="Separation progress"
            >
              <div className="processing-progress-fill" style={{ width: `${Math.min(100, Math.max(2, progress))}%` }} />
            </div>
            <div className="processing-stats">
              <span className="processing-stage"><LoaderCircle size={14} className="spin" /> {stage}</span>
              <span className="processing-pct mono">{Math.round(progress)}%</span>
            </div>
            <p className="processing-detail">
              {detail}
              {etaSeconds != null ? <> · about {formatTime(etaSeconds)} left</> : null}
            </p>

            <div className="processing-lanes" aria-hidden="true">
              {STEM_LIST.map((stem, index) => {
                const activeStem = stem.name in Object.fromEntries(stems.map((s) => [s, true]));
                const threshold = (index + 1) / 12;
                const started = progress / 100 >= threshold * 0.92;
                return (
                  <div
                    key={stem.name}
                    className={cx('processing-lane', activeStem && 'is-included', started && activeStem && 'is-live')}
                    style={{ ['--stem' as string]: stem.color }}
                  >
                    <span className="processing-lane-dot" />
                    <span className="processing-lane-name">{stem.label}</span>
                    <span className="processing-lane-bars"><i /><i /><i /><i /><i /></span>
                  </div>
                );
              })}
            </div>

            <div className="processing-tips">
              <p><strong>What happens now?</strong> DeFormer reads the song in 4-second stereo windows, separates all twelve streams in its latent space, and overlap-adds the windows back into full-length stems.</p>
              <p><strong>Worth knowing:</strong> DeFormer is compute-heavy. On an RTX 3060 12 GB, DeFormer-S takes about 3.6 s and DeFormer-M about 10.3 s per 4-second window; 50% overlap means up to two windows per 4 s of audio. The first job of a session also loads the checkpoint and compiles the attention kernels. DeFormer-S is the quick default; pick 25% overlap for another ~1.5× speedup.</p>
            </div>

            <div className="processing-actions">
              {phase === 'upload' ? (
                <span className="processing-upload-note"><LoaderCircle size={14} className="spin" /> Uploading — cancel becomes available once the engine takes the job.</span>
              ) : (
                <button type="button" className="btn btn-secondary" onClick={onCancel}>
                  <X size={15} /> Cancel separation
                </button>
              )}
              <button type="button" className="btn btn-ghost" onClick={onDismiss}>
                <ArrowLeft size={15} /> Back to studio
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
