import {
  PROJECT_STORAGE_UNAVAILABLE_ERROR,
  parseStoredProjects,
  migrateStoredProject,
  renamePersistedProject,
  type ProjectStoreReadResult,
  type ProjectStoreWriteResult
} from "./localProjectStore";
import type { PersistedWorldProject } from "../worldgen/schema";
import { storageError, type RawRecord, type RawStoragePort } from "../platform/storage";

export class AsyncProjectStore {
  private revision: string | null | undefined;
  private queue: Promise<unknown> = Promise.resolve();
  constructor(readonly port: RawStoragePort) {}
  private enqueue<T>(run: () => Promise<T>): Promise<T> {
    const pending = this.queue.catch(() => {}).then(run);
    this.queue = pending;
    return pending;
  }
  get currentRevision() {
    return this.revision ?? null;
  }
  private validate(record: RawRecord): ProjectStoreReadResult {
    if (record.problem)
      return {
        ok: false,
        projects: [],
        error:
          "The saved library needs recovery. Preview a valid previous generation before restoring it."
      };
    return parseStoredProjects(record.raw, this.port.maxLibraryBytes);
  }
  read(): Promise<ProjectStoreReadResult & { backups?: RawRecord["backups"] }> {
    return this.enqueue(() => this.readCurrent());
  }
  private async readCurrent(): Promise<
    ProjectStoreReadResult & { backups?: RawRecord["backups"] }
  > {
    try {
      const record = await this.port.read("library");
      this.revision = record.revision;
      return {
        ...this.validate(record),
        backups: record.backups.filter((backup) => {
          const result = parseStoredProjects(backup.raw, this.port.maxLibraryBytes);
          return result.ok && result.warnings.length === 0;
        })
      };
    } catch {
      return {
        ok: false,
        projects: [],
        error:
          this.port.kind === "browser"
            ? PROJECT_STORAGE_UNAVAILABLE_ERROR
            : "Planet Maker could not read local projects. The current working state remains available."
      };
    }
  }
  save(project: PersistedWorldProject): Promise<ProjectStoreWriteResult> {
    if (!migrateStoredProject(project))
      return Promise.resolve({
        ok: false,
        error: "The current project data is invalid and was not saved."
      });
    const copy = structuredClone(project);
    return this.mutate((projects) => [...projects.filter((p) => p.id !== copy.id), copy]);
  }
  rename(id: string, name: string): Promise<ProjectStoreWriteResult> {
    return this.mutate((projects) => {
      if (!projects.some((project) => project.id === id)) throw new Error("PROJECT_MISSING");
      return projects.map((project) =>
        project.id === id ? renamePersistedProject(project, name) : project
      );
    });
  }
  delete(id: string): Promise<ProjectStoreWriteResult> {
    return this.mutate((projects) => projects.filter((p) => p.id !== id));
  }
  private mutate(
    change: (projects: PersistedWorldProject[]) => PersistedWorldProject[]
  ): Promise<ProjectStoreWriteResult> {
    return this.enqueue(async (): Promise<ProjectStoreWriteResult> => {
      try {
        const record = await this.port.read("library");
        const existing = this.validate(record);
        if (!existing.ok) return existing;
        if (existing.warnings.length)
          return {
            ok: false,
            error:
              "Saved project data contains invalid or duplicate records. No local data was rewritten."
          };
        const result = parseStoredProjects(
          JSON.stringify(change(existing.projects)),
          this.port.maxLibraryBytes
        );
        if (!result.ok || result.warnings.length)
          return {
            ok: false,
            error:
              "The current project data is invalid or exceeds the supported size and was not saved."
          };
        if (this.revision === undefined || record.revision !== this.revision)
          throw new Error("REVISION_CONFLICT");
        const raw = JSON.stringify(result.projects);
        let written: RawRecord;
        try {
          written = await this.port.write("library", raw, record.revision);
        } catch (error) {
          // An acknowledgement can fail after replacement. Reconcile the exact candidate.
          const actual = await this.port.read("library");
          if (actual.problem || actual.raw !== raw) throw error;
          written = actual;
        }
        const checked = this.validate(written);
        if (!checked.ok || checked.warnings.length || written.raw !== raw)
          throw new Error("READBACK_FAILED");
        this.revision = written.revision;
        return { ok: true, projects: checked.projects };
      } catch (error) {
        return { ok: false, error: storageError(error) };
      }
    });
  }
  restore(backupId: string): Promise<ProjectStoreReadResult> {
    return this.enqueue(async () => {
      try {
        const record = await this.port.read("library");
        if (record.revision !== this.revision) throw new Error("REVISION_CONFLICT");
        const backup = record.backups.find((b) => b.id === backupId);
        if (!backup || !this.port.restore) throw new Error("RECOVERY_REQUIRED");
        const valid = parseStoredProjects(backup.raw, this.port.maxLibraryBytes);
        if (!valid.ok || valid.warnings.length) throw new Error("RECOVERY_REQUIRED");
        await this.port.restore("library", backupId, record.revision);
        return this.readCurrent();
      } catch (error) {
        return { ok: false, projects: [], error: storageError(error) };
      }
    });
  }
}
