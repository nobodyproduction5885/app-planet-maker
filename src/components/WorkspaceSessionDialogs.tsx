"use client";

import type { RecoveryEnvelope } from "../lib/projects/recovery";
import { WorldStudioDialog } from "./WorldStudioDialog";

export type WorkspaceSessionDialogsProps = {
  pendingTransitionLabel: string | null;
  disableSaveAndContinue: boolean;
  recoveryPending: RecoveryEnvelope | null;
  recoveryFromBackup: boolean;
  libraryRevision: string | null;
  onKeepEditing: () => void;
  onSaveAndContinue: () => void;
  onDiscardWorkingChanges: () => void;
  onRestoreRecovery: () => void;
  onDiscardRecovery: () => void;
};

/**
 * Presentation-only lifecycle dialogs. The parent retains all authority to
 * persist, discard, recover, or change the accepted working session.
 */
export function WorkspaceSessionDialogs({
  pendingTransitionLabel,
  disableSaveAndContinue,
  recoveryPending,
  recoveryFromBackup,
  libraryRevision,
  onKeepEditing,
  onSaveAndContinue,
  onDiscardWorkingChanges,
  onRestoreRecovery,
  onDiscardRecovery
}: WorkspaceSessionDialogsProps) {
  return (
    <>
      {pendingTransitionLabel !== null ? (
        <WorldStudioDialog labelledBy="unsaved-transition-title" onClose={onKeepEditing}>
          <h2 id="unsaved-transition-title">{pendingTransitionLabel}?</h2>
          <p>
            This workspace contains unsaved accepted work, unapplied drafts, changed generation
            inputs, or a pending Save. Keep editing, save accepted work when ready, or explicitly
            discard it.
          </p>
          <button type="button" className="button-secondary" data-autofocus onClick={onKeepEditing}>
            Keep editing
          </button>
          <button
            type="button"
            className="button-primary"
            disabled={disableSaveAndContinue}
            onClick={onSaveAndContinue}
          >
            Save accepted work and continue
          </button>
          <button type="button" className="button-danger" onClick={onDiscardWorkingChanges}>
            Discard working changes and continue
          </button>
        </WorldStudioDialog>
      ) : null}

      {recoveryPending ? (
        <WorldStudioDialog labelledBy="recovery-title" onClose={() => {}}>
          <h2 id="recovery-title">Review local working recovery</h2>
          <p>
            {recoveryPending.snapshot.projectName} · captured {recoveryPending.capturedAt} ·{" "}
            {Object.keys(recoveryPending.drafts).length} unapplied section draft(s).
          </p>
          <p>
            {recoveryFromBackup
              ? "The latest recovery is damaged. This validated previous generation can be restored after review. "
              : ""}
            {recoveryPending.baseRevision !== libraryRevision
              ? "The saved library changed since capture. Review this recovery as potentially stale; it will not replace saved projects."
              : "Restore opens working content only. Apply and Save remain explicit."}
          </p>
          <button
            type="button"
            className="button-primary"
            data-autofocus
            onClick={onRestoreRecovery}
          >
            Restore to working state
          </button>
          <button type="button" className="button-danger" onClick={onDiscardRecovery}>
            Discard local recovery
          </button>
        </WorldStudioDialog>
      ) : null}
    </>
  );
}
