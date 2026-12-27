import { describe, expect, it } from "vitest";
import { createMapPreviewModel } from "@/lib/worldgen/mapModel";
import { createPmWorldMapSvg } from "@/lib/export/mapSvg";
import {
  PMWORLD_FORMAT,
  PMWORLD_FORMAT_VERSION,
  createPmWorldDocument,
  serializePmWorldDocument,
  validatePmWorldDocument
} from "@/lib/export/pmworld";
import { defaultPlanetConfig, generateWorldSummary } from "@/lib/worldgen/presets";
import {
  WORLD_SCHEMA_VERSION,
  createEmptyWorldSpatial,
  type WorldProjectSnapshot
} from "@/lib/worldgen/schema";
import { createInitialWorldStudioState } from "@/lib/worldstudio/validation";
import type { WorldAcceptedState } from "@/lib/worldstudio/types";

function createSnapshot(seed: string): WorldProjectSnapshot {
  const accepted: WorldAcceptedState = {
    projectName: "Engine Export World",
    config: { ...defaultPlanetConfig, name: "Engine Export World" },
    generation: {
      seed,
      schemaVersion: WORLD_SCHEMA_VERSION
    },
    summary: generateWorldSummary({ ...defaultPlanetConfig, name: "Engine Export World" }, seed),
    spatial: createEmptyWorldSpatial(),
    assetBindings: []
  };
  return {
    ...accepted,
    worldStudio: createInitialWorldStudioState(accepted, "2026-07-30T09:00:00.000Z")
  };
}

describe(".pmworld export domain", () => {
  it("creates a valid deterministic document from the accepted project and map", () => {
    const seed = "pmworld-compatibility";
    const snapshot = createSnapshot(seed);
    const map = createMapPreviewModel(snapshot.config, seed);
    const options = {
      exportedAt: "2026-07-30T10:00:00.000Z",
      generatorVersion: "0.1.0",
      projectId: "project-engine-export",
      createdAt: "2026-07-30T09:00:00.000Z",
      updatedAt: "2026-07-30T09:30:00.000Z"
    } as const;

    const first = createPmWorldDocument(snapshot, map, options);
    const second = createPmWorldDocument(structuredClone(snapshot), structuredClone(map), options);

    expect(first).toEqual(second);
    expect(first.format).toBe(PMWORLD_FORMAT);
    expect(first.formatVersion).toBe(PMWORLD_FORMAT_VERSION);
    expect(first.project.sections).toEqual(snapshot.summary);
    expect(first.map.continents).toHaveLength(map.continents.length);
    expect(first.map.markers).toHaveLength(
      map.magicSites.length + map.techHubs.length + map.anomalies.length
    );
    expect(validatePmWorldDocument(first)).toEqual({ ok: true, value: first });
    expect(serializePmWorldDocument(first)).toBe(serializePmWorldDocument(second));
  });

  it("sorts structured entities and asset bindings into a canonical order", () => {
    const seed = "pmworld-ordering";
    const snapshot = createSnapshot(seed);
    const document = createPmWorldDocument(snapshot, createMapPreviewModel(snapshot.config, seed), {
      exportedAt: "2026-07-30T10:00:00.000Z",
      generatorVersion: "0.1.0",
      spatial: {
        regions: [
          {
            id: "region-z",
            name: "Zeta",
            polygon: [],
            tags: [],
            semanticKey: "region.zeta"
          },
          {
            id: "region-a",
            name: "Alpha",
            polygon: [],
            tags: [],
            semanticKey: "region.alpha"
          }
        ],
        grid: {
          width: 2,
          height: 2,
          cells: [
            {
              x: 1,
              y: 1,
              terrain: "forest",
              walkable: true,
              movementCost: 1,
              semanticKey: "terrain.forest"
            },
            {
              x: 0,
              y: 0,
              terrain: "water",
              walkable: false,
              movementCost: 0,
              semanticKey: "terrain.water"
            }
          ]
        }
      },
      assetBindings: [{ semanticKey: "terrain.water" }, { semanticKey: "terrain.forest" }]
    });

    expect(document.spatial.regions.map((region) => region.id)).toEqual(["region-a", "region-z"]);
    expect(document.spatial.grid.cells.map((cell) => `${cell.x},${cell.y}`)).toEqual([
      "0,0",
      "1,1"
    ]);
    expect(document.assetBindings.map((binding) => binding.semanticKey)).toEqual([
      "terrain.forest",
      "terrain.water"
    ]);
  });

  it("rejects unsupported or incomplete documents without coercion", () => {
    expect(validatePmWorldDocument({ format: "other", formatVersion: 99 })).toEqual({
      ok: false,
      errors: expect.arrayContaining([
        `format must equal ${PMWORLD_FORMAT}.`,
        `formatVersion must equal ${PMWORLD_FORMAT_VERSION}.`
      ])
    });
  });

  it("creates a stable standalone SVG with seed metadata and escaped text", () => {
    const seed = "svg<&seed";
    const config = { ...defaultPlanetConfig, name: "World <Alpha> & Friends" };
    const model = createMapPreviewModel(config, seed);

    const first = createPmWorldMapSvg(config, seed, model);
    const second = createPmWorldMapSvg({ ...config }, seed, structuredClone(model));

    expect(second).toBe(first);
    expect(first).toContain('<?xml version="1.0"');
    expect(first).toContain("World &lt;Alpha&gt; &amp; Friends map");
    expect(first).toContain('data-seed="svg&lt;&amp;seed"');
    expect(first).toContain('data-pmworld-format="1"');
  });
});
