export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export function formatTime(seconds: number, precise = false): string {
  if (!Number.isFinite(seconds) || seconds < 0) return precise ? '0:00.0' : '0:00';
  const total = precise ? Math.floor(seconds * 10) / 10 : Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = Math.floor(total % 60);
  if (precise) {
    const tenths = Math.round((total - Math.floor(total)) * 10) % 10;
    const base = h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
    return `${base}.${tenths}`;
  }
  const base = h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
  return base;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / 1024 ** i;
  return `${value >= 100 || i === 0 ? Math.round(value) : value.toFixed(1)} ${units[i]}`;
}

export function formatDurationShort(seconds: number): string {
  if (seconds < 60) return `${Math.round(seconds)} sec`;
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return s === 0 ? `${m} min` : `${m} min ${s} sec`;
}

export function formatRelativeTime(timestampMs: number): string {
  const delta = Math.max(0, Date.now() - timestampMs);
  const mins = Math.floor(delta / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} d ago`;
  return new Date(timestampMs).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function gainToDb(gain: number): string {
  if (gain <= 0.0001) return '−∞ dB';
  const db = 20 * Math.log10(gain);
  const rounded = Math.abs(db) < 0.05 ? 0 : db;
  const sign = rounded > 0 ? '+' : rounded < 0 ? '−' : '';
  return `${sign}${Math.abs(rounded).toFixed(1)} dB`;
}

/** dB readout for a linear mixer gain (0..1.3) as printed on the DM-12 strips. Silent reads −∞. */
export function formatGainDb(gain: number): string {
  if (gain <= 0.005) return '−∞';
  const db = 20 * Math.log10(gain);
  const rounded = Math.abs(db) < 0.05 ? 0 : db;
  return `${rounded.toFixed(1)} dB`;
}

/** Pan readout for a -1..1 pan position: C, L28, R32. */
export function panLabel(pan: number): string {
  if (Math.abs(pan) < 0.02) return 'C';
  return pan < 0 ? `L${Math.round(-pan * 100)}` : `R${Math.round(pan * 100)}`;
}

export function semitonesToRate(semitones: number): number {
  return 2 ** (semitones / 12);
}

export function rateToPercent(rate: number): string {
  const pct = Math.round(rate * 100);
  return `${pct}%`;
}

export function transposeLabel(semitones: number): string {
  if (semitones === 0) return 'Original key';
  const sign = semitones > 0 ? '+' : '−';
  return `${sign}${Math.abs(semitones)} semitone${Math.abs(semitones) === 1 ? '' : 's'}`;
}

export function sanitizeFilename(name: string): string {
  const cleaned = name
    .replace(/\.[^./\\]+$/, '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.slice(0, 80) || 'deformer-session';
}

export function titleFromFilename(filename: string): string {
  return filename
    .replace(/\.[^./\\]+$/, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || 'Untitled track';
}

export function stemLabel(stem: string): string {
  return stem.replace(/_/g, ' ');
}
