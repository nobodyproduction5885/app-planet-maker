import { describe, expect, it } from "vitest";
import {
  DISCOVERY_CATEGORIES,
  activeStudioHead,
  countOpenChallenges,
  countOpenQuestions,
  panelForSearchKind,
  recommendedStudioAction,
  titleCaseStudioValue
} from "@/lib/worldstudio/workspaceModel";
import {
  createAcceptedWorkspaceState,
  createFreshWorkspaceSnapshot
} from "@/lib/projects/workspaceModel";
import { defaultPlanetConfig } from "@/lib/worldgen/presets";

describe("World Studio workspace model", () => {
  const accepted = createAcceptedWorkspaceState(
    { ...defaultPlanetConfig, name: "Studio Model" },
    "studio-model-seed"
  );
  const snapshot = createFreshWorkspaceSnapshot(accepted, "2026-10-06T12:00:00.000Z");

  it("routes search results to the owning workspace panel", () => {
    expect(panelForSearchKind("question")).toBe("questions");
    expect(panelForSearchKind("coherence")).toBe("coherence");
    expect(panelForSearchKind("snapshot")).toBe("history");
    expect(panelForSearchKind("branch")).toBe("history");
    expect(panelForSearchKind("section")).toBe("dashboard");
  });

  it("derives the active head and open-work counts without UI state", () => {
    expect(activeStudioHead(snapshot.worldStudio)).toBe(
      snapshot.worldStudio.branches[0]?.headSnapshotId
    );
    expect(countOpenQuestions(snapshot.worldStudio)).toBe(0);
    expect(countOpenChallenges(snapshot.worldStudio, [])).toBe(0);
  });

  it("provides stable workspace labels and recommendation priority", () => {
    expect(titleCaseStudioValue("dangerous-resource")).toBe("Dangerous Resource");
    expect(DISCOVERY_CATEGORIES).toContain("dangerous-resource");
    expect(recommendedStudioAction(null, 1, 1)).toBe("Resolve the next open question.");
    expect(recommendedStudioAction(null, 0, 1)).toBe("Review the next coherence challenge.");
    expect(recommendedStudioAction(null, 0, 0)).toContain("Discovery");
  });
});
