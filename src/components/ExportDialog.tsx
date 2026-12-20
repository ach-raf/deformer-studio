import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Check, CircleAlert, Download, Info, LoaderCircle, Package, Sliders, X } from 'lucide-react';
import { STEMS, STEM_ORDER } from '../data/stems';
import { cx, formatBytes, formatTime, sanitizeFilename } from '../lib/format';
import { saveBinary } from '../lib/tauri';
import {
  exportFilename,
  renderMixdown,
  renderStemPack,
  resolveRange,
  type WavBitDepth,
} from '../lib/wav';
import type { MixState, SessionData, StemName } from '../types';

interface Props {
  open: boolean;
  onClose: () => void;
  session: SessionData;
  mix: MixState;
  loop: { start: number; end: number };
  defaultBitDepth: WavBitDepth;
  defaultNormalize: boolean;
  onToast: (tone: 'info' | 'success' | 'error', title: string, detail?: string) => void;
}

const BIT_DEPTHS: Array<{ value: WavBitDepth; label: string; hint: string }> = [
  { value: 16, label: '16-bit', hint: 'CD quality — smallest files' },
  { value: 24, label: '24-bit', hint: 'Best for DAWs — plenty of headroom' },
  { value: 32, label: '32-bit float', hint: 'Untruncated headroom for further processing' },
];

function bytesPerSample(depth: WavBitDepth): number {
  return depth === 16 ? 2 : depth === 24 ? 3 : 4;
}

