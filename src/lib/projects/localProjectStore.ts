import {
  PROJECT_STORAGE_VERSION,
  WORLD_SCHEMA_VERSION,
  WORLD_SECTION_KEYS,
  createEmptyWorldSpatial,
  type PersistedWorldProject,
  type WorldProjectSnapshot
} from "../worldgen/schema";
import { createGeneratedSummary } from "../worldgen/sections";
import {
  createInitialWorldStudioState,
  validateWorldAcceptedState,
  validateWorldProjectLineage,
  validateWorldStudioState
} from "../worldstudio/validation";
import type { WorldAcceptedState } from "../worldstudio/types";

// Keep the established key so existing browser-local projects remain discoverable.
export const PROJECT_STORAGE_KEY = "planet-maker.projects.v1";
export const PROJECT_STORAGE_UNAVAILABLE_ERROR =
  "Planet Maker cannot access local project storage in this browser. The current draft remains available in memory.";
export const MAX_STORED_PROJECTS = 100;
// A v4 project deliberately deep-clones accepted state into snapshots. Five
// megabytes admits a normal grid-backed project with several checkpoints while
// still bounding hostile or accidentally enormous browser-local payloads.
export const MAX_STORED_PROJECT_BYTES = 5_000_000;

export type ProjectStoreReadResult =
  | {
      ok: true;
      projects: PersistedWorldProject[];
      warnings: string[];
    }
  | {
      ok: false;
      projects: [];
      error: string;
    };

export type ProjectStoreWriteResult =
  | {
      ok: true;
      projects: PersistedWorldProject[];
    }
  | {
      ok: false;
      error: string;
    };

type ProjectFactoryOptions = {
  id?: string;
  now?: string;
};

type LegacyWorldSummaryV1 = Record<(typeof WORLD_SECTION_KEYS)[number], string>;
const PROJECT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isLegacyWorldSummary(value: unknown): value is LegacyWorldSummaryV1 {
  return isRecord(value) && WORLD_SECTION_KEYS.every((key) => typeof value[key] === "string");
}

function isGenerationMetadataVersion(
  value: unknown,
  schemaVersion: number
): value is { seed: string; schemaVersion: number } {
  return (
    isRecord(value) &&
    typeof value.seed === "string" &&
    value.seed.trim().length > 0 &&
    value.schemaVersion === schemaVersion
  );
}

function timestampEpoch(value: unknown): number | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) {
    return null;
  }
  const epoch = Date.parse(value);
  return Number.isFinite(epoch) && new Date(epoch).toISOString() === value ? epoch : null;
}

function isTimestamp(value: unknown): value is string {
  return timestampEpoch(value) !== null;
}

function isCreatedAtNotAfterUpdated(createdAt: string, updatedAt: string): boolean {
  const createdEpoch = timestampEpoch(createdAt);
  const updatedEpoch = timestampEpoch(updatedAt);
  return createdEpoch !== null && updatedEpoch !== null && createdEpoch <= updatedEpoch;
}

function storageByteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

function normalizeProjectName(value: string): string {
  return (value.trim() || "Untitled World").slice(0, 100);
}

function hasCommonProjectBody(value: Record<string, unknown>): value is Record<string, unknown> & {
  id: string;
  projectName: string;
  updatedAt: string;
} {
  return (
    typeof value.id === "string" &&
    PROJECT_ID_PATTERN.test(value.id) &&
    typeof value.projectName === "string" &&
    value.projectName.trim().length > 0 &&
    value.projectName.length <= 100 &&
    isTimestamp(value.updatedAt)
  );
}

