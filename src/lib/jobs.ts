import type { EngineJob } from '../types';

export const ACTIVE_JOB_STATUSES: EngineJob['status'][] = ['queued', 'loading', 'separating', 'finalizing'];

/** Epoch milliseconds used to order saved takes: when a job finished, else when it was created. */
export function jobTimestamp(job: EngineJob): number {
  return (job.finished_at ?? job.created_at) * 1000;
}

export function isJobActive(job: EngineJob): boolean {
  return ACTIVE_JOB_STATUSES.includes(job.status);
}

/** Newest first — never mutates the input array. */
export function sortJobsByRecent(jobs: EngineJob[]): EngineJob[] {
  return [...jobs].sort((a, b) => jobTimestamp(b) - jobTimestamp(a));
}

/** Short status chip copy for a saved job. */
export function jobStatusLabel(job: EngineJob): string {
  if (job.status === 'done') return 'Ready';
  if (job.status === 'error') return 'Failed';
  if (job.status === 'cancelled') return 'Cancelled';
  const stage = job.stage || 'Working';
  return `${stage} · ${Math.round(job.progress)}%`;
}
