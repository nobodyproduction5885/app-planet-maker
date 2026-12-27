"use client";
import { useEffect, useRef, useState } from "react";
import type { RawStoragePort } from "../platform/storage";
import { parseRecovery, RecoveryQueue, type RecoveryEnvelope } from "./recovery";

export function useWorkspaceRecovery(
  port: RawStoragePort,
  envelope: RecoveryEnvelope | null,
  dirty: boolean
) {
  const [pending, setPending] = useState<RecoveryEnvelope | null>(null);
  const [error, setError] = useState("");
  const [backupId, setBackupId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState("Loading local recovery…");
  const revision = useRef<string | null>(null);
  const latest = useRef(envelope);
  latest.current = envelope;
  const [queue] = useState(
    () =>
      new RecoveryQueue(async (raw) => {
        let written;
        try {
          written = await port.write("recovery", raw, revision.current);
        } catch (failure) {
          const actual = await port.read("recovery");
          if (actual.problem || actual.raw !== raw) throw failure;
          written = actual;
        }
        if (written.raw !== raw || written.problem)
          throw new Error("Recovery write could not be verified.");
        revision.current = written.revision;
      })
  );
  useEffect(() => {
    let active = true;
    void port
      .read("recovery")
      .then((record) => {
        if (!active) return;
        revision.current = record.revision;
        let recovered: RecoveryEnvelope | null;
        try {
          if (record.problem) throw new Error("CORRUPT");
          recovered = parseRecovery(record.raw);
        } catch {
          const previous = record.backups.flatMap((backup) => {
            try {
              const value = parseRecovery(backup.raw);
              return value ? [{ id: backup.id, value }] : [];
            } catch {
              return [];
            }
          })[0];
          if (!previous || !port.restore) throw new Error("RECOVERY_UNAVAILABLE");
          recovered = previous.value;
          setBackupId(previous.id);
        }
        setPending(recovered);
        setReady(!recovered);
        setStatus(recovered ? "Recovery is available for review." : "No pending recovery.");
      })
      .catch(() => {
        if (active) {
          setError(
            "Local recovery could not be read or validated. Preserve it or explicitly discard it before writing new recovery."
          );
          setStatus("Recovery unavailable.");
        }
      });
    return () => {
      active = false;
    };
  }, [port]);
  useEffect(() => {
    if (!ready || !envelope) return;
    queue.reserve(envelope.workspaceId, envelope.captureRevision);
    if (!dirty) {
      void queue
        .clear(envelope.workspaceId, envelope.captureRevision)
        .then(() => setStatus("Accepted work is saved."))
        .catch(() => setStatus("Recovery could not be cleared; saved projects remain intact."));
      return;
    }
    setStatus("Recovery pending…");
    const timer = setTimeout(() => {
      void queue
        .capture(envelope)
        .then(() => setStatus("Working recovery kept locally. Apply and Save remain explicit."))
        .catch(() =>
          setStatus(
            "Recovery could not be written. Keep this workspace open and save a portable backup."
          )
        );
    }, 350);
    return () => clearTimeout(timer);
  }, [dirty, envelope, queue, ready]);
  return {
    pending,
    error,
    status,
    fromBackup: backupId !== null,
    restore: async () => {
      const value = pending;
      if (backupId) {
        if (!port.restore || !value) throw new Error("Recovery backup is unavailable.");
        const restored = await port.restore("recovery", backupId, revision.current);
        if (
          restored.problem ||
          JSON.stringify(parseRecovery(restored.raw)) !== JSON.stringify(value)
        )
          throw new Error("Recovery restore could not be verified.");
        revision.current = restored.revision;
        setBackupId(null);
      }
      setPending(null);
      setReady(true);
      return value;
    },
    async discard() {
      const target = pending ?? latest.current;
      const workspace = target?.workspaceId ?? "discard-corrupt";
      const capture = target?.captureRevision ?? 0;
      queue.reserve(workspace, capture);
      await queue.clear(workspace, capture);
      setPending(null);
      setError("");
      setBackupId(null);
      setReady(true);
      setStatus("Recovery discarded.");
    },
    async clearCurrent() {
      const value = latest.current;
      if (value) await queue.clear(value.workspaceId, value.captureRevision);
    },
    async flush() {
      const value = latest.current;
      if (ready && dirty && value) await queue.capture(value);
      await queue.flush();
    }
  };
}
