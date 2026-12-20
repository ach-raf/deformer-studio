import { useRef, useState, type CSSProperties, type DragEvent } from 'react';
import { FileAudio } from 'lucide-react';
import { STEM_LIST, STEM_ORDER } from '../data/stems';
import type { AppSettings } from '../lib/storage';
import type { EngineHealth, EngineJob, EngineModelId, ModelDownloadState, StemName } from '../types';
import { CheckpointModule, EngineModule } from './EngineBay';
import type { EngineState } from './EngineStatusPill';
import { RecentTakes, type CurrentSessionSummary } from './RecentTakes';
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
  engineMessage: string | null;
  onRefresh: () => void;
  onStartEngine: () => void;
  onPickFile: () => void;
  onDropFile: (file: File) => void;
  onOpenDemo: () => void;
  demoLoading: DemoProgress | null;
  onOpenModels: () => void;
  onToast: (tone: 'info' | 'success' | 'error', title: string, detail?: string) => void;
  jobs: EngineJob[];
  jobsLoading: boolean;
  jobsError: string | null;
  openingJobId: string | null;
  currentSession: CurrentSessionSummary | null;
  onOpenJob: (job: EngineJob) => void;
  onOpenTakes: () => void;
  onOpenCurrent: () => void;
  modelDownloads: Record<string, ModelDownloadState>;
  downloadsSupported: boolean;
  onDownloadModel: (model: EngineModelId) => void;
  onCancelDownload: (model: EngineModelId) => void;
}

const PLATTER_TICKS = Array.from({ length: 12 }, (_, index) => index * 30);

