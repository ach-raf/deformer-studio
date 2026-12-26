import type { EngineJob } from '../types';

/** Completed windows averaged into the per-window speed so recent slowdowns or speedups show up. */
export const ETA_WINDOW = 8;

export type SeparationEstimate =
  | { kind: 'measuring' }
  | { kind: 'running'; secondsLeft: number; secondsPerWindow: number; windowsLeft: number }
  | { kind: 'overdue'; secondsPerWindow: number; windowsLeft: number };

/**
 * Estimate the remaining separation time from the engine's measured window timings.
 *
 * The timeline starts when the first batch line arrives (after upload, model load and kernel
 * compilation) and records when each batch start line arrives, which is exactly when the
 * previous batch's windows finished. The rate averages the latest ETA_WINDOW completed windows
 * (or all of them for short jobs) and is projected forward from the latest mark, so the
 * estimate neither includes startup overhead nor assumes the upload time was separation time.
 */
export function estimateSeparation(job: EngineJob | null | undefined, nowSeconds: number): SeparationEstimate | null {
  if (!job || job.status !== 'separating') return null;
  const total = Math.floor(job.windows_total ?? 0);
  if (!Number.isFinite(total) || total <= 0) return null;

  const marks = (job.window_timeline ?? [])
    .filter((mark) => mark && Number.isFinite(mark.done) && Number.isFinite(mark.at) && mark.at > 0)
    .map((mark) => ({ done: Math.max(0, Math.min(total, Math.floor(mark.done))), at: mark.at }))
    .sort((a, b) => a.done - b.done || a.at - b.at);

  const last = marks[marks.length - 1];
  if (!last) return { kind: 'measuring' };
  const done = last.done;
  if (done >= total) return null;
  if (done <= 0) return { kind: 'measuring' };

  // Average the latest ETA_WINDOW completed windows, keeping whole batch intervals.
  let start = marks.length - 1;
  let covered = 0;
  while (start > 0 && covered < ETA_WINDOW) {
    const step = marks[start].done - marks[start - 1].done;
    start -= 1;
    if (step > 0) covered += step;
  }
  const first = marks[start];
  const windows = last.done - first.done;
  const elapsed = last.at - first.at;
  if (windows <= 0 || elapsed <= 0) return { kind: 'measuring' };

  const secondsPerWindow = elapsed / windows;
  const windowsLeft = total - done;
  const sinceLast = Number.isFinite(nowSeconds) ? Math.max(0, nowSeconds - last.at) : 0;
  const secondsLeft = windowsLeft * secondsPerWindow - sinceLast;
  if (secondsLeft > 0) {
    return { kind: 'running', secondsLeft, secondsPerWindow, windowsLeft };
  }
  return { kind: 'overdue', secondsPerWindow, windowsLeft };
}
