import { BrandMark } from './BrandMark';
import { gpuSummary, type EngineState } from './EngineStatusPill';
import type { EngineHealth, ViewId } from '../types';

interface Props {
  mode: ViewId;
  onNavigate: (mode: ViewId) => void;
  engineState: EngineState;
  health: EngineHealth | null;
  engineUrl: string;
}

const MODE_KEYS: Array<{ mode: ViewId; label: string }> = [
  { mode: 'load', label: 'Load' },
  { mode: 'mix', label: 'Mix' },
  { mode: 'takes', label: 'Takes' },
  { mode: 'engine', label: 'Engine' },
  { mode: 'manual', label: 'Manual' },
];

function engineKeyState(state: EngineState, health: EngineHealth | null): { tone: 'online' | 'busy' | 'offline'; text: string } {
  if (state === 'checking') return { tone: 'busy', text: 'Checking the local engine…' };
  if (state === 'starting') return { tone: 'busy', text: 'Starting the local engine…' };
  if (state === 'online' && health) return { tone: 'online', text: `Engine online · ${gpuSummary(health)}` };
  return { tone: 'offline', text: 'Engine offline · the demo still works' };
}

/** The DM-12 device top: brand plate, engine host readout and the five hardware mode keys. */
export function TopBar({ mode, onNavigate, engineState, health, engineUrl }: Props) {
  const host = engineUrl.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  const status = engineKeyState(engineState, health);

  return (
    <header className="device-top">
      <button type="button" className="brand" onClick={() => onNavigate('load')} aria-label="DeFormer DM-12 — go to the Load face">
        <BrandMark size={32} />
        <span className="brand-text">
          <span className="name">DEFORMER</span>
          <span className="model">DM-12</span>
        </span>
        <span className="brand-sub">
          <b>12-STEM DE-MIXER</b>
          {host}
        </span>
      </button>
      <span className="spacer" aria-hidden="true" />
      <nav className="mode-keys" aria-label="Modes">
        {MODE_KEYS.map((key) => (
          <button
            key={key.mode}
            type="button"
            className={`mode-key${key.mode === 'engine' ? ` engine-key is-${status.tone}` : ''}`}
            data-mode={key.mode}
            aria-pressed={mode === key.mode}
            aria-describedby={key.mode === 'engine' ? 'engine-key-status' : undefined}
            onClick={() => onNavigate(key.mode)}
          >
            <span className="led" aria-hidden="true" />
            {key.label}
          </button>
        ))}
        <span id="engine-key-status" className="sr-only">{status.text}</span>
      </nav>
    </header>
  );
}
