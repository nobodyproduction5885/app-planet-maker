import {
  validateCurrent as schemaValidator,
  validateLegacyV3 as legacyV3SchemaValidator
} from "./generated/pmworld-validators.cjs";
import { migrateStoredProject } from "../projects/localProjectStore";
import {
  PROJECT_STORAGE_VERSION,
  WORLD_SCHEMA_VERSION,
  WORLD_SECTION_KEYS,
  type PersistedWorldProject,
  type PlanetConfig,
  type WorldAssetBinding,
  type WorldGridCell,
  type WorldPoint,
  type WorldPointOfInterest,
  type WorldProjectSnapshot,
  type WorldRegion,
  type WorldRoute,
  type WorldSettlement,
  type WorldSpatial,
  type WorldSummary
} from "../worldgen/schema";
import { isWorldAssetBindings, validateWorldSpatial } from "../worldgen/spatialValidation";
import {
  createInitialWorldStudioState,
  validateWorldAcceptedState,
  validateWorldStudioState
} from "../worldstudio/validation";
import type { WorldAcceptedState, WorldStudioState } from "../worldstudio/types";

export const PMWORLD_FORMAT = "planet-maker-world" as const;
export const PMWORLD_FORMAT_VERSION = 1 as const;
export const PMWORLD_MAX_WORLD_JSON_BYTES = 10 * 1024 * 1024;

export type PmWorldPoint = WorldPoint;

export type PmWorldMapSource = {
  continents: Array<{
    label: string;
    x: number;
    y: number;
    radiusX: number;
    radiusY: number;
  }>;
  magicSites: PmWorldPoint[];
  techHubs: PmWorldPoint[];
  anomalies: PmWorldPoint[];
};

export type PmWorldMap = {
  coordinateSystem: {
    origin: "top-left";
    positiveX: "right";
    positiveY: "down";
    units: "normalized";
  };
  width: number;
  height: number;
  continents: Array<{
    id: string;
    label: string;
    center: PmWorldPoint;
    radiusX: number;
    radiusY: number;
  }>;
  markers: Array<{
    id: string;
    kind: "magic-site" | "technology-hub" | "anomaly";
    position: PmWorldPoint;
    semanticKey: string;
  }>;
};

export type PmWorldRegion = WorldRegion;
export type PmWorldSettlement = WorldSettlement;
export type PmWorldRoute = WorldRoute;
export type PmWorldPointOfInterest = WorldPointOfInterest;
export type PmWorldGridCell = WorldGridCell;
export type PmWorldSpatial = WorldSpatial;
export type PmWorldAssetBinding = WorldAssetBinding;

export type PmWorldProject = {
  id: string | null;
  projectName: string;
  worldSchemaVersion: typeof WORLD_SCHEMA_VERSION;
  storageSchemaVersion: typeof PROJECT_STORAGE_VERSION;
  seed: string;
  config: PlanetConfig;
  sections: WorldSummary;
  worldStudio: WorldStudioState;
  createdAt: string | null;
  updatedAt: string | null;
};

/**
 * The archive container remains formatVersion 1. This shape is accepted only
 * at import time, then deterministically migrated to the current v4 project
 * shape without mutating the parsed source document.
 */
export type PmWorldLegacyV3Project = Omit<
  PmWorldProject,
  "worldSchemaVersion" | "storageSchemaVersion" | "worldStudio"
> & {
  worldSchemaVersion: 3;
  storageSchemaVersion: 3;
};

export type PmWorldDocument = {
  format: typeof PMWORLD_FORMAT;
  formatVersion: typeof PMWORLD_FORMAT_VERSION;
  exportedAt: string;
  generator: {
    name: "Planet Maker";
    version: string;
  };
  project: PmWorldProject;
  map: PmWorldMap;
  spatial: PmWorldSpatial;
  assetBindings: PmWorldAssetBinding[];
};

export type PmWorldLegacyDocumentV3 = Omit<PmWorldDocument, "project"> & {
  project: PmWorldLegacyV3Project;
};

export type PmWorldExportOptions = {
  exportedAt: string;
  generatorVersion: string;
  projectId?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  spatial?: Partial<PmWorldSpatial>;
  assetBindings?: PmWorldAssetBinding[];
};

