import { describe, expect, it } from "vitest";
import { createPersistedProject } from "@/lib/projects/localProjectStore";
import {
  activeWorkspaceHeadSnapshotId,
  createAcceptedWorkspaceState,
  createFreshWorkspaceSnapshot,
  toWorkspaceSnapshot,
  workspaceConfigsMatch
} from "@/lib/projects/workspaceModel";
import { defaultPlanetConfig } from "@/lib/worldgen/presets";

describe("workspace model", () => {
  it("creates deterministic accepted state and a fresh Studio snapshot", () => {
    const accepted = createAcceptedWorkspaceState(
      { ...defaultPlanetConfig, name: "Workspace Test" },
      "workspace-model-seed"
    );
    const snapshot = createFreshWorkspaceSnapshot(accepted, "2026-10-06T12:00:00.000Z");

    expect(accepted.projectName).toBe("Workspace Test");
    expect(accepted.spatial).toEqual({
      regions: [],
      settlements: [],
      routes: [],
      pointsOfInterest: [],
      grid: { width: 0, height: 0, cells: [] }
    });
    expect(activeWorkspaceHeadSnapshotId(snapshot)).toBe(
      snapshot.worldStudio.branches[0]?.headSnapshotId
    );
  });

  it("creates a blank accepted world without changing the seed contract", () => {
    const accepted = createAcceptedWorkspaceState(
      { ...defaultPlanetConfig, name: "Blank Workspace" },
      "blank-workspace-seed",
      true
    );

    expect(accepted.generation.seed).toBe("blank-workspace-seed");
    expect(Object.values(accepted.summary).every((section) => section.text === "")).toBe(true);
  });

  it("converts persisted projects to detached workspace snapshots", () => {
    const accepted = createAcceptedWorkspaceState(defaultPlanetConfig, "persisted-workspace");
    const snapshot = createFreshWorkspaceSnapshot(accepted, "2026-10-06T12:00:00.000Z");
    const project = createPersistedProject(snapshot, {
      id: "workspace-model-project",
      now: "2026-10-06T12:05:00.000Z"
    });

    const detached = toWorkspaceSnapshot(project);
    detached.config.name = "Changed copy";

    expect(project.config.name).not.toBe("Changed copy");
    expect(detached.worldStudio).not.toBe(project.worldStudio);
  });

  it("compares all persisted configuration fields", () => {
    expect(workspaceConfigsMatch(defaultPlanetConfig, { ...defaultPlanetConfig })).toBe(true);
    expect(
      workspaceConfigsMatch(defaultPlanetConfig, {
        ...defaultPlanetConfig,
        constraints: defaultPlanetConfig.constraints + " changed"
      })
    ).toBe(false);
  });
});
