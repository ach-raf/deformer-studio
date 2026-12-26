import { useCallback, useEffect, useState } from 'react';
import { Check, CircleAlert, HardDrive, LoaderCircle, RefreshCw, Trash2 } from 'lucide-react';
import { formatBytes } from '../lib/format';
import {
  cleanupLegacyEngine,
  engineStorageStatus,
  isTauriRuntime,
  type NativeEngineStorageStatus,
} from '../lib/tauri';
import type { EngineHealth } from '../types';
import type { EngineState } from './EngineStatusPill';

interface Props {
  health: EngineHealth | null;
  engineState: EngineState;
  engineStarting: boolean;
}

/**
 * Disk usage of the installed engine plus a one-click cleanup for Python/PyTorch files left
 * over from DeFormer Studio <= 0.2. Checkpoints and saved takes are never touched.
 */
export function EngineStorageCard({ health, engineState, engineStarting }: Props) {
  const tauri = isTauriRuntime();
  const [status, setStatus] = useState<NativeEngineStorageStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!tauri) return;
    setLoading(true);
    try {
      const next = await engineStorageStatus();
      setStatus(next);
      setError(null);
    } catch (err) {
      console.error('[deformer-studio] Could not read engine storage status.', err);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [tauri]);

  useEffect(() => {
    void refresh();
  }, [refresh, engineState, engineStarting, health?.version]);

  if (!tauri) {
    return (
      <section className="svc-well storage-well" aria-labelledby="storage-title">
        <h2 id="storage-title">
          Engine storage <small>desktop app only</small>
        </h2>
        <p className="svc-copy">
          The desktop app manages the installed engine, checkpoints and saved takes here, including cleanup of old
          Python/PyTorch engine files after updating. In a checkout, use <code>scripts/setup-engine.ps1</code> or{' '}
          <code>scripts/setup-engine.sh</code>.
        </p>
      </section>
    );
  }

  const handleCleanup = async () => {
    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      console.info('[deformer-studio] Requested cleanup of legacy engine files.');
      const result = await cleanupLegacyEngine();
      console.info('[deformer-studio] Legacy cleanup result.', result);
      setMessage(result.message);
      await refresh();
    } catch (err) {
      console.error('[deformer-studio] Legacy cleanup failed.', err);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="svc-well storage-well" aria-labelledby="storage-title">
      <h2 id="storage-title">
        Engine storage <small>app data, checkpoints, caches</small>
      </h2>

      {!status ? (
        <p className="storage-ok">
          {loading ? <LoaderCircle size={14} className="spin" aria-hidden="true" /> : <HardDrive size={14} aria-hidden="true" />}
          {loading ? 'Measuring engine folders…' : 'No storage information yet.'}
        </p>
      ) : (
        <>
          <div className="storage-total">
            <div>
              <span className="mini-label">Used by DeFormer Studio</span>
              <strong>{formatBytes(status.totalBytes)}</strong>
            </div>
            <button
              type="button"
              className="hkey sm"
              onClick={() => void refresh()}
              disabled={loading || busy}
              aria-label="Refresh engine storage sizes"
              title="Refresh storage sizes"
            >
              {loading ? <LoaderCircle size={12} className="spin" aria-hidden="true" /> : <RefreshCw size={12} aria-hidden="true" />}
              Refresh
            </button>
          </div>

          <div className="storage-grid">
            <div>
              <span>Engine runtime</span>
              <strong>{formatBytes(status.runtimeBytes)}</strong>
            </div>
            <div>
              <span>Checkpoints</span>
              <strong>{formatBytes(status.checkpointsBytes)}</strong>
            </div>
            <div>
              <span>Saved takes</span>
              <strong>{formatBytes(status.takesBytes)}</strong>
            </div>
            <div>
              <span>CUDA runtime cache</span>
              <strong>{formatBytes(status.cudaCacheBytes)}</strong>
            </div>
          </div>

          {status.legacyPresent ? (
            <div className="storage-legacy">
              <div className="storage-legacy-head">
                <CircleAlert size={16} aria-hidden="true" />
                <div>
                  <strong>Old Python/PyTorch engine files · {formatBytes(status.legacyBytes)}</strong>
                  <p>
                    Left over from DeFormer Studio 0.2. The 0.3 Rust engine does not use them. Checkpoints and saved takes
                    are kept.
                  </p>
                </div>
              </div>
              <ul>
                {status.legacyItems.map((item) => (
                  <li key={item.id}>
                    <span>{item.label}</span>
                    <b>{formatBytes(item.bytes)}</b>
                    <code>{item.path}</code>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                className="hkey sm signal"
                onClick={() => void handleCleanup()}
                disabled={busy || engineStarting}
                title="Delete the old Python/PyTorch engine files listed above"
              >
                {busy ? <LoaderCircle size={13} className="spin" aria-hidden="true" /> : <Trash2 size={13} aria-hidden="true" />}
                {busy ? 'Removing…' : `Remove old files · frees ${formatBytes(status.legacyBytes)}`}
              </button>
            </div>
          ) : (
            <p className="storage-ok">
              <Check size={14} aria-hidden="true" /> No old Python/PyTorch engine files left.
            </p>
          )}

          {message ? (
            <p className="storage-message" role="status">
              {message}
            </p>
          ) : null}
          {error ? (
            <p className="module-warn is-alert" role="alert">
              <CircleAlert size={12} aria-hidden="true" />
              <span>{error}</span>
            </p>
          ) : null}

          <p className="svc-copy storage-paths">
            Engine files: <code>{status.engineDir}</code>
            <br />
            Takes and checkpoints: <code>{status.dataDir}</code>
            <br />
            CUDA cache (downloaded by the Rust engine on first separation, ~1.3 GB): <code>{status.cudaCacheDir}</code>
          </p>
        </>
      )}
    </section>
  );
}
