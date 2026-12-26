import { useEffect, useState } from 'react';
import { CircleAlert, LoaderCircle, X } from 'lucide-react';
import { STEM_LIST, STEM_ORDER } from '../data/stems';
import { estimateSeparation } from '../lib/eta';
import { cx, formatTime } from '../lib/format';
import type { ProcessingState } from '../types';

interface Props {
  processing: ProcessingState;
  hasSession: boolean;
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

/**
 * The DM-12 working state on the MIX face: a recessed progress readout, the twelve stem slots
 * waiting to light up, and honest notes about what the local engine is doing.
 */
export function ProcessingView({ processing, hasSession, onCancel, onDismiss, onOpenEngine }: Props) {
  const { job, phase } = processing;
  const terminal = phase === 'job' && !!job && (job.status === 'error' || job.status === 'cancelled');
  const active = !terminal;
  const elapsed = useElapsed(processing.startedAt, active);
  const estimate = estimateSeparation(job, Date.now() / 1000);
  const speedPerWindow = estimate && estimate.kind !== 'measuring' ? estimate.secondsPerWindow : null;
  const etaLabel =
    estimate?.kind === 'running'
      ? `about ${formatTime(Math.max(1, Math.round(estimate.secondsLeft)))} left`
      : estimate?.kind === 'overdue'
        ? estimate.windowsLeft <= Math.max(1, job?.batch_size ?? 1)
          ? 'almost done…'
          : 'still working…'
        : estimate?.kind === 'measuring'
          ? 'measuring speed…'
          : null;
  const backLabel = hasSession ? 'Back to the mix' : 'Back to load';

  let progress = 0;
  let stage = 'Uploading to the local engine';
  let headline = 'Uploading to the local engine';
  let detail = 'Your file is travelling over localhost — nothing leaves this machine.';
  const download = job?.download ?? null;

  if (phase === 'upload') {
    progress = processing.uploadProgress * 100;
  } else if (phase === 'loading') {
    progress = 96 + ((processing.loadedStems ?? 0) / Math.max(1, processing.totalStems ?? 1)) * 4;
    headline = 'Loading the stems into the mix';
    stage = `Decoding stem ${processing.loadedStems ?? 0} of ${processing.totalStems ?? 0}`;
    detail = 'Each WAV is decoded for Web Audio and its waveform peaks are measured.';
  } else if (job) {
    progress = job.progress;
    stage = job.stage || 'Waiting for the engine';
    headline =
      job.status === 'queued'
        ? 'Queued on the local engine'
        : job.status === 'loading'
          ? 'Waking up DeFormer'
          : job.status === 'finalizing'
            ? 'Writing the stems'
            : 'DeFormer is listening';
    detail = job.windows_total
      ? `Overlap-add separation · window ${job.windows_done ?? 0} of ${job.windows_total}${
          speedPerWindow != null ? ` · ${speedPerWindow.toFixed(1)} s/window` : ''
        } · ${job.model_label}`
      : `${job.model_label} · ${Math.max(1, job.overlap ?? 0.5)}-overlap windows · 44.1 kHz stereo`;
    if (download) {
      const pct = typeof download.progress === 'number' && Number.isFinite(download.progress) ? download.progress : 0;
      progress = download.action === 'downloading' ? pct : 0;
      headline =
        download.action === 'installing'
          ? 'Installing the NVIDIA CUDA runtime'
          : download.action === 'waiting'
            ? 'Waiting for the CUDA runtime install'
            : 'Downloading the NVIDIA CUDA runtime';
      stage = download.action === 'installing'
        ? `Extracting ${download.label} libraries`
        : download.action === 'waiting'
          ? 'Another DeFormer process is setting up CUDA'
          : `Downloading ${download.label} · ${download.detail ?? `${Math.round(pct)}%`}`;
      detail = 'One-time first-separation setup (~1.3 GB) from NVIDIA. It stays on this machine and every later separation skips this step.';
    }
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
  const included = new Set(job?.stems?.length ? job.stems : STEM_ORDER);
  const laneProgress = download ? 0 : progress;

  return (
    <div className="service process-service">
      <div className="service-head">
        <h1>
          {headline} <span>/ local engine</span>
        </h1>
        <p>
          <strong>{processing.sourceName}</strong> · {phase === 'upload' ? 'uploading to the engine' : job?.model_label ?? 'DeFormer'} · elapsed{' '}
          {formatTime(elapsed, true)}
        </p>
      </div>

      {isError ? (
        <>
          <div className="proc-alert" role="alert">
            <CircleAlert size={18} aria-hidden="true" />
            <div>
              <strong>The engine reported an error</strong>
              <p>{job?.error ?? 'The separation failed without a detailed message. Check the engine log.'}</p>
            </div>
          </div>
          <div className="proc-actions">
            <button type="button" className="hkey" onClick={onOpenEngine}>
              Open engine setup
            </button>
            <button type="button" className="hkey signal" onClick={onDismiss}>
              {backLabel}
            </button>
          </div>
        </>
      ) : isCancelled ? (
        <>
          <div className="proc-alert is-calm">
            <strong>No problem — the job was stopped and its temporary files were removed.</strong>
            <p>Your previous session is still here, and you can start another separation whenever you like.</p>
          </div>
          <div className="proc-actions">
            <button type="button" className="hkey signal" onClick={onDismiss}>
              {backLabel}
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="proc-grid">
            <div className="scope-well">
              <div className="scope proc-scope">
                <div className="scope-head">
                  <span>
                    <i className="blink" aria-hidden="true" />
                    <b>{phase === 'upload' ? 'UPLOAD' : phase === 'loading' ? 'LOADING STEMS' : download ? 'CUDA RUNTIME' : 'SEPARATION'}</b> — {processing.sourceName}
                  </span>
                  <span>{job?.model_label ?? 'LOCAL ENGINE'}</span>
                </div>
                <div className="proc-pct" aria-hidden="true">
                  {Math.round(progress)}
                  <small>%</small>
                </div>
                <div
                  className="proc-bar"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(progress)}
                  aria-label="Separation progress"
                >
                  <span style={{ width: `${Math.min(100, Math.max(2, progress))}%` }} />
                </div>
                <div className="proc-stats">
                  <span className="proc-stage">
                    <LoaderCircle size={13} className="spin" aria-hidden="true" /> {stage}
                  </span>
                  <span>{etaLabel ?? `${Math.round(progress)}%`}</span>
                </div>
                <p className="proc-detail">{detail}</p>
              </div>
            </div>

            <section className="svc-well proc-tips" aria-label="While you wait">
              <h2>While you wait</h2>
              <p>
                <b>What happens now?</b> DeFormer reads the song in 4-second stereo windows, separates all twelve streams in its latent space,
                and overlap-adds the windows back into full-length stems.
              </p>
              <p>
                <b>Worth knowing:</b> DeFormer is compute-heavy. On an RTX 3060 12 GB the Rust CUDA engine takes about 2.8 s per 4-second
                window for DeFormer-S (DeFormer-M is roughly 3× slower); 50% overlap means up to two windows per 4 s of audio. The first
                separation also downloads the CUDA runtime if it is not cached and compiles kernels once. DeFormer-S is the quick default; pick
                25% overlap for another ~1.5× speedup.
              </p>
            </section>
          </div>

          <section className="svc-well proc-lanes" aria-label="Stem slots">
            <div className="module-head">
              <span>Twelve new strips</span>
              <span>appear as the windows finish</span>
            </div>
            <div className="proc-lane-grid" aria-hidden="true">
              {STEM_LIST.map((stem, index) => {
                const activeStem = included.has(stem.name);
                const threshold = (index + 1) / 12;
                const started = laneProgress / 100 >= threshold * 0.92;
                return (
                  <div
                    key={stem.name}
                    className={cx('proc-lane', activeStem && 'is-included', started && activeStem && 'is-live')}
                    style={{ ['--c' as string]: stem.color }}
                  >
                    <span className="proc-lane-dot" />
                    <span className="proc-lane-name">{stem.short}</span>
                    <span className="proc-lane-bars"><i /><i /><i /><i /><i /></span>
                  </div>
                );
              })}
            </div>
          </section>

          <div className="proc-actions">
            {phase === 'upload' ? (
              <span className="proc-upload-note">
                <LoaderCircle size={13} className="spin" aria-hidden="true" /> Uploading — cancel becomes available once the engine takes the job.
              </span>
            ) : (
              <button type="button" className="hkey" onClick={onCancel}>
                <X size={14} aria-hidden="true" /> Cancel separation
              </button>
            )}
            <button type="button" className="hkey" onClick={onDismiss}>
              {backLabel}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
