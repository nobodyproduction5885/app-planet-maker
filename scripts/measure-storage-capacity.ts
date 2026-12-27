import { performance } from "node:perf_hooks";
import { createExampleWorld } from "../src/lib/projects/example";
import { createPersistedProject, parseStoredProjects } from "../src/lib/projects/localProjectStore";
import { generateSpatialScaffold } from "../src/lib/worldgen/spatial";
import { createMapPreviewModel } from "../src/lib/worldgen/mapModel";
import {
  createInitialStudioState,
  createNamedSnapshot,
  toWorldAcceptedState
} from "../src/lib/worldstudio/snapshots";

const rows = [];
for (const [worlds, gridSize, checkpoints] of [
  [5, 16, 5],
  [5, 32, 10],
  [10, 32, 10],
  [3, 64, 10]
]) {
  const start = performance.now();
  const projects = Array.from({ length: worlds! }, (_, index) => {
    const snapshot = createExampleWorld();
    snapshot.projectName = "Capacity world " + index;
    snapshot.spatial = generateSpatialScaffold(
      createMapPreviewModel(snapshot.config, snapshot.generation.seed),
      gridSize!,
      gridSize!
    );
    const accepted = toWorldAcceptedState(snapshot);
    snapshot.worldStudio = createInitialStudioState(accepted, "2026-09-07T00:00:00.000Z");
    for (let n = 0; n < checkpoints!; n++)
      snapshot.worldStudio = createNamedSnapshot(snapshot.worldStudio, accepted, {
        name: "Checkpoint " + n,
        createdAt: new Date(Date.UTC(2026, 8, 7, 0, n + 1)).toISOString()
      });
    return createPersistedProject(snapshot, {
      id: "capacity-" + index,
      now: "2026-09-07T01:00:00.000Z"
    });
  });
  const builtMs = performance.now() - start;
  const serializeStart = performance.now();
  const raw = JSON.stringify(projects);
  const serializeMs = performance.now() - serializeStart;
  const validateStart = performance.now();
  const desktop = parseStoredProjects(raw, 50_000_000);
  const validateMs = performance.now() - validateStart;
  rows.push({
    worlds,
    gridSize,
    checkpoints,
    bytes: Buffer.byteLength(raw),
    builtMs,
    serializeMs,
    validateMs,
    desktopOk: desktop.ok,
    browserOk: parseStoredProjects(raw, 5_000_000).ok
  });
}
process.stdout.write(
  JSON.stringify(
    { node: process.version, policy: { browserBytes: 5000000, desktopBytes: 50000000 }, rows },
    null,
    2
  ) + "\n"
);
