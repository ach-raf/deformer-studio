import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { LoaderCircle } from 'lucide-react';
import { AUDIO_ACCEPT, DEFAULT_MODEL, MODEL_BY_ID, STEM_ORDER } from './data/stems';
import { EngineModal } from './components/EngineModal';
import { GuideView } from './components/GuideView';
import { Landing } from './components/Landing';
import { LibraryView } from './components/LibraryView';
import { ModelsView } from './components/ModelsView';
import { ProcessingView } from './components/ProcessingView';
import { SideRail } from './components/SideRail';
import { Studio } from './components/Studio';
import { Toasts } from './components/Toasts';
import { TopBar } from './components/TopBar';
import { BrandMark } from './components/BrandMark';
import { buildDemoSession } from './lib/demoSession';
import { EngineClient } from './lib/engineClient';
import { loadSettings, normalizeEngineUrl, saveSettings, type AppSettings } from './lib/storage';
import { engineSetupStatus, isTauriRuntime, startEngineNative } from './lib/tauri';
import type {
  EngineHealth,
  EngineJob,
  EngineModelId,
  MixState,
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
  const [view, setView] = useState<ViewId>('studio');
  const [health, setHealth] = useState<EngineHealth | null>(null);
  const [engineState, setEngineState] = useState<'checking' | 'online' | 'offline'>('checking');
  const [engineStarting, setEngineStarting] = useState(false);
  const [engineMessage, setEngineMessage] = useState<string | null>(null);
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

  const client = useMemo(() => new EngineClient(settings.engineUrl), [settings.engineUrl]);
  const clientRef = useRef(client);
  clientRef.current = client;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const healthRef = useRef(health);
  healthRef.current = health;
  const processingRef = useRef(processing);
  processingRef.current = processing;

  const toastSeq = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const importBusyRef = useRef(false);
  const importTokenRef = useRef(0);
  const demoBusyRef = useRef(false);
  const engineStartingRef = useRef(false);
  const autoStartAttemptedRef = useRef(false);
  const openingJobRef = useRef(false);

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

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

  const checkHealth = useCallback(async (options?: { silent?: boolean }): Promise<EngineHealth | null> => {
    try {
      const result = await clientRef.current.health();
      setHealth(result);
      setEngineState('online');
      setEngineMessage(null);
      setSettings((prev) => {
        const selected = result.models.find((model) => model.id === prev.modelId);
        if (selected?.available) return prev;
        const fallback = result.models.find((model) => model.available && model.id === DEFAULT_MODEL) ?? result.models.find((model) => model.available);
        if (!fallback) return prev;
        console.info('[deformer-studio] Default model is not installed; switching to an available checkpoint.', { from: prev.modelId, to: fallback.id });
        return { ...prev, modelId: fallback.id as EngineModelId };
      });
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
        pushToast('info', 'Setting up the local engine', 'First run downloads Python, PyTorch and DeFormer-S. This can take several minutes; you can keep using the demo meanwhile.');
        let ready = false;
        for (let attempt = 0; attempt < 3600; attempt += 1) {
          const status = await engineSetupStatus();
          if (status.state === 'error') {
            console.error('[deformer-studio] Engine setup failed.', status);
            setEngineState('offline');
            setEngineMessage(`Engine setup failed: ${status.message}${status.logPath ? ` (log: ${status.logPath})` : ''}`);
            pushToast('error', 'Engine setup failed', status.message);
            return;
          }
          if (status.state === 'ready') {
            ready = true;
            break;
          }
          if (status.state === 'installing' && status.message) setEngineMessage(status.message);
          await sleep(1000);
        }
        if (!ready) {
          setEngineState('offline');
          setEngineMessage('Engine setup is taking longer than expected. Leave the app open and check again in a few minutes.');
          return;
        }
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
          setEngineMessage(`Engine ready${healthResult.gpu ? ` on ${healthResult.gpu}` : ' on CPU'}.`);
          pushToast('success', 'Local engine is ready', healthResult.gpu ?? 'Running on CPU');
          return;
        }
      }
      setEngineMessage('The engine did not answer within 35 seconds. Open Engine & models and check the log, or try again.');
      setEngineState('offline');
    } catch (error) {
      console.error('[deformer-studio] Could not launch the local engine.', error);
      setEngineState('offline');
      setEngineMessage(error instanceof Error ? error.message : String(error));
    } finally {
      engineStartingRef.current = false;
      setEngineStarting(false);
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

  // Silent polling keeps the status pill honest while the app sits open.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!processingRef.current && !engineStartingRef.current) void checkHealth({ silent: true });
    }, 20000);
    return () => window.clearInterval(timer);
  }, [checkHealth]);

  const refreshEngine = useCallback(async () => {
    setEngineMessage(null);
    const result = await checkHealth();
    if (result) {
      setEngineMessage('Engine answered — you are connected.');
      pushToast('success', 'Engine connected', result.gpu ? `${result.gpu} · ${result.device.toUpperCase()}` : 'Running on CPU');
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
      const message = error instanceof Error ? error.message : 'The library could not be loaded.';
      console.warn('[deformer-studio] Library request failed.', error);
      if (!options?.silent) setLibraryError(message);
    } finally {
      if (!options?.silent) setLibraryLoading(false);
    }
  }, []);

  useEffect(() => {
    if (view === 'library' && engineState === 'online') void loadLibrary();
  }, [view, engineState, loadLibrary]);

  const openDemo = useCallback(async () => {
    if (demoBusyRef.current) return;
    demoBusyRef.current = true;
    setView('studio');
    setDemoLoading({ label: 'Warming up the synth…', fraction: 0 });
    try {
      console.info('[deformer-studio] Building built-in demo session.');
      const built = await buildDemoSession((label, fraction) => {
        setDemoLoading({ label, fraction });
      });
      setSession(built);
      setMix(createDefaultMix());
      setProcessing(null);
      setView('studio');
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
      setView('studio');
      setProcessing({ phase: 'upload', sourceName: file.name, startedAt: Date.now(), uploadProgress: 0, job: null });
      console.info('[deformer-studio] Import started.', { name: file.name, size: file.size, model: currentSettings.modelId });

      try {
        let currentHealth = healthRef.current;
        if (!currentHealth) currentHealth = await checkHealth({ silent: true });
        if (!currentHealth) {
          setProcessing(null);
          setEngineModalOpen(true);
          pushToast('info', 'Local engine needed', 'The demo still works right away. Connect the engine to separate your own songs.');
          return;
        }
        const modelInfo = currentHealth.models.find((model) => model.id === currentSettings.modelId);
        if (!modelInfo?.available) {
          setProcessing(null);
          const checkpointFolder = currentHealth.setup.checkpoints_dir;
          pushToast(
            'error',
            `${modelMeta.label} is not installed`,
            isTauriRuntime()
              ? `Only DeFormer-S is installed automatically. Add ${modelMeta.file} to ${checkpointFolder}, then try again.`
              : `Run: pwsh -File scripts/setup-engine.ps1 -Model ${modelMeta.file} — then try again.`,
          );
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
        setView('studio');
        pushToast('success', 'Stems are ready', `${loaded.title} · ${loaded.stems.length} stems · ${loaded.modelLabel}`);
        void loadLibrary({ silent: true });
      } catch (error) {
        console.error('[deformer-studio] Import failed.', error);
        const message = error instanceof Error ? error.message : 'Unknown import error.';
        setProcessing(null);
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
    [checkHealth, loadLibrary, pushToast],
  );

  const openJob = useCallback(
    async (job: EngineJob) => {
      if (openingJobRef.current) return;
      openingJobRef.current = true;
      setOpeningJobId(job.id);
      setView('studio');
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
        setView('studio');
        pushToast('success', 'Opened from library', `${loaded.title} · ${loaded.stems.length} stems ready to mix.`);
      } catch (error) {
        console.error('[deformer-studio] Could not reopen job.', error);
        setProcessing(null);
        setView('library');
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
        console.info('[deformer-studio] Deleted job from library.', { jobId: job.id });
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

  const openEngineModal = useCallback(() => setEngineModalOpen(true), []);

  const liveView: ViewId = view;

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <TopBar
        view={liveView}
        onNavigate={setView}
        onImport={openFilePicker}
        engineState={engineState}
        engineStarting={engineStarting}
        health={health}
      />
      <div className="app-body">
        <SideRail view={liveView} onNavigate={setView} hasSession={!!session} hasProcessing={!!processing} />
        <main id="main-content" className="main-scroll" tabIndex={-1}>
          {liveView === 'studio' ? (
            processing ? (
              <ProcessingView
                processing={processing}
                onCancel={() => void cancelProcessing()}
                onDismiss={dismissProcessing}
                onOpenEngine={openEngineModal}
              />
            ) : session ? (
              <Studio
                key={`${session.id}-${session.createdAt}`}
                session={session}
                mix={mix}
                setMix={setMix}
                defaultBitDepth={settings.bitDepth}
                defaultNormalize={settings.normalizeMix}
                onExit={() => setSession(null)}
                onNewSong={() => setSession(null)}
                onToast={pushToast}
              />
            ) : (
              <Landing
                settings={settings}
                onSettingsChange={updateSettings}
                health={health}
                engineState={engineState}
                engineStarting={engineStarting}
                onRefresh={() => void refreshEngine()}
                onPickFile={openFilePicker}
                onDropFile={(file) => void importFile(file)}
                onOpenDemo={() => void openDemo()}
                demoLoading={demoLoading}
                onOpenModels={() => setView('models')}
                hasActiveJob={false}
              />
            )
          ) : null}

          {liveView === 'library' ? (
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
              onGoModels={() => setView('models')}
              lastJobsUpdated={libraryUpdated}
            />
          ) : null}

          {liveView === 'models' ? (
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
            />
          ) : null}

          {liveView === 'guide' ? <GuideView /> : null}
        </main>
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
        onOpenModels={() => setView('models')}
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
            <span className="eyebrow-sm">Built-in demo session</span>
            <h2>Building “Twelvefold Drive”</h2>
            <p>{demoLoading.label} — twelve stems are synthesized fresh in your browser. No audio leaves this tab.</p>
            <div className="demo-overlay-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(demoLoading.fraction * 100)} aria-label="Demo synthesis progress">
              <span style={{ width: `${Math.max(3, demoLoading.fraction * 100)}%` }} />
            </div>
            <span className="demo-overlay-pct mono"><LoaderCircle size={14} className="spin" /> {Math.round(demoLoading.fraction * 100)}%</span>
          </div>
        </div>
      ) : null}

      <Toasts toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
