import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import {
  ChevronLeft,
  Download,
  Info,
  Plus,
  SlidersHorizontal,
} from 'lucide-react';
import { STEM_ORDER, STEM_PRESETS, STEMS, type StemPreset } from '../data/stems';
import { AudioEngine } from '../lib/audioEngine';
import { clamp, cx, formatBytes, formatTime, transposeLabel } from '../lib/format';
import { saveBinary } from '../lib/tauri';
import { exportFilename, renderStem } from '../lib/wav';
import type { MixState, SessionData, StemMixState, StemName } from '../types';
import { ExportDialog } from './ExportDialog';
import { TimelineRuler } from './TimelineRuler';
import { TrackRow, type MeterSubscriber } from './TrackRow';
import { TransportBar } from './TransportBar';

interface StudioProps {
  session: SessionData;
  mix: MixState;
  setMix: Dispatch<SetStateAction<MixState>>;
  defaultBitDepth: 16 | 24 | 32;
  defaultNormalize: boolean;
  onExit: () => void;
  onNewSong: () => void;
  onToast: (tone: 'info' | 'success' | 'error', title: string, detail?: string) => void;
}

interface TransportUi {
  playing: boolean;
  position: number;
  loopEnabled: boolean;
  loopStart: number;
  loopEnd: number;
  speed: number;
  semitones: number;
  metronome: boolean;
  bpm: number;
}

function twoBarRegion(position: number, duration: number, bpm: number): { start: number; end: number } {
  const bar = (60 / Math.max(40, bpm)) * 4;
  const want = Math.min(duration, Math.max(bar * 2, 1.5));
  const barIndex = Math.floor(position / bar);
  let start = barIndex * bar;
  if (start + want > duration) start = Math.max(0, duration - want);
  const end = Math.min(duration, start + want);
  return { start, end };
}