export type PmWorldValidationResult =
  | { ok: true; value: PmWorldDocument }
  | { ok: false; errors: string[] };

export type PmWorldImportMetadata = {
  sourceWorldSchemaVersion: 3 | typeof WORLD_SCHEMA_VERSION;
  sourceStorageSchemaVersion: 3 | typeof PROJECT_STORAGE_VERSION;
  migration: "none" | "v3-to-v4";
};

export type PmWorldDocumentImportResult =
  | {
      ok: true;
      document: PmWorldDocument;
      warnings: string[];
      metadata: PmWorldImportMetadata;
    }
  | { ok: false; errors: string[] };

export type PlainProjectImportMetadata = {
  sourceStorageVersion: 0 | 1 | 2 | 3 | typeof PROJECT_STORAGE_VERSION;
  migrated: boolean;
};

export type PlainProjectImportResult =
  | {
      ok: true;
      project: PersistedWorldProject;
      warnings: string[];
      metadata: PlainProjectImportMetadata;
    }
  | { ok: false; errors: string[] };

type JsonPrimitive = string | number | boolean | null;
type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

function normalizeId(value: string): string {
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._:-]+/g, "-")
    .replace(/^-+|-+$/g, "");

  return normalized || "item";
}

function compareById<T extends { id: string }>(left: T, right: T): number {
  return left.id.localeCompare(right.id);
}

function emptySpatial(): PmWorldSpatial {
  return {
    regions: [],
    settlements: [],
    routes: [],
    pointsOfInterest: [],
    grid: {
      width: 0,
      height: 0,
      cells: []
    }
  };
}

function normalizeSpatial(value: Partial<PmWorldSpatial> | undefined): PmWorldSpatial {
  const fallback = emptySpatial();

  return {
    regions: [...(value?.regions ?? fallback.regions)].sort(compareById),
    settlements: [...(value?.settlements ?? fallback.settlements)].sort(compareById),
    routes: [...(value?.routes ?? fallback.routes)].sort(compareById),
    pointsOfInterest: [...(value?.pointsOfInterest ?? fallback.pointsOfInterest)].sort(compareById),
    grid: {
      width: value?.grid?.width ?? fallback.grid.width,
      height: value?.grid?.height ?? fallback.grid.height,
      cells: [...(value?.grid?.cells ?? fallback.grid.cells)].sort(
        (left, right) => left.y - right.y || left.x - right.x
      )
    }
  };
}

export function createPmWorldMap(source: PmWorldMapSource): PmWorldMap {
  const continents = source.continents.map((continent, index) => ({
    id: `continent-${normalizeId(continent.label)}-${index + 1}`,
    label: continent.label,
    center: { x: continent.x, y: continent.y },
    radiusX: continent.radiusX,
    radiusY: continent.radiusY
  }));

  const markers: PmWorldMap["markers"] = [
    ...source.magicSites.map((position, index) => ({
      id: `magic-site-${index + 1}`,
      kind: "magic-site" as const,
      position: { ...position },
      semanticKey: "poi.magic-site"
    })),
    ...source.techHubs.map((position, index) => ({
      id: `technology-hub-${index + 1}`,
      kind: "technology-hub" as const,
      position: { ...position },
      semanticKey: "poi.technology-hub"
    })),
    ...source.anomalies.map((position, index) => ({
      id: `anomaly-${index + 1}`,
      kind: "anomaly" as const,
      position: { ...position },
      semanticKey: "poi.anomaly"
    }))
  ].sort(compareById);

  return {
    coordinateSystem: {
      origin: "top-left",
      positiveX: "right",
      positiveY: "down",
      units: "normalized"
    },
    width: 100,
    height: 100,
    continents: continents.sort(compareById),
    markers
  };
}

