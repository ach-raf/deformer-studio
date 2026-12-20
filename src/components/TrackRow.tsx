import { memo, useEffect, useRef, type CSSProperties } from 'react';
import { Download, MoveHorizontal, Volume2 } from 'lucide-react';
import type { StemMeta } from '../data/stems';
import { clamp, cx, gainToDb } from '../lib/format';
import type { StemMixState, StemName, StemPeaks } from '../types';
import { LaneCanvas } from './LaneCanvas';

export type MeterSubscriber = (levels: Record<StemName, number>, master: number) => void;

interface Props {
  meta: StemMeta;
  state: StemMixState;
  audible: boolean;
  hasSolo: boolean;
  peaks: StemPeaks | undefined;
  duration: number;
  position: number;
  loopEnabled: boolean;
  loopStart: number;
  loopEnd: number;
  bpm: number;
  onSeek: (time: number) => void;
  onChange: (patch: Partial<StemMixState>) => void;
  subscribeMeters: (callback: MeterSubscriber) => () => void;
  onDownload: () => void;
}

function panLabel(pan: number): string {
  if (Math.abs(pan) < 0.02) return 'C';
  return pan < 0 ? `L${Math.round(-pan * 100)}` : `R${Math.round(pan * 100)}`;
}

export const TrackRow = memo(function TrackRow({
  meta,
  state,
  audible,
  hasSolo,
  peaks,
  duration,
  position,
  loopEnabled,
  loopStart,
  loopEnd,
  bpm,
  onSeek,
  onChange,
  subscribeMeters,
  onDownload,
}: Props) {
  const Icon = meta.icon;
  const meterRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    return subscribeMeters((levels) => {
      const el = meterRef.current;
      if (!el) return;
      const level = clamp(levels[meta.name] ?? 0, 0, 1);
      el.style.transform = `scaleX(${Math.max(0.0001, level).toFixed(3)})`;
    });
  }, [meta.name, subscribeMeters]);

  const volumePct = `${clamp((state.volume / 1.3) * 100, 0, 100)}%`;
  const panPct = `${clamp(((state.pan + 1) / 2) * 100, 0, 100)}%`;
  const tracked = audible && !state.muted;

  return (
    <div
      className={cx('track-row', !tracked && 'is-dimmed', state.solo && 'is-solo')}
      style={{ '--stem': meta.color } as CSSProperties}
      data-stem={meta.name}
    >
      <div className="channel-cell">
        <div className="channel-top">
          <span className="stem-icon" aria-hidden="true"><Icon size={16} /></span>
          <div className="channel-name">
            <strong>{meta.label}</strong>
            <small>{meta.blurb}</small>
          </div>
          <div className="channel-buttons">
            <button
              type="button"
              className={cx('ms-btn', state.muted && 'is-muted')}
              aria-pressed={state.muted}
              aria-label={`Mute ${meta.label}`}
              title={`Mute ${meta.label}`}
              onClick={() => onChange({ muted: !state.muted })}
            >
              M
            </button>
            <button
              type="button"
              className={cx('ms-btn', state.solo && 'is-solo')}
              aria-pressed={state.solo}
              aria-label={`Solo ${meta.label}`}
              title={`Solo ${meta.label}${hasSolo ? ' (other solos stay on)' : ''}`}
              onClick={() => onChange({ solo: !state.solo })}
            >
              S
            </button>
          </div>
        </div>
        <div className="channel-faders">
          <label className="mini-fader" title="Volume · double-click to reset to 0 dB">
            <Volume2 size={13} aria-hidden="true" />
            <input
              type="range"
              min={0}
              max={1.3}
              step={0.01}
              value={state.volume}
              onChange={(event) => onChange({ volume: parseFloat(event.target.value) })}
              onDoubleClick={() => onChange({ volume: 1 })}
              style={{ ['--pct' as string]: volumePct }}
              aria-label={`${meta.label} volume`}
            />
            <span className="fader-value mono">{state.volume <= 0.005 ? '−∞' : gainToDb(state.volume).replace(' dB', '')}</span>
          </label>
          <label className="mini-fader mini-fader-pan" title="Pan · double-click to centre">
            <MoveHorizontal size={13} aria-hidden="true" />
            <input
              type="range"
              min={-1}
              max={1}
              step={0.01}
              value={state.pan}
              onChange={(event) => onChange({ pan: parseFloat(event.target.value) })}
              onDoubleClick={() => onChange({ pan: 0 })}
              style={{ ['--pct' as string]: panPct }}
              aria-label={`${meta.label} pan`}
            />
            <span className="fader-value mono">{panLabel(state.pan)}</span>
          </label>
          <button
            type="button"
            className="row-download"
            onClick={onDownload}
            title={`Quick export ${meta.label} as a 24-bit WAV with the current fader and pan`}
            aria-label={`Download ${meta.label} stem as WAV`}
          >
            <Download size={14} />
          </button>
        </div>
        <span className="channel-meter" aria-hidden="true"><span ref={meterRef} className="channel-meter-fill" /></span>
      </div>
      <div className="lane-cell">
        <LaneCanvas
          label={meta.label}
          peaks={peaks}
          color={meta.color}
          duration={duration}
          position={position}
          dimmed={!tracked || state.volume <= 0.005}
          loopEnabled={loopEnabled}
          loopStart={loopStart}
          loopEnd={loopEnd}
          bpm={bpm}
          onSeek={onSeek}
        />
      </div>
    </div>
  );
});