export function Studio({ session, mix, setMix, defaultBitDepth, defaultNormalize, onExit, onNewSong, onToast }: StudioProps) {
  const engineRef = useRef<AudioEngine | null>(null);
  if (!engineRef.current) engineRef.current = new AudioEngine();
  const mixRef = useRef(mix);
  mixRef.current = mix;
  const meterSubsRef = useRef<Set<MeterSubscriber>>(new Set());
  const [exportOpen, setExportOpen] = useState(false);
  const [transport, setTransport] = useState<TransportUi>({
    playing: false,
    position: 0,
    loopEnabled: false,
    loopStart: 0,
    loopEnd: session.duration,
    speed: 1,
    semitones: 0,
    metronome: false,
    bpm: session.bpm,
  });

  const subscribeMeters = useCallback((callback: MeterSubscriber) => {
    meterSubsRef.current.add(callback);
    return () => {
      meterSubsRef.current.delete(callback);
    };
  }, []);

  const orderedStems = useMemo(() => STEM_ORDER.filter((stem) => session.stems.includes(stem)), [session.stems]);

  // Load the session graph once per mounted Studio and wire engine events.
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    let disposed = false;
    engine.setEvents({
      onTransport: (position, playing) => {
        if (disposed) return;
        setTransport((prev) => (prev.playing === playing && Math.abs(prev.position - position) < 0.006 ? prev : { ...prev, position, playing }));
      },
      onMeters: (levels, master) => {
        if (disposed) return;
        for (const callback of meterSubsRef.current) callback(levels, master);
      },
      onEnded: () => {
        if (disposed) return;
        console.info('[deformer-studio] Transport reached the end of the session.');
      },
    });
    setTransport({
      playing: false,
      position: 0,
      loopEnabled: false,
      loopStart: 0,
      loopEnd: session.duration,
      speed: 1,
      semitones: 0,
      metronome: false,
      bpm: session.bpm,
    });
    void engine.loadSession(session, mixRef.current).catch((error) => {
      console.error('[deformer-studio] Could not initialise audio playback.', error);
      onToast('error', 'Audio could not start', 'Your browser refused to open Web Audio. Check site sound permissions and reload.');
    });
    return () => {
      disposed = true;
      engine.setEvents({});
      engine.close();
    };
    // The Studio is keyed by session, so this effect runs once per mounted session.
  }, [session, onToast]);

  useEffect(() => {
    engineRef.current?.setMix(mix);
  }, [mix]);

  useEffect(() => {
    engineRef.current?.setRate(transport.speed, transport.semitones);
  }, [transport.speed, transport.semitones]);

  useEffect(() => {
    engineRef.current?.setLoop(transport.loopEnabled, transport.loopStart, transport.loopEnd);
  }, [transport.loopEnabled, transport.loopStart, transport.loopEnd]);

  useEffect(() => {
    engineRef.current?.setMetronome(transport.metronome, transport.bpm);
  }, [transport.metronome, transport.bpm]);

  const handlePlayPause = useCallback(() => {
    engineRef.current?.toggle();
  }, []);

  const handleRewind = useCallback(() => {
    engineRef.current?.rewind();
  }, []);

  const handleSeek = useCallback((time: number) => {
    engineRef.current?.seek(time);
    setTransport((prev) => ({ ...prev, position: clamp(time, 0, session.duration) }));
  }, [session.duration]);

  const handleRulerLoop = useCallback((start: number, end: number) => {
    setTransport((prev) => ({ ...prev, loopEnabled: true, loopStart: start, loopEnd: end }));
    console.info('[deformer-studio] Loop region set by ruler drag.', { start: start.toFixed(2), end: end.toFixed(2) });
  }, []);

  const handleLoopToggle = useCallback(() => {
    setTransport((prev) => {
      if (prev.loopEnabled) return { ...prev, loopEnabled: false };
      const custom = prev.loopEnd - prev.loopStart < session.duration - 0.05 && prev.loopEnd - prev.loopStart >= 0.3;
      if (custom) return { ...prev, loopEnabled: true };
      const region = twoBarRegion(prev.position, session.duration, prev.bpm);
      return { ...prev, loopEnabled: true, loopStart: region.start, loopEnd: region.end };
    });
  }, [session.duration]);

  const handleLoopTwoBars = useCallback(() => {
    setTransport((prev) => {
      const region = twoBarRegion(prev.position, session.duration, prev.bpm);
      return { ...prev, loopEnabled: true, loopStart: region.start, loopEnd: region.end };
    });
  }, [session.duration]);

  const handleLoopClear = useCallback(() => {
    setTransport((prev) => ({ ...prev, loopEnabled: false, loopStart: 0, loopEnd: session.duration }));
  }, [session.duration]);

  const handleSpeedChange = useCallback((speed: number) => {
    setTransport((prev) => ({ ...prev, speed: clamp(Math.round(speed * 100) / 100, 0.5, 1.25) }));
  }, []);

  const handleSemitonesChange = useCallback((semitones: number) => {
    setTransport((prev) => ({ ...prev, semitones: clamp(Math.round(semitones), -7, 7) }));
  }, []);

  const handleMetronomeToggle = useCallback(() => {
    setTransport((prev) => ({ ...prev, metronome: !prev.metronome }));
  }, []);

  const handleBpmChange = useCallback((bpm: number) => {
    setTransport((prev) => ({ ...prev, bpm: clamp(Math.round(bpm), 40, 240) }));
  }, []);

  // Keyboard transport shortcuts (ignored while typing in a field or when a dialog is open).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || exportOpen) return;
      const target = event.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON' || tag === 'A' || target.isContentEditable) return;
      }
      if (event.code === 'Space') {
        event.preventDefault();
        engineRef.current?.toggle();
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        handleSeek((engineRef.current?.getPosition() ?? 0) - 2);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        handleSeek((engineRef.current?.getPosition() ?? 0) + 2);
      } else if (event.key === 'Home') {
        event.preventDefault();
        engineRef.current?.rewind();
      } else if (event.key === 'l' || event.key === 'L') {
        event.preventDefault();
        handleLoopToggle();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [exportOpen, handleLoopToggle, handleSeek]);

  const setStemMix = useCallback(
    (stem: StemName, patch: Partial<StemMixState>) => {
      setMix((prev) => ({ ...prev, [stem]: { ...prev[stem], ...patch } }));
    },
    [setMix],
  );

  const applyPreset = useCallback(
    (preset: StemPreset) => {
      setMix((prev) => {
        const next = { ...prev };
        for (const stem of STEM_ORDER) {
          next[stem] = {
            ...prev[stem],
            muted: false,
            solo: preset.id !== 'full' && preset.solo.includes(stem),
          };
        }
        return next;
      });
      console.info('[deformer-studio] Listening preset applied.', { preset: preset.id });
    },
    [setMix],
  );

  const soloedStems = useMemo(() => orderedStems.filter((stem) => mix[stem].solo), [orderedStems, mix]);
  const anySolo = soloedStems.length > 0;
  const activePreset = anySolo
    ? STEM_PRESETS.find(
        (preset) =>
          preset.id !== 'full' &&
          preset.solo.length === soloedStems.length &&
          preset.solo.every((stem) => mix[stem].solo),
      )?.id ?? 'custom'
    : 'full';

  const handleDownloadStem = useCallback(
    async (stem: StemName) => {
      try {
        const result = renderStem(session, stem, mixRef.current, { start: 0, end: session.duration }, 24);
        const filename = exportFilename(session, `stem-${stem}`);
        const outcome = await saveBinary(result.bytes, filename);
        if (outcome === 'cancelled') return;
        onToast('success', outcome === 'saved' ? 'Stem saved' : 'Stem downloaded', `${filename} · 24-bit WAV · ${formatBytes(result.bytes.length)}`);
      } catch (error) {
        console.error('[deformer-studio] Quick stem export failed.', error);
        onToast('error', 'Stem export failed', error instanceof Error ? error.message : 'Unknown error while writing the WAV.');
      }
    },
    [session, onToast],
  );

  const isDemo = session.source === 'demo';
  const rateSummary = `${transport.speed.toFixed(2)}×${transport.semitones !== 0 ? ` · ${transposeLabel(transport.semitones)}` : ''}`;

  return (
    <div className="studio">
      <header className="studio-head">
        <button type="button" className="icon-btn studio-back" onClick={onExit} title="Back to the import screen" aria-label="Back to import screen">
          <ChevronLeft size={20} />
        </button>
        <div className="session-title">
          <div className="session-kicker">
            <span className={cx('source-badge', isDemo ? 'is-demo' : 'is-deformer')}>{isDemo ? 'Demo session' : 'DeFormer'}</span>
            <span>{session.modelLabel}</span>
            <span aria-hidden="true">·</span>
            <span>{orderedStems.length} stems</span>
            <span aria-hidden="true">·</span>
            <span>{formatTime(session.duration)}</span>
          </div>
          <h1>{session.title}</h1>
          <p>
            {isDemo
              ? 'An original 20-second piece synthesized in your browser: 96 BPM, D minor, twelve real audio lanes. Not DeFormer output.'
              : `${session.fileName ?? 'Local file'} · separated on this machine with ${session.modelLabel}. Click grid starts at 100 BPM; edit it to match the song.`}
          </p>
        </div>
        <div className="studio-head-actions">
          <button type="button" className="btn btn-ghost" onClick={onNewSong}>
            <Plus size={16} /> New song
          </button>
          <button type="button" className="btn btn-primary" onClick={() => setExportOpen(true)}>
            <Download size={16} /> Export
          </button>
        </div>
      </header>

      <TransportBar
        playing={transport.playing}
        position={transport.position}
        duration={session.duration}
        speed={transport.speed}
        semitones={transport.semitones}
        loopEnabled={transport.loopEnabled}
        loopStart={transport.loopStart}
        loopEnd={transport.loopEnd}
        metronome={transport.metronome}
        bpm={transport.bpm}
        onPlayPause={handlePlayPause}
        onRewind={handleRewind}
        onSpeedChange={handleSpeedChange}
        onSemitonesChange={handleSemitonesChange}
        onLoopToggle={handleLoopToggle}
        onLoopTwoBars={handleLoopTwoBars}
        onLoopClear={handleLoopClear}
        onMetronomeToggle={handleMetronomeToggle}
        onBpmChange={handleBpmChange}
        subscribeMeters={subscribeMeters}
      />

      <section className="mixer" aria-label="Stem mixer and timeline">
        <div className="mixer-toolbar">
          <div className="mixer-heading">
            <span className="mixer-heading-icon"><SlidersHorizontal size={16} /></span>
            <div>
              <strong>Stem mixer</strong>
              <span className="mixer-sub">Click a waveform to seek. Drag across the ruler to set a loop. Raise and lower each part like a console.</span>
            </div>
          </div>
          <div className="mixer-presets" role="group" aria-label="Listening presets">
            <span className="preset-label">Listen to</span>
            {STEM_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className={cx('preset-btn', activePreset === preset.id && 'is-active')}
                onClick={() => applyPreset(preset)}
                aria-pressed={activePreset === preset.id}
                title={preset.hint}
              >
                {preset.label}
              </button>
            ))}
            {anySolo ? (
              <button type="button" className="text-btn preset-clear" onClick={() => applyPreset(STEM_PRESETS[0])}>
                Clear solo
              </button>
            ) : null}
            <span className="preset-now mono">{anySolo ? `${soloedStems.length} solo` : 'All live'}</span>
          </div>
        </div>

        <div className="tracks-head">
          <div className="channels-head">
            <span>Channel</span>
            <span>Volume · pan</span>
          </div>
          <div className="ruler-wrap">
            <span className="ruler-hint mono">Timeline · drag to loop</span>
            <TimelineRuler
              duration={session.duration}
              loopEnabled={transport.loopEnabled}
              loopStart={transport.loopStart}
              loopEnd={transport.loopEnd}
              onSeek={handleSeek}
              onLoopChange={handleRulerLoop}
            />
          </div>
        </div>

        <div className="tracks">
          {orderedStems.map((stem) => (
            <TrackRow
              key={stem}
              meta={STEMS[stem]}
              state={mix[stem]}
              audible={!mix[stem].muted && mix[stem].volume > 0.0005 && (!anySolo || mix[stem].solo)}
              hasSolo={anySolo}
              peaks={session.peaks[stem]}
              duration={session.duration}
              position={transport.position}
              loopEnabled={transport.loopEnabled}
              loopStart={transport.loopStart}
              loopEnd={transport.loopEnd}
              bpm={transport.bpm}
              onSeek={handleSeek}
              onChange={(patch) => setStemMix(stem, patch)}
              subscribeMeters={subscribeMeters}
              onDownload={() => void handleDownloadStem(stem)}
            />
          ))}
        </div>

        <div className="mixer-foot">
          <span><Info size={13} /> Playing at {rateSummary}{transport.playing ? ' · live' : ''}. Speed and transpose affect monitoring only; exports use the original pitch and tempo.</span>
          <span className="mono">{orderedStems.length} lanes · {session.sampleRate.toLocaleString()} Hz · {transport.bpm} BPM click grid</span>
        </div>
      </section>

      <ExportDialog
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        session={session}
        mix={mix}
        loop={{ start: transport.loopStart, end: transport.loopEnd }}
        defaultBitDepth={defaultBitDepth}
        defaultNormalize={defaultNormalize}
        onToast={onToast}
      />
    </div>
  );
}
