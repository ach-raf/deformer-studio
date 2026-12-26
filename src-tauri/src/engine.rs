//! Native side of DeFormer Studio: engine lifecycle, first-run engine setup and export writing.

use std::fs::{self, OpenOptions};
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::Duration;

use base64::Engine as _;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const ENGINE_BUNDLE_MARKER: &str = ".bundle-version";
const SETUP_COMPLETE_MARKER: &str = "setup-complete";
const RUNTIME_BACKEND_MARKER: &str = "runtime-backend";
const RUNTIME_BACKEND_VALUE: &str = "rust-0.3.0";

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageItem {
    pub id: String,
    pub label: String,
    pub path: String,
    pub bytes: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineStorageStatus {
    pub engine_dir: String,
    pub data_dir: String,
    pub total_bytes: u64,
    pub legacy_present: bool,
    pub legacy_bytes: u64,
    pub legacy_items: Vec<StorageItem>,
    pub runtime_bytes: u64,
    pub checkpoints_bytes: u64,
    pub takes_bytes: u64,
    pub cuda_cache_bytes: u64,
    pub cuda_cache_dir: String,
    pub runtime_backend: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupResult {
    pub freed_bytes: u64,
    pub removed: Vec<String>,
    pub message: String,
}

#[derive(Default)]
pub struct EngineProcess {
    child: Mutex<Option<Child>>,
    bootstrap: Mutex<Option<Child>>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineStartResult {
    pub started: bool,
    pub preparing: bool,
    pub needs_setup: bool,
    pub message: String,
    pub pid: Option<u32>,
    pub stage: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineSetupStatus {
    #[serde(default)]
    pub state: String,
    #[serde(default)]
    pub stage: String,
    #[serde(default)]
    pub message: String,
    #[serde(default)]
    pub progress: Option<f64>,
    #[serde(default)]
    pub updated_at: Option<f64>,
    #[serde(default)]
    pub log_path: Option<String>,
}

fn log_line(message: &str) {
    eprintln!("[deformer-studio] {message}");
}

fn engine_port() -> u16 {
    std::env::var("DEFORMER_PORT")
        .ok()
        .and_then(|value| value.parse::<u16>().ok())
        .unwrap_or(8765)
}

fn engine_is_listening(port: u16) -> bool {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    TcpStream::connect_timeout(&addr, Duration::from_millis(250)).is_ok()
}

fn looks_like_engine_dir(dir: &Path) -> bool {
    dir.join("server.py").is_file() && dir.join("runner.py").is_file()
}

fn project_root() -> Option<PathBuf> {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).parent().map(Path::to_path_buf)
}

/// Engine sources shipped inside the installed app (or the project checkout during development).
fn bundled_engine_dir(app: &AppHandle) -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(resource_dir) = app.path().resource_dir() {
        candidates.push(resource_dir.join("engine"));
        candidates.push(resource_dir.join("_up_").join("engine"));
        candidates.push(resource_dir.join("resources").join("engine"));
        candidates.push(resource_dir);
    }
    if let Some(root) = project_root() {
        candidates.push(root.join("engine"));
    }
    candidates.into_iter().find(|candidate| looks_like_engine_dir(candidate))
}

fn app_data_engine_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_local_data_dir()
        .map(|dir| dir.join("engine"))
        .map_err(|error| format!("Could not resolve the app data folder: {error}"))
}

fn copy_dir_all(source: &Path, target: &Path) -> Result<(), String> {
    fs::create_dir_all(target).map_err(|error| format!("Could not create {}: {error}", target.display()))?;
    // Never copy previous-version junk back out of a bundle (dev checkouts can hold old files).
    let entries = fs::read_dir(source).map_err(|error| format!("Could not read {}: {error}", source.display()))?;
    for entry in entries {
        let entry = entry.map_err(|error| format!("Could not read an entry in {}: {error}", source.display()))?;
        let file_type = entry
            .file_type()
            .map_err(|error| format!("Could not inspect {}: {error}", entry.path().display()))?;
        let destination = target.join(entry.file_name());
        if file_type.is_dir() {
            copy_dir_all(&entry.path(), &destination)?;
        } else if file_type.is_file() {
            fs::copy(entry.path(), &destination).map_err(|error| {
                format!(
                    "Could not copy {} to {}: {error}",
                    entry.path().display(),
                    destination.display()
                )
            })?;
        }
    }
    Ok(())
}

/// Delete files left behind by the Python/PyTorch engine of DeFormer Studio <= 0.2.
fn remove_legacy_bundled_files(target: &Path) {
    for relative in ["vendor", "fast_attention.py"] {
        let path = target.join(relative);
        let removed = if path.is_dir() {
            fs::remove_dir_all(&path)
        } else if path.is_file() {
            fs::remove_file(&path)
        } else {
            continue;
        };
        match removed {
            Ok(()) => log_line(&format!("Removed legacy engine file {}.", path.display())),
            Err(error) => log_line(&format!("Could not remove legacy engine file {}: {error}", path.display())),
        }
    }
}

fn dir_size(path: &Path) -> u64 {
    let metadata = match fs::symlink_metadata(path) {
        Ok(metadata) => metadata,
        Err(error) => {
            if error.kind() != std::io::ErrorKind::NotFound {
                log_line(&format!("Could not read metadata for {}: {error}", path.display()));
            }
            return 0;
        }
    };
    if metadata.is_file() {
        return metadata.len();
    }
    if !metadata.is_dir() {
        return 0;
    }
    let mut total = 0u64;
    let entries = match fs::read_dir(path) {
        Ok(entries) => entries,
        Err(error) => {
            log_line(&format!("Could not list {}: {error}", path.display()));
            return 0;
        }
    };
    for entry in entries {
        match entry {
            Ok(entry) => total = total.saturating_add(dir_size(&entry.path())),
            Err(error) => log_line(&format!("Could not read an entry in {}: {error}", path.display())),
        }
    }
    total
}

fn runtime_backend(data_dir: &Path) -> Option<String> {
    fs::read_to_string(data_dir.join(RUNTIME_BACKEND_MARKER))
        .ok()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
}

fn runtime_matches(data_dir: &Path) -> bool {
    runtime_backend(data_dir).as_deref() == Some(RUNTIME_BACKEND_VALUE)
}

fn cuda_cache_dir() -> PathBuf {
    #[cfg(windows)]
    {
        if let Some(base) = std::env::var_os("LOCALAPPDATA").map(PathBuf::from) {
            return base.join("DeFormer").join("cuda-12.1.1-cudnn-9.1");
        }
    }
    let home = std::env::var_os("HOME").map(PathBuf::from).unwrap_or_default();
    home.join(".cache").join("DeFormer").join("cuda-12.1.1-cudnn-9.1")
}

fn storage_engine_dir(app: &AppHandle) -> Result<PathBuf, String> {
    if let Ok(explicit) = std::env::var("DEFORMER_ENGINE_DIR") {
        let path = PathBuf::from(explicit);
        if !path.as_os_str().is_empty() {
            return Ok(path);
        }
    }
    if cfg!(debug_assertions) {
        if let Some(root) = project_root() {
            let dev = root.join("engine");
            if dev.is_dir() {
                return Ok(dev);
            }
        }
    }
    app_data_engine_dir(app)
}

/// Installed builds keep their writable engine copy and Python environment under the app's
/// local data folder. Replace the source files when the app version changes, keeping `.venv` and `.data`.
fn install_bundled_engine(app: &AppHandle, target: &Path) -> Result<(), String> {
    let source = bundled_engine_dir(app)
        .ok_or_else(|| "The bundled engine files were not found in the installer resources.".to_string())?;
    if source == target {
        return Ok(());
    }
    let marker = target.join(ENGINE_BUNDLE_MARKER);
    let expected = env!("CARGO_PKG_VERSION");
    let up_to_date = looks_like_engine_dir(target)
        && fs::read_to_string(&marker)
            .map(|value| value.trim() == expected)
            .unwrap_or(false);
    if up_to_date {
        return Ok(());
    }
    log_line(&format!(
        "Installing engine sources from {} to {}.",
        source.display(),
        target.display()
    ));
    // Remove files that belonged to the old PyTorch engine before copying the new bundle.
    remove_legacy_bundled_files(target);
    copy_dir_all(&source, target)?;
    fs::write(&marker, expected).map_err(|error| format!("Could not write {}: {error}", marker.display()))?;
    Ok(())
}

fn resolve_engine_dir(app: &AppHandle, install_if_needed: bool) -> Result<PathBuf, String> {
    if let Ok(explicit) = std::env::var("DEFORMER_ENGINE_DIR") {
        let path = PathBuf::from(explicit);
        if looks_like_engine_dir(&path) {
            return Ok(path);
        }
        return Err(format!(
            "DEFORMER_ENGINE_DIR is set to '{}' but server.py and runner.py were not found there.",
            path.display()
        ));
    }

    if cfg!(debug_assertions) {
        if let Some(root) = project_root() {
            let dev = root.join("engine");
            if looks_like_engine_dir(&dev) {
                return Ok(dev);
            }
        }
    }

    let target = app_data_engine_dir(app)?;
    if install_if_needed {
        install_bundled_engine(app, &target)?;
        if looks_like_engine_dir(&target) {
            return Ok(target);
        }
    } else if looks_like_engine_dir(&target) {
        return Ok(target);
    }

    if let Some(bundled) = bundled_engine_dir(app) {
        return Ok(bundled);
    }
    Err(format!(
        "Could not find the engine files. Set DEFORMER_ENGINE_DIR, or reinstall DeFormer Studio. Looked in {}.",
        target.display()
    ))
}

fn engine_data_dir(app: &AppHandle) -> Option<PathBuf> {
    if let Ok(explicit) = std::env::var("DEFORMER_ENGINE_DIR") {
        return Some(PathBuf::from(explicit).join(".data"));
    }
    if cfg!(debug_assertions) {
        if let Some(root) = project_root() {
            let dev = root.join("engine");
            if looks_like_engine_dir(&dev) {
                return Some(dev.join(".data"));
            }
        }
    }
    app.path().app_local_data_dir().ok().map(|dir| dir.join("engine").join(".data"))
}

fn find_venv_python(engine_dir: &Path) -> Option<PathBuf> {
    let candidate = if cfg!(windows) {
        engine_dir.join(".venv").join("Scripts").join("python.exe")
    } else {
        engine_dir.join(".venv").join("bin").join("python")
    };
    candidate.is_file().then_some(candidate)
}

/// Locate the bundled uv executable used to create the private engine environment.
fn find_uv(app: &AppHandle) -> Option<PathBuf> {
    if let Ok(explicit) = std::env::var("DEFORMER_UV") {
        let path = PathBuf::from(explicit);
        if path.is_file() {
            return Some(path);
        }
        log_line(&format!("DEFORMER_UV is set to '{}' but no file exists there.", path.display()));
    }
    let resource_dir = app.path().resource_dir().ok()?;
    let candidates = [
        resource_dir.join("bin").join("uv.exe"),
        resource_dir.join("_up_").join("bin").join("uv.exe"),
        resource_dir.join("resources").join("bin").join("uv.exe"),
        resource_dir.join("uv.exe"),
    ];
    candidates.into_iter().find(|candidate| candidate.is_file())
}

fn read_setup_status_file(data_dir: &Path, log_path: &Path) -> Option<EngineSetupStatus> {
    let path = data_dir.join("setup-status.json");
    let raw = match fs::read_to_string(&path) {
        Ok(raw) => raw,
        Err(error) => {
            if error.kind() != std::io::ErrorKind::NotFound {
                log_line(&format!("Could not read {}: {error}", path.display()));
            }
            return None;
        }
    };
    match serde_json::from_str::<EngineSetupStatus>(&raw) {
        Ok(mut status) => {
            status.log_path = Some(log_path.display().to_string());
            Some(status)
        }
        Err(error) => {
            log_line(&format!("Could not parse {}: {error}", path.display()));
            None
        }
    }
}

fn setup_status(app: &AppHandle, state: &EngineProcess) -> EngineSetupStatus {
    let running = {
        let mut guard = match state.bootstrap.lock() {
            Ok(guard) => guard,
            Err(error) => {
                return EngineSetupStatus {
                    state: "error".to_string(),
                    stage: "error".to_string(),
                    message: format!("The engine setup lock was poisoned: {error}"),
                    progress: None,
                    updated_at: None,
                    log_path: None,
                };
            }
        };
        if let Some(child) = guard.as_mut() {
            match child.try_wait() {
                Ok(Some(exit)) => {
                    log_line(&format!("Engine setup process {} exited with {exit}.", child.id()));
                    *guard = None;
                }
                Ok(None) => {}
                Err(error) => log_line(&format!("Could not inspect the engine setup process: {error}")),
            }
        }
        guard.is_some()
    };

    let Some(data_dir) = engine_data_dir(app) else {
        return EngineSetupStatus {
            state: "error".to_string(),
            stage: "error".to_string(),
            message: "Could not resolve the engine data folder.".to_string(),
            progress: None,
            updated_at: None,
            log_path: None,
        };
    };
    let log_path = data_dir.join("setup.log");

    if let Some(status) = read_setup_status_file(&data_dir, &log_path) {
        if status.state == "installing" && !running {
            return EngineSetupStatus {
                state: "error".to_string(),
                stage: "interrupted".to_string(),
                message: "Engine setup was interrupted before it finished. Click Start engine to try again.".to_string(),
                progress: status.progress,
                updated_at: status.updated_at,
                log_path: Some(log_path.display().to_string()),
            };
        }
        return status;
    }

    if running {
        return EngineSetupStatus {
            state: "installing".to_string(),
            stage: "starting".to_string(),
            message: "Starting engine setup...".to_string(),
            progress: Some(0.0),
            updated_at: None,
            log_path: Some(log_path.display().to_string()),
        };
    }

    EngineSetupStatus {
        state: "error".to_string(),
        stage: "stopped".to_string(),
        message: "Engine setup stopped before reporting progress. Click Start engine to try again.".to_string(),
        progress: None,
        updated_at: None,
        log_path: Some(log_path.display().to_string()),
    }
}

fn start_bootstrap(
    state: &EngineProcess,
    engine_dir: &Path,
    uv: &Path,
    data_dir: &Path,
) -> Result<EngineStartResult, String> {
    if engine_is_listening(engine_port()) {
        return Ok(EngineStartResult {
            started: true,
            preparing: false,
            needs_setup: false,
            message: "An engine is already listening.".to_string(),
            pid: None,
            stage: None,
        });
    }

    let mut guard = state
        .bootstrap
        .lock()
        .map_err(|_| "Engine setup process lock was poisoned.".to_string())?;
    if let Some(existing) = guard.as_mut() {
        match existing.try_wait() {
            Ok(Some(exit)) => {
                log_line(&format!("Previous engine setup exited with {exit}; starting a fresh one."));
                *guard = None;
            }
            Ok(None) => {
                let log_path = data_dir.join("setup.log");
                let status = read_setup_status_file(data_dir, &log_path);
                return Ok(EngineStartResult {
                    started: false,
                    preparing: true,
                    needs_setup: false,
                    message: status
                        .as_ref()
                        .map(|value| value.message.clone())
                        .filter(|message| !message.is_empty())
                        .unwrap_or_else(|| "Installing the local engine...".to_string()),
                    pid: Some(existing.id()),
                    stage: status.map(|value| value.stage),
                });
            }
            Err(error) => return Err(format!("Could not inspect the existing engine setup process: {error}")),
        }
    }

    let script = if engine_dir.join("bootstrap.ps1").is_file() {
        engine_dir.join("bootstrap.ps1")
    } else if let Some(root) = project_root() {
        root.join("scripts").join("bootstrap-engine.ps1")
    } else {
        engine_dir.join("bootstrap.ps1")
    };
    if !script.is_file() {
        return Err(format!(
            "Engine setup script was not found at {}. Reinstall DeFormer Studio.",
            script.display()
        ));
    }

    fs::create_dir_all(data_dir).map_err(|error| format!("Could not create {}: {error}", data_dir.display()))?;
    // The setup script writes its own detailed log to setup.log; the process's raw stdout/stderr
    // goes to a separate file so the two writers never contend for the same handle.
    let console_log_path = data_dir.join("setup-console.log");
    let log_file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&console_log_path)
        .map_err(|error| format!("Could not open {}: {error}", console_log_path.display()))?;
    let log_file_err = log_file
        .try_clone()
        .map_err(|error| format!("Could not clone the setup console log handle: {error}"))?;

    let stale_status = data_dir.join("setup-status.json");
    if stale_status.exists() {
        if let Err(error) = fs::remove_file(&stale_status) {
            log_line(&format!("Could not remove stale {}: {error}", stale_status.display()));
        }
    }

    let mut command = Command::new("powershell.exe");
    command
        .arg("-NoProfile")
        .arg("-NonInteractive")
        .arg("-ExecutionPolicy")
        .arg("Bypass")
        .arg("-File")
        .arg(&script)
        .arg("-EngineDir")
        .arg(engine_dir)
        .arg("-UvPath")
        .arg(uv)
        .arg("-DataDir")
        .arg(data_dir)
        .current_dir(engine_dir)
        .env("PYTHONUNBUFFERED", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::from(log_file))
        .stderr(Stdio::from(log_file_err));
    #[cfg(windows)]
    command.creation_flags(CREATE_NO_WINDOW);

    log_line(&format!(
        "Starting engine setup: powershell -File {} -EngineDir {} -DataDir {} (uv {})",
        script.display(),
        engine_dir.display(),
        data_dir.display(),
        uv.display()
    ));
    let child = command.spawn().map_err(|error| {
        format!(
            "Could not start the engine setup script: {error}. Log: {}",
            data_dir.join("setup.log").display()
        )
    })?;
    let pid = child.id();
    log_line(&format!(
        "Engine setup started with pid {pid}; logging to {} and {}",
        data_dir.join("setup.log").display(),
        console_log_path.display()
    ));
    *guard = Some(child);

    Ok(EngineStartResult {
        started: false,
        preparing: true,
        needs_setup: false,
        message: "Setting up the local engine. First run downloads the small engine runtime and DeFormer-S (~176 MB).".to_string(),
        pid: Some(pid),
        stage: Some("starting".to_string()),
    })
}

