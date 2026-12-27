import { sha256Hex } from "../export/packageEntries";
import { PROJECT_STORAGE_KEY, getBrowserProjectStorage } from "../projects/localProjectStore";

export type StorageSlot = "library" | "recovery" | "settings";
export type RawBackup = { id: string; raw: string; revision: string };
export type RawRecord = {
  raw: string | null;
  revision: string | null;
  backups: RawBackup[];
  problem?: string | null;
};
export interface RawStoragePort {
  kind: "browser" | "desktop";
  maxLibraryBytes: number;
  read(slot: StorageSlot): Promise<RawRecord>;
  write(slot: StorageSlot, raw: string, expected: string | null): Promise<RawRecord>;
  restore?(slot: StorageSlot, backupId: string, expected: string | null): Promise<RawRecord>;
}
const keys: Record<StorageSlot, string> = {
  library: PROJECT_STORAGE_KEY,
  recovery: "planet-maker.recovery.v1",
  settings: "planet-maker.settings.v1"
};
export const isDesktop = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
export async function nativeInvoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(command, args);
}

export function browserStoragePort(): RawStoragePort {
  const read = async (slot: StorageSlot): Promise<RawRecord> => {
    const storage = getBrowserProjectStorage();
    if (!storage) throw new Error("Storage is unavailable in this browser.");
    const raw = storage.getItem(keys[slot]);
    return { raw, revision: raw === null ? null : await sha256Hex(raw), backups: [] };
  };
  return {
    kind: "browser",
    maxLibraryBytes: 5_000_000,
    read,
    async write(slot, raw, expected) {
      const write = async () => {
        const storage = getBrowserProjectStorage();
        if (!storage) throw new Error("Storage is unavailable in this browser.");
        const limit = slot === "settings" ? 65_536 : 5_000_000;
        if (new TextEncoder().encode(raw).length > limit)
          throw new Error("Local data exceeds this browser's supported size.");
        const before = storage.getItem(keys[slot]);
        const revision = before === null ? null : await sha256Hex(before);
        const nextRevision = await sha256Hex(raw);
        // Check again after digest awaits, immediately before the synchronous write.
        if (revision !== expected || storage.getItem(keys[slot]) !== before)
          throw new Error(
            "REVISION_CONFLICT: Local data changed in another session. Reopen it before saving."
          );
        storage.setItem(keys[slot], raw);
        return { raw, revision: nextRevision, backups: [] };
      };
      if (typeof navigator !== "undefined" && navigator.locks)
        return navigator.locks.request(keys[slot], write);
      return write();
    }
  };
}
export function checkedStorageRecord(value: unknown, maxBytes: number): RawRecord {
  if (!value || typeof value !== "object") throw new Error("INVALID_RECORD");
  const record = value as RawRecord;
  const revision = (v: unknown) =>
    v === null || (typeof v === "string" && /^[a-f0-9]{64}$/.test(v));
  const raw = (v: unknown) =>
    v === null || (typeof v === "string" && new TextEncoder().encode(v).length <= maxBytes);
  if (
    !raw(record.raw) ||
    !revision(record.revision) ||
    !Array.isArray(record.backups) ||
    record.backups.length > 32 ||
    (record.problem != null && !["CORRUPT", "MISSING_WITH_BACKUPS"].includes(record.problem)) ||
    record.backups.some(
      (b) =>
        !b ||
        typeof b.id !== "string" ||
        !/^[a-f0-9]{64}$/.test(b.id) ||
        !revision(b.revision) ||
        b.revision === null ||
        typeof b.raw !== "string" ||
        !raw(b.raw)
    )
  )
    throw new Error("INVALID_RECORD");
  return record;
}
const nativeRecord = async (slot: StorageSlot, command: string, args: Record<string, unknown>) =>
  checkedStorageRecord(
    await nativeInvoke(command, args),
    slot === "library" ? 50_000_000 : slot === "recovery" ? 12 * 1024 * 1024 : 65_536
  );

export function platformStoragePort(): RawStoragePort {
  return isDesktop()
    ? {
        kind: "desktop",
        maxLibraryBytes: 50_000_000,
        read: (slot) => nativeRecord(slot, "store_read", { slot }),
        write: (slot, raw, expected) =>
          slot === "recovery" && raw === "null"
            ? nativeRecord(slot, "recovery_discard", { expected })
            : nativeRecord(slot, "store_write", { slot, raw, expected }),
        restore: (slot, backupId, expected) =>
          nativeRecord(slot, "store_restore", { slot, backupId, expected })
      }
    : browserStoragePort();
}

export function storageError(error: unknown): string {
  const code = String(error instanceof Error ? error.message : error);
  if (code.includes("PROJECT_MISSING"))
    return "This saved project was removed. Reload the library; the working copy remains open.";
  if (code.includes("REVISION_CONFLICT"))
    return "Local data changed in another session. Reload the library before saving; this working copy remains open.";
  if (code.includes("RECOVERY_REQUIRED"))
    return "The saved library needs recovery. Preview a valid previous generation before restoring it.";
  if (code.includes("UNAUTHORIZED") || code.includes("UNSAFE_PATH"))
    return "This file operation was not authorized. Select a regular local file with the native dialog.";
  if (code.includes("TOO_LARGE")) return "Local data exceeds the supported size.";
  return "Planet Maker could not save local projects. The current in-memory draft is still open. Retry after checking available disk space and access.";
}
