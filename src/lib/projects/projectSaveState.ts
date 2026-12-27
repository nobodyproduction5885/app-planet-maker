import type { PersistedWorldProject, WorldProjectSnapshot } from "../worldgen/schema";

const SNAPSHOT_KEYS = [
  "projectName",
  "config",
  "generation",
  "summary",
  "spatial",
  "assetBindings",
  "worldStudio"
] as const satisfies ReadonlyArray<keyof WorldProjectSnapshot>;

// Project payloads are bounded and acyclic. Match JSON persistence: key order
// and optional object properties with undefined values are not saved content.
function equalJson(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    return (
      Array.isArray(left) &&
      Array.isArray(right) &&
      left.length === right.length &&
      left.every((value, index) => equalJson(value, right[index]))
    );
  }
  if (left === null || right === null || typeof left !== "object" || typeof right !== "object") {
    return false;
  }
  const leftRecord = left as Record<string, unknown>;
  const rightRecord = right as Record<string, unknown>;
  const keys = Object.keys(leftRecord).filter((key) => leftRecord[key] !== undefined);
  const rightKeys = Object.keys(rightRecord).filter((key) => rightRecord[key] !== undefined);
  return (
    keys.length === rightKeys.length &&
    keys.every(
      (key) =>
        Object.prototype.hasOwnProperty.call(rightRecord, key) &&
        equalJson(leftRecord[key], rightRecord[key])
    )
  );
}

/** Compare accepted content, not a notification or persistence-only metadata. */
export function isSavedProjectSnapshot(
  snapshot: WorldProjectSnapshot | null,
  savedProject: PersistedWorldProject | undefined
): boolean {
  return (
    snapshot !== null &&
    savedProject !== undefined &&
    SNAPSHOT_KEYS.every((key) => equalJson(snapshot[key], savedProject[key]))
  );
}
