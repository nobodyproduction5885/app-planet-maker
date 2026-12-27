import { describe, expect, it } from "vitest";
import { createMapPreviewModel } from "@/lib/worldgen/mapModel";
import { defaultPlanetConfig } from "@/lib/worldgen/presets";

describe("createMapPreviewModel", () => {
  it("reproduces the same map model for the same seed", () => {
    const first = createMapPreviewModel(defaultPlanetConfig, "map-seed");
    const second = createMapPreviewModel(defaultPlanetConfig, "map-seed");

    expect(second).toEqual(first);
  });

  it("changes the layout when the seed changes", () => {
    const first = createMapPreviewModel(defaultPlanetConfig, "map-alpha");
    const second = createMapPreviewModel(defaultPlanetConfig, "map-beta");

    expect(second).not.toEqual(first);
  });

  it("derives feature counts from the configured levels", () => {
    const model = createMapPreviewModel(
      {
        ...defaultPlanetConfig,
        magicLevel: 10,
        techLevel: 8,
        weirdness: 6
      },
      "feature-counts"
    );

    expect(model.magicSites).toHaveLength(5);
    expect(model.techHubs).toHaveLength(4);
    expect(model.anomalies).toHaveLength(3);
    expect(model.continents.length).toBeGreaterThanOrEqual(2);
    expect(model.continents.length).toBeLessThanOrEqual(5);
  });
});
