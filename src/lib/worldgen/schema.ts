import type { WorldStudioState } from "../worldstudio/types";

export const WORLD_SCHEMA_VERSION = 4 as const;
export const PROJECT_STORAGE_VERSION = 4 as const;
export const DEFAULT_WORLD_SEED = "aetheryn-001";

export const WORLD_SECTION_KEYS = [
  "geography",
  "climate",
  "cultures",
  "languages",
  "mythology",
  "ecosystems"
] as const;

export type WorldSectionKey = (typeof WORLD_SECTION_KEYS)[number];
export type WorldSectionOrigin = "generated" | "edited" | "imported";
export type WorldSectionRevisionReason = "manual-edit" | "regeneration" | "restore" | "import";

export type PlanetConfig = {
  name: string;
  genre: string;
  tone: string;
  magicLevel: number; // 0–10
  techLevel: number; // 0–10
  weirdness: number; // 0–10
  themes: string;
  constraints: string;
};

export type GenerationMetadata = {
  seed: string;
  schemaVersion: typeof WORLD_SCHEMA_VERSION;
};

export type WorldSectionRevision = {
  id: string;
  text: string;
  origin: WorldSectionOrigin;
  generationSeed: string;
  generationVariant: number;
  reason: WorldSectionRevisionReason;
};

export type WorldSection = {
  key: WorldSectionKey;
  text: string;
  origin: WorldSectionOrigin;
  generationSeed: string;
  generationVariant: number;
  revision: number;
  history: WorldSectionRevision[];
};

export type WorldSummary = Record<WorldSectionKey, WorldSection>;

export type WorldPoint = {
  x: number;
  y: number;
};

export type WorldRegion = {
  id: string;
  name: string;
  polygon: WorldPoint[];
  tags: string[];
  semanticKey: string;
  traversalCost?: number;
};

export type WorldSettlement = {
  id: string;
  name: string;
  position: WorldPoint;
  scale: "village" | "town" | "city" | "capital";
  regionId?: string;
  tags: string[];
  semanticKey: string;
};

export type WorldRoute = {
  id: string;
  name: string;
  kind: "road" | "trail" | "river" | "sea-lane" | "rail" | "air-route" | "other";
  path: WorldPoint[];
  traversalCost: number;
  semanticKey: string;
};

export type WorldPointOfInterest = {
  id: string;
  name: string;
  kind: "landmark" | "ruin" | "resource" | "danger" | "sacred-site" | "spawn" | "other";
  position: WorldPoint;
  tags: string[];
  dangerLevel: number;
  semanticKey: string;
};

export type WorldGridCell = {
  x: number;
  y: number;
  terrain: string;
  walkable: boolean;
  movementCost: number;
  regionId?: string;
  elevationBand?: number;
  semanticKey: string;
};

export type WorldSpatial = {
  regions: WorldRegion[];
  settlements: WorldSettlement[];
  routes: WorldRoute[];
  pointsOfInterest: WorldPointOfInterest[];
  grid: {
    width: number;
    height: number;
    cells: WorldGridCell[];
  };
};

export type WorldAssetBinding = {
  semanticKey: string;
  displayName?: string;
  hints?: Record<string, string | number | boolean>;
};

export function createEmptyWorldSpatial(): WorldSpatial {
  return {
    regions: [],
    settlements: [],
    routes: [],
    pointsOfInterest: [],
    grid: { width: 0, height: 0, cells: [] }
  };
}

export type WorldProjectSnapshot = {
  projectName: string;
  config: PlanetConfig;
  generation: GenerationMetadata;
  summary: WorldSummary;
  spatial: WorldSpatial;
  assetBindings: WorldAssetBinding[];
  worldStudio: WorldStudioState;
};

export type WorldProjectLineage = {
  sourceProjectId: string;
  sourceSnapshotId?: string;
  duplicatedAt: string;
};

export type PersistedWorldProject = WorldProjectSnapshot & {
  id: string;
  storageVersion: typeof PROJECT_STORAGE_VERSION;
  createdAt: string;
  updatedAt: string;
  lineage?: WorldProjectLineage;
};