/// Start the local FastAPI engine, installing the private Python environment on first run.
#[tauri::command]
pub fn start_engine(
    app: AppHandle,
    state: State<'_, EngineProcess>,
    allow_setup: Option<bool>,
) -> Result<EngineStartResult, String> {
    let port = engine_port();

    {
        let mut guard = state
            .child
            .lock()
            .map_err(|_| "Engine process lock was poisoned.".to_string())?;
        if let Some(existing) = guard.as_mut() {
            match existing.try_wait() {
                Ok(Some(status)) => {
                    log_line(&format!("Previous engine child exited with {status}; clearing it."));
                    *guard = None;
                }
                Ok(None) => {
                    return Ok(EngineStartResult {
                        started: true,
                        preparing: false,
                        needs_setup: false,
                        message: format!("The engine process is already running (pid {}).", existing.id()),
                        pid: Some(existing.id()),
                        stage: None,
                    });
                }
                Err(error) => {
                    return Err(format!("Could not inspect the existing engine process: {error}"));
                }
            }
        }
    }

    if engine_is_listening(port) {
        log_line(&format!("Port {port} already has an engine listening; using it."));
        return Ok(EngineStartResult {
            started: true,
            preparing: false,
            needs_setup: false,
            message: format!("An engine is already listening on 127.0.0.1:{port}."),
            pid: None,
            stage: None,
        });
    }

    let engine_dir = resolve_engine_dir(&app, true)?;
    let data_dir = engine_dir.join(".data");
    fs::create_dir_all(&data_dir).map_err(|error| format!("Could not create {}: {error}", data_dir.display()))?;

    let explicit_engine_dir = std::env::var("DEFORMER_ENGINE_DIR")
        .map(|value| !value.trim().is_empty())
        .unwrap_or(false);
    let venv_python = find_venv_python(&engine_dir);
    // A virtualenv that exists without the completion marker belongs to an interrupted or
    // failed first-run setup. Treat it as unfinished so clicking Start engine resumes setup.
    // Existing 0.1/0.2 installs also lack the Rust runtime marker: their old PyTorch
    // environment is replaced by the small wrapper environment on the next Start engine.
    let legacy_pytorch_install = venv_python.is_some() && !runtime_matches(&data_dir);
    let venv_ready = venv_python.is_some()
        && (cfg!(debug_assertions)
            || explicit_engine_dir
            || (data_dir.join(SETUP_COMPLETE_MARKER).is_file() && runtime_matches(&data_dir)));

    let python = if let Ok(explicit) = std::env::var("DEFORMER_PYTHON") {
        let path = PathBuf::from(explicit);
        if !path.is_file() {
            return Err(format!(
                "DEFORMER_PYTHON is set to '{}' but no file exists there.",
                path.display()
            ));
        }
        path
    } else if venv_ready {
        venv_python.expect("venv_ready implies a resolved virtualenv interpreter")
    } else {
        #[cfg(windows)]
        {
            if let Some(uv) = find_uv(&app) {
                if allow_setup.unwrap_or(true) {
                    return start_bootstrap(&state, &engine_dir, &uv, &data_dir);
                }
                let message = if legacy_pytorch_install {
                    "Engine update needed: click Start engine to switch to the fast Rust CUDA engine and remove the old Python/PyTorch files. Your checkpoints and saved takes are kept.".to_string()
                } else {
                    "The local engine is not installed yet. Click Start engine to download the small runtime and DeFormer-S (~176 MB).".to_string()
                };
                return Ok(EngineStartResult {
                    started: false,
                    preparing: false,
                    needs_setup: true,
                    message,
                    pid: None,
                    stage: None,
                });
            }
        }
        if let Some(venv_python) = venv_python {
            log_line(&format!(
                "Setup marker is missing in {}, but a virtualenv exists and no bundled installer is available; using it.",
                engine_dir.display()
            ));
            venv_python
        } else {
            let fallback = if cfg!(windows) { "python" } else { "python3" };
            log_line(&format!(
                "No engine virtualenv in {} and no bundled installer; falling back to '{fallback}' from PATH.",
                engine_dir.display()
            ));
            PathBuf::from(fallback)
        }
    };

    let log_path = data_dir.join("engine.log");
    let log_file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&log_path)
        .map_err(|error| format!("Could not open {}: {error}", log_path.display()))?;
    let log_file_err = log_file
        .try_clone()
        .map_err(|error| format!("Could not clone the engine log handle: {error}"))?;

    let mut command = Command::new(&python);
    command
        .arg("-m")
        .arg("uvicorn")
        .arg("server:app")
        .arg("--host")
        .arg("127.0.0.1")
        .arg("--port")
        .arg(port.to_string())
        .current_dir(&engine_dir)
        .env("DEFORMER_PORT", port.to_string())
        .env("PYTHONUNBUFFERED", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::from(log_file))
        .stderr(Stdio::from(log_file_err));
    #[cfg(windows)]
    command.creation_flags(CREATE_NO_WINDOW);

    log_line(&format!(
        "Starting engine: {} -m uvicorn server:app --host 127.0.0.1 --port {port} (cwd {})",
        python.display(),
        engine_dir.display()
    ));
    let child = command
        .spawn()
        .map_err(|error| format!("Could not start '{}': {error}.", python.display()))?;
    let pid = child.id();
    log_line(&format!(
        "Engine process spawned with pid {pid}; logging to {}",
        log_path.display()
    ));

    let mut guard = state
        .child
        .lock()
        .map_err(|_| "Engine process lock was poisoned.".to_string())?;
    *guard = Some(child);

    Ok(EngineStartResult {
        started: true,
        preparing: false,
        needs_setup: false,
        message: format!("Engine process started (pid {pid}). Preparing the Rust CUDA engine can take a few seconds..."),
        pid: Some(pid),
        stage: None,
    })
}

