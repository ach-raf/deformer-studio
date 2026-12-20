import { memo, useEffect, useRef, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { Download } from 'lucide-react';
import type { StemMeta } from '../data/stems';
import { clamp, cx, formatGainDb, panLabel } from '../lib/format';
import type { MeterSubscriber, StemMixState } from '../types';

interface Props {
  meta: StemMeta;
  state: StemMixState;
  audible: boolean;
  focused: boolean;
  hasSolo: boolean;
  subscribeMeters: (callback: MeterSubscriber) => () => void;
  onFocus: () => void;
  onChange: (patch: Partial<StemMixState>) => void;
  onDownload: () => void;
}

const MAX_GAIN = 1.3;

function gainToPct(volume: number): number {
  return clamp((volume / MAX_GAIN) * 100, 0, 100);
}

/**
 * One DM-12 channel strip: colour cap (focuses the scope), vertical fader, LED meter,
 * dB readout, pan slider, M / S keys and a quick stem take.
 */
export const ChannelStrip = memo(function ChannelStrip({
  meta,
  state,
  audible,
  focused,
  hasSolo,
  subscribeMeters,
  onFocus,
  onChange,
  onDownload,
}: Props) {
  const meterRef = useRef<HTMLElement>(null);
  const slotRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  useEffect(() => {
    return subscribeMeters((levels) => {
      const el = meterRef.current;
      if (!el) return;
      const level = clamp(levels[meta.name] ?? 0, 0, 1);
      el.style.height = `${Math.round(level * 100)}%`;
    });
  }, [meta.name, subscribeMeters]);

  /** Set linear gain (0..1.3), snapped to 0.01 steps. */
  const setVolume = (next: number) => {
    const clamped = clamp(Math.round(next * 100) / 100, 0, MAX_GAIN);
    if (Math.abs(clamped - state.volume) > 0.0005) onChange({ volume: clamped });
  };

  const volumeFromPointer = (clientY: number): number | null => {
    const track = trackRef.current;
    if (!track) return null;
    const rect = track.getBoundingClientRect();
    if (rect.height <= 0) return null;
    return clamp((rect.bottom - clientY) / rect.height, 0, 1) * MAX_GAIN;
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    draggingRef.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    slotRef.current?.focus({ preventScroll: true });
    const next = volumeFromPointer(event.clientY);
    if (next !== null) setVolume(next);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    const next = volumeFromPointer(event.clientY);
    if (next !== null) setVolume(next);
  };

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    draggingRef.current = false;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = (event.shiftKey ? 10 : 2) / 100;
    let next: number | null = null;
    if (event.key === 'ArrowUp' || event.key === 'ArrowRight') next = state.volume + step;
    else if (event.key === 'ArrowDown' || event.key === 'ArrowLeft') next = state.volume - step;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = MAX_GAIN;
    else if (event.key === 'PageUp') next = state.volume + 0.1;
    else if (event.key === 'PageDown') next = state.volume - 0.1;
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    setVolume(next);
  };

  const faderPct = gainToPct(state.volume);
  const levelText = formatGainDb(state.volume);
  const panValue = Math.round(clamp(state.pan, -1, 1) * 100);
  const style = { '--c': meta.color } as CSSProperties;

  return (
    <div
      className={cx('strip', !audible && 'is-dim', focused && 'is-focused', state.solo && !state.muted && 'is-solo')}
      style={style}
      data-stem={meta.name}
    >
      <button
        type="button"
        className="strip-cap"
        onClick={onFocus}
        aria-pressed={focused}
        aria-label={`Scope ${meta.label}`}
        title={`Show ${meta.label} in the scope`}
      >
        <b>{meta.code}</b>
        <i aria-hidden="true" />
      </button>
      <div className="strip-name" title={`${meta.label} — ${meta.blurb}`}>{meta.short}</div>
      <div className="strip-mid">
        <div
          ref={slotRef}
          className="fslot"
          role="slider"
          tabIndex={0}
          aria-label={`${meta.label} level`}
          aria-orientation="vertical"
          aria-valuemin={0}
          aria-valuemax={130}
          aria-valuenow={Math.round(state.volume * 100)}
          aria-valuetext={levelText}
          title={`${meta.label} level — drag, or arrow keys once focused · double-click to reset to 0 dB`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onDoubleClick={() => setVolume(1)}
          onKeyDown={handleKeyDown}
        >
          <div ref={trackRef} className="ftrack">
            <div className="fcap" style={{ '--p': faderPct } as CSSProperties}>
              <i aria-hidden="true" />
              <i aria-hidden="true" />
              <i aria-hidden="true" />
            </div>
          </div>
        </div>
        <div className="fmeter" aria-hidden="true">
          <i ref={meterRef} />
        </div>
      </div>
      <div className="strip-read">{levelText}</div>
      <label className="pan-mini" title={`${meta.label} pan — double-click to centre`}>
        <span>PAN</span>
        <input
          type="range"
          min={-100}
          max={100}
          step={1}
          value={panValue}
          onChange={(event) => onChange({ pan: Number(event.target.value) / 100 })}
          onDoubleClick={() => onChange({ pan: 0 })}
          aria-label={`${meta.label} pan`}
          aria-valuetext={panLabel(state.pan)}
        />
        <output>{panLabel(state.pan)}</output>
      </label>
      <div className="strip-keys">
        <button
          type="button"
          className="skey mute"
          aria-pressed={state.muted}
          aria-label={`Mute ${meta.label}`}
          title={`Mute ${meta.label}`}
          onClick={() => onChange({ muted: !state.muted })}
        >
          M
        </button>
        <button
          type="button"
          className="skey solo"
          aria-pressed={state.solo}
          aria-label={`Solo ${meta.label}`}
          title={`Solo ${meta.label}${hasSolo ? ' (other solos stay on)' : ''}`}
          onClick={() => onChange({ solo: !state.solo })}
        >
          S
        </button>
        <button
          type="button"
          className="skey dl"
          aria-label={`Download ${meta.label} stem`}
          title={`Quick export ${meta.label} as a 24-bit WAV with the current fader and pan`}
          onClick={onDownload}
        >
          <Download size={12} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
});
