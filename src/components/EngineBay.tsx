import { CircleAlert, Download, LoaderCircle, RefreshCw } from 'lucide-react';
import { MODEL_BY_ID, MODEL_CATALOG } from '../data/stems';
import { downloadPercent, downloadSummary, isDownloadActive } from '../lib/downloads';
import { cx } from '../lib/format';
import { isTauriRuntime } from '../lib/tauri';
import type { AppSettings } from '../lib/storage';
import type { EngineHealth, EngineModelId, ModelDownloadState } from '../types';
import { ModelDownloadControl } from './ModelDownloadControl';
import { gpuSummary, type EngineState } from './EngineStatusPill';

const OVERLAP_OPTIONS: Array<{ value: number; short: string; hint: string }> = [
  { value: 0.25, short: '25%', hint: '25% overlap — quickest, slightly harder joins' },
  { value: 0.5, short: '50%', hint: '50% overlap — DeFormer default' },
  { value: 0.75, short: '75%', hint: '75% overlap — smoothest joins, more compute' },
];

const BATCH_OPTIONS = [1, 2, 4];

function engineHost(url: string): string {
  return url.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
}

/* ── Checkpoint module: four hardware keys + readout for the selected checkpoint ── */

interface CheckpointProps {
  settings: AppSettings;
  onChange: (patch: Partial<AppSettings>) => void;
  health: EngineHealth | null;
  engineState: EngineState;
  modelDownloads: Record<string, ModelDownloadState>;
  downloadsSupported: boolean;
  onDownloadModel: (model: EngineModelId) => void;
  onCancelDownload: (model: EngineModelId) => void;
}

export function CheckpointModule({
  settings,
  onChange,
  health,
  engineState,
  modelDownloads,
  downloadsSupported,
  onDownloadModel,
  onCancelDownload,
}: CheckpointProps) {
  const online = engineState === 'online' && !!health;
  const model = MODEL_BY_ID[settings.modelId];
  const healthModel = health?.models.find((entry) => entry.id === settings.modelId);
  const modelAvailable = online ? !!healthModel?.available : true;
  const index = MODEL_CATALOG.findIndex((entry) => entry.id === settings.modelId) + 1;
  const tauri = isTauriRuntime();
  const lowVram = !!health && health.vram_gb != null && health.vram_gb <= 13 && settings.modelId === 'deformer_m';
  const download = modelDownloads[settings.modelId];

  return (
    <section className="module checkpoint-module" aria-label="Checkpoint">
      <div className="module-head">
        <span>Checkpoint</span>
        <span>{String(index).padStart(2, '0')} / {String(MODEL_CATALOG.length).padStart(2, '0')}</span>
      </div>
      <div className="model-keys" role="group" aria-label="Checkpoint">
        {MODEL_CATALOG.map((item) => {
          const status = health?.models.find((entry) => entry.id === item.id);
          const unavailable = online && !!status && !status.available;
          return (
            <button
              key={item.id}
              type="button"
              className={cx('model-key', unavailable && 'is-missing')}
              aria-pressed={settings.modelId === item.id}
              onClick={() => {
                console.info('[deformer-studio] Checkpoint selected on LOAD face.', { model: item.id });
                onChange({ modelId: item.id });
              }}
              title={
                unavailable
                  ? `${item.label} is not installed on the local engine yet — select it to download ${item.size} from Hugging Face.`
                  : `${item.label} - ${item.params} params · ${item.size} · ${item.csdr} cSDR`
              }
            >
              <span className="led" aria-hidden="true" />
              {item.keyLabel}
            </button>
          );
        })}
      </div>
      <div className="model-readout">
        <b>{model.label}</b>
        <div className="model-stats">
          <div><span title="cSDR on Meta's internal held-out set">Internal cSDR</span><strong>{model.csdr}</strong></div>
          <div><span>Params</span><strong>{model.params}</strong></div>
          <div><span>Download</span><strong>{model.size}</strong></div>
        </div>
        <span>{model.note}.</span>
      </div>
      {!modelAvailable && downloadsSupported ? (
        <ModelDownloadControl
          model={model}
          state={download}
          online={online}
          supported={downloadsSupported}
          onDownload={() => onDownloadModel(settings.modelId)}
          onCancel={() => onCancelDownload(settings.modelId)}
        />
      ) : null}
      {!modelAvailable && !downloadsSupported ? (
        <p className="module-warn is-alert" role="alert">
          <CircleAlert size={12} aria-hidden="true" />
          <span>
            {tauri
              ? `${model.file} is not installed. Restart the local engine to update it, or add ${model.file} to the checkpoint folder shown in Engine.`
              : `${model.file} is not installed. Restart the local engine to update it, or run pwsh -File scripts/setup-engine.ps1 -Model ${model.file}.`}
          </span>
        </p>
      ) : null}
      {lowVram && health ? (
        <p className="module-warn">
          <span>
            <b>Best quality, slower:</b> {gpuSummary(health)} runs DeFormer-M at roughly 3× the time per 4-second window of DeFormer-S (about 2.8 s per window for S in the Rust CUDA engine on an RTX 3060 12 GB).
          </span>
        </p>
      ) : null}
    </section>
  );
}

