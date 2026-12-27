use crate::storage::{hash, hold_ancestors, read_bounded, unique_temp, write_new, DocumentStore};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri_plugin_dialog::DialogExt;

const FILE_LIMIT: usize = 25 * 1024 * 1024;
#[derive(Clone, Serialize)]
pub struct SelectedFile {
    pub name: String,
    pub bytes: Vec<u8>,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Recent {
    id: String,
    name: String,
    path: PathBuf,
}
pub struct NativeState {
    pub store: Result<DocumentStore, String>,
    pub dropped: Mutex<Option<SelectedFile>>,
}
impl NativeState {
    pub fn store(&self) -> Result<&DocumentStore, String> {
        self.store.as_ref().map_err(Clone::clone)
    }
}

pub fn safe_name(name: &str) -> bool {
    if name.is_empty() || name.len() > 120 || name.starts_with('.') || name.contains("..") {
        return false;
    }
    if !name
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
    {
        return false;
    }
    let stem = name.split('.').next().unwrap_or("").to_ascii_uppercase();
    if [
        "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
        "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
    ]
    .contains(&stem.as_str())
    {
        return false;
    }
    ["pmworld", "json", "svg", "md"].contains(&name.rsplit('.').next().unwrap_or(""))
}
fn recent(store: &DocumentStore) -> Vec<Recent> {
    store
        .read("recent")
        .ok()
        .and_then(|r| r.raw)
        .and_then(|raw| serde_json::from_str::<Vec<Recent>>(&raw).ok())
        .unwrap_or_default()
}
pub fn recent_names(store: &DocumentStore) -> Vec<serde_json::Value> {
    recent(store)
        .into_iter()
        .take(10)
        .map(|r| serde_json::json!({"id":r.id,"name":r.name}))
        .collect()
}
fn remember(store: &DocumentStore, path: &Path) {
    let Ok(record) = store.read("recent") else {
        return;
    };
    if record.problem.is_some() {
        return;
    }
    let id = hash(path.to_string_lossy().as_bytes());
    let mut list = recent(store);
    list.retain(|r| r.id != id);
    list.insert(
        0,
        Recent {
            id,
            name: path
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .into_owned(),
            path: path.into(),
        },
    );
    list.truncate(10);
    if let Ok(raw) = serde_json::to_string(&list) {
        let _ = store.write("recent", &raw, record.revision.as_deref());
    }
}
pub fn selected(path: &Path) -> Result<SelectedFile, String> {
    let extension = path
        .extension()
        .and_then(|v| v.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if !["pmworld", "json"].contains(&extension.as_str()) {
        return Err("UNSUPPORTED_FILE".into());
    }
    let maximum = if extension == "json" {
        10 * 1024 * 1024
    } else {
        FILE_LIMIT
    };
    let bytes = read_bounded(path, maximum)?.ok_or("FILE_MISSING")?;
    Ok(SelectedFile {
        name: path
            .file_name()
            .ok_or("UNSAFE_PATH")?
            .to_string_lossy()
            .into_owned(),
        bytes,
    })
}
pub fn open_dialog(
    app: &tauri::AppHandle,
    store: &DocumentStore,
    recent_id: Option<&str>,
) -> Result<Option<SelectedFile>, String> {
    let mut dialog = app
        .dialog()
        .file()
        .add_filter("Planet Maker world", &["pmworld", "json"]);
    if let Some(id) = recent_id {
        let hints = recent(store);
        let hint = hints
            .iter()
            .find(|r| r.id == id)
            .ok_or("RECENT_UNAVAILABLE")?;
        let _held = hold_ancestors(&hint.path)?;
        dialog = dialog
            .set_directory(hint.path.parent().ok_or("UNSAFE_PATH")?)
            .set_file_name(&hint.name);
    }
    let Some(file) = dialog.blocking_pick_file() else {
        return Ok(None);
    };
    let path = file.into_path().map_err(|_| "UNSAFE_PATH")?;
    let result = selected(&path)?;
    remember(store, &path);
    Ok(Some(result))
}
pub fn export_dialog(app: &tauri::AppHandle, filename: &str, bytes: &[u8]) -> Result<bool, String> {
    if !safe_name(filename) {
        return Err("UNSAFE_FILENAME".into());
    }
    if bytes.len() > FILE_LIMIT {
        return Err("TOO_LARGE".into());
    }
    let extension = filename.rsplit('.').next().ok_or("UNSAFE_FILENAME")?;
    let Some(file) = app
        .dialog()
        .file()
        .add_filter("World export", &[extension])
        .set_file_name(filename)
        .blocking_save_file()
    else {
        return Ok(false);
    };
    let path = file.into_path().map_err(|_| "UNSAFE_PATH")?;
    if path
        .extension()
        .and_then(|e| e.to_str())
        .is_none_or(|e| !e.eq_ignore_ascii_case(extension))
    {
        return Err("UNSUPPORTED_FILE".into());
    }
    let _held = hold_ancestors(&path)?;
    let before = read_bounded(&path, FILE_LIMIT)?;
    write_selected_export(&path, bytes, before.as_deref())
}
// Only called with a dialog-selected path. IPC never accepts this private helper's path.
fn write_selected_export(path: &Path, bytes: &[u8], before: Option<&[u8]>) -> Result<bool, String> {
    if bytes.len() > FILE_LIMIT {
        return Err("TOO_LARGE".into());
    }
    let _held = hold_ancestors(path)?;
    let temp = unique_temp(path.parent().ok_or("UNSAFE_PATH")?);
    let result = (|| {
        write_new(&temp, bytes)?;
        if read_bounded(path, FILE_LIMIT)?.as_deref() != before {
            return Err("TARGET_CHANGED".into());
        }
        fs::rename(&temp, path).map_err(|_| "WRITE_FAILED")?;
        if read_bounded(path, FILE_LIMIT)?.as_deref() != Some(bytes) {
            return Err("READBACK_FAILED".into());
        }
        Ok(true)
    })();
    if temp.exists() {
        let _ = fs::remove_file(temp);
    }
    result
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn selected_export_first_write_replace_and_changed_target() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("world.json");
        assert!(write_selected_export(&path, b"first", None).unwrap());
        assert!(write_selected_export(&path, b"second", Some(b"first")).unwrap());
        assert_eq!(fs::read(&path).unwrap(), b"second");
        assert_eq!(
            write_selected_export(&path, b"stale", Some(b"first")).unwrap_err(),
            "TARGET_CHANGED"
        );
        assert_eq!(fs::read(&path).unwrap(), b"second");
        assert_eq!(
            write_selected_export(&path, b"new", None).unwrap_err(),
            "TARGET_CHANGED"
        );
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }
    #[cfg(windows)]
    #[test]
    fn selected_export_sharing_denial_keeps_original_bytes() {
        use std::fs::OpenOptions;
        use std::os::windows::fs::OpenOptionsExt;
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("world.md");
        fs::write(&path, b"keep").unwrap();
        let locked = OpenOptions::new()
            .read(true)
            .share_mode(0)
            .open(&path)
            .unwrap();
        assert!(write_selected_export(&path, b"change", Some(b"keep")).is_err());
        drop(locked);
        assert_eq!(fs::read(&path).unwrap(), b"keep");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }
    #[test]
    fn filenames_and_invented_paths_are_not_authorization() {
        for name in [
            "../secret.json",
            "C:\\world.json",
            "CON.json",
            "a.exe",
            "..world.md",
            "a/b.svg",
            "world.json:stream",
            "NUL.md",
        ] {
            assert!(!safe_name(name));
        }
        assert!(safe_name("my-world.pmworld"));
        assert!(selected(Path::new("relative/world.json")).is_err());
        assert!(selected(Path::new(r"\\server\share\world.json")).is_err());
    }
    #[test]
    fn missing_directories_and_oversized_selections_are_rejected() {
        let dir = tempfile::tempdir().unwrap();
        assert!(selected(&dir.path().join("missing.json")).is_err());
        let folder = dir.path().join("folder.json");
        fs::create_dir(&folder).unwrap();
        assert!(selected(&folder).is_err());
        let path = dir.path().join("huge.json");
        fs::write(&path, vec![b' '; 10 * 1024 * 1024 + 1]).unwrap();
        assert!(selected(&path).is_err());
        let good = dir.path().join("world.json");
        fs::write(&good, b"{}").unwrap();
        assert_eq!(selected(&good).unwrap().bytes, b"{}");
    }
}