/** LOAD face: input bay (platter + demo/file keys), signal map, checkpoint + engine modules, twelve-stem well. */
export function Landing({
  settings,
  onSettingsChange,
  health,
  engineState,
  engineStarting,
  engineMessage,
  onRefresh,
  onStartEngine,
  onPickFile,
  onDropFile,
  onOpenDemo,
  demoLoading,
  onOpenModels,
  onToast,
  jobs,
  jobsLoading,
  jobsError,
  openingJobId,
  currentSession,
  onOpenJob,
  onOpenTakes,
  onOpenCurrent,
  modelDownloads,
  downloadsSupported,
  onDownloadModel,
  onCancelDownload,
}: Props) {
  const [dragDepth, setDragDepth] = useState(0);
  const depthRef = useRef(0);
  const online = engineState === 'online' && !!health;
  const selectedStems = settings.selectedStems ? new Set(settings.selectedStems) : new Set<StemName>(STEM_ORDER);
  const keepCount = selectedStems.size;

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
    const file = event.dataTransfer.files?.[0];
    if (file) onDropFile(file);
    else onToast('info', 'No file found in that drop', 'Drop a single audio or video file (up to 1 GB).');
  };

  const toggleStem = (stem: StemName) => {
    const next = new Set(selectedStems);
    if (next.has(stem)) {
      if (next.size === 1) {
        onToast('info', 'Keep at least one stem', 'DeFormer can drop any of the twelve, but not all of them.');
        return;
      }
      next.delete(stem);
    } else {
      next.add(stem);
    }
    const ordered = STEM_ORDER.filter((name) => next.has(name));
    console.info('[deformer-studio] Stems to keep changed on LOAD face.', { count: ordered.length });
    onSettingsChange({ selectedStems: ordered.length === STEM_ORDER.length ? null : ordered });
  };

  const handleSeparate = () => {
    if (online) {
      onPickFile();
      return;
    }
    if (engineStarting || engineState === 'starting') {
      onToast('info', 'The engine is starting', 'Give it a few seconds, then pick a file again. The demo works right now.');
      return;
    }
    onToast('info', 'Engine offline', 'Start the local engine from the Engine panel to separate a song, or load the demo to hear all twelve stems right away.');
  };

  return (
    <div
      className="load-grid"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {dragDepth > 0 && (
        <div className="drop-veil" aria-hidden="true">
          <div className="drop-veil-card">
            <span className="drop-veil-icon"><FileAudio size={26} /></span>
            <strong>Drop it on the platter</strong>
            <span>WAV, FLAC, MP3, M4A, OGG, AIFF, MP4, MOV, MKV — up to 1 GB — sent only to 127.0.0.1</span>
          </div>
        </div>
      )}

      <div className="well input-bay">
        <div className="well-label">
          <span>Input bay — one song in</span>
          <span>12 stems out</span>
        </div>
        <div className="input-main">
        <button
          type="button"
          className="platter"
          onClick={onPickFile}
          aria-label="Drop a track here or tap to choose a file"
        >
          <svg className="rings" viewBox="0 0 240 240" aria-hidden="true">
            <circle cx="120" cy="120" r="112" fill="none" stroke="rgba(255,255,255,.1)" strokeWidth="1.5" />
            <circle cx="120" cy="120" r="92" fill="none" stroke="rgba(255,255,255,.08)" strokeWidth="1.5" strokeDasharray="3 5" />
            <circle cx="120" cy="120" r="70" fill="none" stroke="rgba(255,255,255,.07)" strokeWidth="1.5" />
            <circle cx="120" cy="120" r="48" fill="none" stroke="rgba(255,255,255,.1)" strokeWidth="1.5" />
            <g stroke="#f1f6f4" strokeWidth="2" strokeLinecap="round" opacity=".55">
              {PLATTER_TICKS.map((angle) => (
                <line key={angle} x1="120" y1="8" x2="120" y2="17" transform={angle === 0 ? undefined : `rotate(${angle} 120 120)`} />
              ))}
            </g>
          </svg>
          <span className="platter-hub" aria-hidden="true" />
          <span className="platter-label">TWELVEFOLD DRIVE · DEMO</span>
          <span className="platter-center">
            <strong>DROP A<br />TRACK</strong>
            <span>or tap to choose a file</span>
          </span>
        </button>

        <div className="load-actions">
          <button
            type="button"
            className="hkey signal"
            onClick={onOpenDemo}
            disabled={!!demoLoading}
            aria-busy={!!demoLoading}
          >
            <span className="stack">
              <b>{demoLoading ? 'Building demo…' : 'Load demo'}</b>
              <small>Twelvefold Drive · 20 s · 12 stems · no engine needed</small>
            </span>
          </button>
          <button type="button" className="hkey" onClick={onPickFile}>
            <span className="stack">
              <b>Choose a file</b>
              <small>WAV · FLAC · MP3 · M4A · OGG · AIFF · MP4 · MOV</small>
            </span>
          </button>
        </div>
        <p className="silk-note">
          STAYS ON THIS MACHINE · SENT ONLY TO 127.0.0.1 · MAX 1 GB · DEMO SYNTHESIZED IN YOUR BROWSER, NOT DEFORMER OUTPUT
        </p>
        </div>

        <RecentTakes
          jobs={jobs}
          loading={jobsLoading}
          error={jobsError}
          engineOnline={online}
          openingJobId={openingJobId}
          currentSession={currentSession}
          onOpenCurrent={onOpenCurrent}
          onOpenJob={onOpenJob}
          onOpenTakes={onOpenTakes}
        />
      </div>

      <div className="load-side">
        <SignalMap engineState={engineState} engineStarting={engineStarting} overlap={settings.overlap} />

        <div className="load-modules">
          <CheckpointModule
            settings={settings}
            onChange={onSettingsChange}
            health={health}
            engineState={engineState}
            modelDownloads={modelDownloads}
            downloadsSupported={downloadsSupported}
            onDownloadModel={onDownloadModel}
            onCancelDownload={onCancelDownload}
          />
          <EngineModule
            settings={settings}
            onChange={onSettingsChange}
            health={health}
            engineState={engineState}
            engineStarting={engineStarting}
            engineMessage={engineMessage}
            onRefresh={onRefresh}
            onOpenModels={onOpenModels}
            onStartEngine={onStartEngine}
            onSeparate={handleSeparate}
            modelDownloads={modelDownloads}
            downloadsSupported={downloadsSupported}
            onDownloadModel={onDownloadModel}
          />
        </div>

        <div className="load-info well">
          <div className="li-head">
            <span className="li-title">Twelve, not four.</span>
            <span className="li-sub">Each gets a strip, scope, fader, pan, mute, solo and take</span>
          </div>
          <p className="li-copy">
            Most separators stop at vocals, drums, bass and a vague &ldquo;other&rdquo;. <b>DeFormer keeps going</b> — twelve
            instrument-family streams from one finished stereo song, with a fader and a take for every single one.
          </p>
          <div className="legend-stems" role="group" aria-label="Stems to keep for the next separation">
            {STEM_LIST.map((stem) => {
              const active = selectedStems.has(stem.name);
              return (
                <button
                  key={stem.name}
                  type="button"
                  className="legend-stem"
                  style={{ ['--c' as string]: stem.color } as CSSProperties}
                  aria-pressed={active}
                  onClick={() => toggleStem(stem.name)}
                  title={
                    active
                      ? `${stem.label}: ${stem.blurb}. Click to leave it out of the next separation.`
                      : `${stem.label}: ${stem.blurb}. Click to include it again.`
                  }
                >
                  <i aria-hidden="true" />
                  {stem.short}
                </button>
              );
            })}
          </div>
          <p className="li-fine">
            Keeping <b>{keepCount} of 12</b>. DeFormer&apos;s De-Mix stage always computes all twelve; dropping one skips decoding and writing it.{' '}
            <button
              type="button"
              className="text-btn"
              onClick={() => {
                console.info('[deformer-studio] All twelve stems restored on LOAD face.');
                onSettingsChange({ selectedStems: null });
              }}
              disabled={keepCount === STEM_ORDER.length}
            >
              All 12
            </button>
          </p>
          <div className="li-facts">
            <div><b>12</b><span>instrument families</span></div>
            <div><b>4 s</b><span>windows · {settings.overlap} overlap</span></div>
            <div><b>127.0.0.1</b><span>audio stays on this machine</span></div>
            <div><b>0</b><span>accounts, uploads, cloud</span></div>
          </div>
        </div>
      </div>
    </div>
  );
}
