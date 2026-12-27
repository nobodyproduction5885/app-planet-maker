"use client";

import type { WorldStudioState } from "../lib/worldstudio/types";

export type WorldStudioHistoryPanelProps = {
  studio: WorldStudioState;
  snapshotName: string;
  snapshotDescription: string;
  snapshotFilter: string;
  branchName: string;
  branchDescription: string;
  onBranchNameChange: (value: string) => void;
  onBranchDescriptionChange: (value: string) => void;
  onSnapshotNameChange: (value: string) => void;
  onSnapshotDescriptionChange: (value: string) => void;
  onSnapshotFilterChange: (value: string) => void;
  onDuplicateAcceptedState: (targetSnapshotId?: string) => void;
  onCreateSnapshot: (name: string, description: string) => void;
  onReviewRestore: (snapshotId: string) => void;
  onRename: (kind: "snapshot" | "branch", id: string, name: string, description: string) => void;
  onDeleteSnapshot: (snapshotId: string, name: string) => void;
  onCreateBranch: (name: string, description: string) => void;
  onReviewSwitch: (branchId: string) => void;
  onDeleteBranch: (branchId: string, name: string) => void;
};

export function WorldStudioHistoryPanel({
  studio,
  snapshotName,
  snapshotDescription,
  snapshotFilter,
  branchName,
  branchDescription,
  onBranchNameChange,
  onBranchDescriptionChange,
  onSnapshotNameChange,
  onSnapshotDescriptionChange,
  onSnapshotFilterChange,
  onDuplicateAcceptedState,
  onCreateSnapshot,
  onReviewRestore,
  onRename,
  onDeleteSnapshot,
  onCreateBranch,
  onReviewSwitch,
  onDeleteBranch
}: WorldStudioHistoryPanelProps) {
  return (
    <section className="studio-panel" aria-labelledby="history-heading">
      <div className="studio-panel__heading">
        <div>
          <h2 id="history-heading">Snapshots &amp; branches</h2>
          <p>Named project states preserve full accepted-world and creative metadata.</p>
        </div>
        <button
          type="button"
          className="button-secondary"
          onClick={() => onDuplicateAcceptedState()}
        >
          Duplicate accepted state
        </button>
      </div>

      <div className="studio-form-row">
        <label>
          Snapshot name
          <input
            value={snapshotName}
            onChange={(event) => onSnapshotNameChange(event.target.value)}
          />
        </label>
        <label>
          Description
          <input
            value={snapshotDescription}
            onChange={(event) => onSnapshotDescriptionChange(event.target.value)}
          />
        </label>
        <button
          type="button"
          className="button-primary"
          onClick={() => onCreateSnapshot(snapshotName, snapshotDescription)}
        >
          Create snapshot
        </button>
      </div>

      <label className="studio-search-label">
        Filter snapshots
        <input
          type="search"
          value={snapshotFilter}
          onChange={(event) => onSnapshotFilterChange(event.target.value)}
        />
      </label>

      <ul className="studio-record-list">
        {studio.snapshots
          .filter((item) =>
            `${item.name} ${item.description}`.toLowerCase().includes(snapshotFilter.toLowerCase())
          )
          .map((item) => (
            <li id={`world-studio-search-target-snapshot-${item.id}`} key={item.id} tabIndex={-1}>
              <div>
                <strong>{item.name}</strong>
                <span>{item.description || "No description"}</span>
                <small>
                  Branch{" "}
                  {studio.branches.find((branch) => branch.id === item.branchId)?.name ??
                    item.branchId}{" "}
                  · reason {item.reason} · parent {item.parentSnapshotId ?? "initial root"} ·
                  created {item.createdAt}
                </small>
              </div>
              <div className="studio-action-row">
                <button
                  type="button"
                  className="button-secondary"
                  onClick={() => onReviewRestore(item.id)}
                >
                  Review restore
                </button>
                <button
                  type="button"
                  className="button-secondary"
                  onClick={() => onDuplicateAcceptedState(item.id)}
                >
                  Duplicate as project
                </button>
                <button
                  type="button"
                  className="button-secondary"
                  onClick={() => onRename("snapshot", item.id, item.name, item.description)}
                >
                  Rename
                </button>
                <button
                  type="button"
                  className="button-secondary"
                  onClick={() => onDeleteSnapshot(item.id, item.name)}
                >
                  Delete
                </button>
              </div>
            </li>
          ))}
      </ul>

      <h3>Branches</h3>
      <div className="studio-form-row">
        <label>
          Branch name
          <input value={branchName} onChange={(event) => onBranchNameChange(event.target.value)} />
        </label>
        <label>
          Branch description
          <input
            value={branchDescription}
            onChange={(event) => onBranchDescriptionChange(event.target.value)}
          />
        </label>
        <button
          type="button"
          className="button-primary"
          onClick={() => onCreateBranch(branchName, branchDescription)}
        >
          Create inactive branch
        </button>
      </div>

      <ul className="studio-record-list">
        {studio.branches.map((branch) => (
          <li id={`world-studio-search-target-branch-${branch.id}`} key={branch.id} tabIndex={-1}>
            <div>
              <strong>{branch.name}</strong>
              <span>{branch.description || "No description"}</span>
              <small>
                {branch.id === studio.activeBranchId ? "Active branch" : "Inactive branch"} · parent{" "}
                {branch.parentBranchId ?? "none"} · base {branch.baseSnapshotId} · head{" "}
                {branch.headSnapshotId}
              </small>
            </div>
            <div className="studio-action-row">
              {branch.id !== studio.activeBranchId ? (
                <button
                  type="button"
                  className="button-secondary"
                  onClick={() => onReviewSwitch(branch.id)}
                >
                  Review switch
                </button>
              ) : null}
              <button
                type="button"
                className="button-secondary"
                onClick={() => onDuplicateAcceptedState(branch.headSnapshotId)}
              >
                Duplicate as project
              </button>
              <button
                type="button"
                className="button-secondary"
                onClick={() => onRename("branch", branch.id, branch.name, branch.description)}
              >
                Rename
              </button>
              <button
                type="button"
                className="button-secondary"
                disabled={branch.isMain || branch.id === studio.activeBranchId}
                aria-describedby={`branch-delete-help-${branch.id}`}
                onClick={() => onDeleteBranch(branch.id, branch.name)}
              >
                Delete
              </button>
              {branch.isMain || branch.id === studio.activeBranchId ? (
                <small id={`branch-delete-help-${branch.id}`}>
                  Main and active branches cannot be deleted.
                </small>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
