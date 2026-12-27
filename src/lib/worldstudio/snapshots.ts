import type { WorldProjectSnapshot } from "../worldgen/schema";
import { createStudioId } from "./ids";
import { createInitialWorldStudioState, validateWorldStudioState } from "./validation";
import {
  WORLD_STUDIO_LIMITS,
  type ProjectRestoreEntry,
  type WorldAcceptedState,
  type WorldBranchRecord,
  type WorldSnapshotReason,
  type WorldSnapshotRecord,
  type WorldStudioCreativeState,
  type WorldStudioState
} from "./types";

type AcceptedProjectLike = Pick<
  WorldProjectSnapshot,
  "projectName" | "config" | "generation" | "summary" | "spatial" | "assetBindings"
>;

export function cloneAcceptedState(state: WorldAcceptedState): WorldAcceptedState {
  return structuredClone(state);
}

export function cloneWorldStudioCreativeState(
  state: WorldStudioCreativeState
): WorldStudioCreativeState {
  return structuredClone(state);
}

export function cloneWorldStudioState(studio: WorldStudioState): WorldStudioState {
  return structuredClone(studio);
}

/**
 * A newly accepted edit makes a previously undone project restoration stale.
 * The edit may remain section-local rather than creating a full snapshot, but
 * it must still prevent redo from silently replacing the new accepted state.
 */
export function clearProjectRedo(studio: WorldStudioState): WorldStudioState {
  const next = cloneWorldStudioState(studio);
  next.redoStack = [];
  return next;
}

export function toWorldAcceptedState(project: AcceptedProjectLike): WorldAcceptedState {
  return cloneAcceptedState({
    projectName: project.projectName,
    config: project.config,
    generation: project.generation,
    summary: project.summary,
    spatial: project.spatial,
    assetBindings: project.assetBindings
  });
}

export function withAcceptedState(
  project: WorldProjectSnapshot,
  acceptedState: WorldAcceptedState
): WorldProjectSnapshot {
  return {
    ...cloneAcceptedState(acceptedState),
    worldStudio: cloneWorldStudioState(project.worldStudio)
  };
}

function creativeStateFromStudio(studio: WorldStudioState): WorldStudioCreativeState {
  return cloneWorldStudioCreativeState({
    sparkHistory: studio.sparkHistory,
    discoveryDecisions: studio.discoveryDecisions,
    dismissedDiscoveryCardIds: studio.dismissedDiscoveryCardIds,
    openQuestions: studio.openQuestions,
    coherenceDecisions: studio.coherenceDecisions,
    outputProfileSettings: studio.outputProfileSettings
  });
}

function replaceCreativeState(
  studio: WorldStudioState,
  creativeState: WorldStudioCreativeState
): void {
  const copied = cloneWorldStudioCreativeState(creativeState);
  studio.sparkHistory = copied.sparkHistory;
  studio.discoveryDecisions = copied.discoveryDecisions;
  studio.dismissedDiscoveryCardIds = copied.dismissedDiscoveryCardIds;
  studio.openQuestions = copied.openQuestions;
  studio.coherenceDecisions = copied.coherenceDecisions;
  studio.outputProfileSettings = copied.outputProfileSettings;
}

function requireSnapshot(studio: WorldStudioState, snapshotId: string): WorldSnapshotRecord {
  const snapshot = studio.snapshots.find((candidate) => candidate.id === snapshotId);
  if (!snapshot) {
    throw new Error(`Snapshot not found: ${snapshotId}`);
  }
  return snapshot;
}

function requireBranch(studio: WorldStudioState, branchId: string): WorldBranchRecord {
  const branch = studio.branches.find((candidate) => candidate.id === branchId);
  if (!branch) {
    throw new Error(`Branch not found: ${branchId}`);
  }
  return branch;
}

function normalizeName(value: string, label: string): string {
  const normalized = value.trim();
  if (!normalized) {
    throw new Error(`${label} name is required.`);
  }
  if (normalized.length > WORLD_STUDIO_LIMITS.maxNameLength) {
    throw new Error(`${label} name exceeds the supported length.`);
  }
  return normalized;
}

function normalizeDescription(value: string | undefined, label: string): string {
  const normalized = value?.trim() ?? "";
  if (normalized.length > WORLD_STUDIO_LIMITS.maxDescriptionLength) {
    throw new Error(`${label} description exceeds the supported length.`);
  }
  return normalized;
}

