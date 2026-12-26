import { Cpu, LoaderCircle, WifiOff, Zap } from 'lucide-react';
import { cx } from '../lib/format';
import type { EngineHealth } from '../types';

export type EngineState = 'checking' | 'starting' | 'online' | 'offline';

interface Props {
  state: EngineState;
  health: EngineHealth | null;
  compact?: boolean;
  className?: string;
}

function shortGpu(name: string | null): string {
  if (!name) return 'GPU';
  return name
    .replace(/^NVIDIA\s+/i, '')
    .replace(/^GeForce\s+/i, '')
    .replace(/^AMD\s+/i, '')
    .replace(/^Radeon\s+/i, '')
    .trim();
}

export function gpuSummary(health: Pick<EngineHealth, 'device' | 'gpu' | 'vram_gb'>): string {
  if (health.device !== 'cuda') return 'No NVIDIA GPU';
  const vram = health.vram_gb ? ` · ${Number.isInteger(health.vram_gb) ? health.vram_gb : health.vram_gb.toFixed(1)} GB` : '';
  return `${shortGpu(health.gpu)}${vram}`;
}

export function EngineStatusPill({ state, health, compact = false, className }: Props) {
  let tone: 'ok' | 'warn' | 'busy' = 'warn';
  let icon = <WifiOff size={14} />;
  let label = 'Demo mode · engine offline';

  if (state === 'checking') {
    tone = 'busy';
    icon = <LoaderCircle size={14} className="spin" />;
    label = 'Checking engine…';
  } else if (state === 'starting') {
    tone = 'busy';
    icon = <LoaderCircle size={14} className="spin" />;
    label = 'Starting engine…';
  } else if (state === 'online' && health) {
    tone = 'ok';
    icon = health.device === 'cuda' ? <Zap size={14} /> : <Cpu size={14} />;
    label = health.device === 'cuda' ? `Engine online · ${shortGpu(health.gpu)}` : 'Engine online · no NVIDIA GPU';
  }

  return (
    <span className={cx('engine-pill', `tone-${tone}`, compact && 'is-compact', className)} title={label}>
      <span className="engine-pill-dot" aria-hidden="true" />
      {icon}
      <span className="engine-pill-label">{label}</span>
    </span>
  );
}

export { shortGpu };