/// Poll the first-run engine setup progress written by the bundled setup script.
#[tauri::command]
pub fn engine_setup_status(app: AppHandle, state: State<'_, EngineProcess>) -> EngineSetupStatus {
    setup_status(&app, &state)
}

fn collect_legacy_items(engine_dir: &Path, data_dir: &Path) -> Vec<StorageItem> {
    let mut items = Vec::new();
    let runtime_ok = runtime_matches(data_dir);
    let venv = engine_dir.join(".venv");
    if !runtime_ok && venv.exists() {
        items.push(StorageItem {
            id: "venv".to_string(),
            label: "Old Python / PyTorch engine environment".to_string(),
            path: venv.display().to_string(),
            bytes: dir_size(&venv),
        });
    }
    let vendor = engine_dir.join("vendor");
    if vendor.is_dir() {
        items.push(StorageItem {
            id: "vendor".to_string(),
            label: "Old vendored DeFormer Python source".to_string(),
            path: vendor.display().to_string(),
            bytes: dir_size(&vendor),
        });
    }
    let fast_attention = engine_dir.join("fast_attention.py");
    if fast_attention.is_file() {
        items.push(StorageItem {
            id: "fast_attention".to_string(),
            label: "Old PyTorch attention module".to_string(),
            path: fast_attention.display().to_string(),
            bytes: dir_size(&fast_attention),
        });
    }
    items
}

