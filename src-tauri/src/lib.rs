mod engine;

use engine::EngineProcess;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri_plugin_log::Builder::default()
                .level(log::LevelFilter::Info)
                .build(),
        )
        .manage(EngineProcess::default())
        .invoke_handler(tauri::generate_handler![
            engine::start_engine,
            engine::stop_engine,
            engine::engine_setup_status,
            engine::engine_storage_status,
            engine::cleanup_legacy_engine,
            engine::save_export_file
        ])
        .setup(|app| {
            if let Some(log_path) = engine::engine_log_hint(app.handle()) {
                log::info!(
                    "DeFormer Studio starting. Local engine log: {}",
                    log_path.display()
                );
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building DeFormer Studio");

    app.run(|app_handle, event| {
        if let tauri::RunEvent::Exit = event {
            if let Some(state) = app_handle.try_state::<EngineProcess>() {
                engine::shutdown_engine(&state);
            }
        }
    });
}
