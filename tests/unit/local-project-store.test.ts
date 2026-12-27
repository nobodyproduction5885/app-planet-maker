import { beforeEach, describe, expect, it } from "vitest";
import {
  MAX_STORED_PROJECT_BYTES,
  MAX_STORED_PROJECTS,
  PROJECT_STORAGE_KEY,
  createPersistedProject,
  deleteStoredProject,
  duplicatePersistedProject,
  migrateStoredProject,
  readStoredProjects,
  renamePersistedProject,
  saveStoredProject,
  updatePersistedProject
} from "@/lib/projects/localProjectStore";
import { isSavedProjectSnapshot } from "@/lib/projects/projectSaveState";
import { defaultPlanetConfig, generateWorldSummary } from "@/lib/worldgen/presets";
import {
  PROJECT_STORAGE_VERSION,
  WORLD_SECTION_KEYS,
  WORLD_SCHEMA_VERSION,
  createEmptyWorldSpatial,
  type WorldProjectSnapshot
} from "@/lib/worldgen/schema";
import { replaceWorldSection, reviseWorldSection } from "@/lib/worldgen/sections";
import { createNamedSnapshot } from "@/lib/worldstudio/snapshots";
import { createOpenQuestion } from "@/lib/worldstudio/questions";
import { createInitialWorldStudioState } from "@/lib/worldstudio/validation";
import type { WorldAcceptedState, WorldStudioState } from "@/lib/worldstudio/types";

class MemoryStorage implements Storage {
  private values = new Map<string, string>();
  failReads = false;
  failWrites = false;
  writes = 0;

  get length() {
    return this.values.size;
  }

  clear() {
    this.values.clear();
  }

  getItem(key: string) {
    if (this.failReads) {
      throw new Error("read failure");
    }
    return this.values.get(key) ?? null;
  }

  key(index: number) {
    return [...this.values.keys()][index] ?? null;
  }

  removeItem(key: string) {
    this.values.delete(key);
  }

  setItem(key: string, value: string) {
    if (this.failWrites) {
      throw new Error("write failure");
    }
    this.writes += 1;
    this.values.set(key, value);
  }
}

const FIXED_CREATED_AT = "2026-07-26T10:00:00.000Z";

const acceptedSnapshot: WorldAcceptedState = {
  projectName: "Aetheryn",
  config: defaultPlanetConfig,
  generation: {
    seed: "storage-seed",
    schemaVersion: WORLD_SCHEMA_VERSION
  },
  summary: generateWorldSummary(defaultPlanetConfig, "storage-seed"),
  spatial: createEmptyWorldSpatial(),
  assetBindings: []
};

const snapshot: WorldProjectSnapshot = {
  ...acceptedSnapshot,
  worldStudio: createInitialWorldStudioState(acceptedSnapshot, FIXED_CREATED_AT)
};

function legacyProject(storageVersion: 0 | 1) {
  const legacy = {
    id: "legacy-project",
    projectName: "Legacy World",
    config: defaultPlanetConfig,
    generation: { seed: "legacy-seed", schemaVersion: 1 },
    summary: {
      geography: "Legacy geography",
      climate: "Legacy climate",
      cultures: "Legacy cultures",
      languages: "Legacy languages",
      mythology: "Legacy history",
      ecosystems: "Legacy ecosystems"
    },
    storageVersion,
    createdAt: "2026-07-25T10:00:00.000Z",
    updatedAt: "2026-07-26T10:00:00.000Z"
  };

  if (storageVersion === 0) {
    delete (legacy as Partial<typeof legacy>).createdAt;
  }

  return legacy;
}

function legacyV2Project(): Record<string, unknown> {
  const current = createPersistedProject(snapshot, {
    id: "legacy-v2-project",
    now: "2026-07-28T10:00:00.000Z"
  });
  const legacy: Record<string, unknown> = structuredClone(current);
  legacy.storageVersion = 2;
  legacy.generation = { ...current.generation, schemaVersion: 2 };
  delete legacy.spatial;
  delete legacy.assetBindings;
  delete legacy.worldStudio;
  return legacy;
}