fn human_bytes(bytes: u64) -> String {
    const MB: f64 = 1024.0 * 1024.0;
    const GB: f64 = MB * 1024.0;
    let value = bytes as f64;
    if value >= GB {
        format!("{:.2} GB", value / GB)
    } else if value >= MB {
        format!("{:.0} MB", value / MB)
    } else if value >= 1024.0 {
        format!("{:.0} KB", value / 1024.0)
    } else {
        format!("{bytes} B")
    }
}

/// Disk usage of the engine folder plus any legacy Python/PyTorch files from versions <= 0.2.
#[tauri::command]
pub fn engine_storage_status(app: AppHandle) -> Result<EngineStorageStatus, String> {
    let engine_dir = storage_engine_dir(&app)?;
    let data_dir = engine_dir.join(".data");
    let backend = runtime_backend(&data_dir);
    let legacy_items = collect_legacy_items(&engine_dir, &data_dir);
    let legacy_bytes: u64 = legacy_items.iter().map(|item| item.bytes).sum();
    let legacy_venv = legacy_items.iter().any(|item| item.id == "venv");
    let mut runtime_bytes = dir_size(&engine_dir.join("bin")) + dir_size(&data_dir.join("python"));
    if !legacy_venv {
        runtime_bytes = runtime_bytes.saturating_add(dir_size(&engine_dir.join(".venv")));
    }
    let checkpoints_bytes = dir_size(&data_dir.join("checkpoints"));
    let takes_bytes = dir_size(&data_dir.join("jobs"));
    let cuda_cache = cuda_cache_dir();
    let cuda_cache_bytes = dir_size(&cuda_cache);
    let total_bytes = legacy_bytes
        .saturating_add(runtime_bytes)
        .saturating_add(checkpoints_bytes)
        .saturating_add(takes_bytes)
        .saturating_add(cuda_cache_bytes);
    Ok(EngineStorageStatus {
        engine_dir: engine_dir.display().to_string(),
        data_dir: data_dir.display().to_string(),
        total_bytes,
        legacy_present: !legacy_items.is_empty(),
        legacy_bytes,
        legacy_items,
        runtime_bytes,
        checkpoints_bytes,
        takes_bytes,
        cuda_cache_bytes,
        cuda_cache_dir: cuda_cache.display().to_string(),
        runtime_backend: backend,
    })
}

