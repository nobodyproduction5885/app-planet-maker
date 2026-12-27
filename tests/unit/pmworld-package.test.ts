import { describe, expect, it } from "vitest";
import { createMapPreviewModel } from "@/lib/worldgen/mapModel";
import { createPmWorldPackageMembers } from "@/lib/export/packageEntries";
import { importPmWorldDocument } from "@/lib/export/pmworld";
import { defaultPlanetConfig, generateWorldSummary } from "@/lib/worldgen/presets";
import {
  WORLD_SCHEMA_VERSION,
  createEmptyWorldSpatial,
  type WorldProjectSnapshot
} from "@/lib/worldgen/schema";
import { createInitialWorldStudioState } from "@/lib/worldstudio/validation";
import type { WorldAcceptedState } from "@/lib/worldstudio/types";

function snapshot(seed: string): WorldProjectSnapshot {
  const config = { ...defaultPlanetConfig, name: "Portable Test World" };
  const accepted: WorldAcceptedState = {
    projectName: "Portable Test World",
    config,
    generation: { seed, schemaVersion: WORLD_SCHEMA_VERSION },
    summary: generateWorldSummary(config, seed),
    spatial: createEmptyWorldSpatial(),
    assetBindings: []
  };
  return {
    ...accepted,
    worldStudio: createInitialWorldStudioState(accepted, "2026-07-30T09:00:00.000Z")
  };
}

describe(".pmworld package member assembly", () => {
  it("emits required and optional members in a stable safe order", async () => {
    const world = snapshot("package-members");
    const options = {
      exportedAt: "2026-07-30T10:00:00.000Z",
      generatorVersion: "0.1.0"
    } as const;

    const first = await createPmWorldPackageMembers(
      world,
      createMapPreviewModel(world.config, world.generation.seed),
      options
    );
    const second = await createPmWorldPackageMembers(
      structuredClone(world),
      createMapPreviewModel(world.config, world.generation.seed),
      options
    );

    expect(second).toEqual(first);
    expect(first.entries.map((entry) => entry.path)).toEqual([
      "bindings/asset-bindings.json",
      "documents/world-bible.md",
      "manifest.json",
      "map/grid.json",
      "map/map.svg",
      "map/points-of-interest.json",
      "map/regions.json",
      "map/routes.json",
      "schemas/pmworld.schema.json",
      "world.json"
    ]);
    expect(first.manifest.requiredEntries).toEqual([
      "manifest.json",
      "world.json",
      "schemas/pmworld.schema.json",
      "map/map.svg",
      "documents/world-bible.md"
    ]);
    expect(
      first.entries.every((entry) => !entry.path.startsWith("/") && !entry.path.includes(".."))
    ).toBe(true);
  });

  it("preserves accepted section text and complete World Studio state by construction", async () => {
    const world = snapshot("accepted-only-package");
    world.worldStudio.outputProfileSettings.gmHiddenSectionKeys = ["cultures", "mythology"];
    world.summary.climate = {
      ...world.summary.climate,
      text: "Accepted climate text.",
      origin: "edited",
      revision: 1,
      history: [
        {
          id: "climate-revision-0",
          text: "Original climate text.",
          origin: "generated",
          generationSeed: world.generation.seed,
          generationVariant: 0,
          reason: "manual-edit"
        }
      ]
    };

    const packageMembers = await createPmWorldPackageMembers(
      world,
      createMapPreviewModel(world.config, world.generation.seed),
      {
        exportedAt: "2026-07-30T10:00:00.000Z",
        generatorVersion: "0.1.0"
      }
    );
    const worldJson = packageMembers.entries.find((entry) => entry.path === "world.json")?.contents;
    const markdown = packageMembers.entries.find(
      (entry) => entry.path === "documents/world-bible.md"
    )?.contents;

    expect(worldJson).toContain("Accepted climate text.");
    expect(worldJson).toContain("Original climate text.");
    expect(worldJson).toContain("Initial accepted world");
    expect(markdown).toContain("Accepted climate text.");
    expect(markdown).not.toContain("Original climate text.");

    const imported = importPmWorldDocument(JSON.parse(worldJson!));
    expect(imported.ok).toBe(true);
    if (imported.ok) {
      expect(
        imported.document.project.worldStudio.outputProfileSettings.gmHiddenSectionKeys
      ).toEqual(["cultures", "mythology"]);
      expect(imported.metadata).toEqual({
        sourceWorldSchemaVersion: 4,
        sourceStorageSchemaVersion: 4,
        migration: "none"
      });
    }
  });
});
