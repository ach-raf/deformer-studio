import type { CSSProperties } from 'react';
import { Check, CircleAlert, Cpu, ExternalLink, RefreshCw, ServerCog, Zap } from 'lucide-react';
import { MODEL_BY_ID, MODEL_CATALOG, STEM_LIST, STEM_ORDER } from '../data/stems';
import { cx } from '../lib/format';
import { isTauriRuntime } from '../lib/tauri';
import type { AppSettings } from '../lib/storage';
import type { EngineHealth } from '../types';
import { EngineStatusPill, gpuSummary, type EngineState } from './EngineStatusPill';

interface Props {
  settings: AppSettings;
  onChange: (patch: Partial<AppSettings>) => void;
  health: EngineHealth | null;
  engineState: EngineState;
  engineStarting: boolean;
  onRefresh: () => void;
  onOpenModels: () => void;
}

const OVERLAP_OPTIONS: Array<{ value: number; label: string; hint: string }> = [
  { value: 0.25, label: 'Fast', hint: '25% overlap — quickest, slightly harder joins' },
  { value: 0.5, label: 'Balanced', hint: '50% overlap — DeFormer default' },
  { value: 0.75, label: 'Fine', hint: '75% overlap — smoothest joins, more compute' },
];

const BATCH_OPTIONS = [1, 2, 4];

