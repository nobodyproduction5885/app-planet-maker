"use client";

import {
  WORLD_STUDIO_SECTION_KEYS,
  formatRecordedAt,
  titleCaseStudioValue
} from "../lib/worldstudio/workspaceModel";
import type { WorldAcceptedState, WorldStudioState } from "../lib/worldstudio/types";

export type WorldStudioDashboardPanelProps = {
  accepted: WorldAcceptedState;
  studio: WorldStudioState;
  saved: boolean;
  sparkOpen: boolean;
  discoveryOpen: boolean;
  activeBranchName?: string;
  openQuestions: number;
  openChallenges: number;
  lastSavedAt?: string;
  lastBackupAt?: string;
  lastPortableExportAt?: string;
  recommendedAction: string;
  onQuickSpark: () => void;
  onDiscover: () => void;
  onReviewCoherence: () => void;
  onUndo: () => void;
  onRedo: () => void;
};

export function WorldStudioDashboardPanel({
  accepted,
  studio,
  saved,
  sparkOpen,
  discoveryOpen,
  activeBranchName,
  openQuestions,
  openChallenges,
  lastSavedAt,
  lastBackupAt,
  lastPortableExportAt,
  recommendedAction,
  onQuickSpark,
  onDiscover,
  onReviewCoherence,
  onUndo,
  onRedo
}: WorldStudioDashboardPanelProps) {
  return (
    <section className="studio-panel" aria-labelledby="accepted-world-heading">
      <div className="studio-panel__heading">
        <div>
          <h2 id="accepted-world-heading">Accepted world</h2>
          <p>Review the six accepted sections and take a deliberate next action.</p>
        </div>
        <div className="studio-action-row">
          <button type="button" className="button-primary" onClick={onQuickSpark}>
            Quick Spark
          </button>
          <button type="button" className="button-secondary" onClick={onDiscover}>
            Discover
          </button>
          <button type="button" className="button-secondary" onClick={onReviewCoherence}>
            Review coherence
          </button>
        </div>
      </div>

      <dl className="studio-status-grid" aria-label="Accepted world status">
        <div>
          <dt>Draft state</dt>
          <dd>{saved ? "Saved" : "Unsaved"}</dd>
        </div>
        <div>
          <dt>Accepted sections</dt>
          <dd>{WORLD_STUDIO_SECTION_KEYS.length}</dd>
        </div>
        <div>
          <dt>Open previews</dt>
          <dd>{Number(sparkOpen) + Number(discoveryOpen)}</dd>
        </div>
        <div>
          <dt>Snapshots</dt>
          <dd>{studio.snapshots.length}</dd>
        </div>
        <div>
          <dt>Active branch</dt>
          <dd>{activeBranchName ?? "Unavailable"}</dd>
        </div>
        <div>
          <dt>Project history</dt>
          <dd>
            {studio.undoStack.length} undo · {studio.redoStack.length} redo
          </dd>
        </div>
        <div>
          <dt>Open questions</dt>
          <dd>{openQuestions}</dd>
        </div>
        <div>
          <dt>Open challenges</dt>
          <dd>{openChallenges}</dd>
        </div>
        <div>
          <dt>Backup status</dt>
          <dd>{lastBackupAt ? "Backup recorded" : "No portable backup"}</dd>
        </div>
        <div>
          <dt>Last export</dt>
          <dd>{formatRecordedAt(lastPortableExportAt, "Not recorded")}</dd>
        </div>
      </dl>

      <p className="studio-recommendation">
        <strong>Recommended next action:</strong> {recommendedAction}
      </p>

      <div className="studio-section-grid">
        {WORLD_STUDIO_SECTION_KEYS.map((key) => (
          <article key={key} className="studio-section-card">
            <h3>{titleCaseStudioValue(key)}</h3>
            <p>{accepted.summary[key].text || "No accepted text yet."}</p>
            <small>
              Revision {accepted.summary[key].revision} · {accepted.summary[key].origin}
            </small>
          </article>
        ))}
      </div>

      <div className="studio-dashboard-footer">
        <p>
          Last saved: {formatRecordedAt(lastSavedAt)}. Last backup:{" "}
          {formatRecordedAt(lastBackupAt, "none")}. Last portable export:{" "}
          {formatRecordedAt(lastPortableExportAt, "none")}.
        </p>
        <div className="studio-action-row">
          <button
            type="button"
            className="button-secondary"
            disabled={studio.undoStack.length === 0}
            onClick={onUndo}
          >
            Undo project
          </button>
          <button
            type="button"
            className="button-secondary"
            disabled={studio.redoStack.length === 0}
            onClick={onRedo}
          >
            Redo project
          </button>
        </div>
      </div>
    </section>
  );
}
