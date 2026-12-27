"use client";

import type { WorldStudioPanel } from "../lib/worldstudio/workspaceModel";

export type WorldStudioHeaderProps = {
  projectName: string;
  seed: string;
  saved: boolean;
  onSave: () => void;
  onPortableImport?: () => void;
  onOpenCommands: () => void;
};

export function WorldStudioHeader({
  projectName,
  seed,
  saved,
  onSave,
  onPortableImport,
  onOpenCommands
}: WorldStudioHeaderProps) {
  return (
    <header className="world-studio-workspace__header">
      <div>
        <p className="world-studio-kicker">Planet Maker local workspace</p>
        <h2 id="world-studio-heading" tabIndex={-1}>
          World Studio
        </h2>
        <p>
          Project {projectName} · reproducible seed {seed}
        </p>
      </div>
      <div className="world-studio-workspace__header-actions">
        <span
          className={saved ? "studio-save-state studio-save-state--saved" : "studio-save-state"}
        >
          {saved ? "Saved locally" : "Unsaved changes"}
        </span>
        <button type="button" className="button-primary" onClick={onSave}>
          Save locally
        </button>
        {onPortableImport ? (
          <button type="button" className="button-secondary" onClick={onPortableImport}>
            Open portable world
          </button>
        ) : null}
        <button
          type="button"
          className="button-secondary"
          aria-keyshortcuts="Control+F2"
          onClick={onOpenCommands}
        >
          Commands <kbd>Ctrl+F2</kbd>
        </button>
      </div>
    </header>
  );
}

const NAV_ITEMS: ReadonlyArray<readonly [WorldStudioPanel, string]> = [
  ["dashboard", "Accepted world"],
  ["history", "Snapshots & branches"],
  ["spark", "World Spark"],
  ["discovery", "Discovery deck"],
  ["questions", "Open questions"],
  ["coherence", "Coherence review"],
  ["ideas", "Alternatives & What-if"],
  ["outputs", "Outputs"]
];

export type WorldStudioNavigationProps = {
  panel: WorldStudioPanel;
  onSelect: (panel: WorldStudioPanel) => void;
};

export function WorldStudioNavigation({ panel, onSelect }: WorldStudioNavigationProps) {
  return (
    <nav className="world-studio-workspace__nav" aria-label="World Studio tools">
      {NAV_ITEMS.map(([id, label]) => (
        <button
          type="button"
          key={id}
          className={panel === id ? "studio-nav-item studio-nav-item--active" : "studio-nav-item"}
          aria-current={panel === id ? "page" : undefined}
          onFocus={(event) =>
            event.currentTarget.scrollIntoView?.({ block: "nearest", inline: "nearest" })
          }
          onClick={() => onSelect(id)}
        >
          {label}
        </button>
      ))}
    </nav>
  );
}