export function ExportDialog({ open, onClose, session, mix, loop, defaultBitDepth, defaultNormalize, onToast }: Props) {
  const [scope, setScope] = useState<'mix' | 'stems'>('mix');
  const [bitDepth, setBitDepth] = useState<WavBitDepth>(defaultBitDepth);
  const [rangeChoice, setRangeChoice] = useState<'full' | 'loop'>('full');
  const [selected, setSelected] = useState<Set<StemName>>(new Set(session.stems));
  const [normalize, setNormalize] = useState(defaultNormalize);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState('');

  const hasCustomRange = loop.end - loop.start < session.duration - 0.05 && loop.end - loop.start > 0.15;

  useEffect(() => {
    if (!open) return;
    setScope('mix');
    setBitDepth(defaultBitDepth);
    setRangeChoice('full');
    setSelected(new Set(session.stems));
    setNormalize(defaultNormalize);
    setBusy(false);
    setError(null);
    setNote('');
  }, [open, session, defaultBitDepth, defaultNormalize]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onClose]);

  const anySolo = useMemo(
    () => session.stems.some((stem) => mix[stem].solo),
    [session.stems, mix],
  );
  const audibleStems = useMemo(
    () =>
      session.stems.filter((stem) => {
        const state = mix[stem];
        return !state.muted && state.volume > 0.0005 && (!anySolo || state.solo);
      }),
    [session.stems, mix, anySolo],
  );

  if (!open) return null;

  const effectiveRange = resolveRange(session, rangeChoice, loop);
  const rangeSeconds = effectiveRange.end - effectiveRange.start;
  const rangeLabel = `${formatTime(effectiveRange.start, true)} – ${formatTime(effectiveRange.end, true)}`;
  const stemCount = session.stems.filter((s) => selected.has(s)).length;
  const nominalBytes = Math.round(rangeSeconds * session.sampleRate * 2 * bytesPerSample(bitDepth) * (scope === 'mix' ? 1 : stemCount) + 48 * 1024 * stemCount);
  const mixDisabled = scope === 'mix' && audibleStems.length === 0;
  const stemDisabled = scope === 'stems' && stemCount === 0;
  const exportDisabled = busy || mixDisabled || stemDisabled;

  const toggleStem = (stem: StemName) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(stem)) {
        if (next.size === 1) return prev;
        next.delete(stem);
      } else {
        next.add(stem);
      }
      return next;
    });
  };

  const handleExport = async () => {
    if (exportDisabled) return;
    setError(null);
    setBusy(true);
    setNote('Rendering audio on this device…');
    await new Promise<void>((resolve) => window.setTimeout(resolve, 40));
    try {
      const range = resolveRange(session, rangeChoice, loop);
      let bytes: Uint8Array;
      let filename: string;
      let detail: string;
      if (scope === 'mix') {
        const result = renderMixdown(session, mix, range, bitDepth, normalize);
        bytes = result.bytes;
        filename = exportFilename(session, rangeChoice === 'loop' ? 'loop-mixdown' : 'mixdown');
        detail = `WAV ${bitDepth === 32 ? '32-bit float' : `${bitDepth}-bit`} · ${formatTime(range.end - range.start, true)} · ${audibleStems.length} stem${audibleStems.length === 1 ? '' : 's'} mixed`;
      } else {
        const stems = STEM_ORDER.filter((stem) => selected.has(stem) && session.stems.includes(stem));
        const result = renderStemPack(session, mix, stems, range, bitDepth);
        bytes = result.bytes;
        filename = `${sanitizeFilename(session.title)} - stems.zip`;
        detail = `${result.count} WAV stems + session-info.txt · ${bitDepth === 32 ? '32-bit float' : `${bitDepth}-bit`}`;
      }
      setNote('Waiting for the save location…');
      const outcome = await saveBinary(bytes, filename);
      if (outcome === 'cancelled') {
        setNote('Save cancelled — nothing was written.');
        setBusy(false);
        return;
      }
      onToast('success', outcome === 'saved' ? 'Export saved' : 'Export downloaded', `${filename} · ${detail} · ${formatBytes(bytes.length)}`);
      console.info('[deformer-studio] Export complete.', { scope, filename, bytes: bytes.length, range });
      setBusy(false);
      onClose();
    } catch (caught) {
      console.error('[deformer-studio] Export failed.', caught);
      const message = caught instanceof Error ? caught.message : 'Unknown export error.';
      setError(message);
      setNote('');
      setBusy(false);
      onToast('error', 'Export failed', message);
    }
  };

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <section className="modal modal-export" role="dialog" aria-modal="true" aria-labelledby="export-title">
        <header className="modal-head">
          <div>
            <span className="eyebrow-sm"><Download size={14} /> Export</span>
            <h2 id="export-title">Export your audio.</h2>
            <p>{session.title} · {session.source === 'demo' ? 'built-in demo session' : `separated with ${session.modelLabel}`} · {session.sampleRate.toLocaleString()} Hz</p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close export dialog" disabled={busy} autoFocus>
            <X size={18} />
          </button>
        </header>

        <div className="modal-body export-body">
          <div className="export-group">
            <span className="export-legend">What are we making?</span>
            <div className="choice-grid">
              <button type="button" className={cx('choice-card', scope === 'mix' && 'is-active')} onClick={() => setScope('mix')} aria-pressed={scope === 'mix'}>
                <span className="choice-icon"><Sliders size={19} /></span>
                <span className="choice-copy">
                  <strong>Mixdown</strong>
                  <small>One stereo WAV of exactly what you hear: faders, pans, mutes and solos included.</small>
                </span>
                <span className="choice-radio" aria-hidden="true" />
              </button>
              <button type="button" className={cx('choice-card', scope === 'stems' && 'is-active')} onClick={() => setScope('stems')} aria-pressed={scope === 'stems'}>
                <span className="choice-icon"><Package size={19} /></span>
                <span className="choice-copy">
                  <strong>Stem pack</strong>
                  <small>A ZIP with one WAV per chosen stem plus a session-info sheet, ready for any DAW.</small>
                </span>
                <span className="choice-radio" aria-hidden="true" />
              </button>
            </div>
            {scope === 'mix' ? (
              audibleStems.length > 0 ? (
                <p className="export-inline-note"><Info size={14} /> Mixing {audibleStems.length} of {session.stems.length} stems right now{anySolo ? ' (solo is active)' : ''}.</p>
              ) : (
                <p className="export-inline-note is-warning"><CircleAlert size={14} /> Nothing is audible — unmute a stem or clear solo before exporting a mixdown.</p>
              )
            ) : (
              <div className="export-stems">
                <div className="export-stems-head">
                  <span className="export-legend">Stems in the pack <span className="count-badge">{stemCount}/{session.stems.length}</span></span>
                  <div className="export-stems-quick">
                    <button type="button" className="text-btn" onClick={() => setSelected(new Set(session.stems))}>All</button>
                    <button
                      type="button"
                      className="text-btn"
                      onClick={() => setSelected(new Set(session.stems.filter((s) => !mix[s].muted && mix[s].volume > 0.0005)))}
                      disabled={audibleStems.length === 0}
                      title="Keep only the stems you can currently hear"
                    >
                      Audible only
                    </button>
                  </div>
                </div>
                <div className="export-stem-grid">
                  {session.stems.map((stem) => {
                    const meta = STEMS[stem];
                    const Icon = meta.icon;
                    const active = selected.has(stem);
                    return (
                      <button
                        key={stem}
                        type="button"
                        className={cx('export-stem', active && 'is-active')}
                        style={{ '--stem': meta.color } as CSSProperties}
                        onClick={() => toggleStem(stem)}
                        aria-pressed={active}
                      >
                        <span className="export-stem-check">{active ? <Check size={12} /> : null}</span>
                        <Icon size={14} />
                        <span>{meta.label}</span>
                      </button>
                    );
                  })}
                </div>
                <p className="export-inline-note"><Info size={14} /> Each stem keeps its fader level and pan. Mute and solo only shape the mixdown; they do not silence a stem in the pack.</p>
              </div>
            )}
          </div>

          <div className="export-two-col">
            <div className="export-group">
              <span className="export-legend">How much?</span>
              <div className="range-choices">
                <button type="button" className={cx('range-choice', rangeChoice === 'full' && 'is-active')} onClick={() => setRangeChoice('full')} aria-pressed={rangeChoice === 'full'}>
                  <strong>Full session</strong>
                  <small className="mono">0:00.0 – {formatTime(session.duration, true)}</small>
                </button>
                <button
                  type="button"
                  className={cx('range-choice', rangeChoice === 'loop' && 'is-active')}
                  onClick={() => setRangeChoice('loop')}
                  aria-pressed={rangeChoice === 'loop'}
                  disabled={!hasCustomRange}
                  title={hasCustomRange ? 'Export only the loop region' : 'Set a loop region on the ruler first'}
                >
                  <strong>Loop region</strong>
                  <small className="mono">{hasCustomRange ? `${formatTime(loop.start, true)} – ${formatTime(loop.end, true)}` : 'Set a loop on the ruler first'}</small>
                </button>
              </div>
            </div>

            <div className="export-group">
              <span className="export-legend">WAV bit depth</span>
              <div className="segmented segmented-wide" role="group" aria-label="WAV bit depth">
                {BIT_DEPTHS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className={cx(bitDepth === option.value && 'is-active')}
                    onClick={() => setBitDepth(option.value)}
                    aria-pressed={bitDepth === option.value}
                    title={option.hint}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              <p className="field-hint">{BIT_DEPTHS.find((option) => option.value === bitDepth)?.hint} · {session.sampleRate.toLocaleString()} Hz stereo.</p>
            </div>
          </div>

          {scope === 'mix' ? (
            <label className="check-row">
              <input type="checkbox" checked={normalize} onChange={(event) => setNormalize(event.target.checked)} />
              <span className="check-box" aria-hidden="true">{normalize ? <Check size={12} /> : null}</span>
              <span>
                <strong>Normalize mixdown to −1 dBFS</strong>
                <small>Keeps a loud stack of stems from clipping. Turn off to export the faders exactly as set.</small>
              </span>
            </label>
          ) : null}

          {error ? <div className="export-error" role="alert"><CircleAlert size={16} /> {error}</div> : null}
        </div>

        <footer className="modal-foot modal-foot-export">
          <div className="export-summary">
            <span className="mini-label">About to write</span>
            <strong>{scope === 'mix' ? 'Mixdown WAV' : `${stemCount}-stem ZIP`}</strong>
            <span className="mono">{rangeLabel} · ~{formatBytes(nominalBytes)}</span>
          </div>
          <div className="export-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>Cancel</button>
            <button type="button" className="btn btn-primary btn-export" onClick={handleExport} disabled={exportDisabled}>
              {busy ? <LoaderCircle size={16} className="spin" /> : scope === 'mix' ? <Download size={16} /> : <Package size={16} />}
              {busy ? 'Rendering…' : scope === 'mix' ? 'Export mixdown' : `Export ${stemCount} stem${stemCount === 1 ? '' : 's'}`}
            </button>
          </div>
          {note ? <p className="export-note" role="status">{note}</p> : null}
        </footer>
      </section>
    </div>
  );
}
