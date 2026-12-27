import { describe, expect, it } from "vitest";
import { defaultPlanetConfig, generateWorldSummary } from "@/lib/worldgen/presets";
import { createEmptyWorldSpatial, WORLD_SCHEMA_VERSION } from "@/lib/worldgen/schema";
import { replaceWorldSection, reviseWorldSection } from "@/lib/worldgen/sections";
import { generateWorldSparkProposal } from "@/lib/worldstudio/spark";
import {
  applyAcceptedProjectTransformation,
  clearProjectRedo,
  cloneWorldStudioState,
  createBranchFromSnapshot,
  createInitialStudioState,
  createNamedSnapshot,
  deleteBranch,
  deleteSnapshot,
  previewSnapshotRestoreDetails,
  redoProjectRestore,
  replaceProjectFromImport,
  renameBranch,
  renameSnapshot,
  restoreSnapshot,
  switchBranch,
  toWorldAcceptedState,
  undoProjectRestore,
  withAcceptedState
} from "@/lib/worldstudio/snapshots";
import { recordCoherenceDecision } from "@/lib/worldstudio/coherence";
import { recordDiscoveryDecision } from "@/lib/worldstudio/discovery";
import { createOpenQuestion } from "@/lib/worldstudio/questions";
import type { WorldAcceptedState, WorldStudioState } from "@/lib/worldstudio/types";
import { WORLD_STUDIO_LIMITS } from "@/lib/worldstudio/types";
import { validateWorldStudioState } from "@/lib/worldstudio/validation";

const times = {
  initial: "2026-08-02T10:00:00.000Z",
  one: "2026-08-02T10:01:00.000Z",
  two: "2026-08-02T10:02:00.000Z",
  three: "2026-08-02T10:03:00.000Z",
  four: "2026-08-02T10:04:00.000Z",
  five: "2026-08-02T10:05:00.000Z",
  six: "2026-08-02T10:06:00.000Z"
} as const;

function acceptedState(seed = "snapshot-history"): WorldAcceptedState {
  const config = { ...defaultPlanetConfig, name: "The Amber Archive" };
  return {
    projectName: config.name,
    config,
    generation: { seed, schemaVersion: WORLD_SCHEMA_VERSION },
    summary: generateWorldSummary(config, seed),
    spatial: createEmptyWorldSpatial(),
    assetBindings: []
  };
}

function reviseGeography(state: WorldAcceptedState, text: string): WorldAcceptedState {
  const geography = reviseWorldSection(state.summary.geography, text, "edited", "manual-edit");
  return {
    ...state,
    summary: replaceWorldSection(state.summary, "geography", geography)
  };
}

function addCreativeState(studio: WorldStudioState): WorldStudioState {
  const next = cloneWorldStudioState(studio);
  next.sparkHistory = [
    generateWorldSparkProposal("quick", "snapshot-spark", {
      medium: "tabletop",
      emotionalTone: "tense optimism",
      strangeness: 6,
      requiredTruths: "The archive remembers every debt.",
      excludedConcepts: "chosen-one prophecy"
    })
  ];
  next.discoveryDecisions = [
    {
      cardId: "discovery-hidden-cost",
      status: "dismissed",
      decidedAt: times.one
    }
  ];
  next.dismissedDiscoveryCardIds = ["discovery-hidden-cost"];
  next.openQuestions = [
    {
      id: "question-archive-key",
      title: "Who controls the archive keys?",
      question: "Which institution can open the sealed records?",
      status: "open",
      priority: "high",
      linkedSections: ["mythology", "cultures"],
      linkedEntityIds: [],
      source: "manual",
      createdAt: times.one,
      resolutionNotes: ""
    }
  ];
  next.coherenceDecisions = [
    {
      challengeId: "coherence-archive-access",
      status: "acknowledged",
      explanation: "The ambiguity is intentional while factions form.",
      updatedAt: times.one
    }
  ];
  next.outputProfileSettings = {
    ...next.outputProfileSettings,
    gmHiddenSectionKeys: ["mythology"]
  };
  return next;
}

function requiredSnapshot(studio: WorldStudioState, index: number) {
  const snapshot = studio.snapshots[index];
  if (!snapshot) throw new Error(`Missing snapshot ${index}`);
  return snapshot;
}

