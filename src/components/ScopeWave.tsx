import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { clamp, formatTime } from '../lib/format';
import type { StemPeaks } from '../types';

interface Props {
  label: string;
  peaks: StemPeaks | undefined;
  color: string;
  duration: number;
  position: number;
  dimmed: boolean;
  loopEnabled: boolean;
  loopStart: number;
  loopEnd: number;
  tag: string;
  onSeek: (time: number) => void;
  onLoopChange: (start: number, end: number) => void;
}

interface DragStart {
  pointerId: number;
  startX: number;
  startT: number;
  moved: boolean;
}

interface LoopRegion {
  start: number;
  end: number;
}

const MIN_LOOP_SECONDS = 0.4;

/**
 * The MIX-face scope waveform: the focused stem's real peaks drawn as the DM-12 bar trace on a
 * recessed screen. Click or tap seeks; dragging horizontally sets a loop region.
 */
export function ScopeWave({
  label,
  peaks,
  color,
  duration,
  position,
  dimmed,
  loopEnabled,
  loopStart,
  loopEnd,
  tag,
  onSeek,
  onLoopChange,
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<DragStart | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [dragLoop, setDragLoop] = useState<LoopRegion | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      const next = { w: Math.max(1, Math.round(rect.width)), h: Math.max(1, Math.round(rect.height)) };
      setSize((prev) => (prev.w === next.w && prev.h === next.h ? prev : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const { w, h } = size;
    if (!canvas || w <= 1 || h <= 1) return;
    const dpr = Math.min(2.5, window.devicePixelRatio || 1);
    const pixelW = Math.max(1, Math.round(w * dpr));
    const pixelH = Math.max(1, Math.round(h * dpr));
    if (canvas.width !== pixelW || canvas.height !== pixelH) {
      canvas.width = pixelW;
      canvas.height = pixelH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      console.warn('[deformer-studio] 2D canvas context unavailable for the MIX scope.');
      return;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const safeDuration = Math.max(0.001, duration);
    const xOf = (time: number) => clamp((time / safeDuration) * w, 0, w);
    const mid = h / 2;
    // Loop handles and playhead follow the palette tokens, not hard-coded colours.
    const scopeStyles = getComputedStyle(canvas);
    const signalColor = scopeStyles.getPropertyValue('--signal').trim() || '#e02b20';
    const chalkColor = scopeStyles.getPropertyValue('--chalk').trim() || '#f1f6f4';

    if (peaks && peaks.max.length > 0) {
      const count = peaks.max.length;
      const barCount = Math.max(24, Math.floor(w / 5.4));
      const step = w / barCount;
      const barW = Math.max(2, step - 2.2);
      const maxAmp = Math.max(8, h - 16);
      const radius = Math.min(barW / 2, 1.6);
      ctx.fillStyle = color;
      ctx.globalAlpha = dimmed ? 0.32 : 1;
      for (let b = 0; b < barCount; b += 1) {
        const i0 = Math.floor((b / barCount) * count);
        const i1 = Math.min(count - 1, Math.max(i0, Math.floor(((b + 1) / barCount) * count) - 1));
        let amp = 0;
        for (let i = i0; i <= i1; i += 1) {
          amp = Math.max(amp, Math.abs(peaks.max[i] ?? 0), Math.abs(peaks.min[i] ?? 0));
        }
        const barH = Math.max(4, Math.min(maxAmp, amp * maxAmp));
        const x = b * step + (step - barW) / 2;
        const y = mid - barH / 2;
        if (typeof ctx.roundRect === 'function') {
          ctx.beginPath();
          ctx.roundRect(x, y, barW, barH, radius);
          ctx.fill();
        } else {
          ctx.fillRect(x, y, barW, barH);
        }
      }
      ctx.globalAlpha = 1;
    } else {
      ctx.fillStyle = chalkColor;
      ctx.globalAlpha = 0.55;
      ctx.font = '500 11px "IBM Plex Mono", Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('No audio buffer for this stem', w / 2, mid + 4);
      ctx.globalAlpha = 1;
    }

    const region = dragLoop ?? (loopEnabled ? { start: loopStart, end: loopEnd } : null);
    if (region) {
      const lx = xOf(region.start);
      const rx = xOf(region.end);
      ctx.fillStyle = 'rgba(8,10,16,0.5)';
      if (lx > 0) ctx.fillRect(0, 0, lx, h);
      if (rx < w) ctx.fillRect(rx, 0, w - rx, h);
      ctx.globalAlpha = 0.06;
      ctx.fillStyle = chalkColor;
      ctx.fillRect(lx, 0, Math.max(0, rx - lx), h);
      ctx.globalAlpha = 1;
      ctx.fillStyle = signalColor;
      ctx.fillRect(Math.round(lx) - 1, 0, 2, h);
      ctx.fillRect(Math.round(rx) - 1, 0, 2, h);
    }

    const px = Math.round(xOf(clamp(position, 0, safeDuration)));
    ctx.fillStyle = 'rgba(6,8,14,0.55)';
    ctx.fillRect(px - 2.5, 0, 5, h);
    ctx.fillStyle = chalkColor;
    ctx.fillRect(px - 1, 0, 2, h);
    ctx.beginPath();
    ctx.moveTo(px - 5.5, 0);
    ctx.lineTo(px + 5.5, 0);
    ctx.lineTo(px, 7);
    ctx.closePath();
    ctx.fill();
  }, [size, peaks, color, duration, position, dimmed, loopEnabled, loopStart, loopEnd, dragLoop]);

  const timeAt = (clientX: number): number => {
    const el = wrapRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return clamp(((clientX - rect.left) / rect.width) * duration, 0, duration);
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    dragRef.current = { pointerId: event.pointerId, startX: event.clientX, startT: timeAt(event.clientX), moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (!drag.moved && Math.abs(event.clientX - drag.startX) > 6) drag.moved = true;
    if (drag.moved) {
      const t = timeAt(event.clientX);
      setDragLoop({ start: Math.min(drag.startT, t), end: Math.max(drag.startT, t) });
    }
  };

  const endPointer = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    setDragLoop(null);
    if (event.type === 'pointercancel') return;
    const t = timeAt(event.clientX);
    if (drag.moved) {
      const start = Math.min(drag.startT, t);
      const end = Math.max(drag.startT, t);
      if (end - start < MIN_LOOP_SECONDS) onSeek(t);
      else onLoopChange(start, end);
    } else {
      onSeek(drag.startT);
    }
  };

  const region = dragLoop ?? (loopEnabled ? { start: loopStart, end: loopEnd } : null);
  const durationLabel = formatTime(duration, true);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 5 : 1;
    let next: number | null = null;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') next = position - step;
    else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') next = position + step;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = duration;
    else if (event.key === 'PageDown') next = position - 5;
    else if (event.key === 'PageUp') next = position + 5;
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    onSeek(clamp(next, 0, duration));
  };

  return (
    <div
      ref={wrapRef}
      className="scope-wave"
      role="slider"
      tabIndex={0}
      aria-label={`${label} waveform — click to seek, drag across to set a loop region`}
      aria-orientation="horizontal"
      aria-valuemin={0}
      aria-valuemax={Math.round(duration * 10) / 10}
      aria-valuenow={Number(clamp(position, 0, duration).toFixed(1))}
      aria-valuetext={`${formatTime(position, true)} of ${durationLabel}`}
      title={`${label} waveform — click or drag to seek; drag across to set a loop region`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endPointer}
      onPointerCancel={endPointer}
      onKeyDown={handleKeyDown}
    >
      <canvas ref={canvasRef} className="scope-canvas" aria-hidden="true" />
      <span className="scope-tag">{tag}</span>
      <span className="scope-caption" aria-hidden="true">
        {region ? `LOOP ${formatTime(region.start, true)} → ${formatTime(region.end, true)}` : 'CLICK TO SEEK · DRAG FOR LOOP · CAP CHANGES SCOPE'}
      </span>
    </div>
  );
}