function requireCapacity(current: number, maximum: number, label: string): void {
  if (current >= maximum) {
    throw new Error(`World Studio supports at most ${maximum} ${label}.`);
  }
}

function setBranchHead(
  studio: WorldStudioState,
  branchId: string,
  snapshotId: string
): WorldBranchRecord[] {
  requireBranch(studio, branchId);
  return studio.branches.map((branch) =>
    branch.id === branchId ? { ...branch, headSnapshotId: snapshotId } : branch
  );
}

function requireActiveHead(
  studio: WorldStudioState,
  expectedBranchId: string,
  expectedSnapshotId: string,
  operation: string
): WorldBranchRecord {
  if (studio.activeBranchId !== expectedBranchId) {
    throw new Error(
      `${operation} requires active branch ${expectedBranchId}; active branch is ${studio.activeBranchId}.`
    );
  }
  const branch = requireBranch(studio, expectedBranchId);
  requireSnapshot(studio, expectedSnapshotId);
  if (branch.headSnapshotId !== expectedSnapshotId) {
    throw new Error(
      `${operation} requires active branch head ${expectedSnapshotId}; current head is ${branch.headSnapshotId}.`
    );
  }
  return branch;
}

function appendBounded<T>(values: readonly T[], value: T, maximum: number): T[] {
  return [...values, value].slice(-maximum);
}

function createRestoreEntry(
  studio: WorldStudioState,
  input: Omit<ProjectRestoreEntry, "id">
): ProjectRestoreEntry {
  return {
    ...input,
    id: createStudioId(
      "restore",
      input.action,
      input.fromBranchId,
      input.fromSnapshotId,
      input.toBranchId,
      input.toSnapshotId,
      input.createdAt,
      studio.undoStack.length
    )
  };
}

export function createInitialStudioState(
  acceptedState: WorldAcceptedState,
  now: string
): WorldStudioState {
  return cloneWorldStudioState(createInitialWorldStudioState(acceptedState, now));
}

export type CreateSnapshotInput = {
  name: string;
  description?: string;
  reason?: WorldSnapshotReason;
  createdAt: string;
};

function appendSnapshotOnActiveBranch(
  studio: WorldStudioState,
  acceptedState: WorldAcceptedState,
  input: CreateSnapshotInput,
  creativeState: WorldStudioCreativeState
): WorldSnapshotRecord {
  requireCapacity(studio.snapshots.length, WORLD_STUDIO_LIMITS.maxSnapshots, "snapshots");
  const branch = requireBranch(studio, studio.activeBranchId);
  const name = normalizeName(input.name, "Snapshot");
  const description = normalizeDescription(input.description, "Snapshot");
  const snapshotId = createStudioId(
    "snapshot",
    branch.id,
    branch.headSnapshotId,
    name,
    input.createdAt,
    studio.snapshots.length
  );
  if (studio.snapshots.some((snapshot) => snapshot.id === snapshotId)) {
    throw new Error(`Snapshot id collision: ${snapshotId}`);
  }
  const snapshot: WorldSnapshotRecord = {
    id: snapshotId,
    name,
    description,
    createdAt: input.createdAt,
    reason: input.reason ?? "manual",
    branchId: branch.id,
    parentSnapshotId: branch.headSnapshotId,
    state: cloneAcceptedState(acceptedState),
    creativeState: cloneWorldStudioCreativeState(creativeState)
  };
  studio.snapshots.push(snapshot);
  studio.branches = setBranchHead(studio, branch.id, snapshot.id);
  return snapshot;
}

export function createNamedSnapshot(
  studio: WorldStudioState,
  acceptedState: WorldAcceptedState,
  input: CreateSnapshotInput
): WorldStudioState {
  const next = cloneWorldStudioState(studio);
  const branch = requireBranch(next, next.activeBranchId);
  const priorHeadSnapshotId = branch.headSnapshotId;
  const snapshot = appendSnapshotOnActiveBranch(
    next,
    acceptedState,
    input,
    creativeStateFromStudio(next)
  );
  const topIndex = next.undoStack.length - 1;
  const top = next.undoStack[topIndex];
  if (top && top.toBranchId === branch.id && top.toSnapshotId === priorHeadSnapshotId) {
    const rebased = { ...top, toSnapshotId: snapshot.id };
    rebased.id = createStudioId("restore-rebase", top.id, snapshot.id);
    next.undoStack[topIndex] = rebased;
  } else if (top) {
    // Refuse to retain an already-stale project history. A valid Studio state
    // normally reaches the rebase path above.
    next.undoStack = [];
  }
  next.redoStack = [];
  return next;
}

