import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Page from "@/app/page";
import { createMapPreviewModel } from "@/lib/worldgen/mapModel";
import { createPmWorldDocument, serializePmWorldDocument } from "@/lib/export/pmworld";
import { defaultPlanetConfig, generateWorldSummary } from "@/lib/worldgen/presets";
import {
  PROJECT_STORAGE_VERSION,
  WORLD_SCHEMA_VERSION,
  createEmptyWorldSpatial,
  type PersistedWorldProject,
  type WorldProjectSnapshot
} from "@/lib/worldgen/schema";
import {
  createBranchFromSnapshot,
  createInitialStudioState,
  createNamedSnapshot
} from "@/lib/worldstudio/snapshots";
import type { WorldAcceptedState } from "@/lib/worldstudio/types";

function portableJson(projectId = "portable-import-id"): string {
  const config = { ...defaultPlanetConfig, name: "Imported Ω World" };
  const accepted: WorldAcceptedState = {
    projectName: config.name,
    config,
    generation: { seed: "portable-import-seed", schemaVersion: WORLD_SCHEMA_VERSION },
    summary: generateWorldSummary(config, "portable-import-seed"),
    spatial: createEmptyWorldSpatial(),
    assetBindings: []
  };
  let studio = createInitialStudioState(accepted, "2026-07-30T09:00:00.000Z");
  studio = createNamedSnapshot(studio, accepted, {
    name: "Imported source checkpoint",
    createdAt: "2026-07-30T09:05:00.000Z"
  });
  studio = createBranchFromSnapshot(studio, {
    name: "Imported alternate",
    description: "Portable branch that must survive a matching-ID replacement.",
    fromSnapshotId: studio.snapshots[1]!.id,
    createdAt: "2026-07-30T09:10:00.000Z"
  });
  const snapshot: WorldProjectSnapshot = {
    ...accepted,
    worldStudio: studio
  };
  return serializePmWorldDocument(
    createPmWorldDocument(snapshot, createMapPreviewModel(config, snapshot.generation.seed), {
      exportedAt: "2026-07-30T10:00:00.000Z",
      generatorVersion: "0.1.0",
      projectId
    })
  );
}

function worldFile(contents: string): File {
  const bytes = new TextEncoder().encode(contents);
  const file = new File([bytes], "world.json", { type: "application/json" });
  Object.defineProperty(file, "arrayBuffer", {
    value: async () => Uint8Array.from(bytes).buffer
  });
  return file;
}

describe("portable world import workflow", () => {
  it("opens and imports a portable world before creating the first project", async () => {
    render(<Page />);
    await screen.findByText("No local projects saved yet.");
    fireEvent.change(screen.getByLabelText("Open portable world file"), {
      target: { files: [worldFile(portableJson("first-run"))] }
    });
    await screen.findByRole("heading", { name: "Import preview" });
    expect(screen.getByRole("button", { name: "Import as new project" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Import as new project" }));
    await waitFor(() =>
      expect(window.localStorage.getItem("planet-maker.projects.v1")).toContain("Imported Ω World")
    );
    expect(screen.getByRole("region", { name: "World Studio workspace" })).toBeInTheDocument();
  });

  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("previews and cancels without mutation, then imports explicitly as a separate v4 project", async () => {
    render(<Page />);
    await screen.findByText("No local projects saved yet.");
    fireEvent.click(screen.getByRole("button", { name: "Generate planet" }));
    const before = window.localStorage.getItem("planet-maker.projects.v1");
    const input = screen.getByLabelText("Open portable world file");

    fireEvent.change(input, { target: { files: [worldFile(portableJson())] } });
    await screen.findByRole("heading", { name: "Import preview" });
    expect(screen.getByText("Imported Ω World")).toBeInTheDocument();
    expect(window.localStorage.getItem("planet-maker.projects.v1")).toBe(before);

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(window.localStorage.getItem("planet-maker.projects.v1")).toBe(before);

    fireEvent.change(input, { target: { files: [worldFile(portableJson())] } });
    await screen.findByRole("heading", { name: "Import preview" });
    fireEvent.click(screen.getByRole("button", { name: "Import as new project" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Discard working changes and continue" })
    );

    await waitFor(() => {
      const stored = window.localStorage.getItem("planet-maker.projects.v1");
      expect(stored).toContain("Imported Ω World");
      expect(stored).toContain('"storageVersion":' + PROJECT_STORAGE_VERSION);
      expect(stored).toContain('"schemaVersion":' + WORLD_SCHEMA_VERSION);
    });
  });

  it("keeps the current accepted project open when an import storage write fails", async () => {
    render(<Page />);
    await screen.findByText("No local projects saved yet.");
    fireEvent.click(screen.getByRole("button", { name: "Generate planet" }));
    fireEvent.change(screen.getByLabelText("Open portable world file"), {
      target: { files: [worldFile(portableJson("write-failure-import"))] }
    });
    await screen.findByRole("heading", { name: "Import preview" });
    const originalWrite = Storage.prototype.setItem;
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (key, value) {
      if (key === "planet-maker.projects.v1") throw new Error("quota");
      originalWrite.call(window.localStorage, key, value);
    });

    fireEvent.click(screen.getByRole("button", { name: "Import as new project" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Discard working changes and continue" })
    );
    await screen.findByText(/could not save local projects/i);
    expect(screen.getByText(/Seeded visual aid for Aetheryn/i)).toBeInTheDocument();
    write.mockRestore();
  });

  it("preserves imported branches and makes matching-ID replacement undoable and redoable", async () => {
    render(<Page />);
    await screen.findByText("No local projects saved yet.");
    fireEvent.change(screen.getByLabelText("Generation seed"), {
      target: { value: "before-import-replacement" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Generate planet" }));
    fireEvent.click(screen.getByRole("button", { name: "Save project" }));
    await screen.findByText("Aetheryn was saved in this browser.");

    const before = JSON.parse(
      window.localStorage.getItem("planet-maker.projects.v1") ?? "[]"
    ) as PersistedWorldProject[];
    const existingId = before[0]?.id;
    expect(existingId).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Open portable world file"), {
      target: { files: [worldFile(portableJson(existingId))] }
    });
    await screen.findByRole("heading", { name: "Import preview" });
    fireEvent.click(screen.getByRole("button", { name: "Replace matching project" }));
    fireEvent.click(screen.getByRole("button", { name: "Replace project" }));
    await screen.findByText("Replaced the matching local project with Imported Ω World.");

    const after = JSON.parse(
      window.localStorage.getItem("planet-maker.projects.v1") ?? "[]"
    ) as PersistedWorldProject[];
    const replaced = after.find((project) => project.id === existingId);
    expect(replaced?.generation.seed).toBe("portable-import-seed");
    expect(replaced?.worldStudio.branches.map((branch) => branch.name)).toEqual(
      expect.arrayContaining(["Main", "Imported alternate", "Before import replacement"])
    );
    expect(
      replaced?.worldStudio.snapshots.some((entry) => entry.name === "Imported source checkpoint")
    ).toBe(true);
    expect(replaced?.worldStudio.undoStack.at(-1)?.action).toBe("import-replacement");

    fireEvent.click(screen.getByRole("button", { name: "Undo project" }));
    expect(screen.getByText("Aetheryn · seed before-import-replacement")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Redo project" }));
    expect(screen.getByText("Imported Ω World · seed portable-import-seed")).toBeInTheDocument();
  });
});
