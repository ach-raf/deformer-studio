import { useEffect, useState } from 'react';
import { Check, CircleAlert, Database, ExternalLink, Gauge, ServerCog, Sparkles } from 'lucide-react';
import { MODEL_BY_ID, MODEL_CATALOG } from '../data/stems';
import { cx } from '../lib/format';
import { isTauriRuntime } from '../lib/tauri';
import type { AppSettings } from '../lib/storage';
import type { EngineHealth } from '../types';
import { CodeBlock } from './CopyButton';
import { EngineSetup } from './EngineSetup';
import type { EngineState } from './EngineStatusPill';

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
}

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
}: Props) {
  const [urlDraft, setUrlDraft] = useState(engineUrl);
  useEffect(() => setUrlDraft(engineUrl), [engineUrl]);
  const online = engineState === 'online' && !!health;
  const selected = MODEL_BY_ID[settings.modelId];
  const tauri = isTauriRuntime();

  return (
    <div className="page models-page">
      <header className="page-head">
        <div>
          <p className="eyebrow-sm">Engine &amp; models</p>
          <h1>Four checkpoints. One shared studio.</h1>
          <p className="page-lede">
            DeFormer ships four released checkpoints on Hugging Face. Pick the one that fits your machine and patience — every downstream tool in the studio works the same way with all of them.
          </p>
        </div>
      </header>

      <div className="models-layout">
        <section className="panel engine-panel" aria-labelledby="engine-setup-title">
          <div className="panel-head">
            <span className="panel-icon"><ServerCog size={18} /></span>
            <div>
              <h2 id="engine-setup-title">Local DeFormer engine</h2>
              <p>A localhost-only FastAPI wrapper around the official DeFormer package. The desktop app installs and launches it for you on first run.</p>
            </div>
          </div>
          <form
            className="engine-url-form"
            onSubmit={(event) => {
              event.preventDefault();
              onChangeEngineUrl(urlDraft);
            }}
          >
            <label htmlFor="engine-url">Engine URL</label>
            <div>
              <input
                id="engine-url"
                type="url"
                spellCheck={false}
                value={urlDraft}
                onChange={(event) => setUrlDraft(event.target.value)}
                placeholder="http://127.0.0.1:8765"
              />
              <button type="submit" className="btn btn-secondary btn-sm" disabled={urlDraft.trim() === engineUrl}>Use &amp; check</button>
            </div>
            <p className="field-hint">Use the default when the engine runs on this computer. A deployed web build can point to any engine URL you trust; remember to add its origin to <code>DEFORMER_ALLOWED_ORIGINS</code> on the engine side.</p>
          </form>
          <EngineSetup
            health={health}
            engineState={engineState}
            engineStarting={engineStarting}
            engineMessage={engineMessage}
            engineUrl={engineUrl}
            onRefresh={onRefresh}
            onStartEngine={onStartEngine}
          />
        </section>

        <section className="panel compare-panel" aria-labelledby="compare-title">
          <div className="panel-head">
            <span className="panel-icon"><Gauge size={18} /></span>
            <div>
              <h2 id="compare-title">Which checkpoint should I use?</h2>
              <p>Numbers are from Meta&apos;s official model card. cSDR in dB, higher is better.</p>
            </div>
          </div>
          <div className="table-wrap">
            <table className="model-table">
              <thead>
                <tr>
                  <th scope="col">Checkpoint</th>
                  <th scope="col">Params</th>
                  <th scope="col">Download</th>
                  <th scope="col">Internal · All</th>
                  <th scope="col">Internal · No-VDB</th>
                </tr>
              </thead>
              <tbody>
                {MODEL_CATALOG.map((model) => (
                  <tr key={model.id} className={cx(model.id === settings.modelId && 'is-selected')}>
                    <th scope="row">{model.label}{model.recommended ? <span className="table-tag">default</span> : null}</th>
                    <td>{model.params}</td>
                    <td>{model.size}</td>
                    <td className="mono">{model.csdr}</td>
                    <td className="mono">{model.noVdb}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="table-note">
            <strong>All</strong> averages over all twelve stems; <strong>No-VDB</strong> leaves out vocals, drums and bass. Internal set = artist-disjoint held-out data, not public. DeFormer-S and DeFormer-M are trained in two stages (supervised pretraining, then adversarial fine-tuning). On the public MoisesDB test split, DeFormer-M reaches 5.29 dB All (11 stems; MoisesDB has no sitar).
          </p>
          <div className="callout callout-accent">
            <Sparkles size={17} />
            <p><strong>Our pick:</strong> DeFormer-S is the default — on an RTX 3060 12 GB it runs at about 3.6 s per 4-second window versus 10.3 s for DeFormer-M, and still scores 7.36 dB. Choose DeFormer-M when you want the best separation (7.88 dB) and can give it roughly three times the wait; it fits 12 GB cards thanks to the engine&apos;s chunked low-memory inference. The paper checkpoints are here for reproducing the paper&apos;s comparisons.</p>
          </div>
        </section>
      </div>

      <section className="model-grid-section" aria-labelledby="checkpoints-title">
        <div className="section-head section-head-tight">
          <div>
            <p className="eyebrow-sm">Checkpoints</p>
            <h2 id="checkpoints-title">Choose your default model</h2>
            <p className="section-lede">The selected checkpoint is used for every new separation. You can switch at any time; the engine swaps models between jobs.</p>
          </div>
        </div>
        <div className="model-card-grid">
          {MODEL_CATALOG.map((model) => {
            const status = health?.models.find((m) => m.id === model.id);
            const isSelected = settings.modelId === model.id;
            const unavailable = online && !!status && !status.available;
            return (
              <article key={model.id} className={cx('model-card', isSelected && 'is-selected', unavailable && 'is-unavailable')}>
                <div className="model-card-head">
                  <div>
                    <span className="model-badge">{model.badge}</span>
                    <h3>{model.label}</h3>
                  </div>
                  <span className={cx('model-state', online ? (unavailable ? 'is-missing' : 'is-ready') : 'is-unknown')}>
                    {online ? (unavailable ? 'Not installed' : 'Installed') : 'Engine offline'}
                  </span>
                </div>
                <p className="model-blurb">{model.blurb}</p>
                <dl className="model-specs">
                  <div><dt>Parameters</dt><dd>{model.params}</dd></div>
                  <div><dt>Checkpoint</dt><dd>{model.size}</dd></div>
                  <div><dt>cSDR · All</dt><dd>{model.csdr}</dd></div>
                  <div><dt>No-VDB</dt><dd>{model.noVdb}</dd></div>
                </dl>
                <div className="model-card-file">
                  <Database size={13} />
                  <code>{model.file}</code>
                </div>
                {unavailable ? (
                  tauri ? (
                    <p className="field-hint">
                      Only DeFormer-S is installed automatically. Add <code>{model.file}</code> to{' '}
                      <code>{health?.setup.checkpoints_dir ?? 'the checkpoint folder shown above'}</code>.
                    </p>
                  ) : (
                    <div className="model-download-cmd">
                      <CodeBlock code={`pwsh -File scripts/setup-engine.ps1 -Model ${model.file}`} />
                    </div>
                  )
                ) : null}
                <button
                  type="button"
                  className={cx('btn', isSelected ? 'btn-secondary' : 'btn-primary')}
                  onClick={() => onChangeSettings({ modelId: model.id })}
                  disabled={isSelected || unavailable}
                >
                  {isSelected ? <><Check size={15} /> Selected as default</> : unavailable ? <><CircleAlert size={15} /> Install to use</> : 'Use this model'}
                </button>
              </article>
            );
          })}
        </div>
      </section>

      <section className="panel research-panel" aria-labelledby="research-title">
        <div className="panel-head">
          <span className="panel-icon"><ExternalLink size={18} /></span>
          <div>
            <h2 id="research-title">Under the hood &amp; sources</h2>
            <p>What runs under this studio, and where the numbers come from.</p>
          </div>
        </div>
        <div className="research-grid">
          <div>
            <h3>How DeFormer separates</h3>
            <p>
              DeFormer separates inside a shared latent space. Per-stem streams interact through time-frequency attention, and one shared decoder brings every stem back to audio. Its training recipe is built for sparse and skewed supervision — the reality of multi-stem music data.
            </p>
            <p>
              Inference expects 44.1 kHz stereo audio in 4-second windows. Longer songs are cut with overlap, each window is separated in one pass for all twelve stems, and a floored Hann window overlap-adds them back without fades at the song edges. Mono input is duplicated to stereo; other sample rates are resampled and returned at the original rate.
            </p>
          </div>
          <div>
            <h3>Primary sources</h3>
            <ul className="source-list">
              <li><a href="https://github.com/facebookresearch/DeFormer" target="_blank" rel="noreferrer">github.com/facebookresearch/DeFormer <ExternalLink size={12} /></a><span>Official code, checkpoints table, evaluation notes</span></li>
              <li><a href="https://huggingface.co/facebook/DeFormer" target="_blank" rel="noreferrer">huggingface.co/facebook/DeFormer <ExternalLink size={12} /></a><span>Model card, performance tables, usage snippet</span></li>
              <li><a href="https://arxiv.org/abs/2612.27220" target="_blank" rel="noreferrer">arXiv:2612.27220 <ExternalLink size={12} /></a><span>DeFormer: Latent-Based Music Source Separation Beyond Four Stems</span></li>
              <li><a href="https://facebookresearch.github.io/DeFormer/" target="_blank" rel="noreferrer">Project page <ExternalLink size={12} /></a><span>Audio examples and paper overview</span></li>
            </ul>
            <div className="citation-block">
              <span className="mini-label">Cite the paper</span>
              <code>Tal &amp; Adi. DeFormer: Latent-Based Music Source Separation Beyond Four Stems. ICLR 2027. arXiv:2612.27220.</code>
            </div>
          </div>
        </div>
        <div className="callout">
          <CircleAlert size={17} />
          <p>
            <strong>License &amp; name:</strong> DeFormer is a Meta research release under CC-BY-NC 4.0. DeFormer Studio is an independent, unofficial interface for it; it is not affiliated with or endorsed by Meta. Weights are downloaded from Hugging Face under that license and are not included in this repository. {selected ? `Current default: ${selected.label} (${selected.file}).` : ''}
          </p>
        </div>
      </section>
    </div>
  );
}