export function renameSnapshot(
  studio: WorldStudioState,
  snapshotId: string,
  nextName: string,
  nextDescription?: string
): WorldStudioState {
  const next = cloneWorldStudioState(studio);
  requireSnapshot(next, snapshotId);
  const name = normalizeName(nextName, "Snapshot");
  const description =
    nextDescription === undefined ? undefined : normalizeDescription(nextDescription, "Snapshot");
  next.snapshots = next.snapshots.map((snapshot) =>
    snapshot.id === snapshotId
      ? {
          ...snapshot,
          name,
          description: description ?? snapshot.description
        }
      : snapshot
  );
  return next;
}

export function deleteSnapshot(studio: WorldStudioState, snapshotId: string): WorldStudioState {
  const next = cloneWorldStudioState(studio);
  const snapshot = requireSnapshot(next, snapshotId);
  const referencedByBranch = next.branches.some(
    (branch) => branch.baseSnapshotId === snapshotId || branch.headSnapshotId === snapshotId
  );
  const referencedByRestore = [...next.undoStack, ...next.redoStack].some(
    (entry) => entry.fromSnapshotId === snapshotId || entry.toSnapshotId === snapshotId
  );
  const hasChildren = next.snapshots.some((candidate) => candidate.parentSnapshotId === snapshotId);
  if (referencedByBranch || referencedByRestore || hasChildren) {
    throw new Error(`Snapshot ${snapshot.name} is still referenced and cannot be deleted.`);
  }
  next.snapshots = next.snapshots.filter((candidate) => candidate.id !== snapshotId);
  return next;
}

export type CreateBranchInput = {
  name: string;
  description?: string;
  createdAt: string;
  fromSnapshotId: string;
};

function createBranchRecord(
  studio: WorldStudioState,
  input: CreateBranchInput,
  activate: boolean
): WorldBranchRecord {
  requireCapacity(studio.branches.length, WORLD_STUDIO_LIMITS.maxBranches, "branches");
  const source = requireSnapshot(studio, input.fromSnapshotId);
  requireBranch(studio, source.branchId);
  const name = normalizeName(input.name, "Branch");
  const description = normalizeDescription(input.description, "Branch");
  const branchId = createStudioId(
    "branch",
    source.id,
    name,
    input.createdAt,
    studio.branches.length
  );
  if (studio.branches.some((branch) => branch.id === branchId)) {
    throw new Error(`Branch id collision: ${branchId}`);
  }
  const branch: WorldBranchRecord = {
    id: branchId,
    name,
    description,
    createdAt: input.createdAt,
    parentBranchId: source.branchId,
    baseSnapshotId: source.id,
    headSnapshotId: source.id,
    isMain: false
  };
  studio.branches.push(branch);
  if (activate) {
    studio.activeBranchId = branch.id;
  }
  studio.redoStack = [];
  return branch;
}

export function createBranchFromSnapshot(
  studio: WorldStudioState,
  input: CreateBranchInput
): WorldStudioState {
  const next = cloneWorldStudioState(studio);
  // Creation is metadata-only. Explicit switching remains previewable and
  // project-undoable through switchBranch/createBranchAndRestore.
  createBranchRecord(next, input, false);
  return next;
}

export function renameBranch(
  studio: WorldStudioState,
  branchId: string,
  nextName: string,
  nextDescription?: string
): WorldStudioState {
  const next = cloneWorldStudioState(studio);
  requireBranch(next, branchId);
  const name = normalizeName(nextName, "Branch");
  const description =
    nextDescription === undefined ? undefined : normalizeDescription(nextDescription, "Branch");
  next.branches = next.branches.map((branch) =>
    branch.id === branchId
      ? {
          ...branch,
          name,
          description: description ?? branch.description
        }
      : branch
  );
  return next;
}

