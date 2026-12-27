"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type {
  WorldPoint,
  WorldPointOfInterest,
  WorldRegion,
  WorldRoute,
  WorldSettlement,
  WorldSpatial
} from "../lib/worldgen/schema";
import {
  DEFAULT_SPATIAL_GRID_SIZE,
  MAX_SPATIAL_GRID_SIZE,
  MIN_SPATIAL_GRID_SIZE,
  generateSpatialScaffold,
  type SpatialMapSource
} from "../lib/worldgen/spatial";
import { validateWorldSpatial } from "../lib/worldgen/spatialValidation";

type Props = {
  spatial: WorldSpatial;
  onDirtyChange?: (dirty: boolean) => void;
  mapSource: SpatialMapSource;
  onSpatialChange: (spatial: WorldSpatial, kind: "manual" | "scaffold-reset") => void;
};

type SelectionKind = "region" | "settlement" | "route" | "poi";

function cloneSpatial(value: WorldSpatial): WorldSpatial {
  return structuredClone(value);
}

function acceptedSpatialStatus(value: WorldSpatial): string {
  const hasAcceptedData =
    value.grid.cells.length > 0 ||
    value.regions.length > 0 ||
    value.settlements.length > 0 ||
    value.routes.length > 0 ||
    value.pointsOfInterest.length > 0;
  return hasAcceptedData
    ? "Accepted spatial data is loaded."
    : "No accepted spatial scaffold or entities yet. Create and review one before saving.";
}

function clampCoordinate(value: number): number {
  return Math.min(100, Math.max(0, Number.isFinite(value) ? value : 0));
}

function tagsFromText(value: string): string[] {
  return [
    ...new Set(
      value
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean)
    )
  ].slice(0, 256);
}

function nextId(prefix: string, spatial: WorldSpatial): string {
  const ids = new Set([
    ...spatial.regions.map((entity) => entity.id),
    ...spatial.settlements.map((entity) => entity.id),
    ...spatial.routes.map((entity) => entity.id),
    ...spatial.pointsOfInterest.map((entity) => entity.id)
  ]);
  for (let index = 1; index <= 10_000; index += 1) {
    const candidate = prefix + "-" + index;
    if (!ids.has(candidate)) return candidate;
  }
  throw new Error("No stable " + prefix + " id is available.");
}

function parseRoutePath(value: string): WorldPoint[] | null {
  const points = value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.split(",").map((part) => Number(part.trim())))
    .map(([x, y]) => ({ x: Number(x), y: Number(y) }));
  return points.length >= 2 &&
    points.every((point) => Number.isFinite(point.x) && Number.isFinite(point.y))
    ? points.map((point) => ({ x: clampCoordinate(point.x), y: clampCoordinate(point.y) }))
    : null;
}