export function getBrowserProjectStorage(): Storage | null {
  if (typeof window === "undefined") {
    return null;
  }

  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function migrateStoredProject(value: unknown): PersistedWorldProject | null {
  if (!isRecord(value) || !hasCommonProjectBody(value)) {
    return null;
  }

  const createAcceptedState = (
    generationSeed: string,
    summary: unknown,
    spatial: unknown,
    assetBindings: unknown
  ): WorldAcceptedState | null => {
    const accepted = validateWorldAcceptedState({
      projectName: value.projectName,
      config: value.config,
      generation: { seed: generationSeed, schemaVersion: WORLD_SCHEMA_VERSION },
      summary,
      spatial,
      assetBindings
    });
    return accepted.ok ? accepted.value : null;
  };

  const createMigratedProject = (
    accepted: WorldAcceptedState,
    createdAt: string
  ): PersistedWorldProject => ({
    id: value.id,
    ...accepted,
    worldStudio: createInitialWorldStudioState(accepted, value.updatedAt),
    storageVersion: PROJECT_STORAGE_VERSION,
    createdAt,
    updatedAt: value.updatedAt
  });

  if (value.storageVersion === PROJECT_STORAGE_VERSION) {
    if (
      !isTimestamp(value.createdAt) ||
      !isCreatedAtNotAfterUpdated(value.createdAt, value.updatedAt) ||
      !Object.keys(value).every((key) =>
        [
          "id",
          "projectName",
          "config",
          "generation",
          "summary",
          "spatial",
          "assetBindings",
          "worldStudio",
          "storageVersion",
          "createdAt",
          "updatedAt",
          "lineage"
        ].includes(key)
      )
    ) {
      return null;
    }
    const generation = isGenerationMetadataVersion(value.generation, WORLD_SCHEMA_VERSION)
      ? value.generation
      : null;
    const accepted = generation
      ? createAcceptedState(generation.seed, value.summary, value.spatial, value.assetBindings)
      : null;
    if (!accepted) return null;
    const studio = validateWorldStudioState(value.worldStudio, accepted);
    if (!studio.ok) return null;
    const lineage = value.lineage === undefined ? null : validateWorldProjectLineage(value.lineage);
    if (lineage && !lineage.ok) return null;
    return {
      id: value.id,
      ...accepted,
      worldStudio: studio.value,
      storageVersion: PROJECT_STORAGE_VERSION,
      createdAt: value.createdAt,
      updatedAt: value.updatedAt,
      ...(lineage?.ok ? { lineage: lineage.value } : {})
    };
  }

  if (
    value.storageVersion === 3 &&
    isTimestamp(value.createdAt) &&
    isCreatedAtNotAfterUpdated(value.createdAt, value.updatedAt) &&
    isGenerationMetadataVersion(value.generation, 3)
  ) {
    const accepted = createAcceptedState(
      value.generation.seed,
      value.summary,
      value.spatial,
      value.assetBindings
    );
    return accepted ? createMigratedProject(accepted, value.createdAt) : null;
  }

  if (
    value.storageVersion === 2 &&
    isTimestamp(value.createdAt) &&
    isCreatedAtNotAfterUpdated(value.createdAt, value.updatedAt) &&
    isGenerationMetadataVersion(value.generation, 2)
  ) {
    const accepted = createAcceptedState(
      value.generation.seed,
      value.summary,
      createEmptyWorldSpatial(),
      []
    );
    return accepted ? createMigratedProject(accepted, value.createdAt) : null;
  }

  if (
    (value.storageVersion === 0 || value.storageVersion === 1) &&
    isGenerationMetadataVersion(value.generation, 1) &&
    isLegacyWorldSummary(value.summary)
  ) {
    const createdAt = isTimestamp(value.createdAt) ? value.createdAt : value.updatedAt;
    if (!isCreatedAtNotAfterUpdated(createdAt, value.updatedAt)) {
      return null;
    }
    const accepted = createAcceptedState(
      value.generation.seed,
      createGeneratedSummary(value.summary, value.generation.seed),
      createEmptyWorldSpatial(),
      []
    );
    return accepted ? createMigratedProject(accepted, createdAt) : null;
  }

  return null;
}

function sortProjects(projects: PersistedWorldProject[]): PersistedWorldProject[] {
  return [...projects].sort(
    (left, right) => (timestampEpoch(right.updatedAt) ?? 0) - (timestampEpoch(left.updatedAt) ?? 0)
  );
}

export function readStoredProjects(storage: Storage): ProjectStoreReadResult {
  let raw: string | null;

  try {
    raw = storage.getItem(PROJECT_STORAGE_KEY);
  } catch {
    return {
      ok: false,
      projects: [],
      error: "Planet Maker could not read local projects from this browser."
    };
  }

  return parseStoredProjects(raw);
}

export function parseStoredProjects(
  raw: string | null,
  maxBytes = MAX_STORED_PROJECT_BYTES
): ProjectStoreReadResult {
  if (raw === null) {
    return { ok: true, projects: [], warnings: [] };
  }

  if (storageByteLength(raw) > maxBytes) {
    return {
      ok: false,
      projects: [],
      error:
        "Saved project data exceeds the supported local storage size. The current draft was left unchanged."
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      ok: false,
      projects: [],
      error: "Saved project data is not valid JSON. The current draft was left unchanged."
    };
  }

  if (!Array.isArray(parsed)) {
    return {
      ok: false,
      projects: [],
      error: "Saved project data has an unsupported shape. The current draft was left unchanged."
    };
  }

  if (parsed.length > MAX_STORED_PROJECTS) {
    return {
      ok: false,
      projects: [],
      error: "Saved project data contains too many projects. The current draft was left unchanged."
    };
  }

  const warnings: string[] = [];
  const byId = new Map<string, PersistedWorldProject>();

  parsed.forEach((entry, index) => {
    const migrated = migrateStoredProject(entry);
    if (!migrated) {
      warnings.push(`Skipped invalid saved project at position ${index + 1}.`);
      return;
    }

    const previous = byId.get(migrated.id);
    if (!previous) {
      byId.set(migrated.id, migrated);
      return;
    }

    warnings.push(`Kept the newest saved project for duplicate id ${migrated.id}.`);
    if ((timestampEpoch(migrated.updatedAt) ?? 0) > (timestampEpoch(previous.updatedAt) ?? 0)) {
      byId.set(migrated.id, migrated);
    }
  });

  return {
    ok: true,
    projects: sortProjects([...byId.values()]),
    warnings
  };
}

function writeProjects(
  storage: Storage,
  projects: PersistedWorldProject[]
): ProjectStoreWriteResult {
  const sorted = sortProjects(projects);

  if (sorted.length > MAX_STORED_PROJECTS) {
    return {
      ok: false,
      error: `Planet Maker cannot save more than ${MAX_STORED_PROJECTS} local projects.`
    };
  }

  try {
    const serialized = JSON.stringify(sorted);
    if (storageByteLength(serialized) > MAX_STORED_PROJECT_BYTES) {
      return {
        ok: false,
        error:
          "Planet Maker cannot save this project because local project data exceeds the supported size."
      };
    }
    storage.setItem(PROJECT_STORAGE_KEY, serialized);
    return { ok: true, projects: sorted };
  } catch {
    return {
      ok: false,
      error:
        "Planet Maker could not save local projects. The current in-memory draft is still open."
    };
  }
}

function refuseUnsafeRewrite(warnings: string[]): ProjectStoreWriteResult | null {
  if (warnings.length === 0) {
    return null;
  }

  return {
    ok: false,
    error:
      "Saved project data contains invalid or duplicate records. No local data was rewritten; preserve or clear the browser data before saving again."
  };
}

export function createProjectId(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }

  if (typeof globalThis.crypto?.getRandomValues === "function") {
    const values = new Uint32Array(2);
    globalThis.crypto.getRandomValues(values);
    return `project-${values[0]?.toString(36)}-${values[1]?.toString(36)}`;
  }

  return `project-${Date.now().toString(36)}`;
}

