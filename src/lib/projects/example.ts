import { defaultPlanetConfig, generateWorldSummary } from "../worldgen/presets";
import {
  createEmptyWorldSpatial,
  WORLD_SCHEMA_VERSION,
  type WorldProjectSnapshot
} from "../worldgen/schema";
import { createInitialWorldStudioState } from "../worldstudio/validation";
export function createExampleWorld(): WorldProjectSnapshot {
  const seed = "planet-maker-local-example-v1";
  const config = { ...defaultPlanetConfig, name: "The Lantern Coast" };
  const accepted = {
    projectName: config.name,
    config,
    generation: { seed, schemaVersion: WORLD_SCHEMA_VERSION },
    summary: generateWorldSummary(config, seed),
    spatial: createEmptyWorldSpatial(),
    assetBindings: []
  };
  return {
    ...accepted,
    worldStudio: createInitialWorldStudioState(accepted, "2026-09-07T00:00:00.000Z")
  };
}