export function createPmWorldDocument(
  snapshot: WorldProjectSnapshot,
  mapSource: PmWorldMapSource,
  options: PmWorldExportOptions
): PmWorldDocument {
  return {
    format: PMWORLD_FORMAT,
    formatVersion: PMWORLD_FORMAT_VERSION,
    exportedAt: options.exportedAt,
    generator: {
      name: "Planet Maker",
      version: options.generatorVersion
    },
    project: {
      id: options.projectId ?? null,
      projectName: snapshot.projectName,
      worldSchemaVersion: WORLD_SCHEMA_VERSION,
      storageSchemaVersion: PROJECT_STORAGE_VERSION,
      seed: snapshot.generation.seed,
      config: structuredClone(snapshot.config),
      sections: structuredClone(snapshot.summary),
      worldStudio: structuredClone(snapshot.worldStudio),
      createdAt: options.createdAt ?? null,
      updatedAt: options.updatedAt ?? null
    },
    map: createPmWorldMap(mapSource),
    spatial: normalizeSpatial(options.spatial ?? snapshot.spatial),
    assetBindings: [...(options.assetBindings ?? snapshot.assetBindings)].sort((left, right) =>
      left.semanticKey.localeCompare(right.semanticKey)
    )
  };
}

export function createWorldProjectSnapshotFromPmWorld(
  document: PmWorldDocument
): WorldProjectSnapshot {
  const validation = validatePmWorldDocument(document);
  if (!validation.ok) {
    throw new Error(
      "Cannot create a project snapshot from an invalid .pmworld document: " +
        validation.errors.join(" ")
    );
  }

  const source = validation.value;
  return {
    projectName: source.project.projectName,
    config: structuredClone(source.project.config),
    generation: {
      seed: source.project.seed,
      schemaVersion: WORLD_SCHEMA_VERSION
    },
    summary: structuredClone(source.project.sections),
    spatial: structuredClone(source.spatial),
    assetBindings: structuredClone(source.assetBindings),
    worldStudio: structuredClone(source.project.worldStudio)
  };
}

function canonicalize(value: unknown): JsonValue {
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return value;
  }

  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new Error("Cannot serialize a non-finite number in a .pmworld document.");
    }
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((entry) => canonicalize(entry));
  }

  if (typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, entry]) => entry !== undefined)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, entry]) => [key, canonicalize(entry)])
    );
  }

  throw new Error(`Unsupported value in .pmworld serialization: ${typeof value}`);
}

