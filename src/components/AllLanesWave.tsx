import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { STEMS } from '../data/stems';
import { clamp, cx, formatTime } from '../lib/format';
import type { StemName, StemPeaks } from '../types';

interface Props {
  stems: StemName[];
  peaks: Partial<Record<StemName, StemPeaks>>;
  duration: number;
  position: number;
  focusStem: StemName;
  audible: Record<StemName, boolean>;
  loopEnabled: boolean;
  loopStart: number;
  loopEnd: number;
  tag: string;
  onSeek: (time: number) => void;
  onLoopChange: (start: number, end: number) => void;
  onFocus: (stem: StemName) => void;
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

/** Left column reserved for the three-letter stem codes (px). Must match the CSS label column. */
const LABEL_W = 42;
const MIN_LOOP_SECONDS = 0.4;

/**
 * The MIX-face "all twelve" scope: every stem's real peaks stacked as colour bar traces on one
 * shared timeline, with one playhead and one loop region. Click a lane code to focus that stem;
 * click or drag anywhere else to seek or set a loop — same gestures as the focused ScopeWave.
 */
export function AllLanesWave({
  stems,
  peaks,
  duration,
  position,
  focusStem,
  audible,
  loopEnabled,
  loopStart,
  loopEnd,
  tag,
  onSeek,
  onLoopChange,
  onFocus,
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const baseRef = useRef<HTMLCanvasElement | null>(null);
  const baseKeyRef = useRef('');
  const dragRef = useRef<DragStart | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [dragLoop, setDragLoop] = useState<LoopRegion | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const measure = () => {
      const body = el.querySelector('.lanes-body') as HTMLElement | null;
      const rect = (body ?? el).getBoundingClientRect();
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
      console.warn('[deformer-studio] 2D canvas context unavailable for the all-lanes scope.');
      return;
    }

    const safeDuration = Math.max(0.001, duration);
    const plotX = LABEL_W;
    const plotW = Math.max(1, w - plotX);
    const xOf = (time: number) => plotX + clamp(time / safeDuration, 0, 1) * plotW;
    const scopeStyles = getComputedStyle(canvas);
    const signalColor = scopeStyles.getPropertyValue('--signal').trim() || '#e02b20';
    const chalkColor = scopeStyles.getPropertyValue('--chalk').trim() || '#f1f6f4';
    const region = dragLoop ?? (loopEnabled ? { start: loopStart, end: loopEnd } : null);
    const audibleKey = stems.map((stem) => (audible[stem] ? '1' : '0')).join('');
    const loopKey = region ? `${region.start.toFixed(3)}-${region.end.toFixed(3)}` : '';
    const baseKey = [w, h, dpr, duration, focusStem, audibleKey, loopKey, stems.join(',')].join('|');

    if (!baseRef.current) baseRef.current = document.createElement('canvas');
    const base = baseRef.current;
    if (base.width !== pixelW || base.height !== pixelH) {
      base.width = pixelW;
      base.height = pixelH;
      baseKeyRef.current = '';
    }

    if (baseKeyRef.current !== baseKey) {
      baseKeyRef.current = baseKey;
      const bctx = base.getContext('2d');
      if (!bctx) {
        console.warn('[deformer-studio] 2D base context unavailable for the all-lanes scope.');
        return;
      }
      bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      bctx.clearRect(0, 0, w, h);
      const count = Math.max(1, stems.length);
      const rowH = h / count;

      for (let i = 0; i < stems.length; i += 1) {
        const stem = stems[i];
        const meta = STEMS[stem];
        const focused = stem === focusStem;
        const rowY = i * rowH;
        const mid = rowY + rowH / 2;
        if (focused) {
          bctx.fillStyle = 'rgba(241, 246, 244, 0.075)';
          bctx.fillRect(0, rowY, w, rowH);
        }
        if (i > 0) {
          bctx.fillStyle = 'rgba(241, 246, 244, 0.05)';
          bctx.fillRect(plotX, Math.round(rowY), plotW, 1);
        }

        const stemPeaks = peaks[stem];
        if (stemPeaks && stemPeaks.max.length > 0) {
          const samples = stemPeaks.max.length;
          const barCount = Math.max(16, Math.floor(plotW / 5));
          const step = plotW / barCount;
          const barW = Math.max(1.4, step - 2.1);
          const maxAmp = Math.max(4, rowH - 4.5);
          const radius = Math.min(barW / 2, 1.2);
          const dimmed = !audible[stem];
          bctx.fillStyle = meta?.color ?? chalkColor;
          bctx.globalAlpha = dimmed ? 0.26 : focused ? 1 : 0.84;
          for (let b = 0; b < barCount; b += 1) {
            const i0 = Math.floor((b / barCount) * samples);
            const i1 = Math.min(samples - 1, Math.max(i0, Math.floor(((b + 1) / barCount) * samples) - 1));
            let amp = 0;
            for (let k = i0; k <= i1; k += 1) {
              amp = Math.max(amp, Math.abs(stemPeaks.max[k] ?? 0), Math.abs(stemPeaks.min[k] ?? 0));
            }
            const barH = Math.max(1.4, Math.min(maxAmp, amp * maxAmp));
            const x = plotX + b * step + (step - barW) / 2;
            const y = mid - barH / 2;
            if (typeof bctx.roundRect === 'function') {
              bctx.beginPath();
              bctx.roundRect(x, y, barW, barH, radius);
              bctx.fill();
            } else {
              bctx.fillRect(x, y, barW, barH);
            }
          }
          bctx.globalAlpha = 1;
        } else {
          bctx.fillStyle = 'rgba(241, 246, 244, 0.18)';
          bctx.fillRect(plotX, Math.round(mid), plotW, 1);
        }
      }

      if (region) {
        const lx = xOf(region.start);
        const rx = xOf(region.end);
        bctx.fillStyle = 'rgba(8, 10, 16, 0.55)';
        if (lx > plotX) bctx.fillRect(plotX, 0, lx - plotX, h);
        if (rx < w) bctx.fillRect(rx, 0, w - rx, h);
        bctx.globalAlpha = 0.07;
        bctx.fillStyle = chalkColor;
        bctx.fillRect(lx, 0, Math.max(0, rx - lx), h);
        bctx.globalAlpha = 1;
        bctx.fillStyle = signalColor;
        bctx.fillRect(Math.round(lx) - 1, 0, 2, h);
        bctx.fillRect(Math.round(rx) - 1, 0, 2, h);
      }
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, pixelW, pixelH);
    ctx.drawImage(base, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const px = Math.round(xOf(clamp(position, 0, safeDuration)));
    ctx.fillStyle = 'rgba(6, 8, 14, 0.55)';
    ctx.fillRect(px - 2.5, 0, 5, h);
    ctx.fillStyle = chalkColor;
    ctx.fillRect(px - 1, 0, 2, h);
    ctx.beginPath();
    ctx.moveTo(px - 5.5, 0);
    ctx.lineTo(px + 5.5, 0);
    ctx.lineTo(px, 7);
    ctx.closePath();
    ctx.fill();
  }, [size, stems, peaks, duration, position, focusStem, audible, loopEnabled, loopStart, loopEnd, dragLoop]);

  const timeAt = (clientX: number): number => {
    const el = wrapRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const plotW = Math.max(1, rect.width - LABEL_W);
    return clamp(((clientX - rect.left - LABEL_W) / plotW) * duration, 0, duration);
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest('.lane-label')) return;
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

  const region = dragLoop ?? (loopEnabled ? { start: loopStart, end: loopEnd } : null);
  const durationLabel = formatTime(duration, true);

  return (
    <div
      ref={wrapRef}
      className="scope-wave scope-lanes"
      role="slider"
      tabIndex={0}
      aria-label={`All ${stems.length} stem waveforms — click to seek, drag across to set a loop region, click a lane code to focus that stem`}
      aria-orientation="horizontal"
      aria-valuemin={0}
      aria-valuemax={Math.round(duration * 10) / 10}
      aria-valuenow={Number(clamp(position, 0, duration).toFixed(1))}
      aria-valuetext={`${formatTime(position, true)} of ${durationLabel}`}
      title="All twelve traces — click or drag to seek; drag across to set a loop region; click a code to focus that stem"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endPointer}
      onPointerCancel={endPointer}
      onKeyDown={handleKeyDown}
    >
      <div className="lanes-body">
        <canvas ref={canvasRef} className="scope-canvas lanes-canvas" aria-hidden="true" />
        <div className="lane-labels" role="group" aria-label="Focus a stem trace">
          {stems.map((stem) => {
            const meta = STEMS[stem];
            const focused = stem === focusStem;
            return (
              <button
                key={stem}
                type="button"
                tabIndex={-1}
                className={cx('lane-label', focused && 'is-focused', !audible[stem] && 'is-dim')}
                style={{ '--c': meta.color } as CSSProperties}
                onClick={() => onFocus(stem)}
                aria-label={`Focus ${meta.label} trace`}
                aria-pressed={focused}
                title={`${meta.label} — click to focus this trace`}
              >
                {meta.code}
              </button>
            );
          })}
        </div>
      </div>
      <div className="lanes-foot">
        <span className="scope-tag">{tag}</span>
        <span className="scope-caption" aria-hidden="true">
          {region ? `LOOP ${formatTime(region.start, true)} → ${formatTime(region.end, true)}` : 'CLICK SEEKS · DRAG LOOPS'}
        </span>
      </div>
    </div>
  );
}