/// Remove old Python/PyTorch engine files (never checkpoints, takes or the current runtime).
#[tauri::command]
pub fn cleanup_legacy_engine(
    app: AppHandle,
    state: State<'_, EngineProcess>,
) -> Result<CleanupResult, String> {
    let child_running = match state.child.lock() {
        Ok(guard) => guard.is_some(),
        Err(error) => return Err(format!("The engine process lock was poisoned: {error}")),
    };
    let bootstrap_running = match state.bootstrap.lock() {
        Ok(guard) => guard.is_some(),
        Err(error) => return Err(format!("The engine setup lock was poisoned: {error}")),
    };
    if engine_is_listening(engine_port()) || child_running || bootstrap_running {
        return Ok(CleanupResult {
            freed_bytes: 0,
            removed: Vec::new(),
            message: "Stop the local engine before removing old engine files.".to_string(),
        });
    }
    let engine_dir = storage_engine_dir(&app)?;
    let data_dir = engine_dir.join(".data");
    let items = collect_legacy_items(&engine_dir, &data_dir);
    if items.is_empty() {
        return Ok(CleanupResult {
            freed_bytes: 0,
            removed: Vec::new(),
            message: "No old Python/PyTorch engine files were found.".to_string(),
        });
    }
    let mut freed_bytes = 0u64;
    let mut removed = Vec::new();
    let mut failures = Vec::new();
    for item in items {
        let path = PathBuf::from(&item.path);
        let bytes = dir_size(&path);
        let result = if path.is_dir() {
            fs::remove_dir_all(&path)
        } else {
            fs::remove_file(&path)
        };
        match result {
            Ok(()) => {
                freed_bytes += bytes;
                removed.push(item.label.clone());
                log_line(&format!(
                    "Removed legacy engine file {} ({} bytes).",
                    path.display(),
                    bytes
                ));
            }
            Err(error) => {
                log_line(&format!("Could not remove legacy engine file {}: {error}", path.display()));
                failures.push(format!("{}: {error}", item.label));
            }
        }
    }
    if !failures.is_empty() {
        return Err(format!(
            "Some old engine files could not be removed ({}) — see the log for details.",
            failures.join("; ")
        ));
    }
    Ok(CleanupResult {
        freed_bytes,
        removed,
        message: format!(
            "Removed old Python/PyTorch engine files and freed {}. Click Start engine to finish updating to the Rust engine.",
            human_bytes(freed_bytes)
        ),
    })
}