describe("World Studio snapshot history", () => {
  it("captures and restores creative metadata with no shared nested state", () => {
    const initial = acceptedState();
    const fresh = createInitialStudioState(initial, times.initial);
    const initialSnapshot = requiredSnapshot(fresh, 0);

    fresh.outputProfileSettings.gmHiddenSectionKeys.push("geography");
    expect(initialSnapshot.creativeState.outputProfileSettings.gmHiddenSectionKeys).toEqual([]);
    expect(
      createInitialStudioState(initial, times.initial).outputProfileSettings.gmHiddenSectionKeys
    ).toEqual([]);

    const capturedStudio = addCreativeState(fresh);
    const capturedState = reviseGeography(initial, "The first accepted geography.");
    const withCaptured = createNamedSnapshot(capturedStudio, capturedState, {
      name: "Creative checkpoint",
      createdAt: times.two
    });
    const captured = requiredSnapshot(withCaptured, 1);

    expect(captured.creativeState).toMatchObject({
      sparkHistory: [{ seed: "snapshot-spark" }],
      openQuestions: [{ title: "Who controls the archive keys?" }],
      coherenceDecisions: [{ challengeId: "coherence-archive-access" }],
      outputProfileSettings: { gmHiddenSectionKeys: ["mythology"] }
    });

    const laterStudio = cloneWorldStudioState(withCaptured);
    laterStudio.openQuestions[0]!.title = "A different current question";
    laterStudio.sparkHistory[0]!.items[0]!.text = "A later mutable Spark note.";
    const laterState = reviseGeography(capturedState, "The later geography.");
    const withLater = createNamedSnapshot(laterStudio, laterState, {
      name: "Later checkpoint",
      createdAt: times.three
    });
    const later = requiredSnapshot(withLater, 2);

    expect(captured.creativeState.openQuestions[0]?.title).toBe("Who controls the archive keys?");
    expect(captured.creativeState.sparkHistory[0]?.items[0]?.text).not.toBe(
      "A later mutable Spark note."
    );

    const restored = restoreSnapshot(withLater, later.id, captured.id, times.four);
    expect(restored.acceptedState.summary.geography.text).toBe("The first accepted geography.");
    expect(restored.studio.openQuestions[0]?.title).toBe("Who controls the archive keys?");
    expect(restored.studio.coherenceDecisions[0]?.challengeId).toBe("coherence-archive-access");
    expect(restored.studio.outputProfileSettings.gmHiddenSectionKeys).toEqual(["mythology"]);

    restored.acceptedState.summary.geography.text = "Returned-state mutation";
    restored.studio.openQuestions[0]!.title = "Returned creative mutation";
    expect(captured.state.summary.geography.text).toBe("The first accepted geography.");
    expect(captured.creativeState.openQuestions[0]?.title).toBe("Who controls the archive keys?");
  });

  it("keeps section-local revision histories immutable and independent per snapshot", () => {
    const initial = acceptedState("section-history");
    let studio = createInitialStudioState(initial, times.initial);
    const first = reviseGeography(initial, "First local edit.");
    studio = createNamedSnapshot(studio, first, { name: "First edit", createdAt: times.one });
    const firstSnapshot = requiredSnapshot(studio, 1);

    const second = reviseGeography(first, "Second local edit.");
    studio = createNamedSnapshot(studio, second, { name: "Second edit", createdAt: times.two });
    const secondSnapshot = requiredSnapshot(studio, 2);

    expect(firstSnapshot.state.summary.geography.history).toHaveLength(1);
    expect(secondSnapshot.state.summary.geography.history).toHaveLength(2);
    expect(firstSnapshot.state.summary.climate.history).toHaveLength(0);
    expect(secondSnapshot.state.summary.climate.history).toHaveLength(0);
    expect(secondSnapshot.state.summary.climate).toEqual(firstSnapshot.state.summary.climate);

    secondSnapshot.state.summary.geography.history[0]!.text = "Attempted mutation";
    expect(firstSnapshot.state.summary.geography.history[0]?.text).not.toBe("Attempted mutation");
  });

  it("returns a rich, isolated restore preview", () => {
    const initial = acceptedState("preview-history");
    const creative = addCreativeState(createInitialStudioState(initial, times.initial));
    const target = reviseGeography(initial, "Preview target geography.");
    const studio = createNamedSnapshot(creative, target, {
      name: "Preview target",
      description: "Shows the full restoration scope.",
      createdAt: times.two
    });
    const targetSnapshot = requiredSnapshot(studio, 1);

    const preview = previewSnapshotRestoreDetails(studio, targetSnapshot.id);
    expect(preview).toMatchObject({
      sections: { geography: { text: "Preview target geography." } },
      config: { name: "The Amber Archive" },
      spatial: createEmptyWorldSpatial(),
      questions: [{ title: "Who controls the archive keys?" }],
      decisions: {
        discoveryDecisions: [{ cardId: "discovery-hidden-cost" }],
        coherenceDecisions: [{ challengeId: "coherence-archive-access" }]
      },
      branch: { current: { id: studio.activeBranchId }, target: { id: studio.activeBranchId } },
      whatWillBeReplaced: { snapshotId: targetSnapshot.id }
    });

    preview.sections.geography.text = "Preview mutation";
    preview.questions[0]!.title = "Preview question mutation";
    preview.branch.target.name = "Preview branch mutation";
    expect(targetSnapshot.state.summary.geography.text).toBe("Preview target geography.");
    expect(targetSnapshot.creativeState.openQuestions[0]?.title).toBe(
      "Who controls the archive keys?"
    );
    expect(studio.branches[0]?.name).toBe("Main");
  });

  it("restores across branches through explicit entries and rejects stale active heads", () => {
    const initial = acceptedState("cross-branch");
    let studio = createInitialStudioState(initial, times.initial);
    const initialSnapshot = requiredSnapshot(studio, 0);
    const mainState = reviseGeography(initial, "Main branch geography.");
    studio = createNamedSnapshot(studio, mainState, { name: "Main change", createdAt: times.one });
    const mainHead = requiredSnapshot(studio, 1);
    const mainBranch = studio.branches[0]!;

    studio = createBranchFromSnapshot(studio, {
      name: "Alternate branch",
      fromSnapshotId: mainHead.id,
      createdAt: times.two
    });
    const alternateBranch = studio.branches.find((branch) => !branch.isMain)!;
    expect(studio.activeBranchId).toBe(mainBranch.id);
    studio = switchBranch(studio, mainHead.id, alternateBranch.id, times.three).studio;
    const alternateState = reviseGeography(mainState, "Alternate branch geography.");
    studio = createNamedSnapshot(studio, alternateState, {
      name: "Alternate change",
      createdAt: times.four
    });
    const alternateHead = requiredSnapshot(studio, 2);

    const restored = restoreSnapshot(studio, alternateHead.id, initialSnapshot.id, times.five);
    expect(restored.restoreEntry).toMatchObject({
      fromBranchId: alternateBranch.id,
      toBranchId: mainBranch.id,
      fromSnapshotId: alternateHead.id,
      toSnapshotId: initialSnapshot.id
    });
    expect(restored.studio.activeBranchId).toBe(mainBranch.id);
    const undone = undoProjectRestore(restored.studio)!;
    expect(undone.studio.activeBranchId).toBe(alternateBranch.id);
    expect(undone.acceptedState.summary.geography.text).toBe("Alternate branch geography.");
    const redone = redoProjectRestore(undone.studio)!;
    expect(redone.studio.activeBranchId).toBe(mainBranch.id);

    const stale = cloneWorldStudioState(restored.studio);
    stale.branches = stale.branches.map((branch) =>
      branch.id === mainBranch.id ? { ...branch, headSnapshotId: mainHead.id } : branch
    );
    expect(() => undoProjectRestore(stale)).toThrow("Undo requires active branch head");

    const switched = switchBranch(
      restored.studio,
      initialSnapshot.id,
      alternateBranch.id,
      times.six
    );
    expect(switched.restoreEntry.action).toBe("branch-switch");
    expect(switched.acceptedState.summary.geography.text).toBe("Alternate branch geography.");
  });

  it("renames safely and prevents deletion of Main, active, and referenced history", () => {
    const initial = acceptedState("deletion-guards");
    let studio = createInitialStudioState(initial, times.initial);
    const initialSnapshot = requiredSnapshot(studio, 0);
    expect(() => deleteSnapshot(studio, initialSnapshot.id)).toThrow("still referenced");
    expect(() => deleteBranch(studio, studio.branches[0]!.id)).toThrow("Main branch");

    const nextState = reviseGeography(initial, "Deletion guard change.");
    studio = createNamedSnapshot(studio, nextState, {
      name: "Before branch",
      createdAt: times.one
    });
    const mainHead = requiredSnapshot(studio, 1);
    studio = renameSnapshot(studio, mainHead.id, "Renamed checkpoint", "More context");
    expect(requiredSnapshot(studio, 1)).toMatchObject({
      name: "Renamed checkpoint",
      description: "More context"
    });

    studio = createBranchFromSnapshot(studio, {
      name: "Disposable branch",
      fromSnapshotId: mainHead.id,
      createdAt: times.two
    });
    const branchId = studio.branches.find((branch) => !branch.isMain)!.id;
    studio = renameBranch(studio, branchId, "Renamed branch", "Alternate reading");
    expect(studio.branches.find((branch) => branch.id === branchId)?.name).toBe("Renamed branch");
    const activated = switchBranch(studio, mainHead.id, branchId, times.three);
    expect(() => deleteBranch(activated.studio, branchId)).toThrow("active branch");

    const switched = switchBranch(
      activated.studio,
      mainHead.id,
      studio.branches[0]!.id,
      times.four
    );
    expect(() => deleteBranch(switched.studio, branchId)).toThrow("restore history");
  });

  it("deletes a safe orphaned leaf after new accepted work clears project redo", () => {
    const initial = acceptedState("safe-snapshot-deletion");
    let studio = createInitialStudioState(initial, times.initial);
    const root = requiredSnapshot(studio, 0);
    const historicalState = reviseGeography(initial, "Historical accepted geography.");

    studio = createNamedSnapshot(studio, historicalState, {
      name: "Historical checkpoint",
      createdAt: times.one
    });
    studio = createNamedSnapshot(studio, historicalState, {
      name: "Before restoring root",
      reason: "before-snapshot-restore",
      createdAt: times.two
    });
    const beforeRestore = requiredSnapshot(studio, 2);
    const restored = restoreSnapshot(studio, beforeRestore.id, root.id, times.three);

    const disposableState = reviseGeography(restored.acceptedState, "Disposable branchless leaf.");
    studio = createNamedSnapshot(restored.studio, disposableState, {
      name: "Disposable leaf",
      createdAt: times.four
    });
    const disposable = requiredSnapshot(studio, 3);
    const undone = undoProjectRestore(studio);
    if (!undone) throw new Error("Expected the restore to be undoable.");

    studio = clearProjectRedo(undone.studio);
    const acceptedAfterEdit = reviseGeography(undone.acceptedState, "New accepted work.");
    expect(validateWorldStudioState(studio, acceptedAfterEdit).ok).toBe(true);

    studio = deleteSnapshot(studio, disposable.id);
    expect(studio.snapshots.some((snapshot) => snapshot.id === disposable.id)).toBe(false);
    expect(validateWorldStudioState(studio, acceptedAfterEdit).ok).toBe(true);
  });

  it("creates an inactive branch from a historical snapshot and deletes it while unreferenced", () => {
    const initial = acceptedState("historical-branch");
    let studio = createInitialStudioState(initial, times.initial);
    const initialSnapshot = requiredSnapshot(studio, 0);
    const mainBranchId = studio.activeBranchId;
    studio = createNamedSnapshot(studio, reviseGeography(initial, "Later main state."), {
      name: "Later main",
      createdAt: times.one
    });

    studio = createBranchFromSnapshot(studio, {
      name: "Historical alternate",
      description: "Starts at the initial accepted state.",
      fromSnapshotId: initialSnapshot.id,
      createdAt: times.two
    });
    const alternate = studio.branches.find((branch) => !branch.isMain)!;
    expect(studio.activeBranchId).toBe(mainBranchId);
    expect(alternate).toMatchObject({
      baseSnapshotId: initialSnapshot.id,
      headSnapshotId: initialSnapshot.id,
      parentBranchId: mainBranchId
    });

    const deleted = deleteBranch(studio, alternate.id);
    expect(deleted.branches).toHaveLength(1);
    expect(deleted.activeBranchId).toBe(mainBranchId);
  });

  it("enforces snapshot and branch caps and invalidates redo after a new accepted snapshot", () => {
    const initial = acceptedState("caps-and-redo");
    const studio = createInitialStudioState(initial, times.initial);
    const fullSnapshots = cloneWorldStudioState(studio);
    fullSnapshots.snapshots = Array.from({ length: WORLD_STUDIO_LIMITS.maxSnapshots }, () =>
      structuredClone(requiredSnapshot(studio, 0))
    );
    expect(() =>
      createNamedSnapshot(fullSnapshots, initial, { name: "Too many", createdAt: times.one })
    ).toThrow(`at most ${WORLD_STUDIO_LIMITS.maxSnapshots} snapshots`);

    const fullBranches = cloneWorldStudioState(studio);
    fullBranches.branches = Array.from({ length: WORLD_STUDIO_LIMITS.maxBranches }, () =>
      structuredClone(fullBranches.branches[0]!)
    );
    expect(() =>
      createBranchFromSnapshot(fullBranches, {
        name: "Too many branches",
        fromSnapshotId: requiredSnapshot(studio, 0).id,
        createdAt: times.one
      })
    ).toThrow(`at most ${WORLD_STUDIO_LIMITS.maxBranches} branches`);

    const changed = reviseGeography(initial, "Redo source.");
    const withChange = createNamedSnapshot(studio, changed, {
      name: "Changed",
      createdAt: times.one
    });
    const restored = restoreSnapshot(
      withChange,
      requiredSnapshot(withChange, 1).id,
      requiredSnapshot(withChange, 0).id,
      times.two
    );
    const undone = undoProjectRestore(restored.studio)!;
    expect(undone.studio.redoStack).toHaveLength(1);
    const afterNewSnapshot = createNamedSnapshot(undone.studio, initial, {
      name: "New accepted direction",
      createdAt: times.three
    });
    expect(afterNewSnapshot.redoStack).toEqual([]);
  });

  it.each(["import-replacement", "spark-accept", "what-if-accept", "spatial-reset"] as const)(
    "tracks %s as a reversible accepted-project transformation",
    (kind) => {
      const initial = acceptedState(`transform-${kind}`);
      const studio = createInitialStudioState(initial, times.initial);
      const initialSnapshot = requiredSnapshot(studio, 0);
      const result = applyAcceptedProjectTransformation(studio, initial, {
        kind,
        currentSnapshotId: initialSnapshot.id,
        createdAt: times.one,
        transformAcceptedState: (current) => ({
          ...current,
          projectName: `${current.projectName} transformed`,
          config: { ...current.config, name: `${current.config.name} transformed` }
        }),
        transformCreativeState: (creative) => ({
          ...creative,
          outputProfileSettings: { ...creative.outputProfileSettings, playerSafe: true }
        })
      });

      expect(result.studio.snapshots).toHaveLength(3);
      expect(
        result.studio.branches.find((branch) => branch.id === result.studio.activeBranchId)
          ?.headSnapshotId
      ).toBe(result.snapshotId);
      expect(result.acceptedState.projectName).toContain("transformed");
      expect(result.studio.outputProfileSettings.playerSafe).toBe(true);
      expect(result.restoreEntry.fromSnapshotId).toBe(result.beforeSnapshotId);
      expect(result.beforeSnapshotId).not.toBe(initialSnapshot.id);
      expect(
        result.studio.snapshots.find((snapshot) => snapshot.id === result.beforeSnapshotId)?.reason
      ).toBe(
        kind === "spark-accept"
          ? "before-spark-accept"
          : kind === "what-if-accept"
            ? "before-what-if-accept"
            : kind === "import-replacement"
              ? "before-import-replacement"
              : "before-spatial-reset"
      );
      expect(result.restoreEntry.toSnapshotId).toBe(result.snapshotId);

      const undone = undoProjectRestore(result.studio)!;
      expect(undone.acceptedState.projectName).toBe(initial.projectName);
      const redone = redoProjectRestore(undone.studio)!;
      expect(redone.acceptedState.projectName).toContain("transformed");
    }
  );

  it("undoes consecutive accepted-project transformations in order", () => {
    const initial = acceptedState("transform-chain");
    const studio = createInitialStudioState(initial, times.initial);
    const initialSnapshot = requiredSnapshot(studio, 0);
    const first = applyAcceptedProjectTransformation(studio, initial, {
      kind: "spark-accept",
      currentSnapshotId: initialSnapshot.id,
      createdAt: times.one,
      transformAcceptedState: (current) => ({
        ...current,
        projectName: `${current.projectName} spark`
      })
    });
    const second = applyAcceptedProjectTransformation(first.studio, first.acceptedState, {
      kind: "spatial-reset",
      currentSnapshotId: first.snapshotId,
      createdAt: times.two,
      transformAcceptedState: (current) => ({
        ...current,
        projectName: `${current.projectName} reset`
      })
    });

    const undoSecond = undoProjectRestore(second.studio)!;
    expect(undoSecond.acceptedState.projectName).toBe(`${initial.projectName} spark`);
    const undoFirst = undoProjectRestore(undoSecond.studio)!;
    expect(undoFirst.acceptedState.projectName).toBe(initial.projectName);

    const redoFirst = redoProjectRestore(undoFirst.studio)!;
    expect(redoFirst.acceptedState.projectName).toBe(`${initial.projectName} spark`);
    const redoSecond = redoProjectRestore(redoFirst.studio)!;
    expect(redoSecond.acceptedState.projectName).toBe(`${initial.projectName} spark reset`);
  });

  it("undoes to the exact accepted state captured immediately before a transformation", () => {
    const initial = acceptedState("unsnapshotted-before-state");
    const studio = createInitialStudioState(initial, times.initial);
    const locallyAccepted = reviseGeography(initial, "Accepted after the last named snapshot.");
    const transformed = applyAcceptedProjectTransformation(studio, locallyAccepted, {
      kind: "spark-accept",
      currentSnapshotId: requiredSnapshot(studio, 0).id,
      createdAt: times.one,
      transformAcceptedState: (current) => ({
        ...current,
        projectName: current.projectName + " transformed"
      })
    });

    const undone = undoProjectRestore(transformed.studio)!;
    expect(undone.acceptedState.summary.geography.text).toBe(
      "Accepted after the last named snapshot."
    );
  });

  it("rebases project undo across a later named checkpoint", () => {
    const initial = acceptedState("checkpoint-rebase");
    const studio = createInitialStudioState(initial, times.initial);
    const initialSnapshot = requiredSnapshot(studio, 0);
    const transformed = applyAcceptedProjectTransformation(studio, initial, {
      kind: "spark-accept",
      currentSnapshotId: initialSnapshot.id,
      createdAt: times.one,
      transformAcceptedState: (current) => ({
        ...current,
        projectName: `${current.projectName} transformed`
      })
    });
    const checkpoint = createNamedSnapshot(transformed.studio, transformed.acceptedState, {
      name: "Checkpoint after transform",
      createdAt: times.two
    });

    expect(checkpoint.undoStack).toHaveLength(1);
    expect(checkpoint.undoStack[0]?.toSnapshotId).toBe(requiredSnapshot(checkpoint, 3).id);
    const undone = undoProjectRestore(checkpoint)!;
    expect(undone.acceptedState.projectName).toBe(initial.projectName);
    const redone = redoProjectRestore(undone.studio)!;
    expect(redone.acceptedState.projectName).toBe(`${initial.projectName} transformed`);
  });

  it("preserves an imported Studio graph and grafts an undoable recovery branch", () => {
    const currentAccepted = acceptedState("before-import");
    const currentStudio = addCreativeState(
      createInitialStudioState(currentAccepted, times.initial)
    );
    const current = { ...currentAccepted, worldStudio: currentStudio };

    const importedAccepted = reviseGeography(
      acceptedState("imported-project"),
      "The imported branch controls the coast."
    );
    let importedStudio = createInitialStudioState(importedAccepted, times.one);
    importedStudio = createNamedSnapshot(importedStudio, importedAccepted, {
      name: "Imported checkpoint",
      createdAt: times.two
    });
    importedStudio = createBranchFromSnapshot(importedStudio, {
      name: "Imported alternate",
      fromSnapshotId: requiredSnapshot(importedStudio, 1).id,
      createdAt: times.three
    });
    const importedBranchIds = importedStudio.branches.map((branch) => branch.id);
    const importedSnapshotIds = importedStudio.snapshots.map((entry) => entry.id);

    const replacement = replaceProjectFromImport({
      current,
      imported: { ...importedAccepted, worldStudio: importedStudio },
      createdAt: times.four
    });

    expect(replacement.snapshot.summary.geography.text).toBe(
      "The imported branch controls the coast."
    );
    expect(
      importedBranchIds.every((id) =>
        replacement.snapshot.worldStudio.branches.some((branch) => branch.id === id)
      )
    ).toBe(true);
    expect(
      importedSnapshotIds.every((id) =>
        replacement.snapshot.worldStudio.snapshots.some((entry) => entry.id === id)
      )
    ).toBe(true);
    expect(replacement.restoreEntry.action).toBe("import-replacement");
    expect(
      validateWorldStudioState(
        replacement.snapshot.worldStudio,
        toWorldAcceptedState(replacement.snapshot)
      ).ok
    ).toBe(true);

    const undone = undoProjectRestore(replacement.snapshot.worldStudio)!;
    expect(undone.acceptedState.generation.seed).toBe("before-import");
    expect(undone.studio.openQuestions[0]?.title).toBe("Who controls the archive keys?");
    const redone = redoProjectRestore(undone.studio)!;
    expect(redone.acceptedState.generation.seed).toBe("imported-project");

    current.summary.geography.text = "Mutated after replacement";
    expect(
      replacement.snapshot.worldStudio.snapshots.find(
        (entry) => entry.id === replacement.beforeSnapshotId
      )?.state.summary.geography.text
    ).not.toBe("Mutated after replacement");
  });

  it("rejects a grafted sibling head and keeps project conversion helpers isolated", () => {
    const initial = acceptedState("ownership-guard");
    let studio = createInitialStudioState(initial, times.initial);
    const mainState = reviseGeography(initial, "Main lineage.");
    studio = createNamedSnapshot(studio, mainState, { name: "Main lineage", createdAt: times.one });
    const mainHead = requiredSnapshot(studio, 1);
    studio = createBranchFromSnapshot(studio, {
      name: "Owned child",
      fromSnapshotId: mainHead.id,
      createdAt: times.two
    });
    const childBranch = studio.branches.find((branch) => !branch.isMain)!;
    studio = switchBranch(studio, mainHead.id, childBranch.id, times.three).studio;
    const childState = reviseGeography(mainState, "Child lineage.");
    studio = createNamedSnapshot(studio, childState, {
      name: "Child lineage",
      createdAt: times.four
    });
    const childHead = requiredSnapshot(studio, 2);
    const switched = switchBranch(studio, childHead.id, studio.branches[0]!.id, times.five);
    const laterMain = reviseGeography(mainState, "Later main lineage.");
    studio = createNamedSnapshot(switched.studio, laterMain, {
      name: "Later main lineage",
      createdAt: times.six
    });
    const grafted = cloneWorldStudioState(studio);
    const mainLaterHead = requiredSnapshot(grafted, 3);
    grafted.branches = grafted.branches.map((branch) =>
      branch.id === childBranch.id ? { ...branch, headSnapshotId: mainLaterHead.id } : branch
    );
    const validation = validateWorldStudioState(grafted, laterMain);
    expect(validation.ok).toBe(false);
    if (!validation.ok) {
      expect(validation.errors).toContain(
        `Branch ${childBranch.id} head lineage contains snapshots owned by another branch.`
      );
    }

    const project = { ...initial, worldStudio: createInitialStudioState(initial, times.initial) };
    const converted = toWorldAcceptedState(project);
    converted.config.name = "Converted mutation";
    expect(project.config.name).toBe("The Amber Archive");
    const replaced = withAcceptedState(project, laterMain);
    replaced.worldStudio.outputProfileSettings.gmHiddenSectionKeys.push("climate");
    expect(project.worldStudio.outputProfileSettings.gmHiddenSectionKeys).toEqual([]);
  });

  it("requires dismissed-card links in both directions and chronological resolved questions", () => {
    const state = acceptedState("creative-validation");
    const studio = addCreativeState(createInitialStudioState(state, times.initial));
    expect(validateWorldStudioState(studio, state).ok).toBe(true);

    const missingDismissedId = cloneWorldStudioState(studio);
    missingDismissedId.dismissedDiscoveryCardIds = [];
    const dismissalValidation = validateWorldStudioState(missingDismissedId, state);
    expect(dismissalValidation.ok).toBe(false);
    if (!dismissalValidation.ok) {
      expect(dismissalValidation.errors).toContain(
        "worldStudio.dismissedDiscoveryCardIds must include dismissed card discovery-hidden-cost."
      );
    }

    const earlyResolution = cloneWorldStudioState(studio);
    earlyResolution.openQuestions[0] = {
      ...earlyResolution.openQuestions[0]!,
      status: "resolved",
      resolvedAt: times.initial,
      resolutionNotes: "Resolved before it was created."
    };
    const questionValidation = validateWorldStudioState(earlyResolution, state);
    expect(questionValidation.ok).toBe(false);
    if (!questionValidation.ok) {
      expect(questionValidation.errors).toContain(
        "worldStudio.openQuestions[0].resolvedAt may not be earlier than createdAt."
      );
    }
  });

  it("invalidates redo for accepted edits outside a project transformation", () => {
    const initial = acceptedState("redo-invalidation");
    const transformed = applyAcceptedProjectTransformation(
      createInitialStudioState(initial, times.initial),
      initial,
      {
        kind: "world-transform",
        currentSnapshotId: createInitialStudioState(initial, times.initial).branches[0]!
          .headSnapshotId,
        createdAt: times.one,
        transformAcceptedState: (current) => reviseGeography(current, "A transformed geography.")
      }
    );
    const undone = undoProjectRestore(transformed.studio);
    expect(undone).not.toBeNull();
    const studioWithRedo = undone!.studio;
    expect(studioWithRedo.redoStack).toHaveLength(1);

    expect(clearProjectRedo(studioWithRedo).redoStack).toEqual([]);
    expect(
      createOpenQuestion(studioWithRedo, {
        title: "Who repairs the observatories?",
        question: "Which guild keeps the storm instruments working?",
        createdAt: times.two
      }).studio.redoStack
    ).toEqual([]);
    expect(
      recordDiscoveryDecision(
        studioWithRedo,
        {
          id: "discovery-redo-test",
          category: "hidden-cost",
          title: "Redo test",
          prompt: "What was accepted after undo?",
          linkedSections: ["cultures"],
          variant: 0
        },
        { status: "dismissed", decidedAt: times.two }
      ).redoStack
    ).toEqual([]);
    expect(
      recordCoherenceDecision(
        studioWithRedo,
        "coherence-redo-test",
        "acknowledged",
        "The accepted edit supersedes redo.",
        times.two
      ).redoStack
    ).toEqual([]);
  });

  it("rejects duplicate IDs and cross-wired snapshot or restore branch lineages", () => {
    const initial = acceptedState("graph-integrity");
    let studio = createInitialStudioState(initial, times.initial);
    studio = createNamedSnapshot(studio, initial, {
      name: "Main checkpoint",
      createdAt: times.one
    });
    const mainBranch = studio.branches[0]!;
    const baseSnapshot = requiredSnapshot(studio, 0);
    const mainCheckpoint = requiredSnapshot(studio, 1);
    studio = createBranchFromSnapshot(studio, {
      name: "Alternate",
      createdAt: times.two,
      fromSnapshotId: baseSnapshot.id
    });
    const childBranch = studio.branches.find((branch) => !branch.isMain)!;
    const switched = switchBranch(studio, mainBranch.headSnapshotId, childBranch.id, times.three);
    studio = createNamedSnapshot(
      switched.studio,
      reviseGeography(initial, "Alternate geography."),
      {
        name: "Alternate checkpoint",
        createdAt: times.four
      }
    );
    const childSnapshot = requiredSnapshot(studio, 2);

    const duplicateIds = cloneWorldStudioState(addCreativeState(studio));
    duplicateIds.snapshots.push(structuredClone(duplicateIds.snapshots[0]!));
    duplicateIds.branches.push(structuredClone(duplicateIds.branches[0]!));
    duplicateIds.openQuestions.push(structuredClone(duplicateIds.openQuestions[0]!));
    const duplicateValidation = validateWorldStudioState(duplicateIds, initial);
    expect(duplicateValidation.ok).toBe(false);
    if (!duplicateValidation.ok) {
      expect(duplicateValidation.errors).toContain(
        `worldStudio.snapshots contains duplicate snapshot id ${baseSnapshot.id}.`
      );
      expect(duplicateValidation.errors).toContain(
        `worldStudio.branches contains duplicate branch id ${mainBranch.id}.`
      );
      expect(duplicateValidation.errors).toContain(
        `worldStudio.openQuestions contains duplicate question id ${duplicateIds.openQuestions[0]!.id}.`
      );
    }

    const invalidParent = cloneWorldStudioState(studio);
    invalidParent.snapshots = invalidParent.snapshots.map((snapshot) =>
      snapshot.id === childSnapshot.id
        ? { ...snapshot, parentSnapshotId: mainCheckpoint.id }
        : snapshot
    );
    const parentValidation = validateWorldStudioState(invalidParent, initial);
    expect(parentValidation.ok).toBe(false);
    if (!parentValidation.ok) {
      expect(parentValidation.errors).toContain(
        `Snapshot ${childSnapshot.id} may only cross branches through base snapshot ${childBranch.baseSnapshotId}.`
      );
    }

    const invalidRestore = cloneWorldStudioState(studio);
    invalidRestore.undoStack = [
      {
        id: "restore-cross-wired",
        action: "branch-switch",
        createdAt: times.five,
        fromBranchId: childBranch.id,
        fromSnapshotId: mainCheckpoint.id,
        toBranchId: mainBranch.id,
        toSnapshotId: mainCheckpoint.id
      }
    ];
    const restoreValidation = validateWorldStudioState(invalidRestore, initial);
    expect(restoreValidation.ok).toBe(false);
    if (!restoreValidation.ok) {
      expect(restoreValidation.errors).toContain(
        "worldStudio.undoStack[0] source endpoint is outside its branch lineage."
      );
    }
  });
});
