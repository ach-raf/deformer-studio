import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { LoaderCircle } from 'lucide-react';
import { AUDIO_ACCEPT, MODEL_BY_ID, STEM_ORDER } from './data/stems';
import { ActivityStrip } from './components/ActivityStrip';
import { BrandMark } from './components/BrandMark';
import { EngineModal } from './components/EngineModal';
import { GuideView } from './components/GuideView';
import { Landing } from './components/Landing';
import { LibraryView } from './components/LibraryView';
import { ModelsView } from './components/ModelsView';
import { ProcessingView } from './components/ProcessingView';
import { Studio } from './components/Studio';
import { Toasts } from './components/Toasts';
import { TopBar } from './components/TopBar';
import type { CurrentSessionSummary } from './components/RecentTakes';
import { buildActivityItems, type ActivityAction, type ActivityItem } from './lib/activity';
import { buildDemoSession } from './lib/demoSession';
import { isDownloadActive } from './lib/downloads';
import { EngineClient, EngineError } from './lib/engineClient';
import { loadSettings, normalizeEngineUrl, saveSettings, type AppSettings } from './lib/storage';
import { engineSetupStatus, isTauriRuntime, startEngineNative, type NativeEngineSetupStatus } from './lib/tauri';
import type {
  EngineHealth,
  EngineJob,
  EngineModelId,
  MixState,
  ModelDownloadState,
  ProcessingState,
  SessionData,
  StemName,
  ToastMessage,
  ViewId,
} from './types';

const TERMINAL: EngineJob['status'][] = ['done', 'error', 'cancelled'];

const DEFAULT_VOLUMES: Record<StemName, number> = {
  drums: 0.9,
  bass: 0.84,
  vocals: 0.9,
  piano: 0.76,
  ac_guitar: 0.7,
  e_guitar: 0.66,
  wind: 0.72,
  pitched_perc: 0.64,
  keys: 0.74,
  sitar: 0.64,
  sfx: 0.6,
  strings: 0.72,
};

function createDefaultMix(): MixState {
  const mix = {} as MixState;
  for (const stem of STEM_ORDER) {
    mix[stem] = { volume: DEFAULT_VOLUMES[stem], pan: 0, muted: false, solo: false };
  }
  return mix;
}

function isActiveJob(job: EngineJob | null | undefined): boolean {
  return !!job && (['queued', 'loading', 'separating', 'finalizing'] as EngineJob['status'][]).includes(job.status);
}

const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