/// Stop the engine process only if this app instance started it.
#[tauri::command]
pub fn stop_engine(state: State<'_, EngineProcess>) -> Result<EngineStartResult, String> {
    let mut guard = state
        .child
        .lock()
        .map_err(|_| "Engine process lock was poisoned.".to_string())?;
    let Some(mut child) = guard.take() else {
        return Ok(EngineStartResult {
            started: false,
            preparing: false,
            needs_setup: false,
            message: "This app instance did not start the engine, so nothing was stopped.".to_string(),
            pid: None,
            stage: None,
        });
    };
    let pid = child.id();
    // The venv python.exe is a launcher on Windows; kill the whole process tree so the
    // real interpreter running uvicorn does not stay behind on the port.
    kill_process_tree(pid);
    if let Err(error) = child.kill() {
        log_line(&format!("Kill for engine process {pid} returned: {error}"));
    }
    let _ = child.wait();
    log_line(&format!("Stopped engine process {pid}."));
    Ok(EngineStartResult {
        started: false,
        preparing: false,
        needs_setup: false,
        message: format!("Stopped engine process {pid}."),
        pid: None,
        stage: None,
    })
}

/// Persist an export to a path chosen in the native save dialog.
#[tauri::command]
pub fn save_export_file(path: String, data_base64: String) -> Result<(), String> {
    if path.trim().is_empty() {
        return Err("No destination path was provided.".to_string());
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data_base64.as_bytes())
        .map_err(|error| format!("The export payload was not valid base64: {error}"))?;
    let destination = PathBuf::from(&path);
    if let Some(parent) = destination.parent() {
        if !parent.as_os_str().is_empty() && !parent.is_dir() {
            return Err(format!("The folder '{}' does not exist.", parent.display()));
        }
    }
    fs::write(&destination, &bytes)
        .map_err(|error| format!("Could not write '{}': {error}", destination.display()))?;
    log_line(&format!(
        "Saved export with {} bytes to {}",
        bytes.len(),
        destination.display()
    ));
    Ok(())
}

