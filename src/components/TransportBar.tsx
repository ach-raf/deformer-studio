import { useEffect, useRef, type CSSProperties } from 'react';
import { Info, Minus, Pause, Play, Plus, Repeat, RotateCcw, SkipBack, Timer } from 'lucide-react';
import { clamp, cx, formatTime } from '../lib/format';
import type { MeterSubscriber } from './TrackRow';

interface Props {
  playing: boolean;
  position: number;
  duration: number;
  speed: number;
  semitones: number;
  loopEnabled: boolean;
  loopStart: number;
  loopEnd: number;
  metronome: boolean;
  bpm: number;
  onPlayPause: () => void;
  onRewind: () => void;
  onSpeedChange: (speed: number) => void;
  onSemitonesChange: (semitones: number) => void;
  onLoopToggle: () => void;
  onLoopTwoBars: () => void;
  onLoopClear: () => void;
  onMetronomeToggle: () => void;
  onBpmChange: (bpm: number) => void;
  subscribeMeters: (callback: MeterSubscriber) => () => void;
}

function transposeText(semitones: number): string {
  if (semitones === 0) return '0 st';
  return `${semitones > 0 ? '+' : '−'}${Math.abs(semitones)} st`;
}

export function TransportBar({
  playing,
  position,
  duration,
  speed,
  semitones,
  loopEnabled,
  loopStart,
  loopEnd,
  metronome,
  bpm,
  onPlayPause,
  onRewind,
  onSpeedChange,
  onSemitonesChange,
  onLoopToggle,
  onLoopTwoBars,
  onLoopClear,
  onMetronomeToggle,
  onBpmChange,
  subscribeMeters,
}: Props) {
  const masterMeterRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    return subscribeMeters((_levels, master) => {
      const el = masterMeterRef.current;
      if (!el) return;
      const level = clamp(master, 0, 1);
      el.style.transform = `scaleX(${Math.max(0.0001, level).toFixed(3)})`;
    });
  }, [subscribeMeters]);

  const speedPct = `${clamp(((speed - 0.5) / (1.25 - 0.5)) * 100, 0, 100)}%`;
  const hasCustomRange = loopEnabled || loopEnd - loopStart < duration - 0.05;

  const handleBpm = (raw: string) => {
    const value = Number.parseInt(raw, 10);
    if (Number.isFinite(value)) onBpmChange(clamp(value, 40, 240));
  };

  return (
    <section className="transport-card" aria-label="Transport and practice controls">
      <div className="transport-main">
        <div className="transport-buttons">
          <button type="button" className="transport-btn" onClick={onRewind} title="Back to the start" aria-label="Back to start">
            <SkipBack size={18} />
          </button>
          <button
            type="button"
            className={cx('play-btn', playing && 'is-playing')}
            onClick={onPlayPause}
            aria-label={playing ? 'Pause' : 'Play'}
            title={playing ? 'Pause (Space)' : 'Play (Space)'}
          >
            {playing ? <Pause size={22} fill="currentColor" /> : <Play size={22} fill="currentColor" />}
          </button>
          <button
            type="button"
            className={cx('transport-btn loop-toggle', loopEnabled && 'is-active')}
            onClick={onLoopToggle}
            aria-pressed={loopEnabled}
            title="Loop region — drag across the timeline ruler to change it"
          >
            <Repeat size={17} /> <span>Loop</span>
          </button>
        </div>

        <div className="timecode" aria-live="off">
          <span className="time-now mono">{formatTime(position, true)}</span>
          <span className="time-total mono">/ {formatTime(duration)}</span>
          {loopEnabled ? <span className="loop-state mono">LOOP ON</span> : null}
        </div>

        <div className="master-meter" title="Master output level">
          <span className="mini-label">Master</span>
          <span className="master-meter-track" aria-hidden="true"><span ref={masterMeterRef} className="master-meter-fill" /></span>
        </div>
      </div>

      <div className="practice-strip">
        <div className="practice-item">
          <span className="practice-label">Tape speed <em>pitch follows</em></span>
          <div className="practice-controls">
            <input
              type="range"
              className="range-accent"
              min={0.5}
              max={1.25}
              step={0.05}
              value={speed}
              onChange={(event) => onSpeedChange(parseFloat(event.target.value))}
              style={{ '--pct': speedPct } as CSSProperties}
              aria-label="Playback speed"
            />
            <span className="practice-value mono">{speed.toFixed(2)}×</span>
            <button type="button" className="pill-btn" onClick={() => onSpeedChange(1)} disabled={Math.abs(speed - 1) < 0.001} title="Back to original speed">
              <RotateCcw size={12} /> 1×
            </button>
          </div>
        </div>

        <div className="practice-item">
          <span className="practice-label">Transpose</span>
          <div className="practice-controls">
            <button type="button" className="step-btn" onClick={() => onSemitonesChange(semitones - 1)} disabled={semitones <= -7} aria-label="Transpose down one semitone">
              <Minus size={14} />
            </button>
            <span className="practice-value mono practice-value-center">{transposeText(semitones)}</span>
            <button type="button" className="step-btn" onClick={() => onSemitonesChange(semitones + 1)} disabled={semitones >= 7} aria-label="Transpose up one semitone">
              <Plus size={14} />
            </button>
            <button type="button" className="pill-btn" onClick={() => onSemitonesChange(0)} disabled={semitones === 0} title="Back to the original key">
              <RotateCcw size={12} />
            </button>
          </div>
        </div>

        <div className="practice-item practice-item-loop">
          <span className="practice-label">Loop region</span>
          <div className="practice-controls">
            <span className={cx('loop-range mono', loopEnabled && 'is-on')}>
              {formatTime(loopStart, true)} <span aria-hidden="true">→</span> {formatTime(loopEnd, true)}
            </span>
            <button type="button" className="pill-btn" onClick={onLoopTwoBars} title="Loop the bar under the playhead for two bars and switch loop on">
              <Repeat size={12} /> 2 bars
            </button>
            <button type="button" className="pill-btn" onClick={onLoopClear} disabled={!hasCustomRange} title="Clear the loop region">
              Clear
            </button>
          </div>
        </div>

        <div className="practice-item">
          <span className="practice-label">Click track</span>
          <div className="practice-controls">
            <button
              type="button"
              className={cx('pill-btn pill-toggle', metronome && 'is-active')}
              onClick={onMetronomeToggle}
              aria-pressed={metronome}
              title="Metronome click on every beat; the first beat of each bar is higher"
            >
              <Timer size={13} /> {metronome ? 'On' : 'Off'}
            </button>
            <label className="bpm-field">
              <input
                type="number"
                min={40}
                max={240}
                step={1}
                value={bpm}
                onChange={(event) => handleBpm(event.target.value)}
                aria-label="Tempo in beats per minute"
              />
              <span className="mono">BPM</span>
            </label>
          </div>
        </div>
      </div>

      <p className="practice-note">
        <Info size={13} />
        Tape speed changes pitch with tempo, like a turntable. To hear a slowed part in the original key, offset it with Transpose. Click the ruler or any waveform to seek; drag across the ruler to set a loop.
      </p>
    </section>
  );
}
