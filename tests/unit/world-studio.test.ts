import { describe, expect, it } from "vitest";
import { defaultPlanetConfig, generateWorldSummary } from "@/lib/worldgen/presets";
import { createEmptyWorldSpatial, WORLD_SCHEMA_VERSION } from "@/lib/worldgen/schema";
import { evaluateCoherence, recordCoherenceDecision } from "@/lib/worldstudio/coherence";
import {
  discoveryCardToQuestion,
  drawDiscoveryCard,
  recordDiscoveryDecision
} from "@/lib/worldstudio/discovery";
import {
  createBranchFromSnapshot,
  createInitialStudioState,
  createNamedSnapshot,
  previewSnapshotRestore,
  redoProjectRestore,
  restoreSnapshot,
  switchBranch,
  undoProjectRestore
} from "@/lib/worldstudio/snapshots";
import {
  editSparkItem,
  generateWorldSparkProposal,
  rerollSparkItem,
  rerollUnlockedSparkItems,
  setSparkItemLocked
} from "@/lib/worldstudio/spark";
import type { WorldAcceptedState } from "@/lib/worldstudio/types";

function acceptedState(seed = "studio-test"): WorldAcceptedState {
  return {
    projectName: "Studio Test",
    config: { ...defaultPlanetConfig, name: "Studio Test" },
    generation: { seed, schemaVersion: WORLD_SCHEMA_VERSION },
    summary: generateWorldSummary({ ...defaultPlanetConfig, name: "Studio Test" }, seed),
    spatial: createEmptyWorldSpatial(),
    assetBindings: []
  };
}

describe("World Studio snapshots and branches", () => {
  it("creates named snapshots, branches, restore preview, undo, and redo without sharing state", () => {
    const initial = acceptedState();
    let studio = createInitialStudioState(initial, "2026-08-01T12:00:00.000Z");
    const initialSnapshot = studio.snapshots[0];
    expect(initialSnapshot).toBeDefined();

    const changed = structuredClone(initial);
    changed.summary.geography.text = "A deliberately changed geography.";
    studio = createNamedSnapshot(studio, changed, {
      name: "Changed geography",
      createdAt: "2026-08-01T12:01:00.000Z"
    });
    const changedSnapshot = studio.snapshots[1];
    expect(changedSnapshot?.state.summary.geography.text).toBe("A deliberately changed geography.");

    studio = createBranchFromSnapshot(studio, {
      name: "Low magic alternate",
      fromSnapshotId: changedSnapshot?.id ?? "",
      createdAt: "2026-08-01T12:02:00.000Z"
    });
    expect(studio.branches).toHaveLength(2);
    expect(studio.activeBranchId).toBe(studio.branches[0]?.id);

    const switched = switchBranch(
      studio,
      changedSnapshot?.id ?? "",
      studio.branches[1]?.id ?? "",
      "2026-08-01T12:02:30.000Z"
    );
    expect(switched.studio.activeBranchId).toBe(studio.branches[1]?.id);

    const preview = previewSnapshotRestore(studio, initialSnapshot?.id ?? "");
    preview.summary.geography.text = "Preview mutation";
    expect(initialSnapshot?.state.summary.geography.text).not.toBe("Preview mutation");

    const restored = restoreSnapshot(
      switched.studio,
      changedSnapshot?.id ?? "",
      initialSnapshot?.id ?? "",
      "2026-08-01T12:03:00.000Z",
      "branch-switch"
    );
    expect(restored.acceptedState.summary.geography.text).toBe(initial.summary.geography.text);
    expect(restored.studio.undoStack).toHaveLength(2);

    const undone = undoProjectRestore(restored.studio);
    expect(undone?.acceptedState.summary.geography.text).toBe("A deliberately changed geography.");
    expect(undone?.studio.redoStack).toHaveLength(1);

    const redone = redoProjectRestore(undone?.studio ?? restored.studio);
    expect(redone?.acceptedState.summary.geography.text).toBe(initial.summary.geography.text);
  });
});