export function createPersistedProject(
  snapshot: WorldProjectSnapshot,
  options: ProjectFactoryOptions = {}
): PersistedWorldProject {
  const now = options.now ?? new Date().toISOString();
  const copiedSnapshot = structuredClone(snapshot);

  return {
    ...copiedSnapshot,
    projectName: normalizeProjectName(copiedSnapshot.projectName),
    id: options.id ?? createProjectId(),
    storageVersion: PROJECT_STORAGE_VERSION,
    createdAt: now,
    updatedAt: now
  };
}

export function updatePersistedProject(
  project: PersistedWorldProject,
  snapshot: WorldProjectSnapshot,
  now = new Date().toISOString()
): PersistedWorldProject {
  const copiedSnapshot = structuredClone(snapshot);

  return {
    ...project,
    ...copiedSnapshot,
    projectName: normalizeProjectName(copiedSnapshot.projectName),
    updatedAt: now
  };
}

export function renamePersistedProject(
  project: PersistedWorldProject,
  name: string,
  now = new Date().toISOString()
): PersistedWorldProject {
  return {
    ...project,
    projectName: normalizeProjectName(name),
    updatedAt: now
  };
}

export function duplicatePersistedProject(
  project: PersistedWorldProject,
  options: ProjectFactoryOptions = {}
): PersistedWorldProject {
  const now = options.now ?? new Date().toISOString();
  const id = options.id ?? createProjectId();
  if (id === project.id) {
    throw new Error("A duplicated project must receive a different project id.");
  }

  const copy = structuredClone(project);
  const activeBranch = copy.worldStudio.branches.find(
    (branch) => branch.id === copy.worldStudio.activeBranchId
  );

  return {
    ...copy,
    id,
    projectName: normalizeProjectName(`${project.projectName} Copy`),
    lineage: {
      sourceProjectId: project.id,
      ...(activeBranch ? { sourceSnapshotId: activeBranch.headSnapshotId } : {}),
      duplicatedAt: now
    },
    createdAt: now,
    updatedAt: now
  };
}

export function saveStoredProject(
  storage: Storage,
  project: PersistedWorldProject
): ProjectStoreWriteResult {
  const validatedProject = migrateStoredProject(project);
  if (!validatedProject) {
    return {
      ok: false,
      error:
        "The current project data is invalid and was not saved. The current in-memory draft is still open."
    };
  }

  const existing = readStoredProjects(storage);
  if (!existing.ok) {
    return existing;
  }

  const refusal = refuseUnsafeRewrite(existing.warnings);
  if (refusal) {
    return refusal;
  }

  const projects = existing.projects.filter((candidate) => candidate.id !== validatedProject.id);
  projects.push(validatedProject);
  return writeProjects(storage, projects);
}

export function deleteStoredProject(storage: Storage, id: string): ProjectStoreWriteResult {
  const existing = readStoredProjects(storage);
  if (!existing.ok) {
    return existing;
  }

  const refusal = refuseUnsafeRewrite(existing.warnings);
  if (refusal) {
    return refusal;
  }

  return writeProjects(
    storage,
    existing.projects.filter((project) => project.id !== id)
  );
}