export function deleteBranch(studio: WorldStudioState, branchId: string): WorldStudioState {
  const next = cloneWorldStudioState(studio);
  const branch = requireBranch(next, branchId);
  if (branch.isMain) {
    throw new Error("The Main branch cannot be deleted.");
  }
  if (next.activeBranchId === branchId) {
    throw new Error("The active branch cannot be deleted.");
  }
  if (next.branches.some((candidate) => candidate.parentBranchId === branchId)) {
    throw new Error(`Branch ${branch.name} has child branches and cannot be deleted.`);
  }
  if (next.snapshots.some((snapshot) => snapshot.branchId === branchId)) {
    throw new Error(`Branch ${branch.name} still owns snapshots and cannot be deleted.`);
  }
  if (
    [...next.undoStack, ...next.redoStack].some(
      (entry) => entry.fromBranchId === branchId || entry.toBranchId === branchId
    )
  ) {
    throw new Error(`Branch ${branch.name} is still referenced by restore history.`);
  }
  next.branches = next.branches.filter((candidate) => candidate.id !== branchId);
  return next;
}

export type RestoreResult = {
  studio: WorldStudioState;
  acceptedState: WorldAcceptedState;
  restoreEntry: ProjectRestoreEntry;
};

export type RestorePreviewBranch = Pick<
  WorldBranchRecord,
  "id" | "name" | "description" | "baseSnapshotId" | "headSnapshotId" | "isMain"
>;

export type SnapshotRestorePreview = {
  targetSnapshot: WorldSnapshotRecord;
  acceptedState: WorldAcceptedState;
  sections: WorldAcceptedState["summary"];
  config: WorldAcceptedState["config"];
  spatial: WorldAcceptedState["spatial"];
  questions: WorldStudioCreativeState["openQuestions"];
  decisions: Pick<
    WorldStudioCreativeState,
    "discoveryDecisions" | "coherenceDecisions" | "dismissedDiscoveryCardIds"
  >;
  branch: {
    current: RestorePreviewBranch;
    target: RestorePreviewBranch;
  };
  whatWillBeReplaced: {
    snapshotId: string;
    snapshotName: string;
    acceptedState: WorldAcceptedState;
    creativeState: WorldStudioCreativeState;
  };
};

function toRestorePreviewBranch(branch: WorldBranchRecord): RestorePreviewBranch {
  return {
    id: branch.id,
    name: branch.name,
    description: branch.description,
    baseSnapshotId: branch.baseSnapshotId,
    headSnapshotId: branch.headSnapshotId,
    isMain: branch.isMain
  };
}

export function previewSnapshotRestoreDetails(
  studio: WorldStudioState,
  snapshotId: string,
  currentAcceptedState?: WorldAcceptedState
): SnapshotRestorePreview {
  const copiedStudio = cloneWorldStudioState(studio);
  const targetSnapshot = requireSnapshot(copiedStudio, snapshotId);
  const currentBranch = requireBranch(copiedStudio, copiedStudio.activeBranchId);
  const currentSnapshot = requireSnapshot(copiedStudio, currentBranch.headSnapshotId);
  const targetBranch = requireBranch(copiedStudio, targetSnapshot.branchId);
  const targetCreativeState = cloneWorldStudioCreativeState(targetSnapshot.creativeState);
  return {
    targetSnapshot: structuredClone(targetSnapshot),
    acceptedState: cloneAcceptedState(targetSnapshot.state),
    sections: structuredClone(targetSnapshot.state.summary),
    config: structuredClone(targetSnapshot.state.config),
    spatial: structuredClone(targetSnapshot.state.spatial),
    questions: structuredClone(targetCreativeState.openQuestions),
    decisions: {
      discoveryDecisions: structuredClone(targetCreativeState.discoveryDecisions),
      coherenceDecisions: structuredClone(targetCreativeState.coherenceDecisions),
      dismissedDiscoveryCardIds: [...targetCreativeState.dismissedDiscoveryCardIds]
    },
    branch: {
      current: toRestorePreviewBranch(currentBranch),
      target: toRestorePreviewBranch(targetBranch)
    },
    whatWillBeReplaced: {
      snapshotId: currentSnapshot.id,
      snapshotName: currentSnapshot.name,
      acceptedState: cloneAcceptedState(currentAcceptedState ?? currentSnapshot.state),
      creativeState: creativeStateFromStudio(copiedStudio)
    }
  };
}

