import { createSeededRandom } from "./random";
import type { PlanetConfig } from "./schema";

export type MapPointFeature = {
  x: number;
  y: number;
};

export type MapContinentFeature = MapPointFeature & {
  label: string;
  radiusX: number;
  radiusY: number;
};

export type MapPreviewModel = {
  continents: MapContinentFeature[];
  magicSites: MapPointFeature[];
  techHubs: MapPointFeature[];
  anomalies: MapPointFeature[];
};

function createPoints(seed: string, namespace: string, count: number): MapPointFeature[] {
  const random = createSeededRandom(seed, namespace);

  return Array.from({ length: count }, () => ({
    x: random.int(15, 85),
    y: random.int(15, 85)
  }));
}

/**
 * Builds the engine-neutral deterministic map model shared by UI previews,
 * spatial scaffolding, portable export, fixtures, and engine adapters.
 *
 * This remains a stylized world-design aid, not a geophysical simulation.
 */
export function createMapPreviewModel(config: PlanetConfig, seed: string): MapPreviewModel {
  const continentRandom = createSeededRandom(seed, "map:continents");
  const continentCount = continentRandom.int(2, 5);
  const continents = Array.from({ length: continentCount }, (_, index) => {
    const radiusX = continentRandom.int(10, 18);

    return {
      x: continentRandom.int(18, 82),
      y: continentRandom.int(18, 82),
      radiusX,
      radiusY: Math.round(radiusX * (0.55 + continentRandom.next() * 0.25)),
      label: `L${index + 1}`
    };
  });

  return {
    continents,
    magicSites: createPoints(
      seed,
      "map:magic",
      config.magicLevel > 5 ? Math.floor(config.magicLevel / 2) : 0
    ),
    techHubs: createPoints(
      seed,
      "map:technology",
      config.techLevel > 5 ? Math.floor(config.techLevel / 2) : 0
    ),
    anomalies: createPoints(
      seed,
      "map:anomalies",
      config.weirdness > 5 ? Math.floor(config.weirdness / 2) : 0
    )
  };
}
