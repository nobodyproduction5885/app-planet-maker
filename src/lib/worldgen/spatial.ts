import type {
  WorldGridCell,
  WorldPoint,
  WorldPointOfInterest,
  WorldRegion,
  WorldRoute,
  WorldSettlement,
  WorldSpatial
} from "./schema";

export const DEFAULT_SPATIAL_GRID_SIZE = 64;
export const MIN_SPATIAL_GRID_SIZE = 8;
export const MAX_SPATIAL_GRID_SIZE = 128;

export type SpatialMapSource = {
  continents: Array<{
    label: string;
    x: number;
    y: number;
    radiusX: number;
    radiusY: number;
  }>;
  magicSites: WorldPoint[];
  techHubs: WorldPoint[];
  anomalies: WorldPoint[];
};

function normalizeId(value: string): string {
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._:-]+/g, "-")
    .replace(/^-+|-+$/g, "");

  return normalized || "item";
}

function roundCoordinate(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function regionId(label: string, index: number): string {
  return `continent-${normalizeId(label)}-${index + 1}`;
}

function createPolygon(
  continent: SpatialMapSource["continents"][number],
  points = 16
): WorldPoint[] {
  return Array.from({ length: points }, (_, index) => {
    const angle = (Math.PI * 2 * index) / points;
    return {
      x: roundCoordinate(continent.x + Math.cos(angle) * continent.radiusX),
      y: roundCoordinate(continent.y + Math.sin(angle) * continent.radiusY)
    };
  });
}

function containingRegion(
  x: number,
  y: number,
  source: SpatialMapSource
): { id: string; distance: number } | null {
  let match: { id: string; distance: number } | null = null;

  source.continents.forEach((continent, index) => {
    const normalizedX = (x - continent.x) / continent.radiusX;
    const normalizedY = (y - continent.y) / continent.radiusY;
    const distance = normalizedX * normalizedX + normalizedY * normalizedY;
    if (distance <= 1 && (!match || distance < match.distance)) {
      match = { id: regionId(continent.label, index), distance };
    }
  });

  return match;
}

function clampGridSize(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_SPATIAL_GRID_SIZE;
  }
  return Math.min(MAX_SPATIAL_GRID_SIZE, Math.max(MIN_SPATIAL_GRID_SIZE, Math.round(value)));
}

function createMarkerPoi(
  id: string,
  name: string,
  kind: WorldPointOfInterest["kind"],
  position: WorldPoint,
  semanticKey: string,
  dangerLevel: number
): WorldPointOfInterest {
  return {
    id,
    name,
    kind,
    position: { ...position },
    tags: [],
    dangerLevel,
    semanticKey
  };
}

function routeStaysOnLand(path: WorldPoint[], source: SpatialMapSource): boolean {
  const [start, end] = path;
  if (!start || !end) {
    return false;
  }

  return Array.from({ length: 17 }, (_, index) => index / 16).every((amount) =>
    Boolean(
      containingRegion(
        start.x + (end.x - start.x) * amount,
        start.y + (end.y - start.y) * amount,
        source
      )
    )
  );
}

/**
 * Converts the existing symbolic ellipse map into a deterministic gameplay scaffold.
 * It is an authoring aid, not a scientific geography simulation.
 */
export function generateSpatialScaffold(
  source: SpatialMapSource,
  width = DEFAULT_SPATIAL_GRID_SIZE,
  height = DEFAULT_SPATIAL_GRID_SIZE
): WorldSpatial {
  const safeWidth = clampGridSize(width);
  const safeHeight = clampGridSize(height);
  const regions: WorldRegion[] = source.continents.map((continent, index) => ({
    id: regionId(continent.label, index),
    name: `Region ${continent.label}`,
    polygon: createPolygon(continent),
    tags: ["generated-scaffold"],
    semanticKey: "region.land"
  }));

  const cells: WorldGridCell[] = [];
  for (let y = 0; y < safeHeight; y += 1) {
    for (let x = 0; x < safeWidth; x += 1) {
      const normalizedX = ((x + 0.5) / safeWidth) * 100;
      const normalizedY = ((y + 0.5) / safeHeight) * 100;
      const region = containingRegion(normalizedX, normalizedY, source);
      cells.push({
        x,
        y,
        terrain: region ? "land" : "water",
        walkable: Boolean(region),
        movementCost: region ? 1 : 0,
        ...(region ? { regionId: region.id } : {}),
        semanticKey: region ? "terrain.land" : "terrain.water"
      });
    }
  }

  const settlements: WorldSettlement[] = source.continents.map((continent, index) => ({
    id: `settlement-${normalizeId(continent.label)}-${index + 1}`,
    name: `${continent.label} Haven`,
    position: { x: continent.x, y: continent.y },
    scale: index === 0 ? "town" : "village",
    regionId: regionId(continent.label, index),
    tags: ["generated-scaffold"],
    semanticKey: "settlement.default"
  }));

  const pointsOfInterest: WorldPointOfInterest[] = [
    ...source.magicSites.map((position, index) =>
      createMarkerPoi(
        `magic-site-${index + 1}`,
        `Magic Site ${index + 1}`,
        "sacred-site",
        position,
        "poi.magic-site",
        3
      )
    ),
    ...source.techHubs.map((position, index) =>
      createMarkerPoi(
        `technology-hub-${index + 1}`,
        `Technology Hub ${index + 1}`,
        "landmark",
        position,
        "poi.technology-hub",
        1
      )
    ),
    ...source.anomalies.map((position, index) =>
      createMarkerPoi(
        `anomaly-${index + 1}`,
        `Anomaly ${index + 1}`,
        "danger",
        position,
        "poi.anomaly",
        7
      )
    )
  ];

  const spawnCell = cells.find((cell) => cell.walkable);
  if (spawnCell) {
    pointsOfInterest.push(
      createMarkerPoi(
        "spawn-player-1",
        "Player Spawn",
        "spawn",
        {
          x: roundCoordinate(((spawnCell.x + 0.5) / safeWidth) * 100),
          y: roundCoordinate(((spawnCell.y + 0.5) / safeHeight) * 100)
        },
        "spawn.player",
        0
      )
    );
  }

  const routes: WorldRoute[] = [];
  settlements.slice(1).forEach((settlement, index) => {
    const previous = settlements[index];
    if (!previous) {
      return;
    }
    const path = [{ ...previous.position }, { ...settlement.position }];
    if (routeStaysOnLand(path, source)) {
      routes.push({
        id: `route-${previous.id}-${settlement.id}`,
        name: `${previous.name}–${settlement.name} trail`,
        kind: "trail",
        path,
        traversalCost: 1,
        semanticKey: "route.trail"
      });
    }
  });

  return {
    regions,
    settlements,
    routes,
    pointsOfInterest: pointsOfInterest.sort((left, right) => left.id.localeCompare(right.id)),
    grid: { width: safeWidth, height: safeHeight, cells }
  };
}
