import { bytesToBase64, downloadBlob } from './wav';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function guessMime(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.zip')) return 'application/zip';
  if (lower.endsWith('.json')) return 'application/json';
  return 'application/octet-stream';
}

/**
 * Save a binary export. In Tauri this opens a native save dialog and writes the file
 * through the Rust command `save_export_file`; in the browser it triggers a download.
 */
export async function saveBinary(bytes: Uint8Array, filename: string): Promise<'saved' | 'cancelled' | 'downloaded'> {
  if (!isTauriRuntime()) {
    downloadBlob(new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], { type: guessMime(filename) }), filename);
    return 'downloaded';
  }
  const [{ save }, { invoke }] = await Promise.all([import('@tauri-apps/plugin-dialog'), import('@tauri-apps/api/core')]);
  const extension = filename.includes('.') ? filename.split('.').pop()!.toLowerCase() : 'bin';
  const path = await save({
    title: 'Save export',
    defaultPath: filename,
    filters: [{ name: extension.toUpperCase(), extensions: [extension] }],
  });
  if (!path) {
    console.info('[deformer-studio] Native save dialog cancelled.', { filename });
    return 'cancelled';
  }
  const dataBase64 = bytesToBase64(bytes);
  await invoke('save_export_file', { path, dataBase64 });
  console.info('[deformer-studio] Saved export through Tauri.', { filename, path, bytes: bytes.length });
  return 'saved';
}

export interface NativeEngineResult {
  started: boolean;
  preparing?: boolean;
  needsSetup?: boolean;
  message: string;
  pid?: number | null;
  stage?: string | null;
}

export interface NativeEngineSetupStatus {
  state: 'idle' | 'installing' | 'ready' | 'error';
  stage: string;
  message: string;
  progress?: number | null;
  updatedAt?: number | null;
  logPath?: string | null;
}

export async function startEngineNative(allowSetup = true): Promise<NativeEngineResult> {
  if (!isTauriRuntime()) {
    return { started: false, message: 'Starting the engine automatically is only available in the desktop app. Run scripts/start-engine.ps1 instead.' };
  }
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<NativeEngineResult>('start_engine', { allowSetup });
}

export async function engineSetupStatus(): Promise<NativeEngineSetupStatus> {
  if (!isTauriRuntime()) {
    return { state: 'idle', stage: 'idle', message: 'Engine setup is only available in the desktop app.' };
  }
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<NativeEngineSetupStatus>('engine_setup_status');
}

export async function stopEngineNative(): Promise<NativeEngineResult> {
  if (!isTauriRuntime()) {
    return { started: false, message: 'Stopping the engine is only available in the desktop app.' };
  }
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<NativeEngineResult>('stop_engine');
}

export interface NativeEngineStorageItem {
  id: string;
  label: string;
  path: string;
  bytes: number;
}

export interface NativeEngineStorageStatus {
  engineDir: string;
  dataDir: string;
  totalBytes: number;
  legacyPresent: boolean;
  legacyBytes: number;
  legacyItems: NativeEngineStorageItem[];
  runtimeBytes: number;
  checkpointsBytes: number;
  takesBytes: number;
  cudaCacheBytes: number;
  cudaCacheDir: string;
  runtimeBackend: string | null;
}

export interface NativeCleanupResult {
  freedBytes: number;
  removed: string[];
  message: string;
}

export async function engineStorageStatus(): Promise<NativeEngineStorageStatus | null> {
  if (!isTauriRuntime()) return null;
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<NativeEngineStorageStatus>('engine_storage_status');
}

export async function cleanupLegacyEngine(): Promise<NativeCleanupResult> {
  if (!isTauriRuntime()) {
    return { freedBytes: 0, removed: [], message: 'Removing old engine files is only available in the desktop app.' };
  }
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<NativeCleanupResult>('cleanup_legacy_engine');
}
