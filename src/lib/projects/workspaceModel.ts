import { generateWorldSummary } from "../worldgen/presets";
import {
  WORLD_SCHEMA_VERSION,
  createEmptyWorldSpatial,
  type PersistedWorldProject,
  type PlanetConfig,
  type WorldProjectSnapshot
} from "../worldgen/schema";
import { createInitialStudioState } from "../worldstudio/snapshots";
import { createBlankWorldSummary } from "../worldstudio/spark";
import type { WorldAcceptedState } from "../worldstudio/types";

export function createInspirationSeed(): string {
  if (typeof globalThis.crypto !== "undefined") {
    const values = new Uint32Array(2);
    globalThis.crypto.getRandomValues(values);
    return `world-${values[0]?.toString(36)}-${values[1]?.toString(36)}`;
  }

  return `world-${Date.now().toString(36)}`;
}

export function toWorkspaceSnapshot(project: PersistedWorldProject): WorldProjectSnapshot {
  return structuredClone({
    projectName: project.projectName,
    config: project.config,
    generation: project.generation,
    summary: project.summary,
    spatial: project.spatial,
    assetBindings: project.assetBindings,
    worldStudio: project.worldStudio
  });
}

export function createAcceptedWorkspaceState(
  config: PlanetConfig,
  seed: string,
  blank = false
): WorldAcceptedState {
  const generated = generateWorldSummary(config, seed);
  return {
    projectName: config.name.trim() || "Untitled World",
    config: structuredClone(config),
    generation: { seed, schemaVersion: WORLD_SCHEMA_VERSION },
    summary: blank ? createBlankWorldSummary(seed) : generated,
    spatial: createEmptyWorldSpatial(),
    assetBindings: []
  };
}

export function createFreshWorkspaceSnapshot(
  accepted: WorldAcceptedState,
  createdAt: string
): WorldProjectSnapshot {
  return {
    ...structuredClone(accepted),
    worldStudio: createInitialStudioState(accepted, createdAt)
  };
}

export function activeWorkspaceHeadSnapshotId(snapshot: WorldProjectSnapshot): string {
  const branch = snapshot.worldStudio.branches.find(
    (candidate) => candidate.id === snapshot.worldStudio.activeBranchId
  );
  if (!branch) {
    throw new Error("The active World Studio branch is unavailable.");
  }
  return branch.headSnapshotId;
}

export function workspaceConfigsMatch(left: PlanetConfig, right: PlanetConfig): boolean {
  return (
    left.name === right.name &&
    left.genre === right.genre &&
    left.tone === right.tone &&
    left.magicLevel === right.magicLevel &&
    left.techLevel === right.techLevel &&
    left.weirdness === right.weirdness &&
    left.themes === right.themes &&
    left.constraints === right.constraints
  );
}