fn kill_process_tree(pid: u32) {
    #[cfg(windows)]
    {
        let mut command = Command::new("taskkill.exe");
        command
            .arg("/PID")
            .arg(pid.to_string())
            .arg("/T")
            .arg("/F")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        command.creation_flags(CREATE_NO_WINDOW);
        match command.status() {
            Ok(status) => log_line(&format!("taskkill for process {pid} exited with {status}.")),
            Err(error) => log_line(&format!("Could not run taskkill for process {pid}: {error}")),
        }
    }
    #[cfg(not(windows))]
    let _ = pid;
}

/// Kill any engine child this app started when the app is closing.
pub fn shutdown_engine(state: &EngineProcess) {
    match state.child.lock() {
        Ok(mut guard) => {
            if let Some(mut child) = guard.take() {
                let pid = child.id();
                kill_process_tree(pid);
                if let Err(error) = child.kill() {
                    log_line(&format!("Could not kill engine child {pid} on exit: {error}"));
                }
                let _ = child.wait();
                log_line(&format!("Stopped engine child {pid} during app shutdown."));
            }
        }
        Err(error) => log_line(&format!("Engine process lock poisoned during shutdown: {error}")),
    }

    match state.bootstrap.lock() {
        Ok(mut guard) => {
            if let Some(mut child) = guard.take() {
                let pid = child.id();
                kill_process_tree(pid);
                if let Err(error) = child.kill() {
                    log_line(&format!("Could not kill setup child {pid} on exit: {error}"));
                }
                let _ = child.wait();
                log_line(&format!("Stopped engine setup process {pid} during app shutdown."));
            }
        }
        Err(error) => log_line(&format!("Engine setup lock poisoned during shutdown: {error}")),
    }
}

