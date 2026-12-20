import { Pause, Play, RotateCcw, SkipBack } from 'lucide-react';
import { STEM_PRESETS, type StemPreset } from '../data/stems';
import { clamp, cx, formatTime } from '../lib/format';

/* ── Control row: transport keys, scene keys and the Export key ─────────── */

interface ControlsProps {
  playing: boolean;
  loopEnabled: boolean;
  activePreset: string;
  soloCount: number;
  onPlayPause: () => void;
  onRewind: () => void;
  onLoopToggle: () => void;
  onApplyPreset: (preset: StemPreset) => void;
  onOpenExport: () => void;
}

export function TransportControls({
  playing,
  loopEnabled,
  activePreset,
  soloCount,
  onPlayPause,
  onRewind,
  onLoopToggle,
  onApplyPreset,
  onOpenExport,
}: ControlsProps) {
  return (
    <div className="control-row">
      <div className="transport-keys" role="group" aria-label="Transport">
        <button type="button" className="hkey icon" onClick={onRewind} aria-label="Rewind" title="Rewind to the start (Home)">
          <SkipBack size={17} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="hkey signal play"
          onClick={onPlayPause}
          aria-pressed={playing}
          aria-label={playing ? 'Pause' : 'Play'}
          title={playing ? 'Pause (Space)' : 'Play (Space)'}
        >
          {playing ? <Pause size={18} fill="currentColor" aria-hidden="true" /> : <Play size={18} fill="currentColor" aria-hidden="true" />}
          <span>{playing ? 'Pause' : 'Play'}</span>
        </button>
        <button
          type="button"
          className="hkey loop-key"
          onClick={onLoopToggle}
          aria-pressed={loopEnabled}
          title="Loop region — drag across the scope wave to change it, or use 2 bars in the practice rail"
        >
          <span className="loop-top">
            <span className="dot" aria-hidden="true" />
            Loop
          </span>
          <small>{loopEnabled ? 'on' : 'off'}</small>
        </button>
      </div>

      <div className="scene-keys" role="group" aria-label="Listening scenes">
        <span className="scene-label" aria-hidden="true">Scenes</span>
        {STEM_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className="scene-key"
            aria-pressed={activePreset === preset.id}
            onClick={() => onApplyPreset(preset)}
            title={`${preset.label} — ${preset.hint}`}
          >
            <span className="led" aria-hidden="true" />
            {preset.short}
          </button>
        ))}
        {activePreset === 'custom' ? (
          <button
            type="button"
            className="scene-key is-custom"
            aria-pressed
            onClick={() => onApplyPreset(STEM_PRESETS[0])}
            title="Custom solo combination — click to return every strip to the full mix"
          >
            <span className="led" aria-hidden="true" />
            Custom · {soloCount} solo
          </button>
        ) : null}
      </div>

      <button type="button" className="hkey export" onClick={onOpenExport} aria-label="Export" title="Open the output bay">
        <span>Export</span>
        <small aria-hidden="true">↗</small>
      </button>
    </div>
  );
}

/* ── Practice rail: loop, speed, transpose, click + BPM ─────────────────── */

interface PracticeProps {
  speed: number;
  semitones: number;
  loopEnabled: boolean;
  loopStart: number;
  loopEnd: number;
  hasCustomRange: boolean;
  metronome: boolean;
  bpm: number;
  rateSummary: string;
  playing: boolean;
  onSpeedChange: (speed: number) => void;
  onSemitonesChange: (semitones: number) => void;
  onLoopTwoBars: () => void;
  onLoopClear: () => void;
  onMetronomeToggle: () => void;
  onBpmChange: (bpm: number) => void;
}

