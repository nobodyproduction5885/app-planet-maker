use fs2::FileExt;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File, OpenOptions},
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};

pub const LIBRARY_LIMIT: usize = 50_000_000;
const RECOVERY_LIMIT: usize = 12 * 1024 * 1024;

pub fn hash(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
fn limit(slot: &str) -> Result<usize, String> {
    match slot {
        "library" => Ok(LIBRARY_LIMIT),
        "recovery" => Ok(RECOVERY_LIMIT),
        "settings" | "recent" => Ok(65_536),
        _ => Err("UNAUTHORIZED_SLOT".into()),
    }
}
pub fn public_slot(slot: &str) -> Result<(), String> {
    match slot {
        "library" | "recovery" | "settings" => Ok(()),
        _ => Err("UNAUTHORIZED_SLOT".into()),
    }
}
fn io_error(error: std::io::Error) -> String {
    match error.kind() {
        std::io::ErrorKind::PermissionDenied => "ACCESS_DENIED",
        std::io::ErrorKind::NotFound => "MISSING",
        _ => "IO_FAILED",
    }
    .into()
}
#[cfg(windows)]
fn is_reparse(metadata: &fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    metadata.file_attributes() & 0x400 != 0
}
#[cfg(not(windows))]
fn is_reparse(metadata: &fs::Metadata) -> bool {
    metadata.file_type().is_symlink()
}

/// Reject device/UNC/reparse paths. Keep ancestor handles without delete sharing
/// for the whole operation, so directories cannot be swapped after authorization.
pub fn hold_ancestors(path: &Path) -> Result<Vec<File>, String> {
    if !path.is_absolute() {
        return Err("UNSAFE_PATH".into());
    }
    let text = path.to_string_lossy();
    if text.starts_with(r"\\") || text.contains("/../") || text.contains(r"\..\") {
        return Err("UNSAFE_PATH".into());
    }
    let mut held = Vec::new();
    for parent in path.parent().ok_or("UNSAFE_PATH")?.ancestors() {
        let meta = fs::symlink_metadata(parent).map_err(io_error)?;
        if !meta.is_dir() || is_reparse(&meta) {
            return Err("UNSAFE_PATH".into());
        }
        #[cfg(windows)]
        {
            use std::os::windows::fs::OpenOptionsExt;
            let file = OpenOptions::new()
                .read(true)
                .share_mode(3)
                .custom_flags(0x02000000 | 0x00200000)
                .open(parent)
                .map_err(io_error)?;
            if is_reparse(&file.metadata().map_err(io_error)?) {
                return Err("UNSAFE_PATH".into());
            }
            held.push(file);
        }
        #[cfg(not(windows))]
        held.push(File::open(parent).map_err(io_error)?);
    }
    Ok(held)
}
pub fn read_bounded(path: &Path, maximum: usize) -> Result<Option<Vec<u8>>, String> {
    let _held = hold_ancestors(path)?;
    let meta = match fs::symlink_metadata(path) {
        Ok(meta) => meta,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(io_error(error)),
    };
    if !meta.is_file() || is_reparse(&meta) {
        return Err("UNSAFE_PATH".into());
    }
    if meta.len() > maximum as u64 {
        return Err("TOO_LARGE".into());
    }
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        options.share_mode(1).custom_flags(0x00200000);
    }
    let file = options.open(path).map_err(io_error)?;
    let opened = file.metadata().map_err(io_error)?;
    if !opened.is_file() || is_reparse(&opened) || opened.len() > maximum as u64 {
        return Err("UNSAFE_PATH".into());
    }
    let mut bytes = Vec::new();
    file.take(maximum as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(io_error)?;
    if bytes.len() > maximum {
        return Err("TOO_LARGE".into());
    }
    Ok(Some(bytes))
}
pub fn write_new(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let _held = hold_ancestors(path)?;
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .map_err(io_error)?;
    file.write_all(bytes).map_err(io_error)?;
    file.sync_all().map_err(io_error)?;
    drop(file);
    if read_bounded(path, bytes.len())?.as_deref() != Some(bytes) {
        return Err("READBACK_FAILED".into());
    }
    Ok(())
}
pub fn unique_temp(parent: &Path) -> PathBuf {
    let tick = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    parent.join(format!(".candidate-{}-{tick}.tmp", std::process::id()))
}
pub fn validate_raw(slot: &str, raw: &str) -> Result<(), String> {
    if raw.len() > limit(slot)? {
        return Err("TOO_LARGE".into());
    }
    let value: serde_json::Value = serde_json::from_str(raw).map_err(|_| "INVALID_DATA")?;
    match slot {
        "library" => {
            let projects = value.as_array().ok_or("INVALID_DATA")?;
            if projects.len() > 100 {
                return Err("TOO_LARGE".into());
            }
            let mut ids = std::collections::HashSet::new();
            for p in projects {
                let id = p.get("id").and_then(|v| v.as_str()).ok_or("INVALID_DATA")?;
                if id.is_empty()
                    || id.len() > 128
                    || !ids.insert(id)
                    || !p.get("projectName").is_some_and(|v| v.is_string())
                    || !p.get("config").is_some_and(|v| v.is_object())
                    || !p.get("summary").is_some_and(|v| v.is_object())
                {
                    return Err("INVALID_DATA".into());
                }
            }
        }
        "recovery" => {
            if !value.is_null() && (!value.is_object() || value["version"] != 1) {
                return Err("INVALID_DATA".into());
            }
        }
        "settings" => {
            if !value.is_object() {
                return Err("INVALID_DATA".into());
            }
        }
        "recent" => {
            if !value.as_array().is_some_and(|v| v.len() <= 10) {
                return Err("INVALID_DATA".into());
            }
        }
        _ => return Err("UNAUTHORIZED_SLOT".into()),
    }
    Ok(())
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Envelope {
    version: u8,
    digest: String,
    raw: String,
}
#[derive(Debug, Serialize, Clone)]
pub struct Backup {
    pub id: String,
    pub raw: String,
    pub revision: String,
}
#[derive(Debug, Serialize, Clone)]
pub struct Record {
    pub raw: Option<String>,
    pub revision: Option<String>,
    pub backups: Vec<Backup>,
    pub problem: Option<String>,
}
fn decode(slot: &str, bytes: &[u8]) -> Result<String, String> {
    let e: Envelope = serde_json::from_slice(bytes).map_err(|_| "CORRUPT")?;
    if e.version != 1 || e.digest != hash(e.raw.as_bytes()) {
        return Err("CORRUPT".into());
    }
    validate_raw(slot, &e.raw)?;
    Ok(e.raw)
}
pub struct DocumentStore {
    root: PathBuf,
    _process_lock: File,
    transaction: Mutex<()>,
    #[cfg(test)]
    pub fault: Option<&'static str>,
}
impl DocumentStore {
    pub fn open(root: PathBuf) -> Result<Self, String> {
        // The caller supplies an OS-resolved application root, never an IPC path.
        let _held = hold_ancestors(&root)?;
        if root.exists() {
            let meta = fs::symlink_metadata(&root).map_err(io_error)?;
            if !meta.is_dir() || is_reparse(&meta) {
                return Err("UNSAFE_PATH".into());
            }
        } else {
            fs::create_dir(&root).map_err(io_error)?;
        }
        let lockpath = root.join("writer.lock");
        let _held = hold_ancestors(&lockpath)?;
        if let Ok(meta) = fs::symlink_metadata(&lockpath) {
            if !meta.is_file() || is_reparse(&meta) {
                return Err("UNSAFE_PATH".into());
            }
        }
        let lock = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(lockpath)
            .map_err(io_error)?;
        lock.try_lock_exclusive().map_err(|_| "STORE_BUSY")?;
        Ok(Self {
            root,
            _process_lock: lock,
            transaction: Mutex::new(()),
            #[cfg(test)]
            fault: None,
        })
    }
    fn checkpoint(&self, point: &str) -> Result<(), String> {
        #[cfg(test)]
        if self.fault == Some(point) {
            return Err(format!("INJECTED_{point}"));
        }
        let _ = point;
        Ok(())
    }
    fn path(&self, slot: &str) -> PathBuf {
        self.root.join(format!("{slot}.json"))
    }
    fn backups(&self, slot: &str) -> Result<Vec<Backup>, String> {
        let prefix = format!("{slot}-");
        let mut entries = fs::read_dir(&self.root)
            .map_err(io_error)?
            .filter_map(Result::ok)
            .filter(|e| e.file_name().to_string_lossy().starts_with(&prefix))
            .collect::<Vec<_>>();
        if entries.len() > 32 {
            return Err("TOO_MANY_BACKUPS".into());
        }
        entries.sort_by_key(|e| {
            (
                std::cmp::Reverse(e.metadata().and_then(|m| m.modified()).ok()),
                e.file_name(),
            )
        });
        let mut backups = Vec::new();
        for entry in entries {
            let name = entry.file_name().to_string_lossy().into_owned();
            let Some(id) = name
                .strip_prefix(&prefix)
                .and_then(|v| v.strip_suffix(".json"))
            else {
                continue;
            };
            if id.len() != 64 || !id.bytes().all(|b| b.is_ascii_hexdigit()) {
                continue;
            }
            if let Ok(Some(bytes)) = read_bounded(&entry.path(), limit(slot)? * 2 + 1024) {
                if hash(&bytes) == id {
                    if let Ok(raw) = decode(slot, &bytes) {
                        backups.push(Backup {
                            id: id.into(),
                            raw,
                            revision: hash(&bytes),
                        });
                    }
                }
            }
        }
        Ok(backups)
    }
    fn read_inner(&self, slot: &str) -> Result<Record, String> {
        let maximum = limit(slot)? * 2 + 1024;
        let backups = self.backups(slot)?;
        match read_bounded(&self.path(slot), maximum) {
            Ok(Some(bytes)) => {
                let revision = Some(hash(&bytes));
                match decode(slot, &bytes) {
                    Ok(raw) => Ok(Record {
                        raw: Some(raw),
                        revision,
                        backups,
                        problem: None,
                    }),
                    Err(_) => Ok(Record {
                        raw: None,
                        revision,
                        backups,
                        problem: Some("CORRUPT".into()),
                    }),
                }
            }
            Ok(None) => Ok(Record {
                raw: None,
                revision: None,
                problem: if backups.is_empty()
                    && !fs::read_dir(&self.root)
                        .map_err(io_error)?
                        .filter_map(Result::ok)
                        .any(|entry| {
                            entry
                                .file_name()
                                .to_string_lossy()
                                .starts_with(&format!("{slot}-"))
                        }) {
                    None
                } else {
                    Some("MISSING_WITH_BACKUPS".into())
                },
                backups,
            }),
            Err(error) => Err(error),
        }
    }
    pub fn read(&self, slot: &str) -> Result<Record, String> {
        let _guard = self.transaction.lock().map_err(|_| "STORE_BUSY")?;
        self.read_inner(slot)
    }
    pub fn write(&self, slot: &str, raw: &str, expected: Option<&str>) -> Result<Record, String> {
        let _guard = self.transaction.lock().map_err(|_| "STORE_BUSY")?;
        self.commit(slot, raw, expected, false)
    }
    pub fn discard_recovery(&self, expected: Option<&str>) -> Result<Record, String> {
        let _guard = self.transaction.lock().map_err(|_| "STORE_BUSY")?;
        self.commit("recovery", "null", expected, true)
    }
    pub fn restore(&self, slot: &str, id: &str, expected: Option<&str>) -> Result<Record, String> {
        let _guard = self.transaction.lock().map_err(|_| "STORE_BUSY")?;
        let record = self.read_inner(slot)?;
        let backup = record
            .backups
            .iter()
            .find(|b| b.id == id)
            .ok_or("UNAUTHORIZED_BACKUP")?;
        self.commit(slot, &backup.raw, expected, true)
    }
    fn commit(
        &self,
        slot: &str,
        raw: &str,
        expected: Option<&str>,
        restore: bool,
    ) -> Result<Record, String> {
        validate_raw(slot, raw)?;
        let current = self.read_inner(slot)?;
        if current.revision.as_deref() != expected {
            return Err("REVISION_CONFLICT".into());
        }
        if current.problem.is_some() && !restore {
            return Err("RECOVERY_REQUIRED".into());
        }
        let bytes = serde_json::to_vec(&Envelope {
            version: 1,
            digest: hash(raw.as_bytes()),
            raw: raw.into(),
        })
        .map_err(|_| "INVALID_DATA")?;
        let canonical = self.path(slot);
        let _held = hold_ancestors(&canonical)?;
        let temp = unique_temp(&self.root);
        let result = (|| {
            self.checkpoint("before_temp")?;
            write_new(&temp, &bytes)?;
            self.checkpoint("after_temp")?;
            if current.raw.is_some() {
                let previous = read_bounded(&canonical, limit(slot)? * 2 + 1024)?
                    .ok_or("REVISION_CONFLICT")?;
                if Some(hash(&previous)).as_deref() != expected {
                    return Err("REVISION_CONFLICT".into());
                }
                let backup = self.root.join(format!("{slot}-{}.json", hash(&previous)));
                if !backup.exists() {
                    write_new(&backup, &previous)?;
                }
                if read_bounded(&backup, previous.len())?.as_deref() != Some(previous.as_slice()) {
                    return Err("BACKUP_CONFLICT".into());
                }
            }
            self.checkpoint("after_backup")?;
            // On Windows Rust uses MoveFileExW with replacement. A verified previous
            // generation is already durable; never describe this as power-loss atomicity.
            fs::rename(&temp, &canonical).map_err(io_error)?;
            self.checkpoint("after_replace")?;
            let readback = read_bounded(&canonical, bytes.len())?.ok_or("READBACK_FAILED")?;
            if readback != bytes {
                return Err("READBACK_FAILED".into());
            }
            self.checkpoint("after_readback")?;
            let backups = self.backups(slot)?;
            for backup in backups.iter().skip(3) {
                // Prune only after verified canonical replacement. A pruning failure is harmless.
                let _ = fs::remove_file(self.root.join(format!("{slot}-{}.json", backup.id)));
            }
            self.checkpoint("after_rotation")?;
            self.read_inner(slot)
        })();
        // Only this transaction's candidate, never canonical or a previous generation.
        if temp.exists() {
            let _ = fs::remove_file(temp);
        }
        result
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn project(label: &str) -> String {
        serde_json::json!([{"id":"world","projectName":label,"config":{},"summary":{}}]).to_string()
    }
    fn store() -> (tempfile::TempDir, DocumentStore) {
        let dir = tempfile::tempdir().unwrap();
        let store = DocumentStore::open(dir.path().join("app")).unwrap();
        (dir, store)
    }
    #[test]
    fn first_write_replace_and_stale_revision() {
        let (_dir, s) = store();
        assert!(s.read("library").unwrap().raw.is_none());
        let a = s.write("library", &project("A"), None).unwrap();
        assert!(s
            .write("library", &project("bad"), None)
            .unwrap_err()
            .contains("REVISION_CONFLICT"));
        let b = s
            .write("library", &project("B"), a.revision.as_deref())
            .unwrap();
        assert_eq!(b.backups.len(), 1);
        assert_eq!(b.backups[0].raw, project("A"));
    }
    #[test]
    fn failures_preserve_old_or_committed_generation() {
        for point in [
            "before_temp",
            "after_temp",
            "after_backup",
            "after_replace",
            "after_readback",
            "after_rotation",
        ] {
            let (_dir, mut s) = store();
            let a = s.write("library", &project("A"), None).unwrap();
            s.fault = Some(point);
            assert!(s
                .write("library", &project("B"), a.revision.as_deref())
                .is_err());
            let record = s.read("library").unwrap();
            assert!(record.problem.is_none());
            assert!([project("A"), project("B")].contains(&record.raw.unwrap()));
            if point.starts_with("after_") && !["after_temp", "after_backup"].contains(&point) {
                assert!(record.backups.iter().any(|b| b.raw == project("A")));
            }
        }
    }
    #[test]
    fn missing_and_corrupt_canonical_need_explicit_restore() {
        for corrupt in [true, false] {
            let (_dir, s) = store();
            let a = s.write("library", &project("A"), None).unwrap();
            let b = s
                .write("library", &project("B"), a.revision.as_deref())
                .unwrap();
            if corrupt {
                fs::write(s.path("library"), b"{broken").unwrap();
            } else {
                fs::remove_file(s.path("library")).unwrap();
            }
            let record = s.read("library").unwrap();
            assert!(record.problem.is_some());
            assert!(s
                .write("library", &project("C"), record.revision.as_deref())
                .unwrap_err()
                .contains("RECOVERY_REQUIRED"));
            let restored = s
                .restore("library", &b.backups[0].id, record.revision.as_deref())
                .unwrap();
            assert_eq!(restored.raw.unwrap(), project("A"));
        }
    }
    #[test]
    fn reads_do_not_rewrite_corrupt_backups() {
        let (_dir, s) = store();
        let a = s.write("library", &project("A"), None).unwrap();
        let b = s
            .write("library", &project("B"), a.revision.as_deref())
            .unwrap();
        let backup = s.root.join(format!("library-{}.json", b.backups[0].id));
        fs::write(&backup, b"corrupt").unwrap();
        fs::write(s.path("library"), b"corrupt").unwrap();
        let record = s.read("library").unwrap();
        assert!(record.problem.is_some());
        assert!(record.backups.is_empty());
        assert_eq!(fs::read(backup).unwrap(), b"corrupt");
    }
    #[test]
    fn damaged_named_backup_cannot_satisfy_previous_generation_requirement() {
        let (_dir, s) = store();
        let first = s.write("library", &project("A"), None).unwrap();
        let path = s
            .root
            .join(format!("library-{}.json", first.revision.as_ref().unwrap()));
        fs::write(&path, b"corrupt").unwrap();
        assert!(s
            .write("library", &project("B"), first.revision.as_deref())
            .is_err());
        assert_eq!(s.read("library").unwrap().raw.unwrap(), project("A"));
        fs::remove_file(s.path("library")).unwrap();
        let missing = s.read("library").unwrap();
        assert!(missing.problem.is_some());
        assert!(s.write("library", &project("C"), None).is_err());
        assert_eq!(fs::read(path).unwrap(), b"corrupt");
    }
    #[test]
    fn recovery_discard_is_explicit_and_revision_checked() {
        let (_dir, s) = store();
        let a = s.write("recovery", "{\"version\":1}", None).unwrap();
        assert!(s.discard_recovery(None).is_err());
        let cleared = s.discard_recovery(a.revision.as_deref()).unwrap();
        assert_eq!(cleared.raw.as_deref(), Some("null"));
        assert_eq!(cleared.backups[0].raw, "{\"version\":1}");
    }
    #[test]
    fn generations_are_bounded_and_process_lock_is_exclusive() {
        let (_dir, s) = store();
        assert!(DocumentStore::open(s.root.clone()).is_err());
        let mut revision = None;
        for i in 0..8 {
            revision = s
                .write("library", &project(&i.to_string()), revision.as_deref())
                .unwrap()
                .revision;
        }
        assert!(s.read("library").unwrap().backups.len() <= 3);
        assert!(s.read("../../outside").is_err());
        assert!(public_slot("recent").is_err());
    }
    #[cfg(windows)]
    #[test]
    fn windows_sharing_violation_preserves_previous_generation() {
        use std::os::windows::fs::OpenOptionsExt;
        let (_dir, s) = store();
        let a = s.write("library", &project("A"), None).unwrap();
        let locked = OpenOptions::new()
            .read(true)
            .share_mode(0)
            .open(s.path("library"))
            .unwrap();
        assert!(s
            .write("library", &project("B"), a.revision.as_deref())
            .is_err());
        drop(locked);
        assert_eq!(s.read("library").unwrap().raw.unwrap(), project("A"));
    }
    #[test]
    fn bounds_invalid_json_and_invalid_roots() {
        let (dir, s) = store();
        assert!(s.write("library", "{}", None).is_err());
        assert!(s.write("library", "[", None).is_err());
        assert!(s.write("settings", &"x".repeat(65_537), None).is_err());
        let file = dir.path().join("file");
        fs::write(&file, "x").unwrap();
        assert!(DocumentStore::open(file).is_err());
        assert!(DocumentStore::open(dir.path().join("missing/child")).is_err());
    }
}
