import { useEffect, useState } from 'react';
import { Check, CircleAlert, ExternalLink, Sparkles } from 'lucide-react';
import { MODEL_BY_ID, MODEL_CATALOG } from '../data/stems';
import { cx } from '../lib/format';
import { isTauriRuntime } from '../lib/tauri';
import type { AppSettings } from '../lib/storage';
import type { EngineHealth, EngineModelId, ModelDownloadState } from '../types';
import { CodeBlock } from './CopyButton';
import { EngineSetup } from './EngineSetup';
import { EngineStorageCard } from './EngineStorageCard';
import type { EngineState } from './EngineStatusPill';
import { ModelDownloadControl } from './ModelDownloadControl';

interface Props {
  health: EngineHealth | null;
  engineState: EngineState;
  engineStarting: boolean;
  engineMessage: string | null;
  engineUrl: string;
  settings: AppSettings;
  onChangeSettings: (patch: Partial<AppSettings>) => void;
  onChangeEngineUrl: (url: string) => void;
  onRefresh: () => void;
  onStartEngine: () => void;
  modelDownloads: Record<string, ModelDownloadState>;
  downloadsSupported: boolean;
  onDownloadModel: (model: EngineModelId) => void;
  onCancelDownload: (model: EngineModelId) => void;
}

/** ENGINE panel: pick the default checkpoint, download missing ones, connect the local engine, read the fine print. */
export function ModelsView({
  health,
  engineState,
  engineStarting,
  engineMessage,
  engineUrl,
  settings,
  onChangeSettings,
  onChangeEngineUrl,
  onRefresh,
  onStartEngine,
  modelDownloads,
  downloadsSupported,
  onDownloadModel,
  onCancelDownload,
}: Props) {
  const [urlDraft, setUrlDraft] = useState(engineUrl);
  useEffect(() => setUrlDraft(engineUrl), [engineUrl]);
  const online = engineState === 'online' && !!health;
  const selected = MODEL_BY_ID[settings.modelId];
  const tauri = isTauriRuntime();
  const host = engineUrl.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  const missingModels = online
    ? MODEL_CATALOG.filter((model) => {
        const status = health?.models.find((entry) => entry.id === model.id);
        return !!status && !status.available;
      })
    : [];

  return (
    <div className="service engine-service">
      <div className="service-head">
        <div>
          <h1>
            Engine <span>/ four checkpoints</span>
          </h1>
          <p>
            DeFormer ships four released checkpoints. Pick by machine and patience; every control on the DM-12 works the same with all of them.
            Numbers are from Meta&apos;s model card — cSDR in dB, higher is better.
          </p>
        </div>
      </div>

      <div className="engine-grid">
        <section className="svc-well checkpoint-well" aria-labelledby="checkpoints-title">
          <h2 id="checkpoints-title">
            Checkpoints <small>Tap a row to pick the default</small>
          </h2>
          <div className="model-table-svc" role="group" aria-label="Checkpoint">
            {MODEL_CATALOG.map((model) => {
              const status = health?.models.find((entry) => entry.id === model.id);
              const isSelected = settings.modelId === model.id;
              const unavailable = online && !!status && !status.available;
              const download = modelDownloads[model.id];
              const failed = download?.status === 'error' || download?.status === 'cancelled';
              const statusText = online ? (unavailable ? (failed ? 'Download failed' : 'Not installed') : 'Installed') : 'Engine offline';
              return (
                <div key={model.id} className={cx('model-row-svc', isSelected && 'is-selected', unavailable && 'is-unavailable')}>
                  <button
                    type="button"
                    className="model-row-pick"
                    aria-pressed={isSelected}
                    onClick={() => {
                      console.info('[deformer-studio] Default checkpoint changed in ENGINE panel.', { model: model.id });
                      onChangeSettings({ modelId: model.id });
                    }}
                    title={
                      unavailable
                        ? `${model.label} — ${model.badge} · ${model.params} params · ${model.size} · ${model.csdr} cSDR — not installed yet, download it here.`
                        : `${model.label} — ${model.badge} · ${model.params} params · ${model.size} · ${model.csdr} cSDR`
                    }
                  >
                    <span className="led" aria-hidden="true" />
                    <span className="model-row-id">
                      <b>
                        {model.label}
                        {model.recommended ? <span className="table-tag">default</span> : null}
                      </b>
                      <small>{model.badge}</small>
                    </span>
                    <span className="metric">
                      <strong>{model.params} · {model.size}</strong>
                      {model.note}
                    </span>
                    <span className="metric">
                      <strong>{model.csdr} cSDR · no-VDB {model.noVdb}</strong>
                      <span className="model-status" title={download?.error ?? undefined}>{statusText}</span>
                    </span>
                  </button>
                  <div className="model-row-action">
                    {online ? (
                      unavailable ? (
                        <ModelDownloadControl
                          model={model}
                          state={download}
                          online={online}
                          supported={downloadsSupported}
                          variant="inline"
                          onDownload={() => onDownloadModel(model.id)}
                          onCancel={() => onCancelDownload(model.id)}
                        />
                      ) : (
                        <span className="model-installed">
                          <Check size={13} aria-hidden="true" /> Installed
                        </span>
                      )
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>

          {missingModels.length > 0 ? (
            <div className="model-missing">
              <span className="mini-label">Not installed on this engine</span>
              {downloadsSupported ? (
                <p className="svc-copy">
                  Hit <b>Download</b> on any checkpoint above. The engine fetches it straight from Hugging Face into{' '}
                  <code>{health?.setup.checkpoints_dir ?? 'the checkpoint folder shown below'}</code> and verifies its
                  SHA-256 before use. Weights are CC-BY-NC 4.0 and are never bundled with the app.
                </p>
              ) : (
                <>
                  <p className="svc-copy">
                    This engine (v{health?.version ?? '0.1.0'}) cannot download checkpoints from the app yet — restart or update
                    the local engine for in-app downloads, or install one from a terminal:
                  </p>
                  {missingModels.map((model) =>
                    tauri ? (
                      <p key={model.id} className="svc-copy">
                        Add <code>{model.file}</code> to{' '}
                        <code>{health?.setup.checkpoints_dir ?? 'the checkpoint folder shown below'}</code>, then recheck.
                      </p>
                    ) : (
                      <CodeBlock key={model.id} label={`Install ${model.label}`} code={`pwsh -File scripts/setup-engine.ps1 -Model ${model.file}`} />
                    ),
                  )}
                </>
              )}
            </div>
          ) : null}

          <p className="svc-copy">
            <b>All</b> averages over all twelve stems; <b>No-VDB</b> leaves out vocals, drums and bass. Internal set = artist-disjoint held-out data, not public.
            DeFormer-S and DeFormer-M are trained in two stages (supervised pretraining, then adversarial fine-tuning). On the public MoisesDB test split,
            DeFormer-M reaches 5.29 dB All (11 stems; MoisesDB has no sitar).
          </p>

          <div className="svc-pick">
            <Sparkles size={15} aria-hidden="true" />
            <p>
              <strong>Our pick:</strong> DeFormer-S is the default — on an RTX 3060 12 GB it runs at about 2.8 s per 4-second window (plus about a
              second of startup per job) with the Rust CUDA engine, and still scores 7.36 dB. Choose DeFormer-M when you want the best separation (7.88 dB)
              and can give it roughly three times the wait. The paper checkpoints are here for reproducing the paper&apos;s comparisons.
            </p>
          </div>
        </section>

        <div className="engine-side">
          <section className="svc-well" aria-labelledby="engine-setup-title">
            <h2 id="engine-setup-title">
              Local engine <small>{host}</small>
            </h2>
            <EngineSetup
              health={health}
              engineState={engineState}
              engineStarting={engineStarting}
              engineMessage={engineMessage}
              engineUrl={engineUrl}
              onRefresh={onRefresh}
              onStartEngine={onStartEngine}
              downloadsSupported={downloadsSupported}
            />
          </section>

          <EngineStorageCard health={health} engineState={engineState} engineStarting={engineStarting} />

          <section className="svc-well" aria-labelledby="engine-url-title">
            <h2 id="engine-url-title">
              Engine URL <small>Default http://127.0.0.1:8765</small>
            </h2>
            <form
              className="svc-url-form"
              onSubmit={(event) => {
                event.preventDefault();
                onChangeEngineUrl(urlDraft);
              }}
            >
              <label htmlFor="engine-url" className="sr-only">
                Engine URL
              </label>
              <div className="svc-url-row">
                <input
                  id="engine-url"
                  type="url"
                  spellCheck={false}
                  value={urlDraft}
                  onChange={(event) => setUrlDraft(event.target.value)}
                  placeholder="http://127.0.0.1:8765"
                />
                <button type="submit" className="hkey sm" disabled={urlDraft.trim() === engineUrl}>
                  Use &amp; check
                </button>
              </div>
              <p className="svc-copy">
                Use the default when the engine runs on this computer. A deployed web build can point to any engine URL you trust;
                remember to add its origin to <code>DEFORMER_ALLOWED_ORIGINS</code> on the engine side.
              </p>
            </form>
          </section>
        </div>
      </div>

      <div className="svc-steps">
        <article className="svc-step">
          <span className="num">1</span>
          <h3>4-second windows</h3>
          <p>
            DeFormer cuts the song into 4-second windows with 0.5 overlap and overlap-adds the outputs. A 2-minute song is about 30 windows —
            DeFormer-S in the Rust CUDA engine is the sane starting point; drop overlap to 25% on the Load face for another ~1.5× speedup.
          </p>
        </article>
        <article className="svc-step">
          <span className="num">2</span>
          <h3>One de-mix, twelve slots</h3>
          <p>
            The De-Mix bottleneck expands one mixture latent into twelve slot streams that interact through axial time/frequency attention;
            the fusion decoder gives each slot its own readout.
          </p>
        </article>
        <article className="svc-step">
          <span className="num">3</span>
          <h3>Stays on 127.0.0.1</h3>
          <p>
            Audio, stems and job folders never leave this machine. Finished separations sit in the engine&apos;s local data folder and reopen from
            Takes without re-running the model.
          </p>
        </article>
      </div>

      <section className="svc-well research-well" aria-labelledby="research-title">
        <h2 id="research-title">
          Under the hood <small>What runs beneath the DM-12, and where the numbers come from</small>
        </h2>
        <div className="research-grid">
          <div>
            <h3>How DeFormer separates</h3>
            <p>
              DeFormer separates inside a shared latent space. Per-stem streams interact through time-frequency attention, and one shared decoder brings
              every stem back to audio. Its training recipe is built for sparse and skewed supervision — the reality of multi-stem music data.
            </p>
            <p>
              Inference expects 44.1 kHz stereo audio in 4-second windows. Longer songs are cut with overlap, each window is separated in one pass for
              all twelve stems, and a floored Hann window overlap-adds them back without fades at the song edges. Mono input is duplicated to stereo;
              other sample rates are resampled and returned at the original rate. DeFormer Studio 0.3 runs inference in the Rust + CUDA port
              <code>mryolkis/deformer</code> (CC-BY-NC 4.0) and keeps the small Python layer only as the localhost job API.
            </p>
          </div>
          <div>
            <h3>Primary sources</h3>
            <ul className="source-list">
              <li>
                <a href="https://github.com/facebookresearch/DeFormer" target="_blank" rel="noreferrer">
                  github.com/facebookresearch/DeFormer <ExternalLink size={12} aria-hidden="true" />
                </a>
                <span>Official code, checkpoints table, evaluation notes</span>
              </li>
              <li>
                <a href="https://huggingface.co/facebook/DeFormer" target="_blank" rel="noreferrer">
                  huggingface.co/facebook/DeFormer <ExternalLink size={12} aria-hidden="true" />
                </a>
                <span>Model card, performance tables, usage snippet</span>
              </li>
              <li>
                <a href="https://arxiv.org/abs/2612.27220" target="_blank" rel="noreferrer">
                  arXiv:2612.27220 <ExternalLink size={12} aria-hidden="true" />
                </a>
                <span>DeFormer: Latent-Based Music Source Separation Beyond Four Stems</span>
              </li>
              <li>
                <a href="https://facebookresearch.github.io/DeFormer/" target="_blank" rel="noreferrer">
                  Project page <ExternalLink size={12} aria-hidden="true" />
                </a>
                <span>Audio examples and paper overview</span>
              </li>
            </ul>
            <div className="citation-block">
              <span className="mini-label">Cite the paper</span>
              <code>Tal &amp; Adi. DeFormer: Latent-Based Music Source Separation Beyond Four Stems. ICLR 2027. arXiv:2612.27220.</code>
            </div>
          </div>
        </div>
        <div className="callout">
          <CircleAlert size={17} aria-hidden="true" />
          <p>
            <strong>License &amp; name:</strong> DeFormer is a Meta research release under CC-BY-NC 4.0; the Rust CUDA port by mryolkis is under the
            same license. DeFormer DM-12 is an independent, unofficial interface; it is not affiliated with or endorsed by Meta. Weights are
            downloaded from Hugging Face and NVIDIA CUDA runtime libraries from NVIDIA under their terms — neither is included in this repository.{' '}
            {selected ? `Current default: ${selected.label} (${selected.file}).` : ''}
          </p>
        </div>
      </section>
    </div>
  );
}
