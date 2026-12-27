import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createRef, type RefObject } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMapPreviewModel } from "@/lib/worldgen/mapModel";
import {
  WorldExportPanel,
  type WorldExportPanelHandle,
  type WorldPortabilityImportPayload
} from "@/components/WorldExportPanel";
import { createPmWorldDocument, serializePmWorldDocument } from "@/lib/export/pmworld";
import * as platform from "@/lib/platform/storage";
import { defaultPlanetConfig, generateWorldSummary } from "@/lib/worldgen/presets";
import {
  WORLD_SCHEMA_VERSION,
  createEmptyWorldSpatial,
  type WorldProjectSnapshot
} from "@/lib/worldgen/schema";
import type { WorldAcceptedState } from "@/lib/worldstudio/types";
import { createInitialWorldStudioState } from "@/lib/worldstudio/validation";

const downloadMocks = vi.hoisted(() => ({
  bytes: vi.fn(),
  archive: vi.fn(async () => "portable-studio-world.pmworld")
}));
const nativeMocks = vi.hoisted(() => ({
  open: vi.fn(async () => undefined),
  recent: vi.fn(async () => []),
  onFile: vi.fn(async () => () => {})
}));

vi.mock("@/lib/platform/files", () => ({
  openNativeWorld: nativeMocks.open,
  nativeRecentFiles: nativeMocks.recent,
  onNativeFile: nativeMocks.onFile
}));

vi.mock("@/lib/export/download", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/export/download")>();
  return {
    ...actual,
    downloadBytes: downloadMocks.bytes,
    downloadPmWorldArchive: downloadMocks.archive
  };
});

const FIXED_CREATED = "2026-07-30T09:00:00.000Z";
const FIXED_UPDATED = "2026-07-30T09:30:00.000Z";
const FIXED_EXPORT = "2026-07-30T10:00:00.000Z";

type SuccessfulImportHandler = (
  payload: WorldPortabilityImportPayload,
  mode: "new" | "replace"
) => Promise<{ ok: true; message: string }>;

function createSnapshot(): WorldProjectSnapshot {
  const config = { ...defaultPlanetConfig, name: "Portable Studio / World?" };
  const accepted: WorldAcceptedState = {
    projectName: config.name,
    config,
    generation: { seed: "portable-studio-seed", schemaVersion: WORLD_SCHEMA_VERSION },
    summary: generateWorldSummary(config, "portable-studio-seed"),
    spatial: createEmptyWorldSpatial(),
    assetBindings: []
  };
  const worldStudio = createInitialWorldStudioState(accepted, FIXED_CREATED);
  worldStudio.openQuestions.push({
    id: "question-old-road",
    title: "The old road",
    question: "Who still maintains the old road?",
    status: "open",
    priority: "high",
    linkedSections: ["cultures"],
    linkedEntityIds: [],
    source: "manual",
    createdAt: FIXED_CREATED,
    resolutionNotes: ""
  });
  worldStudio.discoveryDecisions.push({
    cardId: "discovery-old-road",
    status: "accepted",
    acceptedText: "The road is maintained by itinerant guilds.",
    targetSection: "cultures",
    decidedAt: FIXED_UPDATED
  });
  worldStudio.coherenceDecisions.push({
    challengeId: "coherence-old-road",
    status: "acknowledged",
    explanation: "The maintenance gap is intentional.",
    updatedAt: FIXED_UPDATED
  });
  return { ...accepted, worldStudio };
}

function portableDocument(snapshot: WorldProjectSnapshot, projectId = "portable-project") {
  return createPmWorldDocument(
    snapshot,
    createMapPreviewModel(snapshot.config, snapshot.generation.seed),
    {
      exportedAt: FIXED_EXPORT,
      generatorVersion: "0.1.0",
      projectId,
      createdAt: FIXED_CREATED,
      updatedAt: FIXED_UPDATED
    }
  );
}

function jsonFile(value: unknown, filename: string): File {
  const contents = typeof value === "string" ? value : JSON.stringify(value);
  const bytes = new TextEncoder().encode(contents);
  const file = new File([bytes], filename, { type: "application/json" });
  Object.defineProperty(file, "arrayBuffer", {
    value: async () => Uint8Array.from(bytes).buffer
  });
  return file;
}