export function PracticeRail({
  speed,
  semitones,
  loopEnabled,
  loopStart,
  loopEnd,
  hasCustomRange,
  metronome,
  bpm,
  rateSummary,
  playing,
  onSpeedChange,
  onSemitonesChange,
  onLoopTwoBars,
  onLoopClear,
  onMetronomeToggle,
  onBpmChange,
}: PracticeProps) {
  const loopReadout = hasCustomRange
    ? `${formatTime(loopStart, true)} → ${formatTime(loopEnd, true)}${loopEnabled ? '' : ' · off'}`
    : 'off';
  const transposeText = semitones === 0 ? '0' : semitones > 0 ? `+${semitones}` : `−${Math.abs(semitones)}`;
  const transposeNote = semitones === 0 ? 'original key' : `${semitones > 0 ? 'up' : 'down'} ${Math.abs(semitones)} st`;

  const handleBpm = (raw: string) => {
    const value = Number.parseInt(raw, 10);
    if (Number.isFinite(value)) onBpmChange(clamp(value, 40, 240));
  };

  return (
    <div className="practice-rail" role="group" aria-label="Practice controls">
      <span className="rail-label">Practice</span>

      <div className="rail-item">
        <span>Loop</span>
        <button
          type="button"
          className="rkey"
          onClick={onLoopTwoBars}
          title="Loop the bar under the playhead for two bars and switch loop on"
        >
          2 bars
        </button>
        <output className="wide" aria-live="off">{loopReadout}</output>
        <button
          type="button"
          className="rkey ghost"
          onClick={onLoopClear}
          disabled={!hasCustomRange}
          title="Clear the loop region and play the whole song again"
          aria-label="Clear loop region"
        >
          Clear
        </button>
      </div>

      <div className="rail-item">
        <span>Speed</span>
        <button
          type="button"
          className="rkey"
          onClick={() => onSpeedChange(speed - 0.05)}
          disabled={speed <= 0.5}
          aria-label="Slower"
          title="Slower — tape speed bends pitch with tempo"
        >
          −
        </button>
        <output>{speed.toFixed(2)}×</output>
        <button
          type="button"
          className="rkey"
          onClick={() => onSpeedChange(speed + 0.05)}
          disabled={speed >= 1.25}
          aria-label="Faster"
          title="Faster — tape speed bends pitch with tempo"
        >
          +
        </button>
        <button
          type="button"
          className="rkey icon-key"
          onClick={() => onSpeedChange(1)}
          disabled={Math.abs(speed - 1) < 0.001}
          aria-label="Reset speed to 1×"
          title="Back to original speed"
        >
          <RotateCcw size={11} aria-hidden="true" />
        </button>
      </div>

      <div className="rail-item">
        <span>Transpose</span>
        <button
          type="button"
          className="rkey"
          onClick={() => onSemitonesChange(semitones - 1)}
          disabled={semitones <= -7}
          aria-label="Transpose down one semitone"
          title="Down one semitone"
        >
          −
        </button>
        <output className="tr-val">{transposeText}</output>
        <button
          type="button"
          className="rkey"
          onClick={() => onSemitonesChange(semitones + 1)}
          disabled={semitones >= 7}
          aria-label="Transpose up one semitone"
          title="Up one semitone"
        >
          +
        </button>
        <button
          type="button"
          className="rkey icon-key"
          onClick={() => onSemitonesChange(0)}
          disabled={semitones === 0}
          aria-label="Reset transpose to original key"
          title="Back to the original key"
        >
          <RotateCcw size={11} aria-hidden="true" />
        </button>
        <small>{transposeNote}</small>
      </div>

      <div className="rail-item">
        <span>Click</span>
        <button
          type="button"
          className={cx('rkey', 'click-key')}
          onClick={onMetronomeToggle}
          aria-pressed={metronome}
          title="Metronome click on every beat; the first beat of each bar is higher"
        >
          {metronome ? 'On' : 'Off'}
        </button>
        <label className="bpm-inline" title="Click tempo — 40 to 240 BPM. The demo starts at 96; real separations start at 100 and do not detect tempo.">
          <input
            type="number"
            min={40}
            max={240}
            step={1}
            value={bpm}
            onChange={(event) => handleBpm(event.target.value)}
            aria-label="Tempo in beats per minute"
          />
          <span>bpm</span>
        </label>
      </div>

      <span
        className="rail-note"
        title={`Playing at ${rateSummary}${playing ? ' · live' : ''}. Speed and transpose affect monitoring only; exports use the original pitch and tempo.`}
      >
        PREVIEW ONLY · EXPORTS KEEP ORIGINAL TEMPO + PITCH
      </span>
    </div>
  );
}