/// Log file location for the local engine.
pub fn engine_log_hint(app: &AppHandle) -> Option<PathBuf> {
    engine_data_dir(app).map(|dir| dir.join("engine.log"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_engine_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("deformer-studio-test-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join(".venv").join("Lib")).unwrap();
        fs::create_dir_all(dir.join("vendor").join("DeFormer")).unwrap();
        fs::create_dir_all(dir.join(".data")).unwrap();
        fs::write(dir.join("fast_attention.py"), "# old").unwrap();
        fs::write(dir.join("vendor").join("DeFormer").join("x.py"), "# old").unwrap();
        fs::write(dir.join(".venv").join("Lib").join("torch.bin"), vec![0u8; 4096]).unwrap();
        dir
    }

    #[test]
    fn legacy_items_cover_old_python_engine_until_migrated() {
        let dir = temp_engine_dir("legacy");
        let data = dir.join(".data");
        let items = collect_legacy_items(&dir, &data);
        let ids: Vec<&str> = items.iter().map(|item| item.id.as_str()).collect();
        assert_eq!(ids, vec!["venv", "vendor", "fast_attention"]);
        assert!(items[0].bytes >= 4096);

        fs::write(data.join(RUNTIME_BACKEND_MARKER), RUNTIME_BACKEND_VALUE).unwrap();
        remove_legacy_bundled_files(&dir);
        let remaining = collect_legacy_items(&dir, &data);
        assert!(remaining.is_empty(), "current runtime must not be listed as legacy after cleanup");
        assert!(dir.join(".venv").is_dir(), "the current venv is never touched by legacy cleanup");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn formats_storage_sizes() {
        assert_eq!(human_bytes(512), "512 B");
        assert_eq!(human_bytes(5 * 1024 * 1024), "5 MB");
        assert_eq!(human_bytes(4_500_000_000), "4.19 GB");
    }
}
