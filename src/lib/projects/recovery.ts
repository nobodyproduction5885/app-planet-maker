import { createPersistedProject, migrateStoredProject } from "./localProjectStore";
import { validateEditorDrafts, type EditorDrafts } from "./editorDrafts";
import type { WorldProjectSnapshot } from "../worldgen/schema";

export const MAX_RECOVERY_BYTES = 12 * 1024 * 1024;
export type RecoveryEnvelope = {
  version: 1;
  workspaceId: string;
  projectId: string | null;
  baseRevision: string | null;
  captureRevision: number;
  capturedAt: string;
  snapshot: WorldProjectSnapshot;
  drafts: EditorDrafts;
};

export function parseRecovery(raw: string | null): RecoveryEnvelope | null {
  if (raw === null || raw === "null") return null;
  if (new TextEncoder().encode(raw).length > MAX_RECOVERY_BYTES)
    throw new Error("Recovery exceeds the supported size.");
  const value = JSON.parse(raw) as RecoveryEnvelope;
  if (
    !value ||
    value.version !== 1 ||
    Object.keys(value).some(
      (key) =>
        ![
          "version",
          "workspaceId",
          "projectId",
          "baseRevision",
          "captureRevision",
          "capturedAt",
          "snapshot",
          "drafts"
        ].includes(key)
    ) ||
    !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value.workspaceId) ||
    !(
      value.projectId === null ||
      (typeof value.projectId === "string" &&
        /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value.projectId))
    ) ||
    !(
      value.baseRevision === null ||
      (typeof value.baseRevision === "string" && value.baseRevision.length <= 128)
    ) ||
    !Number.isSafeInteger(value.captureRevision) ||
    value.captureRevision < 0 ||
    typeof value.capturedAt !== "string" ||
    !Number.isFinite(Date.parse(value.capturedAt)) ||
    new Date(value.capturedAt).toISOString() !== value.capturedAt ||
    !validateEditorDrafts(value.drafts) ||
    !value.snapshot
  )
    throw new Error("Recovery has an unsupported shape.");
  const project = createPersistedProject(value.snapshot, {
    id: value.projectId ?? value.workspaceId,
    now: value.capturedAt
  });
  if (!migrateStoredProject(project)) throw new Error("Recovery contains invalid accepted data.");
  return value;
}

/** Serial ordering plus capture checks stop delayed writes or clears overtaking newer work. */
export class RecoveryQueue {
  private tail: Promise<unknown> = Promise.resolve();
  private latest: { workspaceId: string; revision: number } | null = null;
  constructor(private readonly write: (raw: string) => Promise<void>) {}
  reserve(workspaceId: string, revision: number) {
    this.latest = { workspaceId, revision };
  }
  capture(envelope: RecoveryEnvelope): Promise<void> {
    const copy = structuredClone(envelope);
    if (
      this.latest &&
      (this.latest.workspaceId !== copy.workspaceId || this.latest.revision > copy.captureRevision)
    )
      return Promise.resolve();
    this.latest = { workspaceId: copy.workspaceId, revision: copy.captureRevision };
    const raw = JSON.stringify(copy);
    parseRecovery(raw);
    const next = this.tail
      .catch(() => {})
      .then(async () => {
        if (
          this.latest?.workspaceId !== copy.workspaceId ||
          this.latest.revision !== copy.captureRevision
        )
          return;
        await this.write(raw);
      });
    this.tail = next;
    return next;
  }
  clear(workspaceId: string, revision: number): Promise<void> {
    const next = this.tail
      .catch(() => {})
      .then(async () => {
        if (this.latest?.workspaceId !== workspaceId || this.latest.revision !== revision) return;
        await this.write("null");
        if (this.latest?.workspaceId === workspaceId && this.latest.revision === revision)
          this.latest = null;
      });
    this.tail = next;
    return next;
  }
  flush(): Promise<unknown> {
    return this.tail;
  }
}
