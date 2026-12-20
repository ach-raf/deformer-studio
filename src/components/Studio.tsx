import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import { STEM_ORDER, STEM_PRESETS, STEMS, type StemPreset } from '../data/stems';
import { AudioEngine } from '../lib/audioEngine';
import { clamp, formatBytes, formatGainDb, formatTime, panLabel, transposeLabel } from '../lib/format';
import { saveBinary } from '../lib/tauri';
import { exportFilename, renderStem } from '../lib/wav';
import type { MeterSubscriber, MixState, SessionData, StemMixState, StemName } from '../types';
import { AllLanesWave } from './AllLanesWave';
import { ChannelStrip } from './ChannelStrip';
import { ExportDialog } from './ExportDialog';
import { ScopeWave } from './ScopeWave';
import { PracticeRail, TransportControls } from './TransportBar';

interface StudioProps {
  session: SessionData;
  mix: MixState;
  setMix: Dispatch<SetStateAction<MixState>>;
  defaultBitDepth: 16 | 24 | 32;
  defaultNormalize: boolean;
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

/** Master VU on the right of the MIX scope. Driven directly from the engine's meter feed. */
function MasterVu({ subscribeMeters }: { subscribeMeters: (callback: MeterSubscriber) => () => void }) {
  const leftRef = useRef<HTMLElement>(null);
  const rightRef = useRef<HTMLElement>(null);
  const readRef = useRef<HTMLElement>(null);

  useEffect(() => {
    return subscribeMeters((_levels, master) => {
      const level = clamp(master, 0, 1);
      const pct = `${Math.round(level * 100)}%`;
      if (leftRef.current) leftRef.current.style.height = pct;
      if (rightRef.current) rightRef.current.style.height = pct;
      if (readRef.current) readRef.current.textContent = level <= 0.01 ? '−∞' : (20 * Math.log10(level)).toFixed(1);
    });
  }, [subscribeMeters]);

  return (
    <div className="scope-master" aria-hidden="true">
      <span>MASTER</span>
      <div className="vu">
        <i><em ref={leftRef} /></i>
        <i><em ref={rightRef} /></i>
      </div>
      <b ref={readRef}>−∞</b>
    </div>
  );
}

export function Studio({ session, mix, setMix, defaultBitDepth, defaultNormalize, onToast }: StudioProps) {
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
  const [focusStem, setFocusStem] = useState<StemName>(() => STEM_ORDER.find((stem) => session.stems.includes(stem)) ?? 'drums');
  // All twelve traces are visible at once by default; FOCUS keeps the old single-stem big trace one key away.
  const [scopeView, setScopeView] = useState<'all' | 'focus'>('all');

  const handleScopeView = useCallback((next: 'all' | 'focus') => {
    setScopeView(next);
    console.info('[deformer-studio] Scope trace view changed.', { view: next });
  }, []);

  const handleFocusStem = useCallback((stem: StemName) => {
    setFocusStem(stem);
    console.info('[deformer-studio] Stem focused from the all-lanes scope.', { stem });
  }, []);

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

  const handleScopeLoop = useCallback((start: number, end: number) => {
    setTransport((prev) => ({ ...prev, loopEnabled: true, loopStart: start, loopEnd: end }));
    console.info('[deformer-studio] Loop region set by dragging across the scope.', { start: start.toFixed(2), end: end.toFixed(2) });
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

  // Keyboard transport shortcuts (ignored while typing in a field, on a slider, or when a dialog is open).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || exportOpen) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || target.closest('input, textarea, select, button, a, [role="slider"]'))) return;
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
      console.info('[deformer-studio] Scene key applied.', { preset: preset.id });
    },
    [setMix],
  );

  const soloedStems = useMemo(() => orderedStems.filter((stem) => mix[stem].solo), [orderedStems, mix]);
  const anySolo = soloedStems.length > 0;
  const audibleByStem = useMemo(() => {
    const map = {} as Record<StemName, boolean>;
    for (const stem of orderedStems) {
      const state = mix[stem];
      map[stem] = !state.muted && state.volume > 0.0005 && (!anySolo || state.solo);
    }
    return map;
  }, [orderedStems, mix, anySolo]);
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
  const focusMeta = STEMS[focusStem];
  const focusState = mix[focusStem];
  const focusAudible = !focusState.muted && focusState.volume > 0.0005 && (!anySolo || focusState.solo);
  const focusTag = `${focusMeta.label.toUpperCase()} · ${formatGainDb(focusState.volume)} · PAN ${panLabel(focusState.pan)}${focusState.muted ? ' · MUTED' : focusState.solo ? ' · SOLO' : ''}`;
  const hasMusicalKey = !!session.musicalKey && session.musicalKey !== '-';
  const hasCustomRange = transport.loopEnabled || transport.loopEnd - transport.loopStart < session.duration - 0.05;

  return (
    <>
      <div className="scope-well">
        <div className="scope mix-scope">
          <div className="scope-time">
            <div className="scope-kicker">
              <span className="rec" aria-hidden="true" /> {isDemo ? 'DEMO EDITION' : 'SEPARATED LOCALLY'} ·{' '}
              <span>SCOPE · {scopeView === 'all' ? `ALL ${orderedStems.length}` : focusMeta.short.toUpperCase()}</span>
            </div>
            <div className="scope-clock" aria-live="off">
              <b>{formatTime(transport.position, true)}</b>
              <span>/ {formatTime(session.duration, true)}</span>
            </div>
            <div className="scope-meta">
              <b title={session.title}>{session.title.toUpperCase()}</b>
              <span>{transport.bpm} BPM</span>
              {hasMusicalKey ? <span>{session.musicalKey.toUpperCase()}</span> : null}
              <span>{transport.playing ? 'PLAYING' : 'STOPPED'}</span>
            </div>
            <div className="trace-keys" role="group" aria-label="Scope trace view">
              <span className="trace-keys-label">Trace</span>
              <button
                type="button"
                className="trace-key"
                aria-pressed={scopeView === 'all'}
                onClick={() => handleScopeView('all')}
                title="Show all twelve stem waveforms at once"
              >
                All {orderedStems.length}
              </button>
              <button
                type="button"
                className="trace-key"
                aria-pressed={scopeView === 'focus'}
                onClick={() => handleScopeView('focus')}
                title="Show the focused stem large"
              >
                Focus
              </button>
            </div>
          </div>

          {scopeView === 'all' ? (
            <AllLanesWave
              stems={orderedStems}
              peaks={session.peaks}
              duration={session.duration}
              position={transport.position}
              focusStem={focusStem}
              audible={audibleByStem}
              loopEnabled={transport.loopEnabled}
              loopStart={transport.loopStart}
              loopEnd={transport.loopEnd}
              tag={focusTag}
              onSeek={handleSeek}
              onLoopChange={handleScopeLoop}
              onFocus={handleFocusStem}
            />
          ) : (
            <ScopeWave
              label={focusMeta.label}
              peaks={session.peaks[focusStem]}
              color={focusMeta.color}
              duration={session.duration}
              position={transport.position}
              dimmed={!focusAudible}
              loopEnabled={transport.loopEnabled}
              loopStart={transport.loopStart}
              loopEnd={transport.loopEnd}
              tag={focusTag}
              onSeek={handleSeek}
              onLoopChange={handleScopeLoop}
            />
          )}

          <MasterVu subscribeMeters={subscribeMeters} />
        </div>
      </div>

      <TransportControls
        playing={transport.playing}
        loopEnabled={transport.loopEnabled}
        activePreset={activePreset}
        soloCount={soloedStems.length}
        onPlayPause={handlePlayPause}
        onRewind={handleRewind}
        onLoopToggle={handleLoopToggle}
        onApplyPreset={applyPreset}
        onOpenExport={() => setExportOpen(true)}
      />

      <div className="strips" role="group" aria-label="Twelve channel strips">
        {orderedStems.map((stem) => {
          const state = mix[stem];
          const audible = !state.muted && state.volume > 0.0005 && (!anySolo || state.solo);
          return (
            <ChannelStrip
              key={stem}
              meta={STEMS[stem]}
              state={state}
              audible={audible}
              focused={focusStem === stem}
              hasSolo={anySolo}
              subscribeMeters={subscribeMeters}
              onFocus={() => setFocusStem(stem)}
              onChange={(patch) => setStemMix(stem, patch)}
              onDownload={() => void handleDownloadStem(stem)}
            />
          );
        })}
      </div>

      <PracticeRail
        speed={transport.speed}
        semitones={transport.semitones}
        loopEnabled={transport.loopEnabled}
        loopStart={transport.loopStart}
        loopEnd={transport.loopEnd}
        hasCustomRange={hasCustomRange}
        metronome={transport.metronome}
        bpm={transport.bpm}
        rateSummary={rateSummary}
        playing={transport.playing}
        onSpeedChange={handleSpeedChange}
        onSemitonesChange={handleSemitonesChange}
        onLoopTwoBars={handleLoopTwoBars}
        onLoopClear={handleLoopClear}
        onMetronomeToggle={handleMetronomeToggle}
        onBpmChange={handleBpmChange}
      />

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
    </>
  );
}
