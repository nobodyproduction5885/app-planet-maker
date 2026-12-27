import { readFile } from "node:fs/promises";
import path from "node:path";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { createMapPreviewModel } from "@/lib/worldgen/mapModel";
import {
  PMWORLD_ARCHIVE_LIMITS,
  createPmWorldArchive,
  readPlainProjectJson,
  readPmWorldArchive,
  readPmWorldJsonWithMetadata
} from "@/lib/export/archive";
import {
  PMWORLD_MAX_WORLD_JSON_BYTES,
  createPmWorldPackageMembers,
  sha256Hex
} from "@/lib/export/packageEntries";
import {
  createPmWorldDocument,
  createWorldProjectSnapshotFromPmWorld,
  importPlainProjectJson,
  importPmWorldDocument,
  serializePmWorldDocument
} from "@/lib/export/pmworld";
import { createPersistedProject } from "@/lib/projects/localProjectStore";
import { defaultPlanetConfig, generateWorldSummary } from "@/lib/worldgen/presets";
import {
  WORLD_SCHEMA_VERSION,
  WORLD_SECTION_KEYS,
  createEmptyWorldSpatial,
  type WorldProjectSnapshot
} from "@/lib/worldgen/schema";
import { createInitialWorldStudioState } from "@/lib/worldstudio/validation";
import type { WorldAcceptedState } from "@/lib/worldstudio/types";

const FIXED_EXPORT = "2026-07-30T10:00:00.000Z";
const FIXED_CREATED = "2026-07-30T09:00:00.000Z";
const FIXED_UPDATED = "2026-07-30T09:30:00.000Z";

function createSnapshot(seed = "pmworld-migration"): WorldProjectSnapshot {
  const config = { ...defaultPlanetConfig, name: "Portable Migration Δ" };
  const accepted: WorldAcceptedState = {
    projectName: config.name,
    config,
    generation: { seed, schemaVersion: WORLD_SCHEMA_VERSION },
    summary: generateWorldSummary(config, seed),
    spatial: createEmptyWorldSpatial(),
    assetBindings: []
  };
  return {
    ...accepted,
    worldStudio: createInitialWorldStudioState(accepted, FIXED_CREATED)
  };
}

async function legacyV3Fixture(): Promise<Record<string, unknown>> {
  const raw = await readFile(
    path.join(process.cwd(), "fixtures", "pmworld", "legacy-v3-minimal.json"),
    "utf8"
  );
  return JSON.parse(raw) as Record<string, unknown>;
}

async function legacyV3Archive(): Promise<Uint8Array> {
  const snapshot = createSnapshot("legacy-archive-wrapper");
  const archive = await createPmWorldArchive(
    snapshot,
    createMapPreviewModel(snapshot.config, snapshot.generation.seed),
    {
      exportedAt: FIXED_EXPORT,
      generatorVersion: "0.1.0",
      projectId: "legacy-archive-wrapper",
      createdAt: FIXED_CREATED,
      updatedAt: FIXED_UPDATED
    },
    new Date(1980, 0, 1, 0, 0, 0)
  );
  const files = unzipSync(archive);
  const legacy = await legacyV3Fixture();
  const worldBytes = strToU8(JSON.stringify(legacy));
  files["world.json"] = worldBytes;
  const manifest = JSON.parse(strFromU8(files["manifest.json"]!)) as {
    entries: Array<{ path: string; byteLength: number; sha256: string }>;
  };
  const worldEntry = manifest.entries.find((entry) => entry.path === "world.json");
  if (!worldEntry) {
    throw new Error("The generated archive did not include world.json in its manifest.");
  }
  worldEntry.byteLength = worldBytes.byteLength;
  worldEntry.sha256 = await sha256Hex(worldBytes);
  files["manifest.json"] = strToU8(JSON.stringify(manifest));
  return zipSync(files, { level: 6 });
}

function createUnversionedV0Project(): Record<string, unknown> {
  return {
    id: "plain-v0-project",
    projectName: "Unversioned Legacy",
    config: { ...defaultPlanetConfig, name: "Unversioned Legacy" },
    generation: { seed: "plain-v0-seed", schemaVersion: 1 },
    summary: Object.fromEntries(WORLD_SECTION_KEYS.map((key) => [key, "Legacy " + key + " text."])),
    updatedAt: FIXED_UPDATED
  };
}

