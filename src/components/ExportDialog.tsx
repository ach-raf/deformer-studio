import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Check, CircleAlert, Download, Info, LoaderCircle, Package, X } from 'lucide-react';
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
  { value: 32, label: '32-bit', hint: '32-bit float — untruncated headroom for further processing' },
];

function bytesPerSample(depth: WavBitDepth): number {
  return depth === 16 ? 2 : depth === 24 ? 3 : 4;
}

/** The DM-12 output bay: a celadon hardware dialog for the mixdown or a stem-pack ZIP. */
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

  const bitHint = BIT_DEPTHS.find((option) => option.value === bitDepth)?.hint ?? '';
  const rangeHint =
    rangeChoice === 'full'
      ? `0:00.0 – ${formatTime(session.duration, true)}`
      : hasCustomRange
        ? `${formatTime(loop.start, true)} – ${formatTime(loop.end, true)}`
        : 'No loop region set';

  return (
    <div
      className="scrim is-open"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <section className="dialog export-dialog" role="dialog" aria-modal="true" aria-labelledby="export-title">
        <div className="dialog-head">
          <div>
            <div className="kicker">Output bay — {session.title}</div>
            <h2 id="export-title">Export your audio.</h2>
            <p>
              {formatTime(session.duration, true)} · {session.stems.length} stems · original tempo + pitch · preview speed not included
            </p>
          </div>
          <button type="button" className="dialog-close" onClick={onClose} aria-label="Close export dialog" disabled={busy} autoFocus>
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="dialog-well">
          <div className="dialog-tabs" role="tablist" aria-label="What to write">
            <button
              type="button"
              role="tab"
              className={cx('dialog-tab choice-card', scope === 'mix' && 'is-active')}
              aria-selected={scope === 'mix'}
              onClick={() => setScope('mix')}
            >
              Mixdown · one file
            </button>
            <button
              type="button"
              role="tab"
              className={cx('dialog-tab choice-card', scope === 'stems' && 'is-active')}
              aria-selected={scope === 'stems'}
              onClick={() => setScope('stems')}
            >
              Stem pack · ZIP
            </button>
          </div>

          <div className="dlg-grid">
            <div className="dlg-field">
              <span>Bit depth</span>
              <div className="dlg-seg" role="group" aria-label="WAV bit depth">
                {BIT_DEPTHS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={bitDepth === option.value}
                    onClick={() => setBitDepth(option.value)}
                    title={option.hint}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              <small className="dlg-hint">{bitHint} · {session.sampleRate.toLocaleString()} Hz stereo</small>
            </div>

            <div className="dlg-field">
              <span>Range</span>
              <div className="dlg-seg" role="group" aria-label="Export range">
                <button type="button" aria-pressed={rangeChoice === 'full'} onClick={() => setRangeChoice('full')} title="Export the whole song">
                  Whole song
                </button>
                <button
                  type="button"
                  aria-pressed={rangeChoice === 'loop'}
                  onClick={() => setRangeChoice('loop')}
                  disabled={!hasCustomRange}
                  title={hasCustomRange ? 'Export only the loop region' : 'Set a loop region on the scope wave first'}
                >
                  Loop region
                </button>
              </div>
              <small className="dlg-hint">{rangeHint}</small>
            </div>

            {scope === 'mix' ? (
              <div className="dlg-field">
                <span>Level</span>
                <div className="dlg-seg" role="group" aria-label="Mixdown level">
                  <button
                    type="button"
                    aria-pressed={!normalize}
                    onClick={() => setNormalize(false)}
                    title="Export the faders exactly as set — a loud stack may clip"
                  >
                    As mixed
                  </button>
                  <button
                    type="button"
                    aria-pressed={normalize}
                    onClick={() => setNormalize(true)}
                    title="Normalize the mixdown so its peak sits at −1 dBFS"
                  >
                    Normalize peak
                  </button>
                </div>
                <small className="dlg-hint">{normalize ? 'Peak normalised to −1 dBFS' : 'Faders printed exactly as set'}</small>
              </div>
            ) : null}
          </div>

          {scope === 'stems' ? (
            <div className="export-stems">
              <div className="export-stems-head">
                <span className="export-legend">
                  Stems in the pack <span className="count-badge">{stemCount}/{session.stems.length}</span>
                </span>
                <div className="export-stems-quick">
                  <button type="button" className="text-btn" onClick={() => setSelected(new Set(session.stems))}>
                    All
                  </button>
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
              <div className="export-stem-grid" role="group" aria-label="Stems to include in the ZIP">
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
                      title={`${meta.label} — ${meta.blurb}`}
                    >
                      <span className="export-stem-check" aria-hidden="true">{active ? <Check size={11} /> : null}</span>
                      <Icon size={13} aria-hidden="true" />
                      <span>{meta.short}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {scope === 'mix' ? (
            audibleStems.length > 0 ? (
              <p className="dlg-note">
                <Info size={13} aria-hidden="true" /> Mixing {audibleStems.length} of {session.stems.length} stems right now
                {anySolo ? ' (solo is active)' : ''}. One stereo WAV of the current mix, with every fader, pan, mute and solo printed in.
                Exports always use the original tempo and pitch.
              </p>
            ) : (
              <p className="dlg-note is-warning" role="alert">
                <CircleAlert size={13} aria-hidden="true" /> Nothing is audible — unmute a strip or clear solo before exporting a mixdown.
              </p>
            )
          ) : (
            <p className="dlg-note">
              <Info size={13} aria-hidden="true" /> Each stem keeps its fader level and pan. Mute and solo only shape the mixdown; they do not
              silence a stem in the pack. One ZIP with {stemCount} WAV file{stemCount === 1 ? '' : 's'} plus a session-info sheet, ready for any DAW.
            </p>
          )}

          {error ? (
            <div className="export-error" role="alert">
              <CircleAlert size={15} aria-hidden="true" /> {error}
            </div>
          ) : null}
        </div>

        <div className="dialog-foot export-foot">
          <div className="export-summary">
            <span className="mini-label">About to write</span>
            <strong>
              {scope === 'mix' ? (rangeChoice === 'loop' ? 'Loop mixdown WAV' : 'Mixdown WAV') : `${stemCount}-stem ZIP`}
            </strong>
            <span className="mono">{rangeLabel} · ~{formatBytes(nominalBytes)}</span>
          </div>
          <div className="export-actions">
            <button type="button" className="hkey" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button type="button" className="hkey signal btn-export" onClick={handleExport} disabled={exportDisabled}>
              {busy ? (
                <LoaderCircle size={15} className="spin" aria-hidden="true" />
              ) : scope === 'mix' ? (
                <Download size={15} aria-hidden="true" />
              ) : (
                <Package size={15} aria-hidden="true" />
              )}
              <span>{busy ? 'Rendering…' : scope === 'mix' ? 'Export mixdown' : `Export ${stemCount} stem${stemCount === 1 ? '' : 's'}`}</span>
              {!busy ? <span aria-hidden="true">↓</span> : null}
            </button>
          </div>
        </div>
        {note ? <p className="export-note" role="status">{note}</p> : null}
      </section>
    </div>
  );
}