export function EngineBay({ settings, onChange, health, engineState, engineStarting, onRefresh, onOpenModels }: Props) {
  const online = engineState === 'online' && !!health;
  const selectedStems = new Set(settings.selectedStems ?? STEM_ORDER);
  const model = MODEL_BY_ID[settings.modelId];
  const healthModel = health?.models.find((m) => m.id === settings.modelId);
  const modelAvailable = online ? !!healthModel?.available : true;
  const availableModels = health?.models.filter((m) => m.available) ?? [];
  const tauri = isTauriRuntime();
  const pillState = engineStarting ? 'starting' : engineState;

  const toggleStem = (stem: (typeof STEM_ORDER)[number]) => {
    const next = new Set(selectedStems);
    if (next.has(stem)) {
      if (next.size === 1) return; // keep at least one stem selected
      next.delete(stem);
    } else {
      next.add(stem);
    }
    const ordered = STEM_ORDER.filter((s) => next.has(s));
    onChange({ selectedStems: ordered.length === STEM_ORDER.length ? null : ordered });
  };

  return (
    <aside className="engine-bay" aria-label="Engine and separation settings">
      <div className="bay-head">
        <div>
          <span className="eyebrow-sm"><ServerCog size={14} /> Engine bay</span>
          <h3>Local DeFormer</h3>
        </div>
        <EngineStatusPill state={pillState} health={health} />
      </div>

      {online && health ? (
        <>
          <div className="bay-machine">
            <span className="bay-machine-icon">{health.device === 'cuda' ? <Zap size={16} /> : <Cpu size={16} />}</span>
            <div>
              <strong>{health.device === 'cuda' ? `CUDA · ${gpuSummary(health)}` : 'CPU mode'}</strong>
              <span>PyTorch {health.torch}{health.ffmpeg ? ' · ffmpeg ready' : ' · ffmpeg missing (use WAV/FLAC/OGG)'}</span>
            </div>
            <button type="button" className="icon-btn icon-btn-sm" onClick={onRefresh} title="Recheck engine health" aria-label="Recheck engine health">
              <RefreshCw size={14} />
            </button>
          </div>

          {availableModels.length === 0 ? (
            <div className="bay-warning" role="alert">
              <CircleAlert size={16} />
              <p>
                {tauri
                  ? 'No DeFormer checkpoint is installed yet. Open Engine & models and click Start engine to finish setup.'
                  : 'No DeFormer checkpoints are installed yet. Download one from Hugging Face into the checkpoint folder: pwsh -File scripts/setup-engine.ps1'}
              </p>
            </div>
          ) : null}
        </>
      ) : (
        <div className="bay-offline">
          <p>
            The engine is offline, so custom songs wait. The <strong>Twelvefold Drive</strong> demo session still works right here — every mixer and export feature, no setup.
          </p>
          <div className="bay-offline-actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={onRefresh} disabled={engineState === 'checking' || engineStarting}>
              <RefreshCw size={14} className={engineState === 'checking' || engineStarting ? 'spin' : undefined} /> Recheck
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={onOpenModels}>
              Set up engine <ExternalLink size={13} />
            </button>
          </div>
        </div>
      )}

      <div className="bay-field">
        <label htmlFor="bay-model">Model</label>
        <div className="select-wrap">
          <select
            id="bay-model"
            value={settings.modelId}
            onChange={(event) => onChange({ modelId: event.target.value as AppSettings['modelId'] })}
          >
            {MODEL_CATALOG.map((item) => {
              const status = health?.models.find((m) => m.id === item.id);
              const unavailable = online && status && !status.available;
              return (
                <option key={item.id} value={item.id} disabled={!!unavailable}>
                  {item.label} — {item.badge}{unavailable ? ' · not installed' : ''}
                </option>
              );
            })}
          </select>
        </div>
        <p className="field-hint">
          <strong>{model.params} params · {model.size}</strong> — {model.blurb.split('.')[0]}.
        </p>
        {!modelAvailable ? (
          <p className="field-warning">
            <CircleAlert size={14} />{' '}
            {tauri
              ? `${model.file} is not installed. Only DeFormer-S is installed automatically; add ${model.file} to the checkpoint folder shown under Engine & models.`
              : `${model.file} is not installed. Pick an available model or run pwsh -File scripts/setup-engine.ps1 -Model ${model.file}.`}
          </p>
        ) : null}
        {health && health.vram_gb != null && health.vram_gb <= 13 && settings.modelId === 'deformer_m' ? (
          <p className="field-hint">
            <strong>Best quality, slower:</strong> {gpuSummary(health)} runs DeFormer-M in chunked low-memory mode — roughly 10 s per 4-second window vs about 3.6 s for DeFormer-S on an RTX 3060 12 GB.
          </p>
        ) : null}
      </div>

      <div className="bay-two-col">
        <fieldset className="bay-field bay-fieldset">
          <legend>Window overlap</legend>
          <div className="segmented" role="group" aria-label="Window overlap">
            {OVERLAP_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={cx(settings.overlap === option.value && 'is-active')}
                onClick={() => onChange({ overlap: option.value })}
                title={option.hint}
                aria-pressed={settings.overlap === option.value}
              >
                {option.label}
              </button>
            ))}
          </div>
          <p className="field-hint">{OVERLAP_OPTIONS.find((o) => o.value === settings.overlap)?.value} overlap · 4-second windows.</p>
        </fieldset>
        <fieldset className="bay-field bay-fieldset">
          <legend>Batch size</legend>
          <div className="segmented" role="group" aria-label="Batch size">
            {BATCH_OPTIONS.map((value) => (
              <button
                key={value}
                type="button"
                className={cx(settings.batchSize === value && 'is-active')}
                onClick={() => onChange({ batchSize: value })}
                title={`${value} window${value > 1 ? 's' : ''} per forward pass`}
                aria-pressed={settings.batchSize === value}
              >
                {value}
              </button>
            ))}
          </div>
          <p className="field-hint">Windows per GPU pass. Keep at 1 on 8–12 GB cards.</p>
        </fieldset>
      </div>

      <div className="bay-field bay-fieldset" role="group" aria-labelledby="stems-to-keep-label">
        <div className="bay-stems-head">
          <span id="stems-to-keep-label" className="bay-label">Stems to keep <span className="count-badge">{selectedStems.size}/12</span></span>
          <button
            type="button"
            className="text-btn"
            onClick={() => onChange({ selectedStems: null })}
            disabled={selectedStems.size === STEM_ORDER.length}
          >
            All 12
          </button>
        </div>
        <div className="stem-toggle-grid">
          {STEM_LIST.map((stem) => {
            const active = selectedStems.has(stem.name);
            const Icon = stem.icon;
            return (
              <button
                key={stem.name}
                type="button"
                className={cx('stem-toggle', active && 'is-active')}
                style={{ '--stem': stem.color } as CSSProperties}
                onClick={() => toggleStem(stem.name)}
                aria-pressed={active}
                title={active ? `${stem.label}: ${stem.blurb}. Click to leave it out.` : `${stem.label}: ${stem.blurb}. Click to include it.`}
              >
                <Icon size={13} />
                <span>{stem.label}</span>
                {active ? <Check size={12} className="stem-toggle-check" /> : null}
              </button>
            );
          })}
        </div>
        <p className="field-hint">DeFormer&apos;s De-Mix stage always computes all twelve; choosing fewer skips decoding and writing the rest. Selected: {selectedStems.size} of 12.</p>
      </div>

      <p className="bay-footnote">
        <strong>How it runs:</strong> your browser hands the file to <code>127.0.0.1</code>; the engine decodes it, runs DeFormer in 4-second windows and returns WAV stems. No account, no cloud queue. First run includes loading the checkpoint.
      </p>
    </aside>
  );
}