function legacyV3Project(): Record<string, unknown> {
  const current = createPersistedProject(snapshot, {
    id: "legacy-v3-project",
    now: "2026-07-29T10:00:00.000Z"
  });
  const legacy: Record<string, unknown> = structuredClone(current);
  legacy.storageVersion = 3;
  legacy.generation = { ...current.generation, schemaVersion: 3 };
  delete legacy.worldStudio;
  return legacy;
}

const migrationVectors = [
  {
    storageVersion: 0,
    createProject: () => legacyProject(0),
    expectedCreatedAt: "2026-07-26T10:00:00.000Z",
    expectsEmptySpatial: true
  },
  {
    storageVersion: 1,
    createProject: () => legacyProject(1),
    expectedCreatedAt: "2026-07-25T10:00:00.000Z",
    expectsEmptySpatial: true
  },
  {
    storageVersion: 2,
    createProject: legacyV2Project,
    expectedCreatedAt: "2026-07-28T10:00:00.000Z",
    expectsEmptySpatial: true
  },
  {
    storageVersion: 3,
    createProject: legacyV3Project,
    expectedCreatedAt: "2026-07-29T10:00:00.000Z",
    expectsEmptySpatial: false
  }
] as const;

describe("local project store", () => {
  let storage: MemoryStorage;

  beforeEach(() => {
    storage = new MemoryStorage();
  });

  it("returns an empty project list when nothing has been saved", () => {
    expect(PROJECT_STORAGE_KEY).toBe("planet-maker.projects.v1");
    expect(readStoredProjects(storage)).toEqual({ ok: true, projects: [], warnings: [] });
  });

  it("creates, saves, and reloads a complete v4 project", () => {
    const snapshotWithHiddenSections = structuredClone(snapshot);
    snapshotWithHiddenSections.worldStudio.outputProfileSettings.gmHiddenSectionKeys = [
      "cultures",
      "mythology"
    ];
    const project = createPersistedProject(snapshotWithHiddenSections, {
      id: "project-a",
      now: "2026-07-26T10:00:00.000Z"
    });

    expect(saveStoredProject(storage, project)).toEqual({ ok: true, projects: [project] });
    expect(readStoredProjects(storage)).toEqual({ ok: true, projects: [project], warnings: [] });
    const loaded = readStoredProjects(storage);
    expect(loaded.ok).toBe(true);
    if (loaded.ok) {
      expect(loaded.projects[0]?.worldStudio.outputProfileSettings.gmHiddenSectionKeys).toEqual([
        "cultures",
        "mythology"
      ]);
      const duplicate = duplicatePersistedProject(loaded.projects[0]!, { id: "project-copy" });
      duplicate.worldStudio.outputProfileSettings.gmHiddenSectionKeys.push("geography");
      expect(loaded.projects[0]?.worldStudio.outputProfileSettings.gmHiddenSectionKeys).toEqual([
        "cultures",
        "mythology"
      ]);
    }
    expect(project.storageVersion).toBe(PROJECT_STORAGE_VERSION);
    expect(project.generation.schemaVersion).toBe(WORLD_SCHEMA_VERSION);
    expect(project.summary.geography.text).toContain("Aetheryn");
  });

  it("recognizes JSON-persisted manual questions as saved without hiding later edits", () => {
    const working = structuredClone(snapshot);
    working.worldStudio = createOpenQuestion(working.worldStudio, {
      title: "What lies beyond the coast?",
      question: "Which settlement should explorers find next?",
      createdAt: FIXED_CREATED_AT
    }).studio;
    const project = createPersistedProject(working, { id: "manual-question-project" });
    expect(saveStoredProject(storage, project).ok).toBe(true);
    const loaded = readStoredProjects(storage);
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) throw new Error("Expected a saved project.");

    expect(loaded.projects[0]!.worldStudio.openQuestions[0]).not.toHaveProperty("sourceId");
    expect(isSavedProjectSnapshot(working, loaded.projects[0])).toBe(true);
    expect(isSavedProjectSnapshot(loaded.projects[0]!, project)).toBe(true);

    working.worldStudio.openQuestions[0]!.sourceId = "linked-source";
    expect(isSavedProjectSnapshot(working, loaded.projects[0])).toBe(false);
    working.worldStudio.openQuestions[0]!.sourceId = undefined;
    working.worldStudio.openQuestions[0]!.question = "A newly accepted question edit.";
    expect(isSavedProjectSnapshot(working, loaded.projects[0])).toBe(false);
  });

  it("persists edited Geography provenance and undo history", () => {
    const edited = reviseWorldSection(
      snapshot.summary.geography,
      "Accepted edited geography",
      "edited",
      "manual-edit"
    );
    const editedSnapshot = {
      ...snapshot,
      summary: replaceWorldSection(snapshot.summary, "geography", edited)
    };
    const project = createPersistedProject(editedSnapshot, { id: "edited-project" });

    expect(saveStoredProject(storage, project).ok).toBe(true);
    const loaded = readStoredProjects(storage);
    expect(loaded.ok).toBe(true);
    if (loaded.ok) {
      expect(loaded.projects[0]?.summary.geography.text).toBe("Accepted edited geography");
      expect(loaded.projects[0]?.summary.geography.origin).toBe("edited");
      expect(loaded.projects[0]?.summary.geography.history).toHaveLength(1);
      expect(loaded.projects[0]?.summary.climate).toEqual(snapshot.summary.climate);
    }
  });

  it("updates generated content while preserving identity and creation time", () => {
    const original = createPersistedProject(snapshot, {
      id: "project-a",
      now: "2026-07-26T10:00:00.000Z"
    });
    const updated = updatePersistedProject(
      original,
      { ...snapshot, config: { ...snapshot.config, name: "Aetheryn Revised" } },
      "2026-07-27T10:00:00.000Z"
    );

    expect(updated.createdAt).toBe(original.createdAt);
    expect(updated.updatedAt).toBe("2026-07-27T10:00:00.000Z");
    expect(updated.projectName).toBe("Aetheryn");
    expect(updated.config.name).toBe("Aetheryn Revised");
  });

  it("renames and duplicates labels with lineage and independent Studio state", () => {
    const project = createPersistedProject(snapshot, {
      id: "project-a",
      now: "2026-07-26T10:00:00.000Z"
    });
    const renamed = renamePersistedProject(project, "Viridian Reach");
    const duplicate = duplicatePersistedProject(renamed, {
      id: "project-b",
      now: "2026-07-27T10:00:00.000Z"
    });

    expect(renamed.projectName).toBe("Viridian Reach");
    expect(duplicate.projectName).toBe("Viridian Reach Copy");
    expect(duplicate.id).toBe("project-b");
    expect(duplicate.createdAt).not.toBe(project.createdAt);
    expect(renamed.config.name).toBe("Aetheryn");
    expect(duplicate.summary).toEqual(project.summary);
    expect(duplicate.lineage).toEqual({
      sourceProjectId: "project-a",
      sourceSnapshotId: renamed.worldStudio.branches[0]?.headSnapshotId,
      duplicatedAt: "2026-07-27T10:00:00.000Z"
    });
    expect(duplicate.worldStudio).toEqual(renamed.worldStudio);
    expect(duplicate.worldStudio).not.toBe(renamed.worldStudio);

    duplicate.worldStudio.outputProfileSettings.gmHiddenSectionKeys.push("geography");
    expect(renamed.worldStudio.outputProfileSettings.gmHiddenSectionKeys).toEqual([]);
    expect(() => duplicatePersistedProject(renamed, { id: renamed.id })).toThrow(
      "different project id"
    );
  });

  it("keeps duplicate revision histories independent after one copy changes", () => {
    const edited = reviseWorldSection(
      snapshot.summary.geography,
      "Shared accepted edit before duplication",
      "edited",
      "manual-edit"
    );
    const original = createPersistedProject(
      {
        ...snapshot,
        summary: replaceWorldSection(snapshot.summary, "geography", edited)
      },
      { id: "original", now: "2026-07-26T10:00:00.000Z" }
    );
    const duplicate = duplicatePersistedProject(original, {
      id: "duplicate",
      now: "2026-07-27T10:00:00.000Z"
    });
    saveStoredProject(storage, original);
    saveStoredProject(storage, duplicate);

    const duplicateEdit = reviseWorldSection(
      duplicate.summary.geography,
      "Only the duplicate changes",
      "edited",
      "manual-edit"
    );
    const changedDuplicate = {
      ...duplicate,
      summary: replaceWorldSection(duplicate.summary, "geography", duplicateEdit)
    };
    expect(saveStoredProject(storage, changedDuplicate).ok).toBe(true);

    const loaded = readStoredProjects(storage);
    expect(loaded.ok).toBe(true);
    if (loaded.ok) {
      const loadedOriginal = loaded.projects.find((project) => project.id === original.id);
      const loadedDuplicate = loaded.projects.find((project) => project.id === duplicate.id);
      expect(loadedOriginal?.summary.geography.text).toBe(
        "Shared accepted edit before duplication"
      );
      expect(loadedOriginal?.summary.geography.history).toHaveLength(1);
      expect(loadedDuplicate?.summary.geography.text).toBe("Only the duplicate changes");
      expect(loadedDuplicate?.summary.geography.history).toHaveLength(2);
    }
  });

  it("keeps generated and renamed labels within the UI limit", () => {
    const longName = "a".repeat(120);
    const created = createPersistedProject({ ...snapshot, projectName: longName }, { id: "long" });
    const renamed = renamePersistedProject(created, longName);
    const duplicated = duplicatePersistedProject(created, { id: "copy" });

    expect(created.projectName).toHaveLength(100);
    expect(renamed.projectName).toHaveLength(100);
    expect(duplicated.projectName).toHaveLength(100);
  });

  it("deletes only the requested saved project", () => {
    const first = createPersistedProject(snapshot, {
      id: "project-a",
      now: "2026-07-26T10:00:00.000Z"
    });
    const second = duplicatePersistedProject(first, {
      id: "project-b",
      now: "2026-07-27T10:00:00.000Z"
    });
    saveStoredProject(storage, first);
    saveStoredProject(storage, second);

    expect(deleteStoredProject(storage, "project-a")).toEqual({ ok: true, projects: [second] });
  });

  it.each(migrationVectors)(
    "migrates fixed storage-v$storageVersion data to a valid v4 project",
    ({ storageVersion, createProject, expectedCreatedAt, expectsEmptySpatial }) => {
      const legacy = createProject();
      const migrated = migrateStoredProject(legacy);

      expect(migrated?.storageVersion).toBe(PROJECT_STORAGE_VERSION);
      expect(migrated?.generation.schemaVersion).toBe(WORLD_SCHEMA_VERSION);
      expect(migrated?.createdAt).toBe(expectedCreatedAt);
      expect(migrated?.worldStudio.schemaVersion).toBe(1);
      expect(migrated?.worldStudio.snapshots).toHaveLength(1);
      expect(migrated?.worldStudio.outputProfileSettings.gmHiddenSectionKeys).toEqual([]);

      if (storageVersion === 0 || storageVersion === 1) {
        const legacySummary = legacy.summary as Record<string, string>;
        WORLD_SECTION_KEYS.forEach((key) => {
          expect(migrated?.summary[key]).toEqual({
            key,
            text: legacySummary[key],
            origin: "generated",
            generationSeed: "legacy-seed",
            generationVariant: 0,
            revision: 0,
            history: []
          });
        });
      } else {
        expect(migrated?.summary).toEqual(snapshot.summary);
      }

      if (expectsEmptySpatial) {
        expect(migrated?.spatial).toEqual(createEmptyWorldSpatial());
        expect(migrated?.assetBindings).toEqual([]);
      } else {
        expect(migrated?.spatial).toEqual(snapshot.spatial);
        expect(migrated?.assetBindings).toEqual(snapshot.assetBindings);
      }
    }
  );

  it.each(migrationVectors)(
    "leaves storage-v$storageVersion bytes untouched on read and writes v4 only after explicit save",
    ({ createProject }) => {
      const raw = JSON.stringify([createProject()]);
      storage.setItem(PROJECT_STORAGE_KEY, raw);
      const writesAfterInjection = storage.writes;

      const loaded = readStoredProjects(storage);

      expect(loaded.ok).toBe(true);
      expect(storage.writes).toBe(writesAfterInjection);
      expect(storage.getItem(PROJECT_STORAGE_KEY)).toBe(raw);
      if (!loaded.ok) return;

      const migrated = loaded.projects[0];
      expect(migrated?.storageVersion).toBe(PROJECT_STORAGE_VERSION);
      expect(migrated?.generation.schemaVersion).toBe(WORLD_SCHEMA_VERSION);
      expect(migrated?.worldStudio.schemaVersion).toBe(1);
      expect(migrated ? saveStoredProject(storage, migrated).ok : false).toBe(true);

      const rewritten = storage.getItem(PROJECT_STORAGE_KEY);
      expect(rewritten).not.toBe(raw);
      const [savedProject] = JSON.parse(rewritten ?? "[]") as Array<Record<string, unknown>>;
      expect(savedProject).toMatchObject({
        storageVersion: PROJECT_STORAGE_VERSION,
        generation: { schemaVersion: WORLD_SCHEMA_VERSION },
        worldStudio: {
          schemaVersion: 1,
          outputProfileSettings: { gmHiddenSectionKeys: [] }
        }
      });
    }
  );

  it("rejects noncanonical and backward timestamps across v0-v4 migration inputs", () => {
    const later = "2026-08-02T10:00:00.000Z";
    const v0 = legacyProject(0);
    v0.createdAt = later;
    const v1 = legacyProject(1);
    v1.createdAt = later;
    const v2 = legacyV2Project();
    v2.createdAt = later;
    const v3 = legacyV3Project();
    v3.createdAt = later;
    const v4 = createPersistedProject(snapshot, {
      id: "timestamp-v4",
      now: "2026-07-26T10:00:00.000Z"
    });
    const noncanonicalV4 = {
      ...v4,
      updatedAt: "2026-07-26T10:00:00.000+00:00"
    };

    expect(migrateStoredProject(v0)).toBeNull();
    expect(migrateStoredProject(v1)).toBeNull();
    expect(migrateStoredProject(v2)).toBeNull();
    expect(migrateStoredProject(v3)).toBeNull();
    expect(migrateStoredProject(noncanonicalV4)).toBeNull();
  });

  it("bounds raw storage before parsing and refuses oversized validated writes", () => {
    const oversizedRaw = " ".repeat(MAX_STORED_PROJECT_BYTES + 1);
    storage.setItem(PROJECT_STORAGE_KEY, oversizedRaw);
    const writesAfterInjection = storage.writes;

    expect(readStoredProjects(storage)).toEqual({
      ok: false,
      projects: [],
      error:
        "Saved project data exceeds the supported local storage size. The current draft was left unchanged."
    });
    expect(storage.writes).toBe(writesAfterInjection);
    expect(storage.getItem(PROJECT_STORAGE_KEY)).toBe(oversizedRaw);

    storage.clear();
    storage.setItem(
      PROJECT_STORAGE_KEY,
      JSON.stringify(Array.from({ length: MAX_STORED_PROJECTS + 1 }, () => null))
    );
    expect(readStoredProjects(storage)).toEqual({
      ok: false,
      projects: [],
      error: "Saved project data contains too many projects. The current draft was left unchanged."
    });

    storage.clear();
    const snapshotRichAccepted = structuredClone(acceptedSnapshot);
    snapshotRichAccepted.summary = replaceWorldSection(snapshotRichAccepted.summary, "geography", {
      ...snapshotRichAccepted.summary.geography,
      text: "x".repeat(825_000)
    });
    let snapshotRichStudio = createInitialWorldStudioState(snapshotRichAccepted, FIXED_CREATED_AT);
    for (let index = 0; index < 3; index += 1) {
      snapshotRichStudio = createNamedSnapshot(snapshotRichStudio, snapshotRichAccepted, {
        name: `Checkpoint ${index + 1}`,
        createdAt: `2026-07-26T10:0${index + 1}:00.000Z`
      });
    }
    const snapshotRichProject = createPersistedProject(
      {
        ...snapshotRichAccepted,
        worldStudio: snapshotRichStudio
      },
      { id: "snapshot-rich-project", now: FIXED_CREATED_AT }
    );
    const snapshotRichBytes = new TextEncoder().encode(
      JSON.stringify([snapshotRichProject])
    ).byteLength;
    expect(snapshotRichBytes).toBeGreaterThan(4_000_000);
    expect(snapshotRichBytes).toBeLessThan(MAX_STORED_PROJECT_BYTES);
    expect(saveStoredProject(storage, snapshotRichProject).ok).toBe(true);

    storage.clear();
    const oversizedAccepted = structuredClone(acceptedSnapshot);
    oversizedAccepted.summary = replaceWorldSection(oversizedAccepted.summary, "geography", {
      ...oversizedAccepted.summary.geography,
      text: "x".repeat(600_000)
    });
    let oversizedStudio = createInitialWorldStudioState(oversizedAccepted, FIXED_CREATED_AT);
    for (let index = 0; index < 8; index += 1) {
      oversizedStudio = createNamedSnapshot(oversizedStudio, oversizedAccepted, {
        name: `Oversized checkpoint ${index + 1}`,
        createdAt: `2026-07-26T10:${String(index + 1).padStart(2, "0")}:00.000Z`
      });
    }
    const oversizedProject = createPersistedProject(
      {
        ...oversizedAccepted,
        worldStudio: oversizedStudio
      },
      {
        id: "oversized-project",
        now: FIXED_CREATED_AT
      }
    );

    expect(saveStoredProject(storage, oversizedProject)).toEqual({
      ok: false,
      error:
        "Planet Maker cannot save this project because local project data exceeds the supported size."
    });
    expect(storage.getItem(PROJECT_STORAGE_KEY)).toBeNull();
  });

  it("rejects inconsistent version-three revision history", () => {
    const project = createPersistedProject(snapshot, { id: "inconsistent" });
    const inconsistent = {
      ...project,
      summary: {
        ...project.summary,
        geography: {
          ...project.summary.geography,
          revision: 2,
          history: []
        }
      }
    };
    storage.setItem(PROJECT_STORAGE_KEY, JSON.stringify([inconsistent]));

    const loaded = readStoredProjects(storage);
    expect(loaded.ok).toBe(true);
    if (loaded.ok) {
      expect(loaded.projects).toEqual([]);
      expect(loaded.warnings).toEqual(["Skipped invalid saved project at position 1."]);
    }
  });

  it("rejects invalid outgoing v4 graph state without overwriting local storage", () => {
    const project = createPersistedProject(snapshot, { id: "project-a" });
    const storedPayload = JSON.stringify([project]);
    storage.setItem(PROJECT_STORAGE_KEY, storedPayload);
    const invalid = structuredClone(project);
    invalid.worldStudio.activeBranchId = "missing-branch";

    const result = saveStoredProject(storage, invalid);

    expect(result).toEqual({
      ok: false,
      error:
        "The current project data is invalid and was not saved. The current in-memory draft is still open."
    });
    expect(storage.getItem(PROJECT_STORAGE_KEY)).toBe(storedPayload);
  });

  it.each([
    [
      "duplicate snapshot IDs",
      (studio: WorldStudioState) => {
        studio.snapshots.push(structuredClone(studio.snapshots[0]!));
      }
    ],
    [
      "duplicate branch IDs",
      (studio: WorldStudioState) => {
        const duplicate = structuredClone(studio.branches[0]!);
        duplicate.isMain = false;
        duplicate.name = "Duplicate branch";
        studio.branches.push(duplicate);
      }
    ],
    [
      "duplicate question IDs",
      (studio: WorldStudioState) => {
        const duplicateQuestion = {
          id: "duplicate-question",
          title: "Duplicate question",
          question: "Which record should remain?",
          status: "open" as const,
          priority: "medium" as const,
          linkedSections: [],
          linkedEntityIds: [],
          source: "manual" as const,
          createdAt: FIXED_CREATED_AT,
          resolutionNotes: ""
        };
        studio.openQuestions.push(duplicateQuestion, structuredClone(duplicateQuestion));
      }
    ],
    [
      "a missing active branch",
      (studio: WorldStudioState) => {
        studio.activeBranchId = "missing-branch";
      }
    ],
    [
      "a missing branch head snapshot",
      (studio: WorldStudioState) => {
        studio.branches[0]!.headSnapshotId = "missing-snapshot";
      }
    ],
    [
      "a snapshot linked to a missing branch",
      (studio: WorldStudioState) => {
        studio.snapshots[0]!.branchId = "missing-branch";
      }
    ]
  ])("refuses malformed Studio %s without rewriting stored projects", (_name, corrupt) => {
    const project = createPersistedProject(snapshot, {
      id: "project-a",
      now: "2026-07-26T10:00:00.000Z"
    });
    const malformed = structuredClone(project);
    corrupt(malformed.worldStudio);
    const storedPayload = JSON.stringify([malformed]);
    storage.setItem(PROJECT_STORAGE_KEY, storedPayload);
    const writesBeforeRead = storage.writes;

    expect(readStoredProjects(storage)).toEqual({
      ok: true,
      projects: [],
      warnings: ["Skipped invalid saved project at position 1."]
    });
    expect(storage.writes).toBe(writesBeforeRead);
    expect(storage.getItem(PROJECT_STORAGE_KEY)).toBe(storedPayload);

    expect(saveStoredProject(storage, project)).toEqual({
      ok: false,
      error:
        "Saved project data contains invalid or duplicate records. No local data was rewritten; preserve or clear the browser data before saving again."
    });
    expect(storage.writes).toBe(writesBeforeRead);
    expect(storage.getItem(PROJECT_STORAGE_KEY)).toBe(storedPayload);
  });

  it("skips invalid entries without rewriting the stored payload", () => {
    const project = createPersistedProject(snapshot, { id: "project-a" });
    const storedPayload = JSON.stringify([project, { id: "broken" }]);
    storage.setItem(PROJECT_STORAGE_KEY, storedPayload);
    const writesBeforeRead = storage.writes;

    const result = readStoredProjects(storage);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.projects).toEqual([project]);
      expect(result.warnings).toHaveLength(1);
    }
    expect(saveStoredProject(storage, project).ok).toBe(false);
    expect(storage.writes).toBe(writesBeforeRead);
    expect(storage.getItem(PROJECT_STORAGE_KEY)).toBe(storedPayload);
  });

  it.each([
    ["older-first", false],
    ["newer-first", true]
  ] as const)("warns and refuses writes for duplicate IDs in %s order", (_label, newestFirst) => {
    const older = createPersistedProject(snapshot, {
      id: "project-a",
      now: "2026-07-26T10:00:00.000Z"
    });
    const newer = renamePersistedProject(older, "Newer Label", "2026-07-27T10:00:00.000Z");
    const storedPayload = JSON.stringify(newestFirst ? [newer, older] : [older, newer]);
    storage.setItem(PROJECT_STORAGE_KEY, storedPayload);
    const writesBeforeRead = storage.writes;

    const result = readStoredProjects(storage);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.projects).toEqual([newer]);
      expect(result.warnings).toContain(
        "Kept the newest saved project for duplicate id project-a."
      );
    }
    expect(saveStoredProject(storage, newer).ok).toBe(false);
    expect(deleteStoredProject(storage, newer.id).ok).toBe(false);
    expect(storage.writes).toBe(writesBeforeRead);
    expect(storage.getItem(PROJECT_STORAGE_KEY)).toBe(storedPayload);
  });

  it("warns for equal-timestamp duplicates and preserves the raw payload", () => {
    const first = createPersistedProject(snapshot, {
      id: "project-a",
      now: "2026-07-27T10:00:00.000Z"
    });
    const second = { ...first, projectName: "Equal Timestamp Label" };
    const storedPayload = JSON.stringify([first, second]);
    storage.setItem(PROJECT_STORAGE_KEY, storedPayload);
    const writesBeforeRead = storage.writes;

    const result = readStoredProjects(storage);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.projects).toEqual([first]);
      expect(result.warnings).toEqual([
        "Kept the newest saved project for duplicate id project-a."
      ]);
    }
    expect(saveStoredProject(storage, first).ok).toBe(false);
    expect(deleteStoredProject(storage, first.id).ok).toBe(false);
    expect(storage.writes).toBe(writesBeforeRead);
    expect(storage.getItem(PROJECT_STORAGE_KEY)).toBe(storedPayload);
  });

  it("rejects persisted labels longer than the supported UI limit", () => {
    const project = {
      ...createPersistedProject(snapshot, { id: "project-a" }),
      projectName: "a".repeat(101)
    };
    storage.setItem(PROJECT_STORAGE_KEY, JSON.stringify([project]));

    const result = readStoredProjects(storage);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.projects).toEqual([]);
      expect(result.warnings).toEqual(["Skipped invalid saved project at position 1."]);
    }
  });

  it("reports unsupported storage shapes without rewriting them", () => {
    const storedPayload = JSON.stringify({ projects: [] });
    storage.setItem(PROJECT_STORAGE_KEY, storedPayload);
    const writesBeforeRead = storage.writes;

    expect(readStoredProjects(storage)).toEqual({
      ok: false,
      projects: [],
      error: "Saved project data has an unsupported shape. The current draft was left unchanged."
    });
    expect(storage.writes).toBe(writesBeforeRead);
    expect(storage.getItem(PROJECT_STORAGE_KEY)).toBe(storedPayload);
  });

  it("reflects cleared site storage as an empty project library", () => {
    expect(
      saveStoredProject(storage, createPersistedProject(snapshot, { id: "project-a" })).ok
    ).toBe(true);
    storage.clear();
    expect(readStoredProjects(storage)).toEqual({ ok: true, projects: [], warnings: [] });
  });

  it("reports browser read failures without writing anything", () => {
    storage.failReads = true;
    expect(readStoredProjects(storage).ok).toBe(false);
    expect(storage.writes).toBe(0);
  });

  it("does not overwrite malformed saved data when a save is attempted", () => {
    storage.setItem(PROJECT_STORAGE_KEY, "{not-json");
    const writesBeforeSave = storage.writes;

    const result = saveStoredProject(
      storage,
      createPersistedProject(snapshot, { id: "project-a" })
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe(
        "Saved project data is not valid JSON. The current draft was left unchanged."
      );
    }
    expect(storage.writes).toBe(writesBeforeSave);
    expect(storage.getItem(PROJECT_STORAGE_KEY)).toBe("{not-json");
  });

  it("reports storage write failures without mutating the project object", () => {
    const project = createPersistedProject(snapshot, { id: "project-a" });
    const before = structuredClone(project);
    storage.failWrites = true;

    expect(saveStoredProject(storage, project).ok).toBe(false);
    expect(project).toEqual(before);
  });
});
