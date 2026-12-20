import { DEFAULT_MODEL, MODEL_BY_ID } from '../data/stems';
import type { EngineModelId } from '../types';

export interface AppSettings {
  engineUrl: string;
  modelId: EngineModelId;
  overlap: number;
  batchSize: number;
  bitDepth: 16 | 24 | 32;
  normalizeMix: boolean;
  selectedStems: string[] | null;
}

// v2: DeFormer-S is now the default checkpoint; ignore v1 saved settings so the new default applies.
const STORAGE_KEY = 'deformer-studio.settings.v2';
const DEFAULT_ENGINE_URL = (import.meta.env.VITE_DEFORMER_ENGINE_URL as string | undefined) ?? 'http://127.0.0.1:8765';

export const DEFAULT_SETTINGS: AppSettings = {
  engineUrl: DEFAULT_ENGINE_URL,
  modelId: DEFAULT_MODEL,
  overlap: 0.5,
  batchSize: 1,
  bitDepth: 24,
  normalizeMix: true,
  selectedStems: null,
};

export function normalizeEngineUrl(url: string): string {
  const trimmed = url.trim().replace(/\/+$/, '');
  if (!trimmed) return DEFAULT_ENGINE_URL;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `http://${trimmed}`;
}

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const modelId = parsed.modelId && parsed.modelId in MODEL_BY_ID ? parsed.modelId : DEFAULT_MODEL;
    const overlap = typeof parsed.overlap === 'number' ? Math.min(0.875, Math.max(0, parsed.overlap)) : DEFAULT_SETTINGS.overlap;
    const batchSize = typeof parsed.batchSize === 'number' ? Math.min(8, Math.max(1, Math.round(parsed.batchSize))) : DEFAULT_SETTINGS.batchSize;
    const bitDepth = parsed.bitDepth === 16 || parsed.bitDepth === 24 || parsed.bitDepth === 32 ? parsed.bitDepth : DEFAULT_SETTINGS.bitDepth;
    return {
      engineUrl: normalizeEngineUrl(typeof parsed.engineUrl === 'string' ? parsed.engineUrl : DEFAULT_ENGINE_URL),
      modelId,
      overlap,
      batchSize,
      bitDepth,
      normalizeMix: typeof parsed.normalizeMix === 'boolean' ? parsed.normalizeMix : DEFAULT_SETTINGS.normalizeMix,
      selectedStems: Array.isArray(parsed.selectedStems) ? parsed.selectedStems.filter((s): s is string => typeof s === 'string') : null,
    };
  } catch (error) {
    console.warn('[deformer-studio] Could not read saved settings; using defaults.', error);
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch (error) {
    console.warn('[deformer-studio] Could not persist settings.', error);
  }
}
