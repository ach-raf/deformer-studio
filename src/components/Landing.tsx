import { useCallback, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent } from 'react';
import { ArrowRight, ArrowUpRight, CirclePlay, FileAudio, HardDrive, Layers, Upload, Waves } from 'lucide-react';
import { STEM_LIST, SUPPORTED_FORMAT_LABEL } from '../data/stems';
import { cx } from '../lib/format';
import type { AppSettings } from '../lib/storage';
import type { EngineHealth } from '../types';
import { EngineBay } from './EngineBay';
import type { EngineState } from './EngineStatusPill';
import { SignalMap } from './SignalMap';

interface DemoProgress {
  label: string;
  fraction: number;
}

interface Props {
  settings: AppSettings;
  onSettingsChange: (patch: Partial<AppSettings>) => void;
  health: EngineHealth | null;
  engineState: EngineState;
  engineStarting: boolean;
  onRefresh: () => void;
  onPickFile: () => void;
  onDropFile: (file: File) => void;
  onOpenDemo: () => void;
  demoLoading: DemoProgress | null;
  onOpenModels: () => void;
  hasActiveJob: boolean;
}

export function Landing({
  settings,
  onSettingsChange,
  health,
  engineState,
  engineStarting,
  onRefresh,
  onPickFile,
  onDropFile,
  onOpenDemo,
  demoLoading,
  onOpenModels,
  hasActiveJob,
}: Props) {
  const [dragDepth, setDragDepth] = useState(0);
  const [dropHover, setDropHover] = useState(false);
  const depthRef = useRef(0);
  const inputHint = engineState === 'online' ? 'Local engine ready' : 'Local engine offline — demo still works';

  const hasFiles = (event: DragEvent): boolean => Array.from(event.dataTransfer.types).includes('Files');

  const handleDragEnter = (event: DragEvent<HTMLDivElement>) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    depthRef.current += 1;
    setDragDepth(depthRef.current);
  };
  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  };
  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (!hasFiles(event)) return;
    depthRef.current = Math.max(0, depthRef.current - 1);
    setDragDepth(depthRef.current);
  };
  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    depthRef.current = 0;
    setDragDepth(0);
    setDropHover(false);
    const file = event.dataTransfer.files?.[0];
    if (file) onDropFile(file);
  };

  const onDropKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onPickFile();
      }
    },
    [onPickFile],
  );

  return (
    <div
      className="landing"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {(dragDepth > 0 || dropHover) && (
        <div className="drop-veil" aria-hidden="true">
          <div className="drop-veil-card">
            <span className="drop-veil-icon"><FileAudio size={28} /></span>
            <strong>Drop it into the studio</strong>
            <span>WAV, FLAC, MP3, M4A, OGG, AIFF, MP4, MOV, MKV — up to 1 GB</span>
          </div>
        </div>
      )}

      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-copy">
          <p className="eyebrow"><span className="eyebrow-mark" aria-hidden="true" />DeFormer Studio <span className="eyebrow-sep">/</span> 12-stem workstation</p>
          <h1 id="hero-title">
            <span className="hero-line">Hear every part</span>
            <span className="hero-line hero-em">on its own.</span>
          </h1>
          <p className="hero-lede">
            One finished song goes in. Twelve instrument families come out — drums, bass, vocals, piano, both guitars, wind, pitched
            percussion, keys, sitar, SFX and strings. Solo a part, slow it down, loop the hard bar, then take the stems with you.
          </p>
          <div className="hero-actions">
            <button type="button" className="btn btn-primary btn-lg" onClick={onPickFile}>
              <Upload size={18} /> Choose audio
            </button>
            <button type="button" className="btn btn-secondary btn-lg" onClick={onOpenDemo} disabled={!!demoLoading}>
              <CirclePlay size={18} /> {demoLoading ? 'Building demo…' : 'Open demo session'}
            </button>
          </div>
          <p className="hero-note">
            <span className="note-dot" aria-hidden="true" />
            The demo is a 20-second original twelve-stem piece, synthesized in your browser. No account, no GPU, no upload.
          </p>
          <dl className="hero-facts">
            <div>
              <dt>12</dt>
              <dd><span>instrument families</span><small>from a single stereo pass</small></dd>
            </div>
            <div>
              <dt>44.1k</dt>
              <dd><span>stereo in, stereo out</span><small>4-second windows, overlap-add</small></dd>
            </div>
            <div>
              <dt>Local</dt>
              <dd><span>your audio stays here</span><small>real DeFormer runs on your machine</small></dd>
            </div>
          </dl>
        </div>
        <div className="hero-visual">
          <SignalMap />
          <div className="hero-visual-tags" aria-hidden="true">
            <span><Waves size={13} /> Waveform-native mixer</span>
            <span><Layers size={13} /> Built for DeFormer&apos;s 12 outputs</span>
          </div>
        </div>
      </section>

      <div className="stem-tape" aria-hidden="true">
        {STEM_LIST.map((stem, index) => (
          <span key={stem.name} className="stem-tape-item" style={{ '--stem': stem.color } as CSSProperties}>
            <i />
            <span className="stem-tape-num">{String(index + 1).padStart(2, '0')}</span>
            {stem.label}
          </span>
        ))}
      </div>

      <section className="import-section" aria-labelledby="import-title">
        <header className="section-head">
          <span className="section-index">01</span>
          <div>
            <p className="eyebrow-sm">Import &amp; separate</p>
            <h2 id="import-title">One song in. Twelve stems out.</h2>
            <p className="section-lede">Drop a file, pick a model and overlap, and let the local DeFormer engine do the listening.</p>
          </div>
        </header>
        <div className="import-grid">
          <div className="import-left">
            <div
              className={cx('drop-card', dropHover && 'is-hover', demoLoading && 'is-busy')}
              role="button"
              tabIndex={0}
              onClick={() => { if (!demoLoading) onPickFile(); }}
              onKeyDown={onDropKeyDown}
              onDragOver={(event) => {
                if (!hasFiles(event)) return;
                event.preventDefault();
                event.stopPropagation();
                setDropHover(true);
              }}
              onDragLeave={(event) => {
                if (!hasFiles(event)) return;
                event.stopPropagation();
                setDropHover(false);
              }}
              onDrop={(event) => {
                if (!hasFiles(event)) return;
                event.preventDefault();
                event.stopPropagation();
                depthRef.current = 0;
                setDragDepth(0);
                setDropHover(false);
                const file = event.dataTransfer.files?.[0];
                if (file) onDropFile(file);
              }}
              aria-label="Import audio: drop a file here or press Enter to choose a file"
            >
              <div className="drop-art" aria-hidden="true">
                <span className="drop-ring ring-1" />
                <span className="drop-ring ring-2" />
                <span className="drop-ring ring-3" />
                <span className="drop-icon"><Upload size={24} /></span>
              </div>
              <div className="drop-copy">
                <span className="mini-label">{inputHint}</span>
                <h3>Drop a song here</h3>
                <p>or <span className="link-look">choose a file</span> from your computer</p>
              </div>
              <div className="format-chips" aria-label="Supported input formats">
                {['WAV', 'FLAC', 'MP3', 'M4A', 'OGG', 'AIFF', 'MP4', 'MOV'].map((format) => (
                  <span key={format} className="format-chip">{format}</span>
                ))}
                <span className="format-more">+ video with audio</span>
              </div>
              <p className="drop-privacy"><HardDrive size={14} /> Sent only to your local engine on 127.0.0.1 — never to a cloud service.</p>
              {hasActiveJob ? (
                <p className="drop-active-note">An earlier separation is still running. Wait for it to finish before starting another.</p>
              ) : null}
            </div>

            <div className="import-steps">
              <div className="import-step">
                <span className="step-badge">A</span>
                <div><strong>Import</strong><span>One audio or video file. We decode it locally with ffmpeg when needed.</span></div>
              </div>
              <div className="import-step">
                <span className="step-badge">B</span>
                <div><strong>Separate</strong><span>DeFormer runs its 4-second windows and overlap-adds them into twelve clean lanes.</span></div>
              </div>
              <div className="import-step">
                <span className="step-badge">C</span>
                <div><strong>Play &amp; export</strong><span>Mix, solo, loop, slow down, transpose, then export a mixdown or a DAW-ready stem pack.</span></div>
              </div>
            </div>

            <button type="button" className="demo-banner" onClick={onOpenDemo} disabled={!!demoLoading}>
              <span className="demo-banner-art" aria-hidden="true">
                {Array.from({ length: 12 }, (_, index) => (
                  <i key={index} style={{ '--stem': STEM_LIST[index].color, '--d': `${index * 0.06}s` } as CSSProperties} />
                ))}
              </span>
              <span className="demo-banner-copy">
                <span className="mini-label">No engine yet?</span>
                <strong>{demoLoading ? demoLoading.label : 'Open “Twelvefold Drive” — a 12-stem demo session'}</strong>
                <span>{demoLoading ? `Rendering stems … ${Math.round(demoLoading.fraction * 100)}%` : 'Hear all twelve parts immediately, then practice and export like any real separation.'}</span>
              </span>
              <span className="demo-banner-arrow" aria-hidden="true"><ArrowRight size={18} /></span>
            </button>
          </div>

          <EngineBay
            settings={settings}
            onChange={onSettingsChange}
            health={health}
            engineState={engineState}
            engineStarting={engineStarting}
            onRefresh={onRefresh}
            onOpenModels={onOpenModels}
          />
        </div>
        <p className="format-footnote">{SUPPORTED_FORMAT_LABEL} · Max upload 1 GB · Only one job runs at a time so GPU memory stays predictable.</p>
      </section>

      <section className="stems-section" aria-labelledby="stems-title">
        <header className="section-head">
          <span className="section-index">02</span>
          <div>
            <p className="eyebrow-sm">The twelve</p>
            <h2 id="stems-title">Twelve stems, not four.</h2>
            <p className="section-lede">
              Most separators stop at vocals, drums, bass and a vague &ldquo;other.&rdquo; DeFormer keeps going: twelve instrument-family streams, each with its own fader, waveform, colour and export.
            </p>
          </div>
        </header>
        <div className="stem-index-grid">
          {STEM_LIST.map((stem, index) => {
            const Icon = stem.icon;
            return (
              <article
                key={stem.name}
                className="stem-index-card"
                style={{ '--stem': stem.color, '--i': `${index}` } as CSSProperties}
                data-enter=""
              >
                <div className="stem-index-top">
                  <span className="stem-index-icon"><Icon size={19} /></span>
                  <span className="stem-index-num mono">{String(index + 1).padStart(2, '0')}</span>
                </div>
                <h3>{stem.label}</h3>
                <p>{stem.blurb}</p>
                <span className="stem-index-id mono">{stem.name}</span>
              </article>
            );
          })}
        </div>
        <div className="stems-footer">
          <p>
            Trained on sparse, skewed stems with cross-source attention in a shared latent space. On DeFormer&apos;s internal held-out set, DeFormer-M reaches a 7.88 dB mean cSDR across all 12 targets.
          </p>
          <button type="button" className="text-link" onClick={onOpenModels}>
            Compare the four checkpoints <ArrowUpRight size={15} />
          </button>
        </div>
      </section>
    </div>
  );
}
