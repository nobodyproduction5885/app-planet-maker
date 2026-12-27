import { describe, expect, it } from "vitest";
import { createMapPreviewModel } from "@/lib/worldgen/mapModel";
import { defaultPlanetConfig } from "@/lib/worldgen/presets";
import { generateSpatialScaffold } from "@/lib/worldgen/spatial";
import { validateWorldSpatial } from "@/lib/worldgen/spatialValidation";

describe("deterministic spatial world scaffold", () => {
  it("repeats deeply for one map, size, and seed-derived source", () => {
    const source = createMapPreviewModel(defaultPlanetConfig, "spatial-repeat");
    const first = generateSpatialScaffold(source, 64, 64);
    const second = generateSpatialScaffold(structuredClone(source), 64, 64);

    expect(second).toEqual(first);
    expect(first.grid).toMatchObject({ width: 64, height: 64 });
    expect(first.grid.cells).toHaveLength(64 * 64);
    expect(first.regions).toHaveLength(source.continents.length);
    expect(first.settlements).toHaveLength(source.continents.length);
    expect(first.pointsOfInterest.filter((entity) => entity.kind === "spawn")).toHaveLength(1);
    expect(first.grid.cells.some((cell) => cell.walkable)).toBe(true);
    expect(first.grid.cells.some((cell) => !cell.walkable)).toBe(true);
    expect(validateWorldSpatial(first)).toEqual({ ok: true, value: first });
  });

  it("uses stable IDs and preserves all existing map markers as POIs", () => {
    const source = createMapPreviewModel(
      { ...defaultPlanetConfig, magicLevel: 10, techLevel: 10, weirdness: 10 },
      "spatial-markers"
    );
    const spatial = generateSpatialScaffold(source);
    const markerCount = source.magicSites.length + source.techHubs.length + source.anomalies.length;

    expect(spatial.pointsOfInterest).toHaveLength(markerCount + 1);
    expect(spatial.regions.every((region) => /^continent-/.test(region.id))).toBe(true);
    expect(spatial.settlements.every((settlement) => settlement.regionId)).toBe(true);
    expect(spatial.grid.cells.every((cell) => cell.semanticKey.startsWith("terrain."))).toBe(true);
  });

  it("rejects duplicate IDs, broken references, invalid keys, and out-of-bounds cells", () => {
    const source = createMapPreviewModel(defaultPlanetConfig, "spatial-invalid");
    const spatial = generateSpatialScaffold(source, 8, 8);
    const invalid = structuredClone(spatial);
    invalid.settlements[0]!.id = invalid.regions[0]!.id;
    invalid.settlements[0]!.regionId = "missing-region";
    invalid.settlements[0]!.semanticKey = "Invalid Key";
    invalid.grid.cells[0]!.x = 8;

    const result = validateWorldSpatial(invalid);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.join(" ")).toContain("Duplicate spatial entity id");
      expect(result.errors.join(" ")).toContain("missing region");
      expect(result.errors.join(" ")).toContain("semanticKey");
      expect(result.errors.join(" ")).toContain("out of bounds");
    }
  });
});
