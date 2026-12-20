import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { clamp } from '../lib/format';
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
  bpm: number;
  onSeek: (time: number) => void;
}

interface Size {
  w: number;
  h: number;
  dpr: number;
}

export function LaneCanvas({ label, peaks, color, duration, position, dimmed, loopEnabled, loopStart, loopEnd, bpm, onSeek }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const baseRef = useRef<HTMLCanvasElement | null>(null);
  const previewRef = useRef<number | null>(null);
  const dragRef = useRef<{ pointerId: number; startX: number; startTime: number; moved: boolean } | null>(null);
  const [size, setSize] = useState<Size>({ w: 0, h: 0, dpr: 1 });

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      const next: Size = { w: Math.max(1, Math.round(rect.width)), h: Math.max(1, Math.round(rect.height)), dpr: Math.min(2.5, window.devicePixelRatio || 1) };
      setSize((prev) => (prev.w === next.w && prev.h === next.h && prev.dpr === next.dpr ? prev : next));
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

  const rebuildBase = useCallback(() => {
    const { w, h, dpr } = size;
    if (w <= 1 || h <= 1) return;
    const canvas = baseRef.current ?? document.createElement('canvas');
    baseRef.current = canvas;
    const pixelW = Math.max(1, Math.round(w * dpr));
    const pixelH = Math.max(1, Math.round(h * dpr));
    if (canvas.width !== pixelW || canvas.height !== pixelH) {
      canvas.width = pixelW;
      canvas.height = pixelH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      console.warn('[deformer-studio] 2D canvas context unavailable for waveform lane.');
      return;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const safeDuration = Math.max(0.001, duration);
    const xOf = (time: number) => (time / safeDuration) * w;

    // Beat and bar grid, faint enough to guide without competing with the waveform.
    if (bpm > 0) {
      const beatSec = 60 / bpm;
      const barSec = beatSec * 4;
      const barPx = (barSec / safeDuration) * w;
      ctx.lineWidth = 1;
      if (barPx > 14) {
        ctx.strokeStyle = 'rgba(243, 239, 230, 0.045)';
        ctx.beginPath();
        for (let t = 0; t <= safeDuration + 1e-4; t += barSec) {
          const x = Math.round(xOf(t)) + 0.5;
          ctx.moveTo(x, 0);
          ctx.lineTo(x, h);
        }
        ctx.stroke();
      }
      if (barPx > 96) {
        ctx.strokeStyle = 'rgba(243, 239, 230, 0.022)';
        ctx.beginPath();
        for (let t = 0; t <= safeDuration + 1e-4; t += beatSec) {
          const x = Math.round(xOf(t)) + 0.5;
          ctx.moveTo(x, 0);
          ctx.lineTo(x, h);
        }
        ctx.stroke();
      }
    }

    // Outside-loop shade
    if (loopEnabled && loopEnd > loopStart + 0.01) {
      const lx = clamp(xOf(loopStart), 0, w);
      const rx = clamp(xOf(loopEnd), 0, w);
      ctx.fillStyle = 'rgba(6, 7, 9, 0.56)';
      if (lx > 0) ctx.fillRect(0, 0, lx, h);
      if (rx < w) ctx.fillRect(rx, 0, w - rx, h);
      ctx.fillStyle = 'rgba(255, 92, 53, 0.045)';
      ctx.fillRect(lx, 0, Math.max(0, rx - lx), h);
    }

    // centre line
    ctx.fillStyle = 'rgba(243, 239, 230, 0.055)';
    ctx.fillRect(0, Math.round(h / 2), w, 1);

    if (peaks && peaks.max.length > 0) {
      const count = peaks.max.length;
      const centerY = Math.round(h / 2) + 0.5;
      const maxAmp = h * 0.37;
      ctx.lineCap = 'round';
      ctx.lineWidth = w < 380 ? 1.5 : 1.9;
      ctx.strokeStyle = color;
      ctx.globalAlpha = dimmed ? 0.2 : 0.94;
      ctx.beginPath();
      const step = w < 380 ? 2.5 : 3;
      for (let x = 1.5; x < w - 1; x += step) {
        const i0 = Math.floor((x / w) * count);
        const i1 = Math.min(count - 1, Math.floor(((x + step) / w) * count));
        let hi = 0;
        let lo = 0;
        for (let i = i0; i <= Math.max(i0, i1); i += 1) {
          hi = Math.max(hi, Math.abs(peaks.max[i] ?? 0));
          lo = Math.max(lo, Math.abs(peaks.min[i] ?? 0));
        }
        const amp = Math.max(1.1, Math.max(hi, lo) * maxAmp);
        ctx.moveTo(x, centerY - amp);
        ctx.lineTo(x, centerY + amp);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    } else {
      ctx.fillStyle = 'rgba(243, 239, 230, 0.35)';
      ctx.font = '600 11px "Manrope Variable", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('No audio buffer for this stem', w / 2, h / 2 + 4);
    }
  }, [size, duration, bpm, loopEnabled, loopStart, loopEnd, peaks, color, dimmed]);

  const drawOverlay = useCallback(() => {
    const canvas = canvasRef.current;
    const base = baseRef.current;
    const { w, h, dpr } = size;
    if (!canvas || !base || w <= 1 || h <= 1) return;
    const pixelW = Math.max(1, Math.round(w * dpr));
    const pixelH = Math.max(1, Math.round(h * dpr));
    if (canvas.width !== pixelW || canvas.height !== pixelH) {
      canvas.width = pixelW;
      canvas.height = pixelH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(base, 0, 0);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const safeDuration = Math.max(0.001, duration);
    const xOf = (time: number) => clamp((time / safeDuration) * w, 0, w);

    if (loopEnabled) {
      ctx.strokeStyle = 'rgba(255, 92, 53, 0.72)';
      ctx.lineWidth = 1;
      for (const edge of [loopStart, loopEnd]) {
        const x = Math.round(xOf(edge)) + 0.5;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
    }

    const preview = previewRef.current;
    const played = preview ?? position;
    const headX = Math.round(xOf(played)) + 0.5;
    ctx.save();
    ctx.shadowColor = preview !== null ? 'rgba(255, 139, 107, 0.65)' : 'rgba(247, 243, 234, 0.45)';
    ctx.shadowBlur = 6;
    ctx.strokeStyle = preview !== null ? '#ffb39b' : '#f7f3ea';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(headX, 0);
    ctx.lineTo(headX, h);
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = preview !== null ? '#ffb39b' : '#f7f3ea';
    ctx.beginPath();
    ctx.moveTo(headX - 4.5, 0);
    ctx.lineTo(headX + 4.5, 0);
    ctx.lineTo(headX, 5.5);
    ctx.closePath();
    ctx.fill();
  }, [size, duration, loopEnabled, loopStart, loopEnd, position]);

  useEffect(() => {
    rebuildBase();
    drawOverlay();
  }, [rebuildBase, drawOverlay]);

  const timeAt = (clientX: number): number => {
    const el = wrapRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return clamp(((clientX - rect.left) / rect.width) * duration, 0, duration);
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const t = timeAt(event.clientX);
    dragRef.current = { pointerId: event.pointerId, startX: event.clientX, startTime: t, moved: false };
    previewRef.current = t;
    event.currentTarget.setPointerCapture(event.pointerId);
    onSeek(t);
    drawOverlay();
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    drag.moved = drag.moved || Math.abs(event.clientX - drag.startX) > 2;
    previewRef.current = timeAt(event.clientX);
    drawOverlay();
  };

  const endScrub = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const finalTime = timeAt(event.clientX);
    dragRef.current = null;
    previewRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (drag.moved) onSeek(finalTime);
    drawOverlay();
  };

  return (
    <div
      ref={wrapRef}
      className="lane-wrap"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endScrub}
      onPointerCancel={endScrub}
      title={`${label} waveform — click or drag to seek`}
      aria-hidden="true"
    >
      <canvas ref={canvasRef} className="lane-canvas" />
    </div>
  );
}