function renderPanel(options?: {
  existingProjectIds?: string[];
  onImport?: SuccessfulImportHandler;
  onExported?: (timestamp: string) => void;
  panelRef?: RefObject<WorldExportPanelHandle>;
}) {
  const snapshot = createSnapshot();
  const onImport =
    options?.onImport ??
    vi.fn<SuccessfulImportHandler>(async () => ({ ok: true, message: "Imported." }));
  render(
    <WorldExportPanel
      snapshot={snapshot}
      projectId="current-project"
      createdAt={FIXED_CREATED}
      updatedAt={FIXED_UPDATED}
      existingProjectIds={options?.existingProjectIds ?? []}
      onImport={onImport}
      onExported={options?.onExported}
      ref={options?.panelRef}
    />
  );
  return { snapshot, onImport };
}

describe("WorldExportPanel", () => {
  beforeEach(() => {
    downloadMocks.bytes.mockClear();
    downloadMocks.archive.mockClear();
    nativeMocks.open.mockClear();
    nativeMocks.recent.mockClear();
    nativeMocks.onFile.mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("uses native open controls without rendering the browser file input on desktop", async () => {
    vi.spyOn(platform, "isDesktop").mockReturnValue(true);
    renderPanel();

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Open portable world" })).toBeInTheDocument()
    );
    expect(screen.queryByLabelText("Open portable world file")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Open portable world" }));
    await waitFor(() => expect(nativeMocks.open).toHaveBeenCalledTimes(1));
  });

  it("previews current portable metadata and confirms replacement in an accessible dialog", async () => {
    const onImport = vi.fn<SuccessfulImportHandler>(async () => ({
      ok: true,
      message: "Replaced."
    }));
    const { snapshot } = renderPanel({ existingProjectIds: ["portable-project"], onImport });
    const file = jsonFile(
      serializePmWorldDocument(portableDocument(snapshot)),
      "portable-world.pmworld.json"
    );

    fireEvent.change(screen.getByLabelText("Open portable world file"), {
      target: { files: [file] }
    });

    await screen.findByRole("heading", { name: "Import preview" });
    expect(screen.getByText(".pmworld JSON, format v1")).toBeInTheDocument();
    expect(screen.getByText(/world v4 \/ storage v4 → world v4 \/ storage v4/)).toBeInTheDocument();
    expect(screen.getByText("None; the source already uses current schemas")).toBeInTheDocument();
    expect(screen.getByText("Present in the source")).toBeInTheDocument();
    expect(screen.getByText("1 branches / 1 snapshots")).toBeInTheDocument();
    expect(screen.getByText("1 questions / 2 decisions")).toBeInTheDocument();
    expect(
      screen.getByText("Matches an existing local project; new or replace are available")
    ).toBeInTheDocument();

    const replaceButton = screen.getByRole("button", { name: "Replace matching project" });
    replaceButton.focus();
    fireEvent.click(replaceButton);
    const dialog = await screen.findByRole("dialog", { name: "Replace matching project?" });
    expect(onImport).not.toHaveBeenCalled();
    const safeButton = screen.getByRole("button", { name: "Keep existing project" });
    await waitFor(() => expect(safeButton).toHaveFocus());

    fireEvent.keyDown(document, { key: "Escape" });
    expect(dialog).not.toBeInTheDocument();
    expect(replaceButton).toHaveFocus();
    expect(onImport).not.toHaveBeenCalled();

    fireEvent.click(replaceButton);
    fireEvent.click(await screen.findByRole("button", { name: "Replace project" }));
    await waitFor(() => expect(onImport).toHaveBeenCalledTimes(1));
    const [payload, mode] = onImport.mock.calls[0]!;
    expect(mode).toBe("replace");
    expect(payload.projectId).toBe("portable-project");
    expect(payload.source).toMatchObject({
      kind: "pmworld-json",
      migration: "none",
      studioSource: "present",
      sourceWorldSchemaVersion: 4,
      sourceStorageSchemaVersion: 4
    });
    expect(payload.snapshot.worldStudio).toEqual(snapshot.worldStudio);
    expect(payload.document.project.worldStudio).toEqual(snapshot.worldStudio);
    expect(payload.project.worldStudio).toEqual(snapshot.worldStudio);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("migrates strict plain storage-v3 JSON and exposes synthesized Studio metadata", async () => {
    const onImport = vi.fn<SuccessfulImportHandler>(async () => ({
      ok: true,
      message: "Imported as new."
    }));
    const { snapshot } = renderPanel({ onImport });
    const legacyProject = {
      id: "plain-v3-project",
      ...snapshot,
      generation: { ...snapshot.generation, schemaVersion: 3 },
      storageVersion: 3,
      createdAt: FIXED_CREATED,
      updatedAt: FIXED_UPDATED
    } as Record<string, unknown>;
    delete legacyProject.worldStudio;

    fireEvent.change(screen.getByLabelText("Open portable world file"), {
      target: { files: [jsonFile(legacyProject, "legacy-project.json")] }
    });

    await screen.findByRole("heading", { name: "Import preview" });
    expect(screen.getByText("Plain project JSON, storage v3")).toBeInTheDocument();
    expect(screen.getByText(/storage-v3-to-v4 in memory/)).toBeInTheDocument();
    expect(screen.getByText("Synthesized during migration")).toBeInTheDocument();
    expect(screen.getByText("1 branches / 1 snapshots")).toBeInTheDocument();
    expect(screen.getByText("0 questions / 0 decisions")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Import warnings" })).toHaveTextContent(
      "Migrated plain project JSON from storage v3 to v4 in memory"
    );
    expect(screen.getByRole("button", { name: "Replace matching project" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Import as new project" }));
    await waitFor(() => expect(onImport).toHaveBeenCalledTimes(1));
    const [payload, mode] = onImport.mock.calls[0]!;
    expect(mode).toBe("new");
    expect(payload.projectId).toBe("plain-v3-project");
    expect(payload.source).toMatchObject({
      kind: "plain-project-json",
      migration: "storage-v3-to-v4",
      studioSource: "synthesized",
      sourceWorldSchemaVersion: 3,
      sourceStorageSchemaVersion: 3
    });
    expect(payload.snapshot.worldStudio.branches).toHaveLength(1);
    expect(payload.snapshot.worldStudio.snapshots).toHaveLength(1);
  });

  it("keeps a validated preview through rejected input and cancels without importing", async () => {
    const onImport = vi.fn<SuccessfulImportHandler>(async () => ({
      ok: true,
      message: "Imported."
    }));
    const { snapshot } = renderPanel({ onImport });
    const input = screen.getByLabelText("Open portable world file");

    fireEvent.change(input, {
      target: {
        files: [
          jsonFile(serializePmWorldDocument(portableDocument(snapshot)), "valid.pmworld.json")
        ]
      }
    });
    await screen.findByRole("heading", { name: "Import preview" });

    fireEvent.change(input, {
      target: { files: [jsonFile("{not valid", "broken.json")] }
    });
    await screen.findByText(/selected file was rejected without changing local data/i);
    expect(screen.getByRole("heading", { name: "Import preview" })).toBeInTheDocument();
    expect(onImport).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("heading", { name: "Import preview" })).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Import canceled. The current project and browser storage remain unchanged."
    );
    expect(onImport).not.toHaveBeenCalled();
  });

  it("exports complete Studio JSON safely and reports only successful archive backups", async () => {
    const onExported = vi.fn();
    const panelRef = createRef<WorldExportPanelHandle>();
    const { snapshot } = renderPanel({ onExported, panelRef });

    panelRef.current?.focus();
    expect(screen.getByRole("region", { name: "Portable world export and import" })).toHaveFocus();
    const input = screen.getByLabelText("Open portable world file");
    const inputClick = vi.spyOn(input, "click");
    panelRef.current?.openImportPicker();
    expect(inputClick).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Export world JSON" }));
    expect(downloadMocks.bytes).toHaveBeenCalledTimes(1);
    const [filename, contents, mediaType] = downloadMocks.bytes.mock.calls[0] as [
      string,
      string,
      string
    ];
    expect(filename).toBe("portable-studio-world.pmworld.json");
    expect(mediaType).toBe("application/json;charset=utf-8");
    const exported = JSON.parse(contents) as ReturnType<typeof portableDocument>;
    expect(exported.project.worldStudio).toEqual(snapshot.worldStudio);
    expect(onExported).not.toHaveBeenCalled();

    await act(async () => {
      panelRef.current?.exportArchive();
      await downloadMocks.archive.mock.results[0]?.value;
    });
    await waitFor(() => expect(downloadMocks.archive).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(onExported).toHaveBeenCalledTimes(1));
    expect(onExported.mock.calls[0]?.[0]).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });
});