describe(".pmworld v4 migration and import adapters", () => {
  it("migrates the checked-in v3 vector in memory without mutating it", async () => {
    const legacy = await legacyV3Fixture();
    const before = structuredClone(legacy);
    const imported = importPmWorldDocument(legacy);

    expect(imported.ok).toBe(true);
    if (!imported.ok) {
      throw new Error(imported.errors.join(" "));
    }

    expect(legacy).toEqual(before);
    expect(imported.metadata).toEqual({
      sourceWorldSchemaVersion: 3,
      sourceStorageSchemaVersion: 3,
      migration: "v3-to-v4"
    });
    expect(imported.warnings.join(" ")).toContain("save or export the world again");
    expect(imported.document.project.worldSchemaVersion).toBe(WORLD_SCHEMA_VERSION);
    expect(imported.document.project.worldStudio.branches).toEqual([
      expect.objectContaining({ name: "Main", isMain: true })
    ]);
    expect(imported.document.project.worldStudio.snapshots).toHaveLength(1);
    expect(imported.document.project.worldStudio.sparkHistory).toEqual([]);
    expect(imported.document.project.worldStudio.openQuestions).toEqual([]);

    const snapshot = createWorldProjectSnapshotFromPmWorld(imported.document);
    snapshot.worldStudio.openQuestions.push({
      id: "question-clone-check",
      title: "Clone check",
      question: "Was the portable document cloned?",
      status: "open",
      priority: "low",
      linkedSections: [],
      linkedEntityIds: [],
      source: "manual",
      createdAt: FIXED_UPDATED,
      resolutionNotes: ""
    });
    expect(imported.document.project.worldStudio.openQuestions).toEqual([]);
  });

  it("surfaces v3 migration warnings and metadata through archive and standalone JSON readers", async () => {
    const legacy = await legacyV3Fixture();
    const json = readPmWorldJsonWithMetadata(strToU8(JSON.stringify(legacy)));
    const archive = await readPmWorldArchive(await legacyV3Archive());

    expect(json.migration.migration).toBe("v3-to-v4");
    expect(json.warnings).toHaveLength(1);
    expect(archive.migration).toEqual(json.migration);
    expect(archive.warnings).toEqual(json.warnings);
    expect(archive.document.project.worldStudio.snapshots[0]?.name).toBe("Initial accepted world");
  });

  it("accepts a strict current v4 document without migration warnings", () => {
    const snapshot = createSnapshot();
    const document = createPmWorldDocument(
      snapshot,
      createMapPreviewModel(snapshot.config, snapshot.generation.seed),
      {
        exportedAt: FIXED_EXPORT,
        generatorVersion: "0.1.0",
        projectId: "current-v4",
        createdAt: FIXED_CREATED,
        updatedAt: FIXED_UPDATED
      }
    );
    const imported = importPmWorldDocument(document);

    expect(imported).toMatchObject({
      ok: true,
      warnings: [],
      metadata: {
        sourceWorldSchemaVersion: WORLD_SCHEMA_VERSION,
        sourceStorageSchemaVersion: 4,
        migration: "none"
      }
    });
  });

  it("rejects malformed current Studio graphs without mutating the input document", () => {
    const snapshot = createSnapshot("malformed-studio");
    const document = createPmWorldDocument(
      snapshot,
      createMapPreviewModel(snapshot.config, snapshot.generation.seed),
      {
        exportedAt: FIXED_EXPORT,
        generatorVersion: "0.1.0",
        projectId: "malformed-studio",
        createdAt: FIXED_CREATED,
        updatedAt: FIXED_UPDATED
      }
    );
    const malformed = structuredClone(document);
    malformed.project.worldStudio.activeBranchId = "missing-branch";
    const before = structuredClone(malformed);

    const imported = importPmWorldDocument(malformed);
    expect(imported.ok).toBe(false);
    if (!imported.ok) {
      expect(imported.errors).toContain(
        "worldStudio.activeBranchId references missing branch missing-branch."
      );
    }
    expect(malformed).toEqual(before);
  });

  it("accepts blank-world v4 sections while retaining a valid Studio root snapshot", () => {
    const current = createSnapshot("blank-portable");
    const { worldStudio: _currentStudio, ...currentAccepted } = current;
    const accepted: WorldAcceptedState = {
      ...currentAccepted,
      summary: Object.fromEntries(
        WORLD_SECTION_KEYS.map((key) => [key, { ...current.summary[key], text: "" }])
      ) as WorldAcceptedState["summary"]
    };
    const blank: WorldProjectSnapshot = {
      ...accepted,
      worldStudio: createInitialWorldStudioState(accepted, FIXED_CREATED)
    };
    const document = createPmWorldDocument(
      blank,
      createMapPreviewModel(blank.config, blank.generation.seed),
      {
        exportedAt: FIXED_EXPORT,
        generatorVersion: "0.1.0"
      }
    );

    const imported = importPmWorldDocument(document);
    expect(imported.ok).toBe(true);
    if (imported.ok) {
      expect(imported.document.project.sections.geography.text).toBe("");
    }
  });

  it("uses the established local migrator for unversioned v0, v3, and v4 project JSON", () => {
    const unversionedV0 = createUnversionedV0Project();
    const v0Before = structuredClone(unversionedV0);
    const v0 = importPlainProjectJson(unversionedV0);

    expect(v0.ok).toBe(true);
    if (!v0.ok) {
      throw new Error(v0.errors.join(" "));
    }
    expect(unversionedV0).toEqual(v0Before);
    expect(v0.metadata).toEqual({ sourceStorageVersion: 0, migrated: true });
    expect(v0.project.storageVersion).toBe(4);
    expect(v0.warnings[0]).toContain("storage v0");
    expect(readPlainProjectJson(strToU8(JSON.stringify(unversionedV0))).metadata).toEqual(
      v0.metadata
    );

    const current = createSnapshot("plain-adapter");
    const v1 = {
      ...createUnversionedV0Project(),
      id: "plain-v1-project",
      storageVersion: 1,
      createdAt: FIXED_CREATED
    };
    const v1Result = importPlainProjectJson(v1);
    expect(v1Result).toMatchObject({
      ok: true,
      metadata: { sourceStorageVersion: 1, migrated: true }
    });

    const v2 = {
      id: "plain-v2-project",
      projectName: current.projectName,
      config: current.config,
      generation: { ...current.generation, schemaVersion: 2 },
      summary: current.summary,
      storageVersion: 2,
      createdAt: FIXED_CREATED,
      updatedAt: FIXED_UPDATED
    };
    const v2Result = importPlainProjectJson(v2);
    expect(v2Result).toMatchObject({
      ok: true,
      metadata: { sourceStorageVersion: 2, migrated: true }
    });

    const v3 = {
      id: "plain-v3-project",
      ...current,
      generation: { ...current.generation, schemaVersion: 3 },
      storageVersion: 3,
      createdAt: FIXED_CREATED,
      updatedAt: FIXED_UPDATED
    } as Record<string, unknown>;
    delete v3.worldStudio;
    const v3Result = importPlainProjectJson(v3);
    expect(v3Result).toMatchObject({
      ok: true,
      metadata: { sourceStorageVersion: 3, migrated: true }
    });

    const v4 = createPersistedProject(current, {
      id: "plain-v4-project",
      now: FIXED_UPDATED
    });
    const v4Result = importPlainProjectJson(v4);
    expect(v4Result).toMatchObject({
      ok: true,
      warnings: [],
      metadata: { sourceStorageVersion: 4, migrated: false }
    });
  });

  it("rejects oversized portable output before archive creation and bounds standalone input", async () => {
    const current = createSnapshot("oversized-portable");
    const { worldStudio: _currentStudio, ...currentAccepted } = current;
    const accepted: WorldAcceptedState = {
      ...currentAccepted,
      summary: Object.fromEntries(
        WORLD_SECTION_KEYS.map((key) => [
          key,
          { ...current.summary[key], text: "x".repeat(900_000) }
        ])
      ) as WorldAcceptedState["summary"]
    };
    const oversized: WorldProjectSnapshot = {
      ...accepted,
      worldStudio: createInitialWorldStudioState(accepted, FIXED_CREATED)
    };
    const oversizedMap = createMapPreviewModel(oversized.config, oversized.generation.seed);
    const oversizedDocument = createPmWorldDocument(oversized, oversizedMap, {
      exportedAt: FIXED_EXPORT,
      generatorVersion: "0.1.0"
    });

    expect(() => serializePmWorldDocument(oversizedDocument)).toThrow(
      "Cannot serialize .pmworld because world.json exceeds the 10 MiB portable member limit"
    );

    await expect(
      createPmWorldPackageMembers(oversized, oversizedMap, {
        exportedAt: FIXED_EXPORT,
        generatorVersion: "0.1.0"
      })
    ).rejects.toThrow("world.json exceeds the 10 MiB portable member limit");

    expect(PMWORLD_MAX_WORLD_JSON_BYTES).toBe(PMWORLD_ARCHIVE_LIMITS.maxMemberBytes);
    expect(() =>
      readPmWorldJsonWithMetadata(new Uint8Array(PMWORLD_ARCHIVE_LIMITS.maxMemberBytes + 1))
    ).toThrow("selected world JSON exceeds the 10 MiB limit");
  });
});
