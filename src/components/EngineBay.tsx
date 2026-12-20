import { CircleAlert, LoaderCircle, RefreshCw } from 'lucide-react';
import { MODEL_BY_ID, MODEL_CATALOG } from '../data/stems';
import { cx } from '../lib/format';
import { isTauriRuntime } from '../lib/tauri';
import type { AppSettings } from '../lib/storage';
import type { EngineHealth } from '../types';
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
}

export function CheckpointModule({ settings, onChange, health, engineState }: CheckpointProps) {
  const online = engineState === 'online' && !!health;
  const model = MODEL_BY_ID[settings.modelId];
  const healthModel = health?.models.find((entry) => entry.id === settings.modelId);
  const modelAvailable = online ? !!healthModel?.available : true;
  const index = MODEL_CATALOG.findIndex((entry) => entry.id === settings.modelId) + 1;
  const tauri = isTauriRuntime();
  const lowVram = !!health && health.vram_gb != null && health.vram_gb <= 13 && settings.modelId === 'deformer_m';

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
              className="model-key"
              aria-pressed={settings.modelId === item.id}
              disabled={unavailable}
              onClick={() => {
                console.info('[deformer-studio] Checkpoint selected on LOAD face.', { model: item.id });
                onChange({ modelId: item.id });
              }}
              title={
                unavailable
                  ? `${item.label} is not installed on the local engine.`
                  : `${item.label} — ${item.params} params · ${item.size} · ${item.csdr} cSDR`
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
      {!modelAvailable ? (
        <p className="module-warn is-alert" role="alert">
          <CircleAlert size={12} aria-hidden="true" />
          <span>
            {tauri
              ? `${model.file} is not installed. Only DeFormer-S is installed automatically; add ${model.file} to the checkpoint folder shown in Engine.`
              : `${model.file} is not installed. Pick an installed model, or run pwsh -File scripts/setup-engine.ps1 -Model ${model.file}.`}
          </span>
        </p>
      ) : null}
      {lowVram && health ? (
        <p className="module-warn">
          <span>
            <b>Best quality, slower:</b> {gpuSummary(health)} runs DeFormer-M in chunked low-memory mode — roughly 10 s per 4-second window vs about 3.6 s for DeFormer-S on an RTX 3060 12 GB.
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
}: EngineModuleProps) {
  const online = engineState === 'online' && !!health;
  const busy = engineStarting || engineState === 'starting';
  const checking = !busy && engineState === 'checking';
  const model = MODEL_BY_ID[settings.modelId];
  const tauri = isTauriRuntime();
  const selectedCount = settings.selectedStems ? settings.selectedStems.length : 12;
  const overlapShort = OVERLAP_OPTIONS.find((option) => option.value === settings.overlap)?.short ?? `${settings.overlap * 100}%`;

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
                title={`${value} window${value > 1 ? 's' : ''} per forward pass. Keep at 1 on 8–12 GB cards.`}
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
      <button type="button" className="hkey wide separate-key" onClick={onSeparate}>
        <span className="stack">
          <b>Separate 12 stems</b>
          <small title={`${model.label} · ${overlapShort} overlap · keep ${selectedCount} of 12 stems`}>
            {model.label} · overlap {settings.overlap} · {selectedCount < 12 ? `keep ${selectedCount}/12` : '12 stems'}
          </small>
        </span>
        <span aria-hidden="true">→</span>
      </button>
    </section>
  );
}