describe("World Spark", () => {
  const answers = {
    medium: "video-game" as const,
    emotionalTone: "hopeful but precarious",
    strangeness: 8,
    requiredTruths: "memory can be traded",
    excludedConcepts: "chosen-one prophecy"
  };

  it("is deterministic and supports locks, edits, and targeted rerolls", () => {
    const first = generateWorldSparkProposal("guided", "spark-seed", answers);
    const second = generateWorldSparkProposal("guided", "spark-seed", answers);
    expect(second).toEqual(first);
    expect(first.items).toHaveLength(8);
    expect(first.items.filter((item) => item.kind === "world-rule")).toHaveLength(3);

    const target = first.items[0];
    expect(target).toBeDefined();
    const rerolled = rerollSparkItem(first, target?.id ?? "");
    expect(rerolled.items[0]?.variant).toBe(1);
    expect(rerolled.items[0]?.text).not.toBe(target?.text);

    const locked = setSparkItemLocked(first, target?.id ?? "", true);
    expect(rerollSparkItem(locked, target?.id ?? "")).toEqual(locked);
    const edited = editSparkItem(locked, target?.id ?? "", "A user-authored premise.");
    expect(edited.items[0]).toMatchObject({
      text: "A user-authored premise.",
      edited: true,
      locked: true
    });

    const allRerolled = rerollUnlockedSparkItems(locked);
    expect(allRerolled.items[0]).toEqual(locked.items[0]);
    expect(allRerolled.items.slice(1).every((item) => item.variant === 1)).toBe(true);
  });
});

describe("Discovery Deck", () => {
  it("draws deterministic non-repeating cards and converts them to questions", () => {
    const card = drawDiscoveryCard("discovery-seed", "hidden-cost", 0);
    expect(drawDiscoveryCard("discovery-seed", "hidden-cost", 0)).toEqual(card);
    const next = drawDiscoveryCard("discovery-seed", "hidden-cost", 0, [card.id]);
    expect(next.id).not.toBe(card.id);

    let studio = createInitialStudioState(acceptedState(), "2026-08-01T12:00:00.000Z");
    studio = recordDiscoveryDecision(studio, card, {
      status: "dismissed",
      decidedAt: "2026-08-01T12:01:00.000Z"
    });
    expect(studio.dismissedDiscoveryCardIds).toContain(card.id);

    const question = discoveryCardToQuestion(card, "2026-08-01T12:02:00.000Z", "high");
    expect(question).toMatchObject({
      source: "discovery",
      sourceId: card.id,
      priority: "high",
      status: "open"
    });
  });
});

describe("Coherence challenges", () => {
  it("produces deterministic explainable rules and stores decisions separately", () => {
    const state = acceptedState("coherence-seed");
    state.config.techLevel = 9;
    state.config.magicLevel = 9;
    state.summary.mythology.text =
      "An empire collapsed after a war with no surviving public institution.";
    state.summary.cultures.text = "Three large cities preserve inherited customs.";
    state.spatial.settlements = [
      {
        id: "capital-1",
        name: "Capital",
        position: { x: 50, y: 50 },
        scale: "capital",
        tags: [],
        semanticKey: "settlement.capital"
      }
    ];

    const challenges = evaluateCoherence(state);
    expect(evaluateCoherence(state)).toEqual(challenges);
    expect(challenges.map((item) => item.category)).toEqual(
      expect.arrayContaining([
        "technology-infrastructure",
        "population-resources",
        "magic-institutions",
        "history-politics"
      ])
    );
    expect(challenges.every((item) => item.explanation.length > 20)).toBe(true);
    expect(challenges.every((item) => item.suggestedResolutions.length >= 3)).toBe(true);

    const target = challenges[0];
    let studio = createInitialStudioState(state, "2026-08-01T12:00:00.000Z");
    studio = recordCoherenceDecision(
      studio,
      target?.id ?? "",
      "intentionally-ignored",
      "The missing network is the central constraint.",
      "2026-08-01T12:05:00.000Z"
    );
    expect(studio.coherenceDecisions[0]).toMatchObject({
      challengeId: target?.id,
      status: "intentionally-ignored",
      explanation: "The missing network is the central constraint."
    });
  });
});