export function previewSnapshotRestore(
  studio: WorldStudioState,
  snapshotId: string
): WorldAcceptedState {
  return previewSnapshotRestoreDetails(studio, snapshotId).acceptedState;
}

function completeRestore(
  studio: WorldStudioState,
  input: Omit<ProjectRestoreEntry, "id">
): RestoreResult {
  const target = requireSnapshot(studio, input.toSnapshotId);
  requireBranch(studio, input.toBranchId);
  const entry = createRestoreEntry(studio, input);
  studio.activeBranchId = input.toBranchId;
  studio.branches = setBranchHead(studio, input.toBranchId, target.id);
  studio.undoStack = appendBounded(studio.undoStack, entry, WORLD_STUDIO_LIMITS.maxRestoreEntries);
  studio.redoStack = [];
  replaceCreativeState(studio, target.creativeState);
  return {
    studio,
    acceptedState: cloneAcceptedState(target.state),
    restoreEntry: structuredClone(entry)
  };
}

export function restoreSnapshot(
  studio: WorldStudioState,
  currentSnapshotId: string,
  targetSnapshotId: string,
  createdAt: string,
  action: ProjectRestoreEntry["action"] = "snapshot-restore"
): RestoreResult {
  const next = cloneWorldStudioState(studio);
  const currentBranch = requireBranch(next, next.activeBranchId);
  requireActiveHead(next, currentBranch.id, currentSnapshotId, "Snapshot restore");
  const target = requireSnapshot(next, targetSnapshotId);
  const targetBranch = requireBranch(next, target.branchId);
  if (currentBranch.id === targetBranch.id && currentSnapshotId === target.id) {
    throw new Error("Snapshot restore target must differ from the active branch head.");
  }
  return completeRestore(next, {
    action,
    createdAt,
    fromBranchId: currentBranch.id,
    toBranchId: targetBranch.id,
    fromSnapshotId: currentSnapshotId,
    toSnapshotId: target.id
  });
}

export function switchBranch(
  studio: WorldStudioState,
  currentSnapshotId: string,
  targetBranchId: string,
  createdAt: string
): RestoreResult {
  const next = cloneWorldStudioState(studio);
  const currentBranch = requireBranch(next, next.activeBranchId);
  requireActiveHead(next, currentBranch.id, currentSnapshotId, "Branch switch");
  const targetBranch = requireBranch(next, targetBranchId);
  if (targetBranch.id === currentBranch.id) {
    throw new Error("Cannot switch to the already active branch.");
  }
  requireSnapshot(next, targetBranch.headSnapshotId);
  return completeRestore(next, {
    action: "branch-switch",
    createdAt,
    fromBranchId: currentBranch.id,
    toBranchId: targetBranch.id,
    fromSnapshotId: currentSnapshotId,
    toSnapshotId: targetBranch.headSnapshotId
  });
}

export type BranchRestoreResult = RestoreResult & {
  branch: WorldBranchRecord;
};

export function createBranchAndRestore(
  studio: WorldStudioState,
  currentSnapshotId: string,
  input: CreateBranchInput
): BranchRestoreResult {
  const next = cloneWorldStudioState(studio);
  const activeBranch = requireBranch(next, next.activeBranchId);
  requireActiveHead(next, activeBranch.id, currentSnapshotId, "Branch creation");
  const branch = createBranchRecord(next, input, false);
  const result = switchBranch(next, currentSnapshotId, branch.id, input.createdAt);
  return {
    ...result,
    branch: structuredClone(requireBranch(result.studio, branch.id))
  };
}

export function undoProjectRestore(studio: WorldStudioState): RestoreResult | null {
  const next = cloneWorldStudioState(studio);
  const entry = next.undoStack[next.undoStack.length - 1];
  if (!entry) {
    return null;
  }
  requireActiveHead(next, entry.toBranchId, entry.toSnapshotId, "Undo");
  const target = requireSnapshot(next, entry.fromSnapshotId);
  requireBranch(next, entry.fromBranchId);
  next.activeBranchId = entry.fromBranchId;
  next.branches = setBranchHead(next, entry.fromBranchId, target.id);
  next.undoStack = next.undoStack.slice(0, -1);
  next.redoStack = appendBounded(next.redoStack, entry, WORLD_STUDIO_LIMITS.maxRestoreEntries);
  replaceCreativeState(next, target.creativeState);
  return {
    acceptedState: cloneAcceptedState(target.state),
    studio: next,
    restoreEntry: structuredClone(entry)
  };
}

