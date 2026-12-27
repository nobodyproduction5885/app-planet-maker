import type { WorldAssetBinding, WorldPoint, WorldSpatial } from "./schema";
import { MAX_SPATIAL_GRID_SIZE } from "./spatial";

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const SEMANTIC_KEY_PATTERN = /^[a-z0-9][a-z0-9._-]{0,127}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(value).every((key) => allowed.includes(key));
}

function isFiniteInRange(value: unknown, minimum: number, maximum: number): value is number {
  return (
    typeof value === "number" && Number.isFinite(value) && value >= minimum && value <= maximum
  );
}

function isPoint(value: unknown): value is WorldPoint {
  return (
    isRecord(value) &&
    hasOnlyKeys(value, ["x", "y"]) &&
    isFiniteInRange(value.x, 0, 100) &&
    isFiniteInRange(value.y, 0, 100)
  );
}

function isId(value: unknown): value is string {
  return typeof value === "string" && ID_PATTERN.test(value);
}

function isSemanticKey(value: unknown): value is string {
  return typeof value === "string" && SEMANTIC_KEY_PATTERN.test(value);
}

function isTags(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= 256 &&
    value.every((tag) => typeof tag === "string" && tag.length > 0 && tag.length <= 100) &&
    new Set(value).size === value.length
  );
}

export type SpatialValidationResult =
  | { ok: true; value: WorldSpatial }
  | { ok: false; errors: string[] };