/* ── Engine module: status, flow readout, overlap / batch keys and the separate key ── */

interface EngineModuleProps {
  settings: AppSettings;
  onChange: (patch: Partial<AppSettings>) => void;
  health: EngineHealth | null;
  engineState: EngineState;
  engineStarting: boolean;
  engineMessage: string | null;
  onRefresh: () => void;
  onOpenModels: () => void;
  onStartEngine: () => void;
  onSeparate: () => void;
  modelDownloads: Record<string, ModelDownloadState>;
  downloadsSupported: boolean;
  onDownloadModel: (model: EngineModelId) => void;
}

export function EngineModule({
  settings,
  onChange,
  health,
  engineState,
  engineStarting,
  engineMessage,
  onRefresh,
  onOpenModels,
  onStartEngine,
  onSeparate,
  modelDownloads,
  downloadsSupported,
  onDownloadModel,
}: EngineModuleProps) {
  const online = engineState === 'online' && !!health;
  const busy = engineStarting || engineState === 'starting';
  const checking = !busy && engineState === 'checking';
  const model = MODEL_BY_ID[settings.modelId];
  const tauri = isTauriRuntime();
  const selectedCount = settings.selectedStems ? settings.selectedStems.length : 12;
  const overlapShort = OVERLAP_OPTIONS.find((option) => option.value === settings.overlap)?.short ?? `${settings.overlap * 100}%`;
  const healthModel = health?.models.find((entry) => entry.id === settings.modelId);
  const modelMissing = online && !!healthModel && !healthModel.available;
  const download = modelDownloads[settings.modelId];
  const downloadActive = isDownloadActive(download);
  const showDownloadKey = modelMissing && downloadsSupported;
  const pct = downloadPercent(download);
  const downloadStep = download?.status === 'verifying' ? 'Verifying checksum…' : download?.status === 'queued' ? 'Queued…' : `Downloading ${pct}%`;

  let stateLabel = 'OFFLINE';
  let stateSub = 'Demo still works without it';
  if (busy) {
    stateLabel = 'STARTING';
    stateSub = engineMessage ?? 'Starting the local engine…';
  } else if (checking) {
    stateLabel = 'CHECKING';
    stateSub = 'Looking for the local engine…';
  } else if (online && health) {
    stateLabel = 'ONLINE';
    stateSub = `${gpuSummary(health)} · v${health.version}`;
  }

  return (
    <section className="module engine-module" aria-label="Local engine">
      <div className="module-head">
        <span>Local engine</span>
        <span>{engineHost(settings.engineUrl)}</span>
      </div>
      <div className="engine-status">
        <i className={cx('led', online && !busy && 'on', (busy || checking) && 'is-busy')} aria-hidden="true" />
        <div>
          <b>{stateLabel}</b>
          <small title={stateSub}>{stateSub}</small>
        </div>
        {checking ? (
          <button type="button" className="hkey sm" disabled aria-label="Checking the local engine">
            <LoaderCircle size={12} className="spin" /> Check
          </button>
        ) : busy ? (
          <button type="button" className="hkey sm" disabled>
            Wait…
          </button>
        ) : online ? (
          <button
            type="button"
            className="hkey sm"
            onClick={onRefresh}
            title="Recheck engine health"
            aria-label="Recheck engine health"
          >
            <RefreshCw size={12} /> Check
          </button>
        ) : tauri ? (
          <button type="button" className="hkey sm" onClick={onStartEngine} title="Start the local DeFormer engine">
            Start
          </button>
        ) : (
          <button type="button" className="hkey sm" onClick={onOpenModels} title="Open the Engine panel for setup steps">
            Setup
          </button>
        )}
      </div>
      <div className="flow-mini" aria-hidden="true">
        <div className="flow-node"><span>Input</span><b>1 song</b></div>
        <i>→</i>
        <div className="flow-node"><span>Windows</span><b>4 s × {overlapShort.replace('%', '')}</b></div>
        <i>→</i>
        <div className="flow-node hot"><span>Output</span><b>12 stems</b></div>
      </div>
      <div className="opt-row">
        <div className="opt-group" role="group" aria-label="Window overlap">
          <span className="opt-label">Overlap</span>
          <div className="opt-keys">
            {OVERLAP_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                className="okey"
                aria-pressed={settings.overlap === option.value}
                onClick={() => onChange({ overlap: option.value })}
                title={option.hint}
              >
                {option.short}
              </button>
            ))}
          </div>
        </div>
        <div className="opt-group" role="group" aria-label="Batch size">
          <span className="opt-label">Batch</span>
          <div className="opt-keys">
            {BATCH_OPTIONS.map((value) => (
              <button
                key={value}
                type="button"
                className="okey"
                aria-pressed={settings.batchSize === value}
                onClick={() => onChange({ batchSize: value })}
                title={
                  value === 1
                    ? '1 window per forward pass — fastest and lowest VRAM in the Rust engine on 8–12 GB cards'
                    : `${value} windows per forward pass. Uses more VRAM and was slower than batch 1 on an RTX 3060 12 GB.`
                }
              >
                {value}
              </button>
            ))}
          </div>
        </div>
      </div>
      <p className="opt-note">
        4-second windows · {overlapShort} overlap · {settings.batchSize} window{settings.batchSize > 1 ? 's' : ''} per GPU pass
      </p>
      {showDownloadKey ? (
        downloadActive ? (
          <button type="button" className="hkey wide separate-key dl-key" disabled aria-busy="true">
            <span className="stack">
              <b>{downloadStep}</b>
              <small title={downloadSummary(download)}>{downloadSummary(download)}</small>
              <span
                className="key-progress"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={pct}
                aria-label={`${model.label} download progress`}
              >
                <i style={{ width: `${Math.max(2, pct)}%` }} />
              </span>
            </span>
            <LoaderCircle size={16} className="spin" aria-hidden="true" />
          </button>
        ) : (
          <button type="button" className="hkey wide separate-key signal dl-key" onClick={() => onDownloadModel(settings.modelId)}>
            <span className="stack">
              <b>{download?.status === 'error' || download?.status === 'cancelled' ? `Retry ${model.label} download` : `Download ${model.label}`}</b>
              <small title={`Download ${model.file} from Hugging Face (${model.size})`}>
                {model.size} · from Hugging Face · then it separates right away
              </small>
            </span>
            <Download size={16} aria-hidden="true" />
          </button>
        )
      ) : (
        <button type="button" className="hkey wide separate-key" onClick={onSeparate}>
          <span className="stack">
            <b>Separate 12 stems</b>
            <small title={`${model.label} · ${overlapShort} overlap · keep ${selectedCount} of 12 stems`}>
              {model.label} · overlap {settings.overlap} · {selectedCount < 12 ? `keep ${selectedCount}/12` : '12 stems'}
            </small>
          </span>
          <span aria-hidden="true">→</span>
        </button>
      )}
    </section>
  );
}
