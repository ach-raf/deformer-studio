import { Check, CircleAlert, Cpu, ExternalLink, HardDrive, LoaderCircle, Play, RefreshCw, Terminal, Zap } from 'lucide-react';
import { CodeBlock } from './CopyButton';
import { EngineStatusPill, gpuSummary, type EngineState } from './EngineStatusPill';
import { isTauriRuntime } from '../lib/tauri';
import type { EngineHealth } from '../types';

export interface EngineSetupProps {
  health: EngineHealth | null;
  engineState: EngineState;
  engineStarting: boolean;
  engineMessage: string | null;
  engineUrl: string;
  onRefresh: () => void;
  onStartEngine: () => void;
  /** True when the engine serves the in-app checkpoint download API (v0.2.0+). */
  downloadsSupported?: boolean;
}

/**
 * Engine connection block shared by the Engine dialog and the ENGINE panel.
 * Online: compute / checkpoints / decoder spec tiles and folders. Offline: the three setup steps.
 */
export function EngineSetup({
  health,
  engineState,
  engineStarting,
  engineMessage,
  engineUrl,
  onRefresh,
  onStartEngine,
  downloadsSupported = false,
}: EngineSetupProps) {
  const tauri = isTauriRuntime();
  const online = engineState === 'online' && !!health;
  const readyModels = health?.models.filter((m) => m.available) ?? [];
  const pillState = engineStarting ? 'starting' : engineState;

  return (
    <div className="engine-setup">
      <div className="setup-status-row">
        <div>
          <span className="mini-label">Connection</span>
          <strong className="setup-url mono">{engineUrl}</strong>
        </div>
        <EngineStatusPill state={pillState} health={health} />
      </div>

      {online && health ? (
        <>
          <div className="spec-grid">
            <div className="spec-tile">
              <span className="spec-icon" aria-hidden="true">{health.device === 'cuda' ? <Zap size={16} /> : <Cpu size={16} />}</span>
              <span className="mini-label">Compute</span>
              <strong>{health.device === 'cuda' ? `CUDA · ${gpuSummary(health)}` : 'CPU'}</strong>
              <small>PyTorch {health.torch}{health.cuda ? ` · CUDA ${health.cuda}` : ''}</small>
            </div>
            <div className="spec-tile">
              <span className="spec-icon" aria-hidden="true"><HardDrive size={16} /></span>
              <span className="mini-label">Checkpoints</span>
              <strong>{readyModels.length} of {health.models.length} installed</strong>
              <small>{readyModels.length ? readyModels.map((m) => m.label).join(', ') : 'Install at least one to separate'}</small>
            </div>
            <div className="spec-tile">
              <span className="spec-icon" aria-hidden="true"><Terminal size={16} /></span>
              <span className="mini-label">Decoder</span>
              <strong>{health.ffmpeg ? 'ffmpeg ready' : 'ffmpeg missing'}</strong>
              <small>{health.ffmpeg ? 'MP3, M4A, FLAC, video and more' : 'WAV, FLAC and OGG still work'}</small>
            </div>
          </div>
          <div className="setup-paths">
            <div>
              <span className="mini-label">Checkpoint folder</span>
              <code>{health.setup.checkpoints_dir}</code>
            </div>
            <div>
              <span className="mini-label">Job storage</span>
              <code>{health.setup.data_dir}</code>
            </div>
          </div>
          <div className="setup-hint">
            <Check size={15} aria-hidden="true" />
            <p>
              {downloadsSupported
                ? `Engine v${health.version} is ready. Need another checkpoint? Hit Download on its row in the Checkpoints list — or drop its .pt file in the checkpoint folder above, then recheck.`
                : tauri
                  ? `Engine v${health.version} is ready. Need another checkpoint? Put its .pt file in the checkpoint folder above, then recheck.`
                  : `Engine v${health.version} is ready. Need another checkpoint? Run pwsh -File scripts/setup-engine.ps1 -Model deformer_paper.pt and recheck.`}
            </p>
          </div>
        </>
      ) : (
        <>
          <div className="setup-offline-copy">
            <CircleAlert size={17} aria-hidden="true" />
            <p>
              The DM-12 is open in <strong>demo mode</strong>. To separate your own songs, start the small local DeFormer engine.
              It runs on <code>127.0.0.1</code>, only while you use it, and never uploads audio anywhere.
            </p>
          </div>
          {tauri ? (
            <ol className="setup-steps">
              <li>
                <span className="step-num">1</span>
                <div>
                  <strong>Click Start engine below</strong>
                  <p>
                    The first run downloads a private Python 3.12 environment, PyTorch and the default <code>deformer_s.pt</code> checkpoint (several GB, one time; internet required).
                    An NVIDIA GPU is used automatically through CUDA 12.8; without one the CPU build is installed. No admin rights or separate Python install needed.
                  </p>
                </div>
              </li>
              <li>
                <span className="step-num">2</span>
                <div>
                  <strong>Wait for the engine to come online</strong>
                  <p>The Engine key LED turns green when setup and loading finish. Everything stays on 127.0.0.1; the engine stops when you close DeFormer DM-12.</p>
                </div>
              </li>
              <li>
                <span className="step-num">3</span>
                <div>
                  <strong>Load a song on the Load face</strong>
                  <p>Pick DeFormer-S or another installed checkpoint, choose stems and press Separate 12 stems. The first separation also loads the checkpoint into GPU memory, so it takes a little longer than the next one.</p>
                </div>
              </li>
            </ol>
          ) : (
            <ol className="setup-steps">
              <li>
                <span className="step-num">1</span>
                <div>
                  <strong>Install the engine and one checkpoint</strong>
                  <p>Python 3.12, PyTorch, the FastAPI wrapper and <code>deformer_s.pt</code> (about 176 MB, the fast default). Needs an NVIDIA GPU for comfortable speed; CPU works too.</p>
                  <CodeBlock label="Windows · PowerShell" code="pwsh -File scripts/setup-engine.ps1" />
                  <CodeBlock label="Linux / macOS" code="bash scripts/setup-engine.sh" />
                </div>
              </li>
              <li>
                <span className="step-num">2</span>
                <div>
                  <strong>Start the local engine</strong>
                  <p>In a terminal at the project root, run this and leave it open:</p>
                  <CodeBlock label="Terminal" code="pnpm engine" />
                </div>
              </li>
              <li>
                <span className="step-num">3</span>
                <div>
                  <strong>Recheck the connection</strong>
                  <p>Once the health check passes, pick a checkpoint on the Load face and drop a song on the platter. The first separation also loads the checkpoint into GPU memory, so it takes a little longer than the next one.</p>
                </div>
              </li>
            </ol>
          )}
        </>
      )}

      <div className="setup-actions">
        {tauri ? (
          <button type="button" className="btn btn-primary" onClick={onStartEngine} disabled={engineStarting || online}>
            {engineStarting ? <LoaderCircle size={16} className="spin" aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
            {engineStarting ? 'Starting engine…' : online ? 'Engine running' : 'Start engine'}
          </button>
        ) : null}
        <button type="button" className="btn btn-secondary" onClick={onRefresh} disabled={engineState === 'checking' || engineStarting}>
          {engineState === 'checking' ? <LoaderCircle size={16} className="spin" aria-hidden="true" /> : <RefreshCw size={16} aria-hidden="true" />}
          {engineState === 'checking' ? 'Checking…' : 'Recheck connection'}
        </button>
        {engineMessage ? <span className="setup-message" role="status">{engineMessage}</span> : null}
      </div>

      <div className="license-note">
        <span className="mini-label">License</span>
        <p>
          DeFormer code and weights are <strong>CC-BY-NC 4.0</strong> (non-commercial research and personal use). This studio does not
          redistribute any weights; the desktop app downloads the default checkpoint from Hugging Face on first run. Read the{' '}
          <a href="https://github.com/facebookresearch/DeFormer" target="_blank" rel="noreferrer">official repository <ExternalLink size={12} aria-hidden="true" /></a>{' '}
          and{' '}
          <a href="https://huggingface.co/facebook/DeFormer" target="_blank" rel="noreferrer">model card <ExternalLink size={12} aria-hidden="true" /></a>{' '}
          before commercial use.
        </p>
      </div>
    </div>
  );
}