export function SpatialWorldEditor({ spatial, mapSource, onSpatialChange, onDirtyChange }: Props) {
  const [draft, setDraft] = useState(() => cloneSpatial(spatial));
  const previousBase = useRef(spatial);
  const latestDraft = useRef(draft);
  latestDraft.current = draft;
  const [conflict, setConflict] = useState(false);
  const [selection, setSelection] = useState("");
  const [gridWidth, setGridWidth] = useState(spatial.grid.width || DEFAULT_SPATIAL_GRID_SIZE);
  const [gridHeight, setGridHeight] = useState(spatial.grid.height || DEFAULT_SPATIAL_GRID_SIZE);
  const [pendingScaffold, setPendingScaffold] = useState<WorldSpatial | null>(null);
  const [draftKind, setDraftKind] = useState<"manual" | "scaffold-reset">("manual");
  const [cellX, setCellX] = useState(0);
  const [cellY, setCellY] = useState(0);
  const [status, setStatus] = useState(() => acceptedSpatialStatus(spatial));

  useEffect(() => {
    const previous = previousBase.current;
    previousBase.current = spatial;
    if (
      JSON.stringify(latestDraft.current) !== JSON.stringify(previous) &&
      JSON.stringify(latestDraft.current) !== JSON.stringify(spatial)
    ) {
      setConflict(true);
      setStatus(
        "Accepted spatial data changed. Your unapplied spatial draft is preserved; review it before applying."
      );
      return;
    }
    setConflict(false);
    setDraft(cloneSpatial(spatial));
    setSelection("");
    setPendingScaffold(null);
    setDraftKind("manual");
    setGridWidth(spatial.grid.width || DEFAULT_SPATIAL_GRID_SIZE);
    setGridHeight(spatial.grid.height || DEFAULT_SPATIAL_GRID_SIZE);
    setStatus(acceptedSpatialStatus(spatial));
  }, [spatial]);

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(spatial), [draft, spatial]);
  useEffect(() => {
    onDirtyChange?.(dirty || pendingScaffold !== null);
  }, [dirty, pendingScaffold, onDirtyChange]);
  const selected = useMemo(() => {
    const separator = selection.indexOf(":");
    if (separator < 0) return null;
    const kind = selection.slice(0, separator) as SelectionKind;
    const id = selection.slice(separator + 1);
    const collection =
      kind === "region"
        ? draft.regions
        : kind === "settlement"
          ? draft.settlements
          : kind === "route"
            ? draft.routes
            : draft.pointsOfInterest;
    return { kind, id, entity: collection.find((entry) => entry.id === id) ?? null };
  }, [draft, selection]);

  const previewScaffold = () => {
    const candidate = generateSpatialScaffold(mapSource, gridWidth, gridHeight);
    setPendingScaffold(candidate);
    setStatus(
      "Scaffold preview ready. Accepted spatial data has not changed; confirm the draft and save to accept it."
    );
  };

  const addEntity = (kind: SelectionKind) => {
    if (kind === "region") {
      const id = nextId("region", draft);
      const entity: WorldRegion = {
        id,
        name: "New region",
        polygon: [
          { x: 40, y: 40 },
          { x: 60, y: 40 },
          { x: 60, y: 60 },
          { x: 40, y: 60 }
        ],
        tags: [],
        semanticKey: "region.land"
      };
      setDraft((current) => ({ ...current, regions: [...current.regions, entity] }));
      setSelection("region:" + id);
    } else if (kind === "settlement") {
      const id = nextId("settlement", draft);
      const entity: WorldSettlement = {
        id,
        name: "New settlement",
        position: { x: 50, y: 50 },
        scale: "village",
        tags: [],
        semanticKey: "settlement.default"
      };
      setDraft((current) => ({ ...current, settlements: [...current.settlements, entity] }));
      setSelection("settlement:" + id);
    } else if (kind === "route") {
      const id = nextId("route", draft);
      const entity: WorldRoute = {
        id,
        name: "New route",
        kind: "trail",
        path: [
          { x: 25, y: 25 },
          { x: 75, y: 75 }
        ],
        traversalCost: 1,
        semanticKey: "route.trail"
      };
      setDraft((current) => ({ ...current, routes: [...current.routes, entity] }));
      setSelection("route:" + id);
    } else {
      const id = nextId("poi", draft);
      const entity: WorldPointOfInterest = {
        id,
        name: "New point of interest",
        kind: "landmark",
        position: { x: 50, y: 50 },
        tags: [],
        dangerLevel: 0,
        semanticKey: "poi.landmark"
      };
      setDraft((current) => ({
        ...current,
        pointsOfInterest: [...current.pointsOfInterest, entity]
      }));
      setSelection("poi:" + id);
    }
    setStatus("Entity added to the spatial draft. Accepted spatial data has not changed.");
  };

  const updateSelected = (patch: Record<string, unknown>) => {
    if (!selected) return;
    setDraft((current) => ({
      ...current,
      regions:
        selected.kind === "region"
          ? current.regions.map((entry) =>
              entry.id === selected.id ? ({ ...entry, ...patch } as WorldRegion) : entry
            )
          : current.regions,
      settlements:
        selected.kind === "settlement"
          ? current.settlements.map((entry) =>
              entry.id === selected.id ? ({ ...entry, ...patch } as WorldSettlement) : entry
            )
          : current.settlements,
      routes:
        selected.kind === "route"
          ? current.routes.map((entry) =>
              entry.id === selected.id ? ({ ...entry, ...patch } as WorldRoute) : entry
            )
          : current.routes,
      pointsOfInterest:
        selected.kind === "poi"
          ? current.pointsOfInterest.map((entry) =>
              entry.id === selected.id ? ({ ...entry, ...patch } as WorldPointOfInterest) : entry
            )
          : current.pointsOfInterest
    }));
  };

  const deleteSelected = () => {
    if (
      !selected?.entity ||
      !window.confirm("Delete " + selected.entity.name + " from the spatial draft?")
    ) {
      return;
    }
    setDraft((current) => ({
      ...current,
      regions:
        selected.kind === "region"
          ? current.regions.filter((entry) => entry.id !== selected.id)
          : current.regions,
      settlements:
        selected.kind === "settlement"
          ? current.settlements.filter((entry) => entry.id !== selected.id)
          : current.settlements,
      routes:
        selected.kind === "route"
          ? current.routes.filter((entry) => entry.id !== selected.id)
          : current.routes,
      pointsOfInterest:
        selected.kind === "poi"
          ? current.pointsOfInterest.filter((entry) => entry.id !== selected.id)
          : current.pointsOfInterest
    }));
    setSelection("");
    setStatus("Entity removed from the spatial draft. Save to accept the deletion.");
  };

  const selectedCell = draft.grid.cells.find((cell) => cell.x === cellX && cell.y === cellY);
  const updateCell = (patch: Record<string, unknown>) => {
    setDraft((current) => ({
      ...current,
      grid: {
        ...current.grid,
        cells: current.grid.cells.map((cell) =>
          cell.x === cellX && cell.y === cellY ? { ...cell, ...patch } : cell
        )
      }
    }));
  };

  const saveDraft = () => {
    const validation = validateWorldSpatial(draft);
    if (!validation.ok) {
      setStatus("Spatial changes were not saved: " + validation.errors.slice(0, 3).join(" "));
      return;
    }
    onSpatialChange(cloneSpatial(validation.value), draftKind);
    setStatus(
      draftKind === "scaffold-reset"
        ? "Spatial reset sent for project confirmation; accepted data has not changed yet."
        : "Spatial changes were accepted and are ready to save with the project."
    );
  };

  return (
    <section className="card spatial-editor" aria-labelledby="spatial-editor-heading">
      <div className="card-header">
        <div>
          <h2 className="card-title" id="spatial-editor-heading">
            Top-down spatial editor
          </h2>
          <p className="card-subtitle">
            Build an engine-neutral gameplay scaffold from the symbolic map. Pointer input is
            optional; every value is also available in the forms below.
          </p>
        </div>
      </div>

      <div className="spatial-grid-controls">
        <label className="field-label" htmlFor="spatial-grid-width">
          Grid width
          <input
            id="spatial-grid-width"
            className="input"
            type="number"
            min={MIN_SPATIAL_GRID_SIZE}
            max={MAX_SPATIAL_GRID_SIZE}
            value={gridWidth}
            onChange={(event) => setGridWidth(Number(event.target.value))}
          />
        </label>
        <label className="field-label" htmlFor="spatial-grid-height">
          Grid height
          <input
            id="spatial-grid-height"
            className="input"
            type="number"
            min={MIN_SPATIAL_GRID_SIZE}
            max={MAX_SPATIAL_GRID_SIZE}
            value={gridHeight}
            onChange={(event) => setGridHeight(Number(event.target.value))}
          />
        </label>
        <button type="button" className="button-secondary" onClick={previewScaffold}>
          {draft.grid.cells.length === 0
            ? "Create deterministic scaffold"
            : "Preview scaffold reset"}
        </button>
      </div>

      {pendingScaffold ? (
        <div className="spatial-confirmation" role="group" aria-label="Scaffold reset preview">
          <p>
            Proposed scaffold: {pendingScaffold.grid.width} × {pendingScaffold.grid.height},{" "}
            {pendingScaffold.regions.length} regions, {pendingScaffold.settlements.length}{" "}
            settlements, {pendingScaffold.routes.length} routes, and{" "}
            {pendingScaffold.pointsOfInterest.length} POIs. Accepted data remains unchanged.
          </p>
          <div className="section-editor-actions">
            <button
              type="button"
              className="button-primary"
              onClick={() => {
                setDraft(cloneSpatial(pendingScaffold));
                setDraftKind("scaffold-reset");
                setPendingScaffold(null);
                setSelection("");
                setStatus("Scaffold placed in the spatial draft. Save to accept it.");
              }}
            >
              Confirm scaffold draft
            </button>
            <button
              type="button"
              className="button-secondary"
              onClick={() => {
                setPendingScaffold(null);
                setStatus("Scaffold reset canceled. Accepted spatial data remains unchanged.");
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      <div className="spatial-workspace">
        <svg
          className="spatial-map"
          viewBox="0 0 100 100"
          role="img"
          aria-labelledby="spatial-map-title spatial-map-description"
        >
          <title id="spatial-map-title">Spatial draft map</title>
          <desc id="spatial-map-description">
            Editable regions, routes, settlements, points of interest, and spawn markers in
            normalized top-left coordinates.
          </desc>
          <rect width="100" height="100" fill="#0f2742" />
          {draft.regions.map((region) => (
            <polygon
              key={region.id}
              points={region.polygon.map((point) => point.x + "," + point.y).join(" ")}
              className={
                selection === "region:" + region.id ? "spatial-selected" : "spatial-region"
              }
              onClick={() => setSelection("region:" + region.id)}
            />
          ))}
          {draft.routes.map((route) => (
            <polyline
              key={route.id}
              points={route.path.map((point) => point.x + "," + point.y).join(" ")}
              className={
                selection === "route:" + route.id ? "spatial-selected-line" : "spatial-route"
              }
              onClick={() => setSelection("route:" + route.id)}
            />
          ))}
          {draft.settlements.map((entity) => (
            <circle
              key={entity.id}
              cx={entity.position.x}
              cy={entity.position.y}
              r="1.8"
              className={
                selection === "settlement:" + entity.id
                  ? "spatial-selected-point"
                  : "spatial-settlement"
              }
              onClick={() => setSelection("settlement:" + entity.id)}
            />
          ))}
          {draft.pointsOfInterest.map((entity) => (
            <circle
              key={entity.id}
              cx={entity.position.x}
              cy={entity.position.y}
              r={entity.kind === "spawn" ? 2.2 : 1.4}
              className={
                selection === "poi:" + entity.id ? "spatial-selected-point" : "spatial-poi"
              }
              onClick={() => setSelection("poi:" + entity.id)}
            />
          ))}
        </svg>

        <div className="spatial-form-stack">
          <label className="field-label" htmlFor="spatial-entity-selection">
            Selected spatial entity
            <select
              id="spatial-entity-selection"
              className="select"
              value={selection}
              onChange={(event) => setSelection(event.target.value)}
            >
              <option value="">None</option>
              <optgroup label="Regions">
                {draft.regions.map((entry) => (
                  <option key={entry.id} value={"region:" + entry.id}>
                    {entry.name} ({entry.id})
                  </option>
                ))}
              </optgroup>
              <optgroup label="Settlements">
                {draft.settlements.map((entry) => (
                  <option key={entry.id} value={"settlement:" + entry.id}>
                    {entry.name} ({entry.id})
                  </option>
                ))}
              </optgroup>
              <optgroup label="Routes">
                {draft.routes.map((entry) => (
                  <option key={entry.id} value={"route:" + entry.id}>
                    {entry.name} ({entry.id})
                  </option>
                ))}
              </optgroup>
              <optgroup label="Points of interest and spawns">
                {draft.pointsOfInterest.map((entry) => (
                  <option key={entry.id} value={"poi:" + entry.id}>
                    {entry.name} ({entry.id})
                  </option>
                ))}
              </optgroup>
            </select>
          </label>

          <div className="section-editor-actions" aria-label="Add spatial entity">
            {(["region", "settlement", "route", "poi"] as const).map((kind) => (
              <button
                key={kind}
                type="button"
                className="button-secondary"
                onClick={() => addEntity(kind)}
              >
                Add {kind === "poi" ? "POI or spawn" : kind}
              </button>
            ))}
          </div>

          {selected?.entity ? (
            <fieldset className="spatial-entity-form">
              <legend>Edit {selected.kind}</legend>
              <label className="field-label">
                Name
                <input
                  className="input"
                  value={selected.entity.name}
                  onChange={(event) => updateSelected({ name: event.target.value })}
                />
              </label>
              <label className="field-label">
                Semantic key
                <input
                  className="input"
                  value={selected.entity.semanticKey}
                  onChange={(event) => updateSelected({ semanticKey: event.target.value })}
                />
              </label>
              {"tags" in selected.entity ? (
                <label className="field-label">
                  Tags, comma separated
                  <input
                    className="input"
                    value={selected.entity.tags.join(", ")}
                    onChange={(event) => updateSelected({ tags: tagsFromText(event.target.value) })}
                  />
                </label>
              ) : null}
              {"position" in selected.entity ? (
                <div className="spatial-coordinate-row">
                  {(["x", "y"] as const).map((axis) => (
                    <label className="field-label" key={axis}>
                      {axis.toUpperCase()} coordinate
                      <input
                        className="input"
                        type="number"
                        min="0"
                        max="100"
                        step="0.1"
                        value={
                          (selected.entity as WorldSettlement | WorldPointOfInterest).position[axis]
                        }
                        onChange={(event) =>
                          updateSelected({
                            position: {
                              ...(selected.entity as WorldSettlement | WorldPointOfInterest)
                                .position,
                              [axis]: clampCoordinate(Number(event.target.value))
                            }
                          })
                        }
                      />
                    </label>
                  ))}
                </div>
              ) : null}
              {selected.kind === "settlement" ? (
                <label className="field-label">
                  Settlement scale
                  <select
                    className="select"
                    value={(selected.entity as WorldSettlement).scale}
                    onChange={(event) => updateSelected({ scale: event.target.value })}
                  >
                    {["village", "town", "city", "capital"].map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              {selected.kind === "poi" ? (
                <label className="field-label">
                  POI type
                  <select
                    className="select"
                    value={(selected.entity as WorldPointOfInterest).kind}
                    onChange={(event) => updateSelected({ kind: event.target.value })}
                  >
                    {[
                      "landmark",
                      "ruin",
                      "resource",
                      "danger",
                      "sacred-site",
                      "spawn",
                      "other"
                    ].map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              {selected.kind === "route" ? (
                <label className="field-label">
                  Route points, one X,Y pair per line
                  <textarea
                    className="textarea"
                    rows={4}
                    value={(selected.entity as WorldRoute).path
                      .map((point) => point.x + ", " + point.y)
                      .join("\n")}
                    onChange={(event) => {
                      const path = parseRoutePath(event.target.value);
                      if (path) updateSelected({ path });
                    }}
                  />
                </label>
              ) : null}
              <button type="button" className="button-danger" onClick={deleteSelected}>
                Delete selected entity
              </button>
            </fieldset>
          ) : null}

          <fieldset className="spatial-entity-form">
            <legend>Grid cell override</legend>
            <div className="spatial-coordinate-row">
              <label className="field-label">
                Cell X
                <input
                  className="input"
                  type="number"
                  min="0"
                  max={Math.max(0, draft.grid.width - 1)}
                  value={cellX}
                  onChange={(event) => setCellX(Number(event.target.value))}
                />
              </label>
              <label className="field-label">
                Cell Y
                <input
                  className="input"
                  type="number"
                  min="0"
                  max={Math.max(0, draft.grid.height - 1)}
                  value={cellY}
                  onChange={(event) => setCellY(Number(event.target.value))}
                />
              </label>
            </div>
            {selectedCell ? (
              <>
                <label className="field-label">
                  Terrain
                  <input
                    className="input"
                    value={selectedCell.terrain}
                    onChange={(event) => updateCell({ terrain: event.target.value })}
                  />
                </label>
                <label className="field-label">
                  Semantic key
                  <input
                    className="input"
                    value={selectedCell.semanticKey}
                    onChange={(event) => updateCell({ semanticKey: event.target.value })}
                  />
                </label>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={selectedCell.walkable}
                    onChange={(event) => updateCell({ walkable: event.target.checked })}
                  />
                  Walkable
                </label>
                <label className="field-label">
                  Movement cost
                  <input
                    className="input"
                    type="number"
                    min="0"
                    step="0.1"
                    value={selectedCell.movementCost}
                    onChange={(event) => updateCell({ movementCost: Number(event.target.value) })}
                  />
                </label>
              </>
            ) : (
              <p className="field-hint">Create a scaffold or choose an in-bounds cell.</p>
            )}
          </fieldset>
        </div>
      </div>

      {conflict ? (
        <p role="alert">
          The draft is based on different accepted spatial data.{" "}
          <button type="button" onClick={() => setConflict(false)}>
            Use spatial draft with current accepted world
          </button>
        </p>
      ) : null}
      <div className="section-editor-actions">
        <button
          type="button"
          className="button-primary"
          disabled={!dirty || conflict}
          onClick={saveDraft}
        >
          Save spatial changes
        </button>
        <button
          type="button"
          className="button-secondary"
          disabled={!dirty}
          onClick={() => {
            setDraft(cloneSpatial(spatial));
            setConflict(false);
            setDraftKind("manual");
            setSelection("");
            setStatus("Unaccepted spatial draft changes were discarded.");
          }}
        >
          Discard spatial draft
        </button>
      </div>
      <p className="project-status" role="status" aria-live="polite">
        {status}
      </p>
    </section>
  );
}