export function redoProjectRestore(studio: WorldStudioState): RestoreResult | null {
  const next = cloneWorldStudioState(studio);
  const entry = next.redoStack[next.redoStack.length - 1];
  if (!entry) {
    return null;
  }
  requireActiveHead(next, entry.fromBranchId, entry.fromSnapshotId, "Redo");
  const target = requireSnapshot(next, entry.toSnapshotId);
  requireBranch(next, entry.toBranchId);
  next.activeBranchId = entry.toBranchId;
  next.branches = setBranchHead(next, entry.toBranchId, target.id);
  next.redoStack = next.redoStack.slice(0, -1);
  next.undoStack = appendBounded(next.undoStack, entry, WORLD_STUDIO_LIMITS.maxRestoreEntries);
  replaceCreativeState(next, target.creativeState);
  return {
    acceptedState: cloneAcceptedState(target.state),
    studio: next,
    restoreEntry: structuredClone(entry)
  };
}

export type ImportProjectReplacementInput = {
  current: WorldProjectSnapshot;
  imported: WorldProjectSnapshot;
  createdAt: string;
  beforeName?: string;
  beforeDescription?: string;
  importedName?: string;
  importedDescription?: string;
};

export type ImportProjectReplacementResult = {
  snapshot: WorldProjectSnapshot;
  beforeSnapshotId: string;
  importedSnapshotId: string;
  restoreEntry: ProjectRestoreEntry;
};

function createAvailableStudioId(
  namespace: string,
  usedIds: ReadonlySet<string>,
  ...parts: Array<string | number>
): string {
  for (let attempt = 0; attempt < 1_000; attempt += 1) {
    const candidate = createStudioId(namespace, ...parts, attempt);
    if (!usedIds.has(candidate)) {
      return candidate;
    }
  }
  throw new Error("Could not create a unique " + namespace + " id for import replacement.");
}

/**
 * Replaces the accepted project with a validated portable v4 snapshot without
 * flattening its snapshot and branch graph. The previous accepted state is
 * grafted as a recovery branch so the replacement is undoable and redoable.
 */