export function validateWorldSpatial(value: unknown): SpatialValidationResult {
  const errors: string[] = [];
  if (!isRecord(value)) {
    return { ok: false, errors: ["spatial must be an object."] };
  }
  if (!hasOnlyKeys(value, ["regions", "settlements", "routes", "pointsOfInterest", "grid"])) {
    errors.push("spatial contains unsupported fields.");
  }

  const regions = Array.isArray(value.regions) ? value.regions : [];
  const settlements = Array.isArray(value.settlements) ? value.settlements : [];
  const routes = Array.isArray(value.routes) ? value.routes : [];
  const pointsOfInterest = Array.isArray(value.pointsOfInterest) ? value.pointsOfInterest : [];
  if (!Array.isArray(value.regions)) errors.push("spatial.regions must be an array.");
  if (!Array.isArray(value.settlements)) errors.push("spatial.settlements must be an array.");
  if (!Array.isArray(value.routes)) errors.push("spatial.routes must be an array.");
  if (!Array.isArray(value.pointsOfInterest)) {
    errors.push("spatial.pointsOfInterest must be an array.");
  }
  if ([regions, settlements, routes, pointsOfInterest].some((items) => items.length > 10_000)) {
    errors.push("spatial entity counts exceed the supported limit.");
  }

  const ids = new Set<string>();
  const regionIds = new Set<string>();
  const registerId = (candidate: unknown, context: string): candidate is string => {
    if (!isId(candidate)) {
      errors.push(`${context}.id is invalid.`);
      return false;
    }
    if (ids.has(candidate)) {
      errors.push(`Duplicate spatial entity id: ${candidate}.`);
      return false;
    }
    ids.add(candidate);
    return true;
  };

  regions.forEach((entry, index) => {
    const context = `spatial.regions[${index}]`;
    if (
      !isRecord(entry) ||
      !hasOnlyKeys(entry, ["id", "name", "polygon", "tags", "semanticKey", "traversalCost"])
    ) {
      errors.push(`${context} is invalid.`);
      return;
    }
    if (registerId(entry.id, context)) regionIds.add(entry.id);
    if (typeof entry.name !== "string" || !entry.name.trim() || entry.name.length > 200) {
      errors.push(`${context}.name is invalid.`);
    }
    if (
      !Array.isArray(entry.polygon) ||
      entry.polygon.length > 10_000 ||
      !entry.polygon.every(isPoint)
    ) {
      errors.push(`${context}.polygon is invalid.`);
    }
    if (!isTags(entry.tags)) errors.push(`${context}.tags are invalid.`);
    if (!isSemanticKey(entry.semanticKey)) errors.push(`${context}.semanticKey is invalid.`);
    if (entry.traversalCost !== undefined && !isFiniteInRange(entry.traversalCost, 0, 1_000_000)) {
      errors.push(`${context}.traversalCost is invalid.`);
    }
  });

  settlements.forEach((entry, index) => {
    const context = `spatial.settlements[${index}]`;
    if (
      !isRecord(entry) ||
      !hasOnlyKeys(entry, ["id", "name", "position", "scale", "regionId", "tags", "semanticKey"])
    ) {
      errors.push(`${context} is invalid.`);
      return;
    }
    registerId(entry.id, context);
    if (typeof entry.name !== "string" || !entry.name.trim() || entry.name.length > 200) {
      errors.push(`${context}.name is invalid.`);
    }
    if (!isPoint(entry.position)) errors.push(`${context}.position is invalid.`);
    if (!["village", "town", "city", "capital"].includes(String(entry.scale))) {
      errors.push(`${context}.scale is invalid.`);
    }
    if (entry.regionId !== undefined && !isId(entry.regionId)) {
      errors.push(`${context}.regionId is invalid.`);
    }
    if (!isTags(entry.tags)) errors.push(`${context}.tags are invalid.`);
    if (!isSemanticKey(entry.semanticKey)) errors.push(`${context}.semanticKey is invalid.`);
  });

  routes.forEach((entry, index) => {
    const context = `spatial.routes[${index}]`;
    if (
      !isRecord(entry) ||
      !hasOnlyKeys(entry, ["id", "name", "kind", "path", "traversalCost", "semanticKey"])
    ) {
      errors.push(`${context} is invalid.`);
      return;
    }
    registerId(entry.id, context);
    if (typeof entry.name !== "string" || !entry.name.trim() || entry.name.length > 200) {
      errors.push(`${context}.name is invalid.`);
    }
    if (
      !Array.isArray(entry.path) ||
      entry.path.length < 2 ||
      entry.path.length > 10_000 ||
      !entry.path.every(isPoint)
    ) {
      errors.push(`${context}.path is invalid.`);
    }
    if (
      !["road", "trail", "river", "sea-lane", "rail", "air-route", "other"].includes(
        String(entry.kind)
      )
    ) {
      errors.push(`${context}.kind is invalid.`);
    }
    if (!isFiniteInRange(entry.traversalCost, 0, 1_000_000)) {
      errors.push(`${context}.traversalCost is invalid.`);
    }
    if (!isSemanticKey(entry.semanticKey)) errors.push(`${context}.semanticKey is invalid.`);
  });

  pointsOfInterest.forEach((entry, index) => {
    const context = `spatial.pointsOfInterest[${index}]`;
    if (
      !isRecord(entry) ||
      !hasOnlyKeys(entry, ["id", "name", "kind", "position", "tags", "dangerLevel", "semanticKey"])
    ) {
      errors.push(`${context} is invalid.`);
      return;
    }
    registerId(entry.id, context);
    if (typeof entry.name !== "string" || !entry.name.trim() || entry.name.length > 200) {
      errors.push(`${context}.name is invalid.`);
    }
    if (!isPoint(entry.position)) errors.push(`${context}.position is invalid.`);
    if (
      !["landmark", "ruin", "resource", "danger", "sacred-site", "spawn", "other"].includes(
        String(entry.kind)
      )
    ) {
      errors.push(`${context}.kind is invalid.`);
    }
    if (!isTags(entry.tags)) errors.push(`${context}.tags are invalid.`);
    if (!isFiniteInRange(entry.dangerLevel, 0, 10)) {
      errors.push(`${context}.dangerLevel is invalid.`);
    }
    if (!isSemanticKey(entry.semanticKey)) errors.push(`${context}.semanticKey is invalid.`);
  });

  if (!isRecord(value.grid) || !hasOnlyKeys(value.grid, ["width", "height", "cells"])) {
    errors.push("spatial.grid is invalid.");
  } else {
    const width = value.grid.width;
    const height = value.grid.height;
    const dimensionsValid =
      Number.isInteger(width) &&
      Number.isInteger(height) &&
      Number(width) >= 0 &&
      Number(height) >= 0 &&
      Number(width) <= MAX_SPATIAL_GRID_SIZE &&
      Number(height) <= MAX_SPATIAL_GRID_SIZE &&
      ((Number(width) === 0 && Number(height) === 0) || (Number(width) > 0 && Number(height) > 0));
    if (!dimensionsValid) errors.push("spatial.grid dimensions are invalid.");
    if (!Array.isArray(value.grid.cells)) {
      errors.push("spatial.grid.cells must be an array.");
    } else if (dimensionsValid) {
      const cellCoordinates = new Set<string>();
      value.grid.cells.forEach((cell, index) => {
        const context = `spatial.grid.cells[${index}]`;
        if (
          !isRecord(cell) ||
          !hasOnlyKeys(cell, [
            "x",
            "y",
            "terrain",
            "walkable",
            "movementCost",
            "regionId",
            "elevationBand",
            "semanticKey"
          ]) ||
          !Number.isInteger(cell.x) ||
          !Number.isInteger(cell.y) ||
          Number(cell.x) < 0 ||
          Number(cell.y) < 0 ||
          Number(cell.x) >= Number(width) ||
          Number(cell.y) >= Number(height)
        ) {
          errors.push(`${context} is out of bounds or malformed.`);
          return;
        }
        const coordinate = `${cell.x},${cell.y}`;
        if (cellCoordinates.has(coordinate)) errors.push(`Duplicate grid cell: ${coordinate}.`);
        cellCoordinates.add(coordinate);
        if (typeof cell.terrain !== "string" || !cell.terrain || cell.terrain.length > 100) {
          errors.push(`${context}.terrain is invalid.`);
        }
        if (typeof cell.walkable !== "boolean") errors.push(`${context}.walkable is invalid.`);
        if (!isFiniteInRange(cell.movementCost, 0, 1_000_000)) {
          errors.push(`${context}.movementCost is invalid.`);
        }
        if (cell.regionId !== undefined && !isId(cell.regionId)) {
          errors.push(`${context}.regionId is invalid.`);
        }
        if (cell.elevationBand !== undefined && !Number.isInteger(cell.elevationBand)) {
          errors.push(`${context}.elevationBand is invalid.`);
        }
        if (!isSemanticKey(cell.semanticKey)) errors.push(`${context}.semanticKey is invalid.`);
      });
    }
  }

  settlements.forEach((entry, index) => {
    if (isRecord(entry) && typeof entry.regionId === "string" && !regionIds.has(entry.regionId)) {
      errors.push(`spatial.settlements[${index}] references missing region ${entry.regionId}.`);
    }
  });
  if (isRecord(value.grid) && Array.isArray(value.grid.cells)) {
    value.grid.cells.forEach((cell, index) => {
      if (isRecord(cell) && typeof cell.regionId === "string" && !regionIds.has(cell.regionId)) {
        errors.push(`spatial.grid.cells[${index}] references missing region ${cell.regionId}.`);
      }
    });
  }

  return errors.length === 0
    ? { ok: true, value: value as unknown as WorldSpatial }
    : { ok: false, errors };
}

export function isWorldAssetBindings(value: unknown): value is WorldAssetBinding[] {
  return (
    Array.isArray(value) &&
    value.length <= 10_000 &&
    value.every(
      (binding) =>
        isRecord(binding) &&
        hasOnlyKeys(binding, ["semanticKey", "displayName", "hints"]) &&
        isSemanticKey(binding.semanticKey) &&
        (binding.displayName === undefined ||
          (typeof binding.displayName === "string" && binding.displayName.length <= 200)) &&
        (binding.hints === undefined ||
          (isRecord(binding.hints) &&
            Object.values(binding.hints).every((hint) =>
              ["string", "number", "boolean"].includes(typeof hint)
            )))
    ) &&
    new Set(value.map((binding) => binding.semanticKey)).size === value.length
  );
}