interface DemoProgress {
  label: string;
  fraction: number;
}

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [view, setView] = useState<ViewId>('load');
  const [health, setHealth] = useState<EngineHealth | null>(null);
  const [engineState, setEngineState] = useState<'checking' | 'online' | 'offline'>('checking');
  const [engineStarting, setEngineStarting] = useState(false);
  const [engineMessage, setEngineMessage] = useState<string | null>(null);
  const [setupStatus, setSetupStatus] = useState<NativeEngineSetupStatus | null>(null);
  const [engineModalOpen, setEngineModalOpen] = useState(false);
  const [session, setSession] = useState<SessionData | null>(null);
  const [mix, setMix] = useState<MixState>(() => createDefaultMix());
  const [processing, setProcessing] = useState<ProcessingState | null>(null);
  const [demoLoading, setDemoLoading] = useState<DemoProgress | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [libraryJobs, setLibraryJobs] = useState<EngineJob[]>([]);
  const [libraryLoading, setLibraryLoading] = useState(false);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [libraryUpdated, setLibraryUpdated] = useState<number | null>(null);
  const [openingJobId, setOpeningJobId] = useState<string | null>(null);
  const [modelDownloads, setModelDownloads] = useState<Record<string, ModelDownloadState>>({});
  const [downloadsSupported, setDownloadsSupported] = useState(true);

  const client = useMemo(() => new EngineClient(settings.engineUrl), [settings.engineUrl]);
  const clientRef = useRef(client);
  clientRef.current = client;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const healthRef = useRef(health);
  healthRef.current = health;
  const processingRef = useRef(processing);
  processingRef.current = processing;
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const viewRef = useRef(view);
  viewRef.current = view;

  const toastSeq = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const importBusyRef = useRef(false);
  const importTokenRef = useRef(0);
  const demoBusyRef = useRef(false);
  const engineStartingRef = useRef(false);
  const autoStartAttemptedRef = useRef(false);
  const openingJobRef = useRef(false);
  const modelDownloadsRef = useRef<Record<string, ModelDownloadState>>({});

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [view]);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const pushToast = useCallback((tone: ToastMessage['tone'], title: string, detail?: string) => {
    toastSeq.current += 1;
    const id = toastSeq.current;
    setToasts((prev) => [...prev.slice(-3), { id, tone, title, detail }]);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((toast) => toast.id !== id));
  }, []);

  /** Hardware mode keys: MIX refuses politely until there is a session or a running separation. */
  const navigate = useCallback(
    (next: ViewId) => {
      if (next === 'mix' && !sessionRef.current && !processingRef.current) {
        pushToast('info', 'Nothing to mix yet', 'Load the demo or separate a song from the Load face first.');
        return;
      }
      if (next !== viewRef.current) console.info('[deformer-studio] Mode key pressed.', { from: viewRef.current, to: next });
      setView(next);
    },
    [pushToast],
  );

  const checkHealth = useCallback(async (options?: { silent?: boolean }): Promise<EngineHealth | null> => {
    try {
      const result = await clientRef.current.health();
      setHealth(result);
      setEngineState('online');
      setEngineMessage(null);
      // Keep the user's chosen checkpoint even while it is not installed yet: the Load face offers
      // an in-app download key for it instead of silently switching to another model.
      return result;
    } catch (error) {
      if (!options?.silent) console.warn('[deformer-studio] Engine health check failed.', error);
      setHealth(null);
      setEngineState('offline');
      return null;
    }
  }, []);

  const startEngine = useCallback(async (allowSetup = true) => {
    if (engineStartingRef.current) return;
    engineStartingRef.current = true;
    setEngineStarting(true);
    setEngineMessage('Starting the local engine…');
    setSetupStatus(null);
    try {
      let result = await startEngineNative(allowSetup);
      if (result.needsSetup) {
        console.info('[deformer-studio] Local engine setup is needed before the first run.', result.message);
        setEngineState('offline');
        setEngineMessage(result.message);
        return;
      }
      if (result.preparing) {
        console.info('[deformer-studio] First-run engine setup started.', result);
        setEngineMessage(result.message);
        pushToast('info', 'Setting up the local engine', 'First run downloads a small engine runtime and DeFormer-S (~176 MB). Progress stays visible in the activity strip at the bottom; the demo works meanwhile.');
        let ready = false;
        for (let attempt = 0; attempt < 3600; attempt += 1) {
          const status = await engineSetupStatus();
          if (status.state === 'error') {
            console.error('[deformer-studio] Engine setup failed.', status);
            setSetupStatus(null);
            setEngineState('offline');
            setEngineMessage(`Engine setup failed: ${status.message}${status.logPath ? ` (log: ${status.logPath})` : ''}`);
            pushToast('error', 'Engine setup failed', status.message);
            return;
          }
          if (status.state === 'ready') {
            ready = true;
            setSetupStatus(null);
            break;
          }
          if (status.state === 'installing') {
            setSetupStatus(status);
            if (status.message) setEngineMessage(status.message);
          }
          await sleep(1000);
        }
        if (!ready) {
          setSetupStatus(null);
          setEngineState('offline');
          setEngineMessage('Engine setup is taking longer than expected. Leave the app open and check again in a few minutes.');
          return;
        }
        setSetupStatus(null);
        setEngineMessage('Engine installed — starting it…');
        result = await startEngineNative(true);
      }
      if (!result.started) {
        console.warn('[deformer-studio] Native engine did not start.', result.message);
        setEngineMessage(result.message);
        setEngineState('offline');
        return;
      }
      console.info('[deformer-studio] Native engine process started.', result);
      setEngineMessage('Engine process started — waiting for the first health check…');
      for (let attempt = 0; attempt < 45; attempt += 1) {
        await sleep(750);
        const healthResult = await checkHealth({ silent: true });
        if (healthResult) {
          setEngineMessage(`Engine ready${healthResult.gpu ? ` on ${healthResult.gpu}` : ''}.`);
          pushToast('success', 'Local engine is ready', healthResult.gpu ?? 'No NVIDIA GPU detected');
          return;
        }
      }
      setEngineMessage('The engine did not answer within 35 seconds. Open Engine and check the log, or try again.');
      setEngineState('offline');
    } catch (error) {
      console.error('[deformer-studio] Could not launch the local engine.', error);
      setEngineState('offline');
      setEngineMessage(error instanceof Error ? error.message : String(error));
    } finally {
      engineStartingRef.current = false;
      setEngineStarting(false);
      setSetupStatus(null);
    }
  }, [checkHealth, pushToast]);

  // Initial health check, health check on engine URL change, and one automatic engine launch in Tauri.
  // Automatic startup never triggers the multi-gigabyte first-run download; that happens only when
  // the user clicks Start engine.
  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      setHealth(null);
      setEngineState('checking');
      setEngineMessage(null);
      const result = await checkHealth({ silent: true });
      if (cancelled) return;
      if (!result && isTauriRuntime() && !autoStartAttemptedRef.current) {
        autoStartAttemptedRef.current = true;
        void startEngine(false);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [settings.engineUrl, checkHealth, startEngine]);

  // Silent polling keeps the engine key LED honest while the app sits open.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!processingRef.current && !engineStartingRef.current) void checkHealth({ silent: true });
    }, 20000);
    return () => window.clearInterval(timer);
  }, [checkHealth]);

  /** Read checkpoint download states from the engine and react to downloads finishing or failing. */
  const refreshModelDownloads = useCallback(async () => {
    try {
      const list = await clientRef.current.listModelDownloads();
      setDownloadsSupported(true);
      const next: Record<string, ModelDownloadState> = {};
      for (const item of list) next[item.id] = item;
      const prev = modelDownloadsRef.current;
      let installed: ModelDownloadState | null = null;
      let failed: ModelDownloadState | null = null;
      for (const item of list) {
        const before = prev[item.id];
        if (!before || !isDownloadActive(before)) continue;
        if (item.status === 'installed') installed = item;
        else if (item.status === 'error') failed = item;
      }
      modelDownloadsRef.current = next;
      setModelDownloads(next);
      if (installed) {
        console.info('[deformer-studio] Checkpoint download finished.', { model: installed.id, file: installed.file });
        pushToast('success', `${installed.label} is ready`, `${installed.file} is installed on the local engine. Hit Separate 12 stems to use it.`);
        void checkHealth({ silent: true });
      }
      if (failed) {
        console.error('[deformer-studio] Checkpoint download failed.', { model: failed.id, error: failed.error });
        pushToast('error', `${failed.label} download failed`, failed.error ?? 'The engine could not download the checkpoint file.');
      }
    } catch (error) {
      if (error instanceof EngineError && error.status === 404) {
        if (downloadsSupported) console.warn('[deformer-studio] Engine does not expose checkpoint downloads yet; restart it to update.');
        setDownloadsSupported(false);
        return;
      }
      console.warn('[deformer-studio] Could not read checkpoint download states.', error);
    }
  }, [checkHealth, downloadsSupported, pushToast]);

  const startModelDownload = useCallback(
    async (modelId: EngineModelId) => {
      const meta = MODEL_BY_ID[modelId];
      console.info('[deformer-studio] Requested checkpoint download.', { model: modelId, file: meta.file, size: meta.size });
      try {
        const state = await clientRef.current.startModelDownload(modelId);
        modelDownloadsRef.current = { ...modelDownloadsRef.current, [modelId]: state };
        setModelDownloads((prev) => ({ ...prev, [modelId]: state }));
        if (state.status !== 'installed') {
          pushToast('info', `Downloading ${meta.label}`, `${meta.size} from Hugging Face — the app stays usable while it downloads.`);
        }
      } catch (error) {
        console.error('[deformer-studio] Could not start the checkpoint download.', error);
        pushToast('error', 'Could not start the download', error instanceof Error ? error.message : 'The local engine refused the request.');
      }
    },
    [pushToast],
  );

  const cancelModelDownload = useCallback(
    async (modelId: EngineModelId) => {
      const meta = MODEL_BY_ID[modelId];
      console.info('[deformer-studio] Cancel requested for checkpoint download.', { model: modelId });
      try {
        const state = await clientRef.current.cancelModelDownload(modelId);
        modelDownloadsRef.current = { ...modelDownloadsRef.current, [modelId]: state };
        setModelDownloads((prev) => ({ ...prev, [modelId]: state }));
        pushToast('info', `${meta.label} download cancelled`, 'Nothing was saved; start the download again whenever you like.');
      } catch (error) {
        console.error('[deformer-studio] Could not cancel the checkpoint download.', error);
        pushToast('error', 'Could not cancel the download', error instanceof Error ? error.message : 'The local engine did not answer.');
      }
    },
    [pushToast],
  );

  // Poll checkpoint download progress while the local engine is online.
  useEffect(() => {
    if (engineState !== 'online') return;
    void refreshModelDownloads();
    const timer = window.setInterval(() => void refreshModelDownloads(), 1000);
    return () => window.clearInterval(timer);
  }, [engineState, settings.engineUrl, refreshModelDownloads]);

  const refreshEngine = useCallback(async () => {
    setEngineMessage(null);
    const result = await checkHealth();
    if (result) {
      setEngineMessage('Engine answered — you are connected.');
      pushToast('success', 'Engine connected', result.gpu ? `${result.gpu} · ${result.device.toUpperCase()}` : 'No NVIDIA GPU detected');
    } else {
      setEngineMessage('Still no answer. Make sure the engine is running, then try again.');
    }
  }, [checkHealth, pushToast]);

  const handleEngineUrlChange = useCallback((url: string) => {
    const normalized = normalizeEngineUrl(url);
    setSettings((prev) => ({ ...prev, engineUrl: normalized }));
  }, []);

  const loadLibrary = useCallback(async (options?: { silent?: boolean }) => {
    if (!options?.silent) {
      setLibraryLoading(true);
      setLibraryError(null);
    }
    try {
      const jobs = await clientRef.current.listJobs();
      setLibraryJobs(jobs);
      setLibraryUpdated(Date.now());
      setLibraryError(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'The takes list could not be loaded.';
      console.warn('[deformer-studio] Takes request failed.', error);
      if (!options?.silent) setLibraryError(message);
    } finally {
      if (!options?.silent) setLibraryLoading(false);
    }
  }, []);

  // Saved takes feed both the TAKES face and the Recent takes tray on the LOAD face.
  useEffect(() => {
    if (engineState === 'online') void loadLibrary({ silent: view !== 'takes' });
  }, [view, engineState, loadLibrary]);

  const currentSessionSummary = useMemo<CurrentSessionSummary | null>(() => {
    if (!session) return null;
    return {
      id: session.id,
      title: session.title,
      source: session.source,
      duration: session.duration,
      stems: session.stems.length,
      modelLabel: session.modelLabel,
    };
  }, [session]);

  const openDemo = useCallback(async () => {
    if (demoBusyRef.current) return;
    demoBusyRef.current = true;
    // Loading the demo replaces whatever separation was in flight on the MIX face.
    if (processingRef.current) {
      importTokenRef.current += 1;
      console.info('[deformer-studio] Demo requested; abandoning the running separation on the MIX face.');
      setProcessing(null);
    }
    setDemoLoading({ label: 'Warming up the synth…', fraction: 0 });
    try {
      console.info('[deformer-studio] Building built-in demo session.');
      const built = await buildDemoSession((label, fraction) => {
        setDemoLoading({ label, fraction });
      });
      setSession(built);
      setMix(createDefaultMix());
      setProcessing(null);
      setView('mix');
      pushToast('info', 'Demo session open', 'Twelvefold Drive · 12 synthesized stems · 20 seconds. Every control is live.');
    } catch (error) {
      console.error('[deformer-studio] Demo session failed.', error);
      pushToast('error', 'The demo could not be built', error instanceof Error ? error.message : 'Web Audio synthesis failed in this browser.');
    } finally {
      demoBusyRef.current = false;
      setDemoLoading(null);
    }
  }, [pushToast]);

  const dismissProcessing = useCallback(() => {
    importTokenRef.current += 1;
    setProcessing(null);
    setView(sessionRef.current ? 'mix' : 'load');
  }, []);

  const cancelProcessing = useCallback(async () => {
    const current = processingRef.current;
    if (!current?.job || !isActiveJob(current.job)) return;
    try {
      await clientRef.current.cancelJob(current.job.id);
      console.info('[deformer-studio] Cancel requested for job', current.job.id);
      pushToast('info', 'Cancelling…', 'The engine stops after the current window and cleans up its temporary files.');
    } catch (error) {
      console.error('[deformer-studio] Cancel request failed.', error);
      pushToast('error', 'Could not cancel the job', error instanceof Error ? error.message : 'The engine did not answer.');
    }
  }, [pushToast]);

  const handleActivityAction = useCallback(
    (_item: ActivityItem, action: ActivityAction) => {
      console.info('[deformer-studio] Activity strip action.', { action: action.kind, modelId: action.modelId });
      if (action.kind === 'open-engine') setView('engine');
      else if (action.kind === 'open-mix') navigate('mix');
      else if (action.kind === 'cancel-job') void cancelProcessing();
      else if (action.kind === 'cancel-download' && action.modelId) void cancelModelDownload(action.modelId);
    },
    [cancelModelDownload, cancelProcessing, navigate],
  );

  const activityItems = useMemo(
    () => buildActivityItems({ processing, setupStatus, engineStarting, engineMessage, engineState, modelDownloads }),
    [processing, setupStatus, engineStarting, engineMessage, engineState, modelDownloads],
  );

  // Keep bottom-centre toasts clear of the persistent activity strip.
  const shellRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const shell = shellRef.current;
    if (!shell) return;
    const strip = shell.querySelector<HTMLElement>('.activity-strip');
    const update = () => {
      if (!strip) {
        shell.style.setProperty('--activity-offset', '0px');
        return;
      }
      const rect = strip.getBoundingClientRect();
      if (rect.height <= 0 || rect.top > window.innerHeight) {
        shell.style.setProperty('--activity-offset', '0px');
        return;
      }
      const extra = Math.max(0, Math.round(window.innerHeight - rect.top + 8 - 22));
      shell.style.setProperty('--activity-offset', `${extra}px`);
    };
    update();
    let observer: ResizeObserver | null = null;
    if (strip && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(update);
      observer.observe(strip);
    }
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, { passive: true });
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update);
    };
  }, [activityItems.length]);

  const importFile = useCallback(
    async (file: File) => {
      if (importBusyRef.current) {
        pushToast('info', 'One separation at a time', 'The current job is still running. Wait for it to finish before importing another song.');
        return;
      }
      importBusyRef.current = true;
      const token = (importTokenRef.current += 1);
      const currentSettings = settingsRef.current;
      const modelMeta = MODEL_BY_ID[currentSettings.modelId];
      // An import that never produces stems returns to the LOAD face where the file was picked;
      // a previously loaded session is kept and can be reopened from the MIX key.
      setView('mix');
      setProcessing({ phase: 'upload', sourceName: file.name, startedAt: Date.now(), uploadProgress: 0, job: null });
      console.info('[deformer-studio] Import started.', { name: file.name, size: file.size, model: currentSettings.modelId });

      try {
        let currentHealth = healthRef.current;
        if (!currentHealth) currentHealth = await checkHealth({ silent: true });
        if (!currentHealth) {
          setProcessing(null);
          setView('load');
          setEngineModalOpen(true);
          pushToast('info', 'Local engine needed', 'The demo still works right away. Connect the engine to separate your own songs.');
          return;
        }
        const modelInfo = currentHealth.models.find((model) => model.id === currentSettings.modelId);
        if (!modelInfo?.available) {
          setProcessing(null);
          setView('load');
          console.info('[deformer-studio] Selected checkpoint is missing; starting its download instead of separating.', {
            model: currentSettings.modelId,
            file: modelMeta.file,
          });
          pushToast(
            'info',
            `${modelMeta.label} is not installed yet`,
            `Downloading it (${modelMeta.size}) from Hugging Face now — pick your file again once it finishes.`,
          );
          await startModelDownload(currentSettings.modelId);
          return;
        }

        const selected = currentSettings.selectedStems && currentSettings.selectedStems.length > 0
          ? STEM_ORDER.filter((stem) => currentSettings.selectedStems!.includes(stem))
          : undefined;
        const engine = clientRef.current;
        const created = await engine.createJob(
          file,
          { model: currentSettings.modelId, overlap: currentSettings.overlap, batchSize: currentSettings.batchSize, stems: selected },
          (fraction) => {
            if (importTokenRef.current !== token) return;
            setProcessing((prev) => (prev && prev.phase === 'upload' ? { ...prev, uploadProgress: fraction } : prev));
          },
        );
        if (importTokenRef.current !== token) return;
        console.info('[deformer-studio] Job accepted.', { jobId: created.job_id });

        let job = await engine.getJob(created.job_id);
        setProcessing({ phase: 'job', sourceName: file.name, startedAt: Date.now(), uploadProgress: 1, job });
        while (!TERMINAL.includes(job.status)) {
          await sleep(550);
          if (importTokenRef.current !== token) return;
          job = await engine.getJob(created.job_id);
          if (importTokenRef.current !== token) return;
          setProcessing((prev) => (prev ? { ...prev, phase: 'job', job } : prev));
        }
        if (importTokenRef.current !== token) return;

        if (job.status === 'error') {
          console.error('[deformer-studio] Engine job failed.', { jobId: job.id, error: job.error });
          setProcessing((prev) => (prev ? { ...prev, phase: 'job', job } : prev));
          pushToast('error', 'Separation failed', job.error ?? 'The engine reported an error.');
          return;
        }
        if (job.status !== 'done') {
          console.info('[deformer-studio] Job ended without stems.', { jobId: job.id, status: job.status });
          setProcessing((prev) => (prev ? { ...prev, phase: 'job', job } : prev));
          return;
        }

        setProcessing({
          phase: 'loading',
          sourceName: file.name,
          startedAt: Date.now(),
          uploadProgress: 1,
          job,
          loadedStems: 0,
          totalStems: job.stems?.length ?? STEM_ORDER.length,
        });
        const loaded = await engine.loadSession(job, (loadedCount, total) => {
          if (importTokenRef.current !== token) return;
          setProcessing((prev) => (prev ? { ...prev, phase: 'loading', loadedStems: loadedCount, totalStems: total } : prev));
        });
        if (importTokenRef.current !== token) return;
        setSession(loaded);
        setMix(createDefaultMix());
        setProcessing(null);
        setView('mix');
        pushToast('success', 'Stems are ready', `${loaded.title} · ${loaded.stems.length} stems · ${loaded.modelLabel}`);
        void loadLibrary({ silent: true });
      } catch (error) {
        console.error('[deformer-studio] Import failed.', error);
        const message = error instanceof Error ? error.message : 'Unknown import error.';
        setProcessing(null);
        setView('load');
        if (/Could not reach|did not answer|failed to fetch|networkerror|upload.*failed/i.test(message)) {
          setHealth(null);
          setEngineState('offline');
          setEngineModalOpen(true);
        }
        pushToast('error', 'Could not start the separation', message);
      } finally {
        importBusyRef.current = false;
      }
    },
    [checkHealth, loadLibrary, pushToast, startModelDownload],
  );

  const openJob = useCallback(
    async (job: EngineJob) => {
      if (openingJobRef.current) return;
      openingJobRef.current = true;
      setOpeningJobId(job.id);
      setView('mix');
      setProcessing({
        phase: 'loading',
        sourceName: job.filename,
        startedAt: Date.now(),
        uploadProgress: 1,
        job,
        loadedStems: 0,
        totalStems: job.stems?.length ?? STEM_ORDER.length,
      });
      try {
        const engine = clientRef.current;
        const fresh = await engine.getJob(job.id);
        if (fresh.status !== 'done') throw new Error(`That job is ${fresh.status}, not ready to open.`);
        const loaded = await engine.loadSession(fresh, (loadedCount, total) => {
          setProcessing((prev) => (prev ? { ...prev, loadedStems: loadedCount, totalStems: total } : prev));
        });
        setSession(loaded);
        setMix(createDefaultMix());
        setProcessing(null);
        setView('mix');
        pushToast('success', 'Opened from Takes', `${loaded.title} · ${loaded.stems.length} stems ready to mix.`);
      } catch (error) {
        console.error('[deformer-studio] Could not reopen job.', error);
        setProcessing(null);
        setView('takes');
        pushToast('error', 'Could not open that job', error instanceof Error ? error.message : 'The stem files may have been moved or deleted.');
      } finally {
        openingJobRef.current = false;
        setOpeningJobId(null);
      }
    },
    [pushToast],
  );

  const deleteJob = useCallback(
    async (job: EngineJob) => {
      try {
        await clientRef.current.deleteJob(job.id);
        setLibraryJobs((prev) => prev.filter((item) => item.id !== job.id));
        pushToast('success', 'Job deleted', `${job.title} and its stems were removed from disk.`);
        console.info('[deformer-studio] Deleted job from takes.', { jobId: job.id });
      } catch (error) {
        console.error('[deformer-studio] Delete failed.', error);
        pushToast('error', 'Could not delete the job', error instanceof Error ? error.message : 'The engine refused the request.');
        throw error;
      }
    },
    [pushToast],
  );

  const openFilePicker = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleFileInput = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) void importFile(file);
  };

  return (
    <div ref={shellRef} className={`app-shell${activityItems.length > 0 ? ' has-activity' : ''}`}>
      <a className="skip-link" href="#main-content">Skip to content</a>
      <div className="desk">
        <div className={`device${activityItems.length > 0 ? ' has-activity' : ''}`}>
          <TopBar
            mode={view}
            onNavigate={navigate}
            engineState={engineStarting ? 'starting' : engineState}
            health={health}
            engineUrl={settings.engineUrl}
          />

          <main id="main-content" className="face" tabIndex={-1}>
            {view === 'load' ? (
              <section className="mode-panel is-active" data-panel="load" aria-label="Load">
                <Landing
                  settings={settings}
                  onSettingsChange={updateSettings}
                  health={health}
                  engineState={engineState}
                  engineStarting={engineStarting}
                  engineMessage={engineMessage}
                  onRefresh={() => void refreshEngine()}
                  onStartEngine={() => void startEngine(true)}
                  onPickFile={openFilePicker}
                  onDropFile={(file) => void importFile(file)}
                  onOpenDemo={() => void openDemo()}
                  demoLoading={demoLoading}
                  onOpenModels={() => setView('engine')}
                  onToast={pushToast}
                  jobs={libraryJobs}
                  jobsLoading={libraryLoading}
                  jobsError={libraryError}
                  openingJobId={openingJobId}
                  currentSession={currentSessionSummary}
                  onOpenJob={(job) => void openJob(job)}
                  onOpenTakes={() => navigate('takes')}
                  onOpenCurrent={() => navigate('mix')}
                  modelDownloads={modelDownloads}
                  downloadsSupported={downloadsSupported}
                  onDownloadModel={(model) => void startModelDownload(model)}
                  onCancelDownload={(model) => void cancelModelDownload(model)}
                />
              </section>
            ) : null}

            {view === 'mix' ? (
              <section className="mode-panel is-active" data-panel="mix" aria-label="Mix">
                {processing ? (
                  <ProcessingView
                    processing={processing}
                    hasSession={!!session}
                    onCancel={() => void cancelProcessing()}
                    onDismiss={dismissProcessing}
                    onOpenEngine={() => setView('engine')}
                  />
                ) : session ? (
                  <Studio
                    key={`${session.id}-${session.createdAt}`}
                    session={session}
                    mix={mix}
                    setMix={setMix}
                    defaultBitDepth={settings.bitDepth}
                    defaultNormalize={settings.normalizeMix}
                    onToast={pushToast}
                  />
                ) : (
                  <div className="service">
                    <div className="svc-empty">
                      <h2>Nothing on the platter yet.</h2>
                      <p>Load the built-in demo or separate a song from the Load face. The twelve strips, the scope and the practice rail appear here.</p>
                      <div className="row">
                        <button type="button" className="hkey sm signal" onClick={() => void openDemo()} disabled={!!demoLoading}>
                          Load demo
                        </button>
                        <button type="button" className="hkey sm" onClick={() => setView('load')}>
                          Back to Load
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </section>
            ) : null}

            {view === 'takes' ? (
              <section className="mode-panel is-active" data-panel="takes" aria-label="Takes — saved separations">
                <LibraryView
                  jobs={libraryJobs}
                  loading={libraryLoading}
                  error={libraryError}
                  engineOnline={engineState === 'online'}
                  openingJobId={openingJobId}
                  onRefresh={() => void loadLibrary()}
                  onOpenJob={(job) => void openJob(job)}
                  onDeleteJob={deleteJob}
                  onOpenDemo={() => void openDemo()}
                  onGoModels={() => setView('engine')}
                  lastJobsUpdated={libraryUpdated}
                />
              </section>
            ) : null}

            {view === 'engine' ? (
              <section className="mode-panel is-active" data-panel="engine" aria-label="Engine and models">
                <ModelsView
                  health={health}
                  engineState={engineState}
                  engineStarting={engineStarting}
                  engineMessage={engineMessage}
                  engineUrl={settings.engineUrl}
                  settings={settings}
                  onChangeSettings={updateSettings}
                  onChangeEngineUrl={handleEngineUrlChange}
                  onRefresh={() => void refreshEngine()}
                  onStartEngine={() => void startEngine(true)}
                  modelDownloads={modelDownloads}
                  downloadsSupported={downloadsSupported}
                  onDownloadModel={(model) => void startModelDownload(model)}
                  onCancelDownload={(model) => void cancelModelDownload(model)}
                />
              </section>
            ) : null}

            {view === 'manual' ? (
              <section className="mode-panel is-active" data-panel="manual" aria-label="Manual">
                <GuideView />
              </section>
            ) : null}
          </main>

          <ActivityStrip items={activityItems} onAction={handleActivityAction} />
        </div>
      </div>

      <input
        ref={fileInputRef}
        className="sr-only"
        type="file"
        accept={AUDIO_ACCEPT}
        tabIndex={-1}
        aria-hidden="true"
        onChange={handleFileInput}
      />

      <EngineModal
        open={engineModalOpen}
        onClose={() => setEngineModalOpen(false)}
        onOpenDemo={() => void openDemo()}
        onOpenModels={() => {
          setEngineModalOpen(false);
          setView('engine');
        }}
        health={health}
        engineState={engineState}
        engineStarting={engineStarting}
        engineMessage={engineMessage}
        engineUrl={settings.engineUrl}
        onRefresh={() => void refreshEngine()}
        onStartEngine={() => void startEngine(true)}
      />

      {demoLoading ? (
        <div className="demo-overlay" role="status" aria-live="polite">
          <div className="demo-overlay-card">
            <BrandMark size={46} />
            <span className="demo-kicker">Built-in demo session</span>
            <h2>Building &ldquo;Twelvefold Drive&rdquo;</h2>
            <p>{demoLoading.label} — twelve stems are synthesized fresh in your browser. No audio leaves this tab.</p>
            <div
              className="demo-overlay-progress"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(demoLoading.fraction * 100)}
              aria-label="Demo synthesis progress"
            >
              <span style={{ width: `${Math.max(3, demoLoading.fraction * 100)}%` }} />
            </div>
            <span className="demo-overlay-pct">
              <LoaderCircle size={14} className="spin" aria-hidden="true" /> {Math.round(demoLoading.fraction * 100)}%
            </span>
          </div>
        </div>
      ) : null}

      <Toasts toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