export function replaceProjectFromImport(
  input: ImportProjectReplacementInput
): ImportProjectReplacementResult {
  const currentAccepted = toWorldAcceptedState(input.current);
  const importedAccepted = toWorldAcceptedState(input.imported);
  const currentValidation = validateWorldStudioState(input.current.worldStudio, currentAccepted);
  if (!currentValidation.ok) {
    throw new Error(
      "The current World Studio state is invalid and was not replaced: " +
        currentValidation.errors.join(" ")
    );
  }
  const importedValidation = validateWorldStudioState(input.imported.worldStudio, importedAccepted);
  if (!importedValidation.ok) {
    throw new Error(
      "The imported World Studio state is invalid and was not applied: " +
        importedValidation.errors.join(" ")
    );
  }

  if (importedValidation.value.snapshots.length + 2 > WORLD_STUDIO_LIMITS.maxSnapshots) {
    throw new Error(
      "Import replacement needs two checkpoint slots, but the imported snapshot history is full."
    );
  }
  if (importedValidation.value.branches.length + 1 > WORLD_STUDIO_LIMITS.maxBranches) {
    throw new Error(
      "Import replacement needs one recovery branch slot, but the imported branch history is full."
    );
  }
  if (importedValidation.value.undoStack.length >= WORLD_STUDIO_LIMITS.maxRestoreEntries) {
    throw new Error(
      "Import replacement needs one project undo slot, but the imported undo history is full."
    );
  }

  const next = cloneWorldStudioState(importedValidation.value);
  const importedBranch = requireBranch(next, next.activeBranchId);
  const usedSnapshotIds = new Set(next.snapshots.map((snapshot) => snapshot.id));
  const importedSnapshotId = createAvailableStudioId(
    "snapshot",
    usedSnapshotIds,
    importedBranch.id,
    importedBranch.headSnapshotId,
    "import-replacement",
    input.createdAt
  );
  const importedSnapshot: WorldSnapshotRecord = {
    id: importedSnapshotId,
    name: normalizeName(input.importedName ?? "Imported accepted world", "Snapshot"),
    description: normalizeDescription(input.importedDescription, "Snapshot"),
    createdAt: input.createdAt,
    reason: "manual",
    branchId: importedBranch.id,
    parentSnapshotId: importedBranch.headSnapshotId,
    state: cloneAcceptedState(importedAccepted),
    creativeState: creativeStateFromStudio(next)
  };
  next.snapshots.push(importedSnapshot);
  next.branches = setBranchHead(next, importedBranch.id, importedSnapshot.id);
  usedSnapshotIds.add(importedSnapshot.id);

  const usedBranchIds = new Set(next.branches.map((branch) => branch.id));
  const beforeBranchId = createAvailableStudioId(
    "branch",
    usedBranchIds,
    importedBranch.id,
    importedSnapshot.id,
    "before-import-replacement",
    input.createdAt
  );
  const beforeSnapshotId = createAvailableStudioId(
    "snapshot",
    usedSnapshotIds,
    beforeBranchId,
    importedSnapshot.id,
    "before-import-replacement",
    input.createdAt
  );
  const beforeSnapshot: WorldSnapshotRecord = {
    id: beforeSnapshotId,
    name: normalizeName(input.beforeName ?? "Before import replacement", "Snapshot"),
    description: normalizeDescription(input.beforeDescription, "Snapshot"),
    createdAt: input.createdAt,
    reason: "before-import-replacement",
    branchId: beforeBranchId,
    parentSnapshotId: importedSnapshot.id,
    state: cloneAcceptedState(currentAccepted),
    creativeState: creativeStateFromStudio(currentValidation.value)
  };
  const beforeBranch: WorldBranchRecord = {
    id: beforeBranchId,
    name: "Before import replacement",
    description: "Recovery branch containing the accepted project that the import replaced.",
    createdAt: input.createdAt,
    parentBranchId: importedBranch.id,
    baseSnapshotId: importedSnapshot.id,
    headSnapshotId: beforeSnapshot.id,
    isMain: false
  };
  next.snapshots.push(beforeSnapshot);
  next.branches.push(beforeBranch);

  const usedRestoreIds = new Set([...next.undoStack, ...next.redoStack].map((entry) => entry.id));
  const restoreEntry: ProjectRestoreEntry = {
    id: createAvailableStudioId(
      "restore",
      usedRestoreIds,
      "import-replacement",
      beforeBranch.id,
      beforeSnapshot.id,
      importedBranch.id,
      importedSnapshot.id,
      input.createdAt
    ),
    action: "import-replacement",
    createdAt: input.createdAt,
    fromBranchId: beforeBranch.id,
    toBranchId: importedBranch.id,
    fromSnapshotId: beforeSnapshot.id,
    toSnapshotId: importedSnapshot.id
  };
  next.undoStack = [...next.undoStack, restoreEntry];
  next.redoStack = [];

  const finalValidation = validateWorldStudioState(next, importedAccepted);
  if (!finalValidation.ok) {
    throw new Error(
      "Import replacement could not create valid recovery history: " +
        finalValidation.errors.join(" ")
    );
  }

  return {
    snapshot: {
      ...cloneAcceptedState(importedAccepted),
      worldStudio: cloneWorldStudioState(finalValidation.value)
    },
    beforeSnapshotId,
    importedSnapshotId,
    restoreEntry: structuredClone(restoreEntry)
  };
}

export type AcceptedProjectTransformationKind =
  | "import-replacement"
  | "spark-accept"
  | "what-if-accept"
  | "spatial-reset"
  | "world-transform";

type TransformationDetail = {
  beforeReason: WorldSnapshotReason;
  resultReason: WorldSnapshotReason;
  restoreAction: ProjectRestoreEntry["action"];
  beforeLabel: string;
  resultLabel: string;
};

