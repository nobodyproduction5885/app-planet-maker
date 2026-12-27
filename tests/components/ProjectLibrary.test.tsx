import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ProjectLibrary } from "@/components/ProjectLibrary";
import { createPersistedProject } from "@/lib/projects/localProjectStore";
import { defaultPlanetConfig, generateWorldSummary } from "@/lib/worldgen/presets";
import {
  WORLD_SCHEMA_VERSION,
  createEmptyWorldSpatial,
  type WorldProjectSnapshot
} from "@/lib/worldgen/schema";
import { createInitialStudioState } from "@/lib/worldstudio/snapshots";
import type { WorldAcceptedState } from "@/lib/worldstudio/types";

const accepted: WorldAcceptedState = {
  projectName: "Shared Label",
  config: defaultPlanetConfig,
  generation: {
    seed: "shared-seed",
    schemaVersion: WORLD_SCHEMA_VERSION
  },
  summary: generateWorldSummary(defaultPlanetConfig, "shared-seed"),
  spatial: createEmptyWorldSpatial(),
  assetBindings: []
};
const snapshot: WorldProjectSnapshot = {
  ...accepted,
  worldStudio: createInitialStudioState(accepted, "2026-07-26T09:00:00.000Z")
};

describe("ProjectLibrary", () => {
  it("disambiguates controls when two projects share the same label", () => {
    const first = createPersistedProject(snapshot, {
      id: "project-a",
      now: "2026-07-26T10:00:00.000Z"
    });
    const second = createPersistedProject(snapshot, {
      id: "project-b",
      now: "2026-07-27T10:00:00.000Z"
    });

    render(
      <ProjectLibrary
        projects={[first, second]}
        activeProjectId={null}
        canSave={false}
        status={{ kind: "idle", message: "Two projects loaded." }}
        onSave={vi.fn()}
        onNew={vi.fn()}
        onOpen={vi.fn()}
        onRename={vi.fn()}
        onDuplicate={vi.fn()}
        onDelete={vi.fn()}
      />
    );

    expect(
      screen.getByRole("button", { name: "Open Shared Label, project 1 of 2" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Open Shared Label, project 2 of 2" })
    ).toBeInTheDocument();

    for (const position of [1, 2]) {
      expect(
        screen.getByRole("textbox", {
          name: `Project name for Shared Label, project ${position} of 2`
        })
      ).toBeInTheDocument();

      for (const action of ["Rename", "Duplicate", "Delete"]) {
        expect(
          screen.getByRole("button", {
            name: `${action} Shared Label, project ${position} of 2`
          })
        ).toBeInTheDocument();
      }
    }
  });

  it("keeps controls for unique labels concise", () => {
    const project = createPersistedProject(snapshot, {
      id: "project-a",
      now: "2026-07-26T10:00:00.000Z"
    });

    render(
      <ProjectLibrary
        projects={[project]}
        activeProjectId={null}
        canSave={false}
        status={{ kind: "idle", message: "One project loaded." }}
        onSave={vi.fn()}
        onNew={vi.fn()}
        onOpen={vi.fn()}
        onRename={vi.fn()}
        onDuplicate={vi.fn()}
        onDelete={vi.fn()}
      />
    );

    expect(screen.getByRole("button", { name: "Open Shared Label" })).toBeInTheDocument();
    expect(
      screen.getByRole("textbox", { name: "Project name for Shared Label" })
    ).toBeInTheDocument();

    for (const action of ["Rename", "Duplicate", "Delete"]) {
      expect(screen.getByRole("button", { name: `${action} Shared Label` })).toBeInTheDocument();
    }
  });

  it("disables saving while the polite saving status is being announced", () => {
    const onSave = vi.fn();

    render(
      <ProjectLibrary
        projects={[]}
        activeProjectId={null}
        canSave
        status={{ kind: "saving", message: "Saving project locally…" }}
        onSave={onSave}
        onNew={vi.fn()}
        onOpen={vi.fn()}
        onRename={vi.fn()}
        onDuplicate={vi.fn()}
        onDelete={vi.fn()}
      />
    );

    const saveButton = screen.getByRole("button", { name: "Save project" });
    expect(saveButton).toBeDisabled();
    fireEvent.click(saveButton);
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("Saving project locally…");
  });
});
