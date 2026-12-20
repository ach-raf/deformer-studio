import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { clamp, cx, formatTime } from '../lib/format';

interface Props {
  duration: number;
  loopEnabled: boolean;
  loopStart: number;
  loopEnd: number;
  onSeek: (time: number) => void;
  onLoopChange: (start: number, end: number) => void;
}

interface DragState {
  startX: number;
  curX: number;
  startT: number;
  curT: number;
  moved: boolean;
}

function pickSteps(duration: number): { major: number; minor: number } {
  const majors = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
  const major = majors.find((candidate) => duration / candidate <= 8) ?? 600;
  const minor = major >= 10 ? major / 5 : major >= 2 ? major / 4 : 0.25;
  return { major, minor };
}

export function TimelineRuler({ duration, loopEnabled, loopStart, loopEnd, onSeek, onLoopChange }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) setWidth(entry.contentRect.width);
    });
    observer.observe(el);
    setWidth(el.getBoundingClientRect().width);
    return () => observer.disconnect();
  }, []);

  const ticks = useMemo(() => {
    const { major, minor } = pickSteps(duration);
    const list: Array<{ t: number; major: boolean; label: boolean }> = [];
    const count = Math.floor(duration / minor + 1e-6);
    for (let i = 0; i <= count; i += 1) {
      const t = i * minor;
      const isMajor = Math.abs(t / major - Math.round(t / major)) < 1e-4;
      list.push({ t, major: isMajor, label: isMajor && t < duration - major * 0.35 });
    }
    return { list, major };
  }, [duration]);

  const timeAt = (clientX: number): number => {
    const el = rootRef.current;
    if (!el || width <= 0) return 0;
    const rect = el.getBoundingClientRect();
    return clamp(((clientX - rect.left) / rect.width) * duration, 0, duration);
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const t = timeAt(event.clientX);
    const next: DragState = { startX: event.clientX, curX: event.clientX, startT: t, curT: t, moved: false };
    dragRef.current = next;
    setDrag(next);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = dragRef.current;
    if (!current) return;
    const moved = current.moved || Math.abs(event.clientX - current.startX) > 4;
    const next: DragState = { ...current, curX: event.clientX, curT: timeAt(event.clientX), moved };
    dragRef.current = next;
    setDrag(next);
  };

  const finishDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = dragRef.current;
    dragRef.current = null;
    setDrag(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (!current) return;
    const endT = timeAt(event.clientX);
    if (current.moved) {
      const a = Math.min(current.startT, endT);
      const b = Math.max(current.startT, endT);
      if (b - a < 0.4) onSeek(endT);
      else onLoopChange(a, b);
    } else {
      onSeek(current.startT);
    }
  };

  const handlePointerCancel = (event: ReactPointerEvent<HTMLDivElement>) => {
    dragRef.current = null;
    setDrag(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  const customLoop = loopEnabled || loopEnd - loopStart < duration - 0.05;
  const bracket = drag
    ? { start: Math.min(drag.startT, drag.curT), end: Math.max(drag.startT, drag.curT), preview: true, enabled: true }
    : customLoop
      ? { start: loopStart, end: loopEnd, preview: false, enabled: loopEnabled }
      : null;

  const pct = (time: number) => `${(time / Math.max(0.001, duration)) * 100}%`;

  return (
    <div
      ref={rootRef}
      className={cx('ruler', drag && 'is-dragging')}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={handlePointerCancel}
      role="presentation"
      title="Click to seek · drag across the ruler to set a loop region"
    >
      <div className="ruler-ticks" aria-hidden="true">
        {ticks.list.map((tick) => (
          <span
            key={tick.t.toFixed(3)}
            className={cx('ruler-tick', tick.major && 'is-major')}
            style={{ left: pct(tick.t) }}
          >
            {tick.label ? <em>{formatTime(tick.t)}</em> : null}
          </span>
        ))}
      </div>
      {bracket ? (
        <div
          className={cx('loop-bracket', !bracket.enabled && 'is-off', bracket.preview && 'is-preview')}
          style={{ left: pct(bracket.start), width: `${Math.max(0, ((bracket.end - bracket.start) / Math.max(0.001, duration)) * 100)}%` }}
          aria-hidden="true"
        >
          <span className="loop-handle loop-handle-left" />
          <span className="loop-handle loop-handle-right" />
          <span className="loop-bracket-label mono">
            {bracket.preview ? `${bracket.end - bracket.start >= 0.4 ? 'LOOP' : 'SEEK'} · ${formatTime(Math.max(0, bracket.end - bracket.start), true)}` : `LOOP · ${formatTime(Math.max(0, bracket.end - bracket.start), true)}`}
          </span>
        </div>
      ) : null}
    </div>
  );
}
