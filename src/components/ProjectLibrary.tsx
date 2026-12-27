"use client";

import { useEffect, useState } from "react";
import type { PersistedWorldProject } from "../lib/worldgen/schema";

export type ProjectSaveStatus = {
  kind: "idle" | "saving" | "saved" | "error";
  message: string;
};

type Props = {
  backend?: "browser" | "desktop";
  projects: PersistedWorldProject[];
  activeProjectId: string | null;
  canSave: boolean;
  status: ProjectSaveStatus;
  onSave: () => void;
  onReload?: () => void;
  onNew: () => void;
  onOpen: (project: PersistedWorldProject) => void;
  onRename: (project: PersistedWorldProject, name: string) => void;
  onDuplicate: (project: PersistedWorldProject) => void;
  onDelete: (project: PersistedWorldProject) => void;
};

type ProjectRowProps = Pick<
  Props,
  "activeProjectId" | "onOpen" | "onRename" | "onDuplicate" | "onDelete"
> & {
  project: PersistedWorldProject;
  accessibleProjectName: string;
};

function formatUpdatedAt(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(date);
}

function ProjectRow({
  project,
  accessibleProjectName,
  activeProjectId,
  onOpen,
  onRename,
  onDuplicate,
  onDelete
}: ProjectRowProps) {
  const [name, setName] = useState(project.projectName);
  const inputId = `project-name-${project.id}`;
  const isActive = activeProjectId === project.id;

  useEffect(() => {
    setName(project.projectName);
  }, [project.projectName]);

  return (
    <li className={`project-row ${isActive ? "project-row--active" : ""}`}>
      <div className="project-row-header">
        <div>
          <p className="project-row-title">
            {project.projectName}
            {isActive ? <span className="tag">open</span> : null}
          </p>
          <p className="project-row-meta">
            Updated {formatUpdatedAt(project.updatedAt)} · seed {project.generation.seed}
          </p>
        </div>
        <button
          type="button"
          className="button-primary"
          onClick={() => onOpen(project)}
          aria-label={`Open ${accessibleProjectName}`}
        >
          Open
        </button>
      </div>

      <div className="project-row-actions">
        <label htmlFor={inputId} className="sr-only">
          Project name for {accessibleProjectName}
        </label>
        <input
          id={inputId}
          className="input"
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={100}
        />
        <button
          type="button"
          className="button-secondary"
          onClick={() => onRename(project, name)}
          disabled={name.trim().length === 0 || name.trim() === project.projectName}
          aria-label={`Rename ${accessibleProjectName}`}
        >
          Rename
        </button>
        <button
          type="button"
          className="button-secondary"
          onClick={() => onDuplicate(project)}
          aria-label={`Duplicate ${accessibleProjectName}`}
        >
          Duplicate
        </button>
        <button
          type="button"
          className="button-danger"
          onClick={() => onDelete(project)}
          aria-label={`Delete ${accessibleProjectName}`}
        >
          Delete
        </button>
      </div>
    </li>
  );
}

export function ProjectLibrary({
  backend = "browser",
  projects,
  activeProjectId,
  canSave,
  status,
  onSave,
  onReload,
  onNew,
  onOpen,
  onRename,
  onDuplicate,
  onDelete
}: Props) {
  const projectNameCounts = new Map<string, number>();
  projects.forEach((project) => {
    projectNameCounts.set(
      project.projectName,
      (projectNameCounts.get(project.projectName) ?? 0) + 1
    );
  });

  return (
    <section className="card project-library" aria-labelledby="project-library-heading">
      <div className="card-header project-library-header">
        <div>
          <h2 className="card-title" id="project-library-heading">
            Local projects
          </h2>
          <p className="card-subtitle">
            Saved only {backend === "desktop" ? "on this device" : "in this browser"}. No account,
            network connection, or API key is used.
          </p>
        </div>
        <div className="project-library-primary-actions">
          {onReload ? (
            <button type="button" className="button-secondary" onClick={onReload}>
              Reload library
            </button>
          ) : null}
          <button type="button" className="button-secondary" onClick={onNew}>
            New project
          </button>
          <button
            type="button"
            className="button-primary"
            onClick={onSave}
            disabled={!canSave || status.kind === "saving"}
          >
            {activeProjectId ? "Save changes" : "Save project"}
          </button>
        </div>
      </div>

      <p
        className={`project-status project-status--${status.kind}`}
        role={status.kind === "error" ? "alert" : "status"}
        aria-live={status.kind === "error" ? "assertive" : "polite"}
      >
        {status.message}
      </p>

      {projects.length === 0 ? (
        <p className="project-library-empty">
          Generate a world, then select <strong>Save project</strong> to keep it across browser
          restarts.
        </p>
      ) : (
        <ul className="project-list">
          {projects.map((project, index) => {
            const hasDuplicateName = (projectNameCounts.get(project.projectName) ?? 0) > 1;
            const accessibleProjectName = hasDuplicateName
              ? `${project.projectName}, project ${index + 1} of ${projects.length}`
              : project.projectName;

            return (
              <ProjectRow
                key={project.id}
                project={project}
                accessibleProjectName={accessibleProjectName}
                activeProjectId={activeProjectId}
                onOpen={onOpen}
                onRename={onRename}
                onDuplicate={onDuplicate}
                onDelete={onDelete}
              />
            );
          })}
        </ul>
      )}
    </section>
  );
}