export function serializePmWorldDocument(document: PmWorldDocument): string {
  const serialized = JSON.stringify(canonicalize(document), null, 2) + "\n";
  if (new TextEncoder().encode(serialized).byteLength > PMWORLD_MAX_WORLD_JSON_BYTES) {
    throw new Error(
      "Cannot serialize .pmworld because world.json exceeds the 10 MiB portable member limit."
    );
  }
  return serialized;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isIsoTimestamp(value: unknown): value is string {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

function hasValidSections(value: unknown): value is WorldSummary {
  if (!isRecord(value)) {
    return false;
  }

  return WORLD_SECTION_KEYS.every((key) => {
    const section = value[key];
    return (
      isRecord(section) &&
      section.key === key &&
      typeof section.text === "string" &&
      section.text.length <= 1_000_000 &&
      ["generated", "edited", "imported"].includes(String(section.origin)) &&
      typeof section.generationSeed === "string" &&
      Number.isInteger(section.generationVariant) &&
      Number(section.generationVariant) >= 0 &&
      Number.isInteger(section.revision) &&
      Number(section.revision) >= 0 &&
      Array.isArray(section.history)
    );
  });
}

function hasValidLegacySections(value: unknown): value is WorldSummary {
  return (
    hasValidSections(value) && WORLD_SECTION_KEYS.every((key) => value[key].text.trim().length > 0)
  );
}

function acceptedStateFromDocument(
  value: Record<string, unknown>,
  errors: string[]
): WorldAcceptedState | null {
  if (!isRecord(value.project)) {
    errors.push("project must be an object.");
    return null;
  }

  const accepted = validateWorldAcceptedState({
    projectName: value.project.projectName,
    config: value.project.config,
    generation: {
      seed: value.project.seed,
      schemaVersion: WORLD_SCHEMA_VERSION
    },
    summary: value.project.sections,
    spatial: value.spatial,
    assetBindings: value.assetBindings
  });
  if (!accepted.ok) {
    errors.push(...accepted.errors.map((error) => "project accepted state " + error));
    return null;
  }
  return accepted.value;
}

function addSchemaErrors(
  errors: string[],
  validator: typeof schemaValidator,
  value: unknown
): void {
  if (validator(value)) {
    return;
  }
  errors.push(
    ...(validator.errors ?? []).map(
      (error) => (error.instancePath || "world.json") + " " + (error.message ?? "is invalid") + "."
    )
  );
}

export function validatePmWorldDocument(value: unknown): PmWorldValidationResult {
  const errors: string[] = [];

  if (!isRecord(value)) {
    return { ok: false, errors: ["The world document must be a JSON object."] };
  }

  if (!schemaValidator(value)) {
    errors.push(
      ...(schemaValidator.errors ?? []).map(
        (error) => `${error.instancePath || "world.json"} ${error.message ?? "is invalid"}.`
      )
    );
  }

  if (value.format !== PMWORLD_FORMAT) {
    errors.push(`format must equal ${PMWORLD_FORMAT}.`);
  }
  if (value.formatVersion !== PMWORLD_FORMAT_VERSION) {
    errors.push(`formatVersion must equal ${PMWORLD_FORMAT_VERSION}.`);
  }
  if (!isIsoTimestamp(value.exportedAt)) {
    errors.push("exportedAt must be a valid ISO timestamp.");
  }

  if (!isRecord(value.generator) || value.generator.name !== "Planet Maker") {
    errors.push("generator must identify Planet Maker.");
  }

  if (!isRecord(value.project)) {
    errors.push("project must be an object.");
  } else {
    if (typeof value.project.projectName !== "string" || !value.project.projectName.trim()) {
      errors.push("project.projectName must be a non-empty string.");
    }
    if (value.project.worldSchemaVersion !== WORLD_SCHEMA_VERSION) {
      errors.push(`project.worldSchemaVersion must equal ${WORLD_SCHEMA_VERSION}.`);
    }
    if (value.project.storageSchemaVersion !== PROJECT_STORAGE_VERSION) {
      errors.push(`project.storageSchemaVersion must equal ${PROJECT_STORAGE_VERSION}.`);
    }
    if (typeof value.project.seed !== "string" || !value.project.seed.trim()) {
      errors.push("project.seed must be a non-empty string.");
    }
    if (!isRecord(value.project.config)) {
      errors.push("project.config must be an object.");
    }
    if (!hasValidSections(value.project.sections)) {
      errors.push("project.sections must contain six valid accepted section records.");
    }
  }

  if (
    !isRecord(value.map) ||
    !Array.isArray(value.map.continents) ||
    !Array.isArray(value.map.markers)
  ) {
    errors.push("map must contain continent and marker arrays.");
  }

  const spatialValidation = validateWorldSpatial(value.spatial);
  if (!spatialValidation.ok) {
    errors.push(...spatialValidation.errors);
  }

  if (!isWorldAssetBindings(value.assetBindings)) {
    errors.push("assetBindings must contain unique, valid semantic-key records.");
  }

  const accepted = acceptedStateFromDocument(value, errors);
  if (!isRecord(value.project) || !isRecord(value.project.worldStudio)) {
    errors.push("project.worldStudio must be a complete World Studio state object.");
  } else if (accepted) {
    const studio = validateWorldStudioState(value.project.worldStudio, accepted);
    if (!studio.ok) {
      errors.push(...studio.errors);
    }
  }

  const uniqueErrors = [...new Set(errors)];
  return uniqueErrors.length === 0
    ? { ok: true, value: value as PmWorldDocument }
    : { ok: false, errors: uniqueErrors };
}

export function validatePmWorldLegacyV3Document(
  value: unknown
): { ok: true; value: PmWorldLegacyDocumentV3 } | { ok: false; errors: string[] } {
  const errors: string[] = [];

  if (!isRecord(value)) {
    return { ok: false, errors: ["The world document must be a JSON object."] };
  }

  addSchemaErrors(errors, legacyV3SchemaValidator, value);

  if (value.format !== PMWORLD_FORMAT) {
    errors.push("format must equal " + PMWORLD_FORMAT + ".");
  }
  if (value.formatVersion !== PMWORLD_FORMAT_VERSION) {
    errors.push("formatVersion must equal " + PMWORLD_FORMAT_VERSION + ".");
  }
  if (!isIsoTimestamp(value.exportedAt)) {
    errors.push("exportedAt must be a valid ISO timestamp.");
  }
  if (!isRecord(value.generator) || value.generator.name !== "Planet Maker") {
    errors.push("generator must identify Planet Maker.");
  }

  if (!isRecord(value.project)) {
    errors.push("project must be an object.");
  } else {
    if (typeof value.project.projectName !== "string" || !value.project.projectName.trim()) {
      errors.push("project.projectName must be a non-empty string.");
    }
    if (value.project.worldSchemaVersion !== 3) {
      errors.push("project.worldSchemaVersion must equal 3.");
    }
    if (value.project.storageSchemaVersion !== 3) {
      errors.push("project.storageSchemaVersion must equal 3.");
    }
    if (typeof value.project.seed !== "string" || !value.project.seed.trim()) {
      errors.push("project.seed must be a non-empty string.");
    }
    if (!isRecord(value.project.config)) {
      errors.push("project.config must be an object.");
    }
    if (!hasValidLegacySections(value.project.sections)) {
      errors.push("project.sections must contain six valid accepted section records.");
    }
    if (value.project.createdAt !== null && !isIsoTimestamp(value.project.createdAt)) {
      errors.push("project.createdAt must be a valid ISO timestamp or null.");
    }
    if (value.project.updatedAt !== null && !isIsoTimestamp(value.project.updatedAt)) {
      errors.push("project.updatedAt must be a valid ISO timestamp or null.");
    }
    if (
      typeof value.project.createdAt === "string" &&
      typeof value.project.updatedAt === "string" &&
      isIsoTimestamp(value.project.createdAt) &&
      isIsoTimestamp(value.project.updatedAt) &&
      Date.parse(value.project.createdAt) > Date.parse(value.project.updatedAt)
    ) {
      errors.push("project.createdAt may not be later than project.updatedAt.");
    }
  }

  if (
    !isRecord(value.map) ||
    !Array.isArray(value.map.continents) ||
    !Array.isArray(value.map.markers)
  ) {
    errors.push("map must contain continent and marker arrays.");
  }

  const spatialValidation = validateWorldSpatial(value.spatial);
  if (!spatialValidation.ok) {
    errors.push(...spatialValidation.errors);
  }

  if (!isWorldAssetBindings(value.assetBindings)) {
    errors.push("assetBindings must contain unique, valid semantic-key records.");
  }

  acceptedStateFromDocument(value, errors);
  const uniqueErrors = [...new Set(errors)];
  return uniqueErrors.length === 0
    ? { ok: true, value: value as unknown as PmWorldLegacyDocumentV3 }
    : { ok: false, errors: uniqueErrors };
}

function normalizeIsoTimestamp(value: string): string {
  return new Date(value).toISOString();
}

function migrateLegacyV3Document(legacy: PmWorldLegacyDocumentV3): PmWorldDocumentImportResult {
  const errors: string[] = [];
  const accepted = acceptedStateFromDocument(legacy as unknown as Record<string, unknown>, errors);
  if (!accepted) {
    return { ok: false, errors: [...new Set(errors)] };
  }

  const project = legacy.project;
  const initialSnapshotTimestamp = normalizeIsoTimestamp(
    project.updatedAt ?? project.createdAt ?? legacy.exportedAt
  );
  const document: PmWorldDocument = {
    format: PMWORLD_FORMAT,
    formatVersion: PMWORLD_FORMAT_VERSION,
    exportedAt: normalizeIsoTimestamp(legacy.exportedAt),
    generator: structuredClone(legacy.generator),
    project: {
      id: project.id,
      projectName: project.projectName,
      worldSchemaVersion: WORLD_SCHEMA_VERSION,
      storageSchemaVersion: PROJECT_STORAGE_VERSION,
      seed: project.seed,
      config: structuredClone(project.config),
      sections: structuredClone(project.sections),
      worldStudio: createInitialWorldStudioState(accepted, initialSnapshotTimestamp),
      createdAt: project.createdAt === null ? null : normalizeIsoTimestamp(project.createdAt),
      updatedAt: project.updatedAt === null ? null : normalizeIsoTimestamp(project.updatedAt)
    },
    map: structuredClone(legacy.map),
    spatial: structuredClone(legacy.spatial),
    assetBindings: structuredClone(legacy.assetBindings)
  };

  const validation = validatePmWorldDocument(document);
  if (!validation.ok) {
    return { ok: false, errors: validation.errors };
  }

  const timestampValues = [legacy.exportedAt, project.createdAt, project.updatedAt].filter(
    (timestamp): timestamp is string => timestamp !== null
  );
  const timestampsWereNormalized = timestampValues.some(
    (timestamp) => normalizeIsoTimestamp(timestamp) !== timestamp
  );
  return {
    ok: true,
    document: validation.value,
    warnings: [
      "Migrated internal .pmworld project schema v3/storage v3 to v4 in memory. A Main branch and initial snapshot were created with empty World Studio creative history; save or export the world again to retain that history.",
      ...(timestampsWereNormalized
        ? ["Normalized legacy .pmworld timestamps to canonical UTC during migration."]
        : [])
    ],
    metadata: {
      sourceWorldSchemaVersion: 3,
      sourceStorageSchemaVersion: 3,
      migration: "v3-to-v4"
    }
  };
}

export function importPmWorldDocument(value: unknown): PmWorldDocumentImportResult {
  if (
    isRecord(value) &&
    isRecord(value.project) &&
    value.project.worldSchemaVersion === 3 &&
    value.project.storageSchemaVersion === 3
  ) {
    const legacy = validatePmWorldLegacyV3Document(value);
    return legacy.ok ? migrateLegacyV3Document(legacy.value) : legacy;
  }

  const validation = validatePmWorldDocument(value);
  if (!validation.ok) {
    return validation;
  }

  return {
    ok: true,
    document: validation.value,
    warnings: [],
    metadata: {
      sourceWorldSchemaVersion: WORLD_SCHEMA_VERSION,
      sourceStorageSchemaVersion: PROJECT_STORAGE_VERSION,
      migration: "none"
    }
  };
}

function supportedStorageVersion(
  value: unknown
): 0 | 1 | 2 | 3 | typeof PROJECT_STORAGE_VERSION | null {
  if (!isRecord(value)) {
    return null;
  }

  if (value.storageVersion === undefined) {
    return 0;
  }

  switch (value.storageVersion) {
    case 0:
      return 0;
    case 1:
      return 1;
    case 2:
      return 2;
    case 3:
      return 3;
    case PROJECT_STORAGE_VERSION:
      return PROJECT_STORAGE_VERSION;
    default:
      return null;
  }
}

/**
 * Imports a single local-project JSON object without reading or writing
 * browser storage. The established storage migrator remains the sole source
 * of truth for v0-v4 compatibility and performs no mutation of the input.
 */
export function importPlainProjectJson(value: unknown): PlainProjectImportResult {
  const sourceStorageVersion = supportedStorageVersion(value);
  if (sourceStorageVersion === null) {
    return {
      ok: false,
      errors: ["The plain project JSON has an unsupported or missing storageVersion."]
    };
  }

  const migrationInput =
    sourceStorageVersion === 0 && isRecord(value) && value.storageVersion === undefined
      ? { ...value, storageVersion: 0 }
      : value;
  const project = migrateStoredProject(migrationInput);
  if (!project) {
    return {
      ok: false,
      errors: [
        "The plain project JSON is not a valid storage-v" +
          sourceStorageVersion +
          " Planet Maker project."
      ]
    };
  }

  const migrated = sourceStorageVersion !== PROJECT_STORAGE_VERSION;
  return {
    ok: true,
    project: structuredClone(project),
    warnings: migrated
      ? [
          "Migrated plain project JSON from storage v" +
            sourceStorageVersion +
            " to v" +
            PROJECT_STORAGE_VERSION +
            " in memory. Save it locally or export it again to retain the upgraded World Studio state."
        ]
      : [],
    metadata: {
      sourceStorageVersion,
      migrated
    }
  };
}
