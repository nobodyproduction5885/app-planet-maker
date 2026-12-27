import pmworldSchema from "../../../schemas/pmworld.schema.json";
import { exportWorldAsMarkdown } from "../worldgen/presets";
import type { WorldProjectSnapshot } from "../worldgen/schema";
import { createPmWorldMapSvg } from "./mapSvg";
import {
  PMWORLD_FORMAT_VERSION,
  PMWORLD_MAX_WORLD_JSON_BYTES,
  createPmWorldDocument,
  serializePmWorldDocument,
  validatePmWorldDocument,
  type PmWorldExportOptions,
  type PmWorldMapSource
} from "./pmworld";

export { PMWORLD_MAX_WORLD_JSON_BYTES } from "./pmworld";

export type PmWorldPackageEntry = {
  path: string;
  mediaType: string;
  contents: string;
};

export type PmWorldManifestEntry = {
  path: string;
  mediaType: string;
  byteLength: number;
  sha256: string;
  required: boolean;
};

export type PmWorldManifest = {
  format: "planet-maker-world-archive";
  formatVersion: 1;
  worldFormatVersion: typeof PMWORLD_FORMAT_VERSION;
  exportedAt: string;
  generatorVersion: string;
  projectId: string | null;
  projectName: string;
  requiredEntries: string[];
  entries: PmWorldManifestEntry[];
};

export type PmWorldPackageMembers = {
  manifest: PmWorldManifest;
  entries: PmWorldPackageEntry[];
};

export const REQUIRED_ENTRY_PATHS = [
  "manifest.json",
  "world.json",
  "schemas/pmworld.schema.json",
  "map/map.svg",
  "documents/world-bible.md"
] as const;

export function stableJson(value: unknown): string {
  const normalize = (entry: unknown): unknown => {
    if (Array.isArray(entry)) {
      return entry.map(normalize);
    }
    if (entry && typeof entry === "object") {
      return Object.fromEntries(
        Object.entries(entry)
          .filter(([, child]) => child !== undefined)
          .sort(([left], [right]) => left.localeCompare(right))
          .map(([key, child]) => [key, normalize(child)])
      );
    }
    return entry;
  };

  return `${JSON.stringify(normalize(value), null, 2)}\n`;
}

export function assertSafePackagePath(path: string): void {
  if (
    !path ||
    path.startsWith("/") ||
    /^[A-Za-z]:/.test(path) ||
    path.includes("\\") ||
    path.split("/").some((segment) => !segment || segment === "." || segment === "..") ||
    path.split("/").length > 4
  ) {
    throw new Error(`Unsafe .pmworld package path: ${path}`);
  }
}

export function utf8Bytes(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

export async function sha256Hex(value: string | Uint8Array): Promise<string> {
  const bytes = typeof value === "string" ? utf8Bytes(value) : value;
  const digest = await globalThis.crypto.subtle.digest("SHA-256", Uint8Array.from(bytes).buffer);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function createPmWorldPackageMembers(
  snapshot: WorldProjectSnapshot,
  mapSource: PmWorldMapSource,
  options: PmWorldExportOptions
): Promise<PmWorldPackageMembers> {
  const worldDocument = createPmWorldDocument(snapshot, mapSource, options);
  const validation = validatePmWorldDocument(worldDocument);
  if (!validation.ok) {
    throw new Error(`Cannot export an invalid .pmworld document: ${validation.errors.join(" ")}`);
  }
  const worldJson = serializePmWorldDocument(worldDocument);
  if (utf8Bytes(worldJson).byteLength > PMWORLD_MAX_WORLD_JSON_BYTES) {
    throw new Error(
      "Cannot export .pmworld because world.json exceeds the 10 MiB portable member limit."
    );
  }

  const entries: PmWorldPackageEntry[] = [
    {
      path: "world.json",
      mediaType: "application/json",
      contents: worldJson
    },
    {
      path: "schemas/pmworld.schema.json",
      mediaType: "application/schema+json",
      contents: stableJson(pmworldSchema)
    },
    {
      path: "map/map.svg",
      mediaType: "image/svg+xml",
      contents: createPmWorldMapSvg(snapshot.config, snapshot.generation.seed, mapSource)
    },
    {
      path: "map/grid.json",
      mediaType: "application/json",
      contents: stableJson(worldDocument.spatial.grid)
    },
    {
      path: "map/regions.json",
      mediaType: "application/json",
      contents: stableJson(worldDocument.spatial.regions)
    },
    {
      path: "map/routes.json",
      mediaType: "application/json",
      contents: stableJson(worldDocument.spatial.routes)
    },
    {
      path: "map/points-of-interest.json",
      mediaType: "application/json",
      contents: stableJson({
        settlements: worldDocument.spatial.settlements,
        pointsOfInterest: worldDocument.spatial.pointsOfInterest
      })
    },
    {
      path: "bindings/asset-bindings.json",
      mediaType: "application/json",
      contents: stableJson(worldDocument.assetBindings)
    },
    {
      path: "documents/world-bible.md",
      mediaType: "text/markdown;charset=utf-8",
      contents: `${exportWorldAsMarkdown(
        snapshot.config,
        snapshot.summary,
        snapshot.generation.seed,
        options.exportedAt
      )}\n`
    }
  ].sort((left, right) => left.path.localeCompare(right.path));

  entries.forEach((entry) => assertSafePackagePath(entry.path));
  const requiredPaths = new Set<string>(REQUIRED_ENTRY_PATHS);
  const manifestEntries = await Promise.all(
    entries.map(
      async (entry): Promise<PmWorldManifestEntry> => ({
        path: entry.path,
        mediaType: entry.mediaType,
        byteLength: utf8Bytes(entry.contents).byteLength,
        sha256: await sha256Hex(entry.contents),
        required: requiredPaths.has(entry.path)
      })
    )
  );

  const manifest: PmWorldManifest = {
    format: "planet-maker-world-archive",
    formatVersion: 1,
    worldFormatVersion: PMWORLD_FORMAT_VERSION,
    exportedAt: options.exportedAt,
    generatorVersion: options.generatorVersion,
    projectId: options.projectId ?? null,
    projectName: snapshot.projectName,
    requiredEntries: [...REQUIRED_ENTRY_PATHS],
    entries: manifestEntries
  };

  const manifestEntry: PmWorldPackageEntry = {
    path: "manifest.json",
    mediaType: "application/json",
    contents: stableJson(manifest)
  };

  return {
    manifest,
    entries: [manifestEntry, ...entries].sort((left, right) => left.path.localeCompare(right.path))
  };
}
