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
        message: "Setting up the local engine. First run downloads Python, PyTorch and DeFormer-S; this can take several minutes.".to_string(),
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
    let venv_ready = venv_python.is_some()
        && (cfg!(debug_assertions) || explicit_engine_dir || data_dir.join(SETUP_COMPLETE_MARKER).is_file());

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
                return Ok(EngineStartResult {
                    started: false,
                    preparing: false,
                    needs_setup: true,
                    message: "The local engine is not installed yet. Click Start engine to download Python, PyTorch and DeFormer-S (several GB, one time).".to_string(),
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
        message: format!("Engine process started (pid {pid}). Loading PyTorch can take a few seconds..."),
        pid: Some(pid),
        stage: None,
    })
}

/// Poll the first-run engine setup progress written by the bundled setup script.
#[tauri::command]
pub fn engine_setup_status(app: AppHandle, state: State<'_, EngineProcess>) -> EngineSetupStatus {
    setup_status(&app, &state)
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