const transformationDetails: Record<AcceptedProjectTransformationKind, TransformationDetail> = {
  "import-replacement": {
    beforeReason: "before-import-replacement",
    resultReason: "manual",
    restoreAction: "import-replacement",
    beforeLabel: "Before import replacement",
    resultLabel: "Imported accepted world"
  },
  "spark-accept": {
    beforeReason: "before-spark-accept",
    resultReason: "spark-accept",
    restoreAction: "world-transform",
    beforeLabel: "Before Spark acceptance",
    resultLabel: "Spark accepted"
  },
  "what-if-accept": {
    beforeReason: "before-what-if-accept",
    resultReason: "what-if-accept",
    restoreAction: "world-transform",
    beforeLabel: "Before What-if acceptance",
    resultLabel: "What-if accepted"
  },
  "spatial-reset": {
    beforeReason: "before-spatial-reset",
    resultReason: "manual",
    restoreAction: "world-transform",
    beforeLabel: "Before spatial reset",
    resultLabel: "Spatial reset accepted"
  },
  "world-transform": {
    beforeReason: "before-world-regeneration",
    resultReason: "manual",
    restoreAction: "world-transform",
    beforeLabel: "Before world transformation",
    resultLabel: "World transformation accepted"
  }
};

export type ApplyAcceptedProjectTransformationInput = {
  kind: AcceptedProjectTransformationKind;
  currentSnapshotId: string;
  createdAt: string;
  name?: string;
  description?: string;
  beforeName?: string;
  beforeDescription?: string;
  transformAcceptedState: (current: WorldAcceptedState) => WorldAcceptedState;
  transformCreativeState?: (current: WorldStudioCreativeState) => WorldStudioCreativeState;
};

export type AcceptedProjectTransformationResult = RestoreResult & {
  beforeSnapshotId: string;
  snapshotId: string;
};

export function applyAcceptedProjectTransformation(
  studio: WorldStudioState,
  acceptedState: WorldAcceptedState,
  input: ApplyAcceptedProjectTransformationInput
): AcceptedProjectTransformationResult {
  const next = cloneWorldStudioState(studio);
  const branch = requireBranch(next, next.activeBranchId);
  requireActiveHead(next, branch.id, input.currentSnapshotId, "Project transformation");
  const detail = transformationDetails[input.kind];
  const beforeCreativeState = creativeStateFromStudio(next);
  const beforeSnapshot = appendSnapshotOnActiveBranch(
    next,
    acceptedState,
    {
      name: input.beforeName ?? detail.beforeLabel,
      description: input.beforeDescription,
      reason: detail.beforeReason,
      createdAt: input.createdAt
    },
    beforeCreativeState
  );
  const previousUndoIndex = next.undoStack.length - 1;
  const previousUndo = next.undoStack[previousUndoIndex];
  if (
    previousUndo &&
    previousUndo.toBranchId === branch.id &&
    previousUndo.toSnapshotId === input.currentSnapshotId
  ) {
    const rebased = { ...previousUndo, toSnapshotId: beforeSnapshot.id };
    rebased.id = createStudioId("restore-rebase", previousUndo.id, beforeSnapshot.id);
    next.undoStack[previousUndoIndex] = rebased;
  } else if (previousUndo) {
    next.undoStack = [];
  }
  const transformedAcceptedState = cloneAcceptedState(
    input.transformAcceptedState(cloneAcceptedState(acceptedState))
  );
  const transformedCreativeState = input.transformCreativeState
    ? cloneWorldStudioCreativeState(
        input.transformCreativeState(cloneWorldStudioCreativeState(beforeCreativeState))
      )
    : beforeCreativeState;
  replaceCreativeState(next, transformedCreativeState);
  const transformedSnapshot = appendSnapshotOnActiveBranch(
    next,
    transformedAcceptedState,
    {
      name: input.name ?? detail.resultLabel,
      description: input.description,
      reason: detail.resultReason,
      createdAt: input.createdAt
    },
    transformedCreativeState
  );
  const entry = createRestoreEntry(next, {
    action: detail.restoreAction,
    createdAt: input.createdAt,
    fromBranchId: branch.id,
    toBranchId: branch.id,
    // The automatic checkpoint captures accepted edits that may not yet have a
    // named snapshot. Rebase the preceding undo endpoint above so consecutive
    // transformations remain undoable through each exact before-state.
    fromSnapshotId: beforeSnapshot.id,
    toSnapshotId: transformedSnapshot.id
  });
  next.undoStack = appendBounded(next.undoStack, entry, WORLD_STUDIO_LIMITS.maxRestoreEntries);
  next.redoStack = [];
  return {
    studio: next,
    acceptedState: cloneAcceptedState(transformedAcceptedState),
    restoreEntry: structuredClone(entry),
    beforeSnapshotId: beforeSnapshot.id,
    snapshotId: transformedSnapshot.id
  };
}
