mod files;
pub mod storage;
use files::NativeState;
use tauri::{Emitter, Manager};

fn authorize(window: &str, url: &str) -> Result<(), String> {
    if window != "main" {
        return Err("UNAUTHORIZED_WINDOW".into());
    }
    let url = tauri::Url::parse(url).map_err(|_| "UNAUTHORIZED_ORIGIN")?;
    let production = (url.scheme() == "http" || url.scheme() == "https")
        && url.host_str() == Some("tauri.localhost")
        && url.port().is_none();
    let development = cfg!(debug_assertions)
        && url.scheme() == "http"
        && url.host_str() == Some("localhost")
        && url.port() == Some(3000);
    if (!production && !development) || !url.username().is_empty() || url.password().is_some() {
        return Err("UNAUTHORIZED_ORIGIN".into());
    }
    Ok(())
}
fn allowed(window: &tauri::WebviewWindow) -> Result<(), String> {
    authorize(
        window.label(),
        window.url().map_err(|_| "UNAUTHORIZED_ORIGIN")?.as_str(),
    )
}
#[tauri::command]
fn app_info(window: tauri::WebviewWindow) -> Result<serde_json::Value, String> {
    allowed(&window)?;
    Ok(
        serde_json::json!({"version":env!("CARGO_PKG_VERSION"),"platform":std::env::consts::OS,"backend":"desktop"}),
    )
}
#[tauri::command]
async fn store_read(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, NativeState>,
    slot: String,
) -> Result<storage::Record, String> {
    allowed(&window)?;
    storage::public_slot(&slot)?;
    state.store()?.read(&slot)
}
#[tauri::command]
async fn store_write(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, NativeState>,
    slot: String,
    raw: String,
    expected: Option<String>,
) -> Result<storage::Record, String> {
    allowed(&window)?;
    storage::public_slot(&slot)?;
    state.store()?.write(&slot, &raw, expected.as_deref())
}
#[tauri::command]
async fn store_restore(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, NativeState>,
    slot: String,
    backup_id: String,
    expected: Option<String>,
) -> Result<storage::Record, String> {
    allowed(&window)?;
    storage::public_slot(&slot)?;
    state
        .store()?
        .restore(&slot, &backup_id, expected.as_deref())
}
#[tauri::command]
async fn recovery_discard(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, NativeState>,
    expected: Option<String>,
) -> Result<storage::Record, String> {
    allowed(&window)?;
    state.store()?.discard_recovery(expected.as_deref())
}
#[tauri::command]
async fn file_open(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, NativeState>,
    recent_id: Option<String>,
) -> Result<Option<files::SelectedFile>, String> {
    allowed(&window)?;
    files::open_dialog(window.app_handle(), state.store()?, recent_id.as_deref())
}
#[tauri::command]
async fn file_export(
    window: tauri::WebviewWindow,
    filename: String,
    bytes: Vec<u8>,
) -> Result<bool, String> {
    allowed(&window)?;
    files::export_dialog(window.app_handle(), &filename, &bytes)
}
#[tauri::command]
async fn recent_files(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, NativeState>,
) -> Result<Vec<serde_json::Value>, String> {
    allowed(&window)?;
    Ok(files::recent_names(state.store()?))
}
#[tauri::command]
fn take_drop(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, NativeState>,
) -> Result<Option<files::SelectedFile>, String> {
    allowed(&window)?;
    Ok(state.dropped.lock().map_err(|_| "BUSY")?.take())
}
#[tauri::command]
fn finish_close(window: tauri::WebviewWindow) -> Result<(), String> {
    allowed(&window)?;
    window.destroy().map_err(|_| "CLOSE_FAILED".into())
}
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let store = (|| {
                let root = app
                    .path()
                    .app_data_dir()
                    .map_err(|_| "APP_DATA_UNAVAILABLE")?;
                let _held = storage::hold_ancestors(&root)?;
                if !root.exists() {
                    std::fs::create_dir(&root).map_err(|_| "APP_DATA_UNAVAILABLE")?;
                }
                storage::DocumentStore::open(root.join(if cfg!(debug_assertions) {
                    "development"
                } else {
                    "alpha"
                }))
            })();
            app.manage(NativeState {
                store,
                dropped: std::sync::Mutex::new(None),
            });
            let config = app
                .config()
                .app
                .windows
                .first()
                .ok_or("Missing main window")?;
            tauri::WebviewWindowBuilder::from_config(app, config)?
                .on_navigation(|url| authorize("main", url.as_str()).is_ok())
                .build()?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.emit("planet-maker-close", ());
            }
            if let tauri::WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) = event {
                if window.label() == "main" && paths.len() == 1 {
                    if let Ok(file) = files::selected(&paths[0]) {
                        let state = window.state::<NativeState>();
                        if let Ok(mut pending) = state.dropped.lock() {
                            *pending = Some(file);
                        }
                        let _ = window.emit("planet-maker-file", ());
                    } else {
                        let _ = window.emit("planet-maker-file-error", ());
                    }
                } else {
                    let _ = window.emit("planet-maker-file-error", ());
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            app_info,
            store_read,
            store_write,
            store_restore,
            recovery_discard,
            file_open,
            file_export,
            recent_files,
            take_drop,
            finish_close
        ])
        .run(tauri::generate_context!())
        .expect("Unable to launch Planet Maker");
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_local_main_has_privileges() {
        assert!(authorize("main", "http://tauri.localhost/").is_ok());
        for (window, url) in [
            ("other", "http://tauri.localhost/"),
            ("main", "https://example.com/"),
            ("main", "http://tauri.localhost.evil/"),
            ("main", "http://tauri.localhost:1234/"),
            ("main", "http://user@tauri.localhost/"),
            ("main", "file:///C:/tmp/test.html"),
        ] {
            assert!(authorize(window, url).is_err());
        }
    }
}
