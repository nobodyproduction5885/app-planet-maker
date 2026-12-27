fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "app_info",
            "store_read",
            "store_write",
            "store_restore",
            "recovery_discard",
            "file_open",
            "file_export",
            "recent_files",
            "take_drop",
            "finish_close",
        ]),
    ))
    .expect("Unable to build application permissions");
}
