"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState
} from "react";
import { isDesktop } from "../lib/platform/storage";
import { openNativeWorld, nativeRecentFiles, onNativeFile } from "../lib/platform/files";
import packageInfo from "../../package.json";
import { createMapPreviewModel } from "../lib/worldgen/mapModel";
import { WorldStudioDialog } from "./WorldStudioDialog";
import { createPmWorldMapSvg } from "../lib/export/mapSvg";
import {
  PMWORLD_FORMAT,
  createPmWorldDocument,
  createWorldProjectSnapshotFromPmWorld,
  importPlainProjectJson,
  serializePmWorldDocument,
  validatePmWorldDocument,
  type PlainProjectImportMetadata,
  type PmWorldDocument,
  type PmWorldImportMetadata
} from "../lib/export/pmworld";
import {
  PMWORLD_ARCHIVE_LIMITS,
  readPmWorldArchive,
  readPmWorldJsonWithMetadata
} from "../lib/export/archive";
import { downloadBytes, downloadPmWorldArchive, safeExportFilename } from "../lib/export/download";
import { exportWorldAsMarkdown } from "../lib/worldgen/presets";
import {
  PROJECT_STORAGE_VERSION,
  WORLD_SCHEMA_VERSION,
  type PersistedWorldProject,
  type WorldProjectSnapshot
} from "../lib/worldgen/schema";

export type PmWorldImportMode = "new" | "replace";
export type PmWorldImportResult = { ok: true; message: string } | { ok: false; message: string };

export type WorldPortabilitySourceKind = "pmworld-archive" | "pmworld-json" | "plain-project-json";

export type WorldPortabilityImportSourceMetadata = {
  filename: string;
  kind: WorldPortabilitySourceKind;
  formatVersion: number | null;
  sourceWorldSchemaVersion: number | null;
  sourceStorageSchemaVersion: number;
  currentWorldSchemaVersion: typeof WORLD_SCHEMA_VERSION;
  currentStorageSchemaVersion: typeof PROJECT_STORAGE_VERSION;
  migration: string;
  studioSource: "present" | "synthesized";
  warnings: string[];
};

/**
 * The root document fields keep existing import handlers source-compatible.
 * New handlers can use snapshot as the authoritative, fully migrated v4 value.
 */
export type WorldPortabilityImportPayload = PmWorldDocument & {
  document: PmWorldDocument;
  snapshot: WorldProjectSnapshot;
  projectId: string | null;
  source: WorldPortabilityImportSourceMetadata;
};

export type WorldExportPanelHandle = {
  exportArchive: () => void;
  openImportPicker: () => void;
  focus: () => void;
};

type Props = {
  snapshot: WorldProjectSnapshot;
  allowExports?: boolean;
  projectId?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  existingProjectIds: string[];
  onImport: (
    payload: WorldPortabilityImportPayload,
    mode: PmWorldImportMode
  ) => Promise<PmWorldImportResult>;
  onExported?: (timestamp: string) => void;
};

type ImportPreview = {
  filename: string;
  document: PmWorldDocument;
  snapshot: WorldProjectSnapshot;
  projectId: string | null;
  warnings: string[];
  source: WorldPortabilityImportSourceMetadata;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseStrictJson(bytes: Uint8Array): unknown {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error("The selected JSON is not valid UTF-8 text.");
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error("The selected file does not contain valid JSON.");
  }
}

function getDeclaredWorldSchemaVersion(value: unknown): number | null {
  if (!isRecord(value) || !isRecord(value.generation)) return null;
  const candidate = value.generation.schemaVersion;
  return typeof candidate === "number" && Number.isSafeInteger(candidate) ? candidate : null;
}

function createSnapshotFromPersistedProject(project: PersistedWorldProject): WorldProjectSnapshot {
  return {
    projectName: project.projectName,
    config: structuredClone(project.config),
    generation: structuredClone(project.generation),
    summary: structuredClone(project.summary),
    spatial: structuredClone(project.spatial),
    assetBindings: structuredClone(project.assetBindings),
    worldStudio: structuredClone(project.worldStudio)
  };
}

function createDocumentFromPersistedProject(
  project: PersistedWorldProject,
  snapshot: WorldProjectSnapshot
): PmWorldDocument {
  return createPmWorldDocument(
    snapshot,
    createMapPreviewModel(snapshot.config, snapshot.generation.seed),
    {
      exportedAt: project.updatedAt,
      generatorVersion: packageInfo.version,
      projectId: project.id,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt
    }
  );
}

function createPmWorldPreview(
  filename: string,
  kind: "pmworld-archive" | "pmworld-json",
  document: PmWorldDocument,
  warnings: string[],
  migration: PmWorldImportMetadata
): ImportPreview {
  const snapshot = createWorldProjectSnapshotFromPmWorld(document);
  const source: WorldPortabilityImportSourceMetadata = {
    filename,
    kind,
    formatVersion: document.formatVersion,
    sourceWorldSchemaVersion: migration.sourceWorldSchemaVersion,
    sourceStorageSchemaVersion: migration.sourceStorageSchemaVersion,
    currentWorldSchemaVersion: WORLD_SCHEMA_VERSION,
    currentStorageSchemaVersion: PROJECT_STORAGE_VERSION,
    migration: migration.migration,
    studioSource: migration.migration === "none" ? "present" : "synthesized",
    warnings: [...warnings]
  };
  return {
    filename,
    document,
    snapshot,
    projectId: document.project.id,
    warnings: [...warnings],
    source
  };
}

function createPlainProjectPreview(
  filename: string,
  sourceValue: unknown,
  project: PersistedWorldProject,
  warnings: string[],
  metadata: PlainProjectImportMetadata
): ImportPreview {
  const snapshot = createSnapshotFromPersistedProject(project);
  const document = createDocumentFromPersistedProject(project, snapshot);
  const sourceHadWorldStudio =
    isRecord(sourceValue) && Object.prototype.hasOwnProperty.call(sourceValue, "worldStudio");
  const source: WorldPortabilityImportSourceMetadata = {
    filename,
    kind: "plain-project-json",
    formatVersion: null,
    sourceWorldSchemaVersion: getDeclaredWorldSchemaVersion(sourceValue),
    sourceStorageSchemaVersion: metadata.sourceStorageVersion,
    currentWorldSchemaVersion: WORLD_SCHEMA_VERSION,
    currentStorageSchemaVersion: PROJECT_STORAGE_VERSION,
    migration: metadata.migrated
      ? `storage-v${metadata.sourceStorageVersion}-to-v${PROJECT_STORAGE_VERSION}`
      : "none",
    studioSource: sourceHadWorldStudio ? "present" : "synthesized",
    warnings: [...warnings]
  };
  return {
    filename,
    document,
    snapshot,
    projectId: project.id,
    warnings: [...warnings],
    source
  };
}

function sourceFormatLabel(source: WorldPortabilityImportSourceMetadata): string {
  if (source.kind === "pmworld-archive") {
    return `.pmworld archive, format v${source.formatVersion ?? "unknown"}`;
  }
  if (source.kind === "pmworld-json") {
    return `.pmworld JSON, format v${source.formatVersion ?? "unknown"}`;
  }
  return `Plain project JSON, storage v${source.sourceStorageSchemaVersion}`;
}

function sourceSchemaLabel(source: WorldPortabilityImportSourceMetadata): string {
  const worldSource =
    source.sourceWorldSchemaVersion === null
      ? "world schema not declared"
      : `world v${source.sourceWorldSchemaVersion}`;
  return `${worldSource} / storage v${source.sourceStorageSchemaVersion} → world v${source.currentWorldSchemaVersion} / storage v${source.currentStorageSchemaVersion}`;
}

function migrationLabel(source: WorldPortabilityImportSourceMetadata): string {
  if (source.migration === "none") return "None; the source already uses current schemas";
  return `${source.migration} in memory; the source file was not changed`;
}

function assertSupportedFileSize(file: File, maxBytes: number, description: string) {
  if (file.size > maxBytes) {
    throw new Error(
      `The selected ${description} exceeds the ${Math.floor(maxBytes / 1024 / 1024)} MiB limit.`
    );
  }
}

export const WorldExportPanel = forwardRef<WorldExportPanelHandle, Props>(function WorldExportPanel(
  {
    snapshot,
    allowExports = true,
    projectId,
    createdAt,
    updatedAt,
    existingProjectIds,
    onImport,
    onExported
  },
  ref
) {
  const [desktop, setDesktop] = useState(isDesktop);
  const [recent, setRecent] = useState<Array<{ id: string; name: string }>>([]);
  const incoming = useRef<(file: File) => void>(() => {});
  const selectionRevision = useRef(0);
  useEffect(() => {
    setDesktop(isDesktop());
    let active = true;
    let remove: (() => void) | undefined;
    void onNativeFile(
      (file) => incoming.current(file),
      () =>
        setStatus(
          "The dropped file could not be opened. Drop one accessible .pmworld or .json file."
        )
    ).then((value) => {
      if (active) remove = value;
      else value();
    });
    void nativeRecentFiles()
      .then(setRecent)
      .catch(() => {});
    return () => {
      active = false;
      remove?.();
    };
  }, []);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const replacementHeadingId = useId();
  const replacementDescriptionId = useId();
  const [status, setStatus] = useState(
    "Export accepted world data or select a portable world to preview without changing this project."
  );
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [replaceConfirmationOpen, setReplaceConfirmationOpen] = useState(false);

  const exportOptions = useCallback(
    (exportedAt: string) => ({
      exportedAt,
      generatorVersion: packageInfo.version,
      projectId: projectId ?? null,
      createdAt: createdAt ?? null,
      updatedAt: updatedAt ?? null
    }),
    [createdAt, projectId, updatedAt]
  );

  const createDocument = (exportedAt: string) => {
    const mapModel = createMapPreviewModel(snapshot.config, snapshot.generation.seed);
    return createPmWorldDocument(snapshot, mapModel, exportOptions(exportedAt));
  };

  const handleArchiveExport = useCallback(async () => {
    if (!allowExports) return;
    setBusy(true);
    try {
      const exportedAt = new Date().toISOString();
      const filename = await downloadPmWorldArchive(
        snapshot,
        createMapPreviewModel(snapshot.config, snapshot.generation.seed),
        exportOptions(exportedAt)
      );
      if (filename === null) {
        setStatus("Export canceled. No file was saved.");
        return;
      }
      setStatus("Downloaded " + filename + ".");
      onExported?.(exportedAt);
    } catch (error) {
      setStatus(
        "The .pmworld export was not created: " +
          (error instanceof Error ? error.message : "Unknown export failure.")
      );
    } finally {
      setBusy(false);
    }
  }, [allowExports, exportOptions, onExported, snapshot]);

  useImperativeHandle(
    ref,
    () => ({
      exportArchive: () => void handleArchiveExport(),
      openImportPicker: () => {
        if (isDesktop())
          void openNativeWorld()
            .then((file) => {
              if (file) incoming.current(file);
            })
            .catch(() =>
              setStatus("The native file could not be opened. Select an accessible local file.")
            );
        else inputRef.current?.click();
      },
      focus: () => panelRef.current?.focus()
    }),
    [handleArchiveExport]
  );

  const handleJsonExport = async () => {
    try {
      const exportedAt = new Date().toISOString();
      const document = createDocument(exportedAt);
      const validation = validatePmWorldDocument(document);
      if (!validation.ok) {
        setStatus("World JSON export failed: " + validation.errors.join(" "));
        return;
      }
      const filename = safeExportFilename(snapshot.projectName) + ".pmworld.json";
      if (
        !(await downloadBytes(
          filename,
          serializePmWorldDocument(document),
          "application/json;charset=utf-8"
        ))
      ) {
        setStatus("Export canceled. No file was saved.");
        return;
      }
      setStatus("Downloaded " + filename + ".");
    } catch (error) {
      setStatus(
        "World JSON export failed: " +
          (error instanceof Error ? error.message : "Unknown export failure.")
      );
    }
  };

  const handleSvgExport = async () => {
    try {
      const mapModel = createMapPreviewModel(snapshot.config, snapshot.generation.seed);
      const svg = createPmWorldMapSvg(snapshot.config, snapshot.generation.seed, mapModel);
      const filename = safeExportFilename(snapshot.projectName) + "-map.svg";
      if (!(await downloadBytes(filename, svg, "image/svg+xml;charset=utf-8"))) {
        setStatus("Export canceled. No file was saved.");
        return;
      }
      setStatus("Downloaded " + filename + ".");
    } catch (error) {
      setStatus(
        "Map SVG export failed: " +
          (error instanceof Error ? error.message : "Unknown export failure.")
      );
    }
  };

  const handleMarkdownExport = async () => {
    try {
      const filename = safeExportFilename(snapshot.projectName) + ".md";
      const markdown = exportWorldAsMarkdown(
        snapshot.config,
        snapshot.summary,
        snapshot.generation.seed
      );
      if (!(await downloadBytes(filename, markdown, "text/markdown;charset=utf-8"))) {
        setStatus("Export canceled. No file was saved.");
        return;
      }
      setStatus("Downloaded " + filename + ".");
    } catch (error) {
      setStatus(
        "Markdown export failed: " +
          (error instanceof Error ? error.message : "Unknown export failure.")
      );
    }
  };

  const handleFileSelection = async (file: File | undefined) => {
    const selectedRevision = ++selectionRevision.current;
    if (!file) {
      setStatus("No file selected. The current preview and local data remain unchanged.");
      return;
    }

    const lowerName = file.name.toLowerCase();
    const isArchive = lowerName.endsWith(".pmworld");
    const isJson = lowerName.endsWith(".json");
    if (!isArchive && !isJson) {
      if (selectionRevision.current !== selectedRevision) return;
      if (inputRef.current) inputRef.current.value = "";
      setStatus(
        "The selected file was rejected without changing local data: Choose a .pmworld, .pmworld.json, or plain project .json file."
      );
      return;
    }

    setReplaceConfirmationOpen(false);
    setBusy(true);
    setStatus("Inspecting " + file.name + " without changing local projects…");
    try {
      let nextPreview: ImportPreview;
      if (isArchive) {
        assertSupportedFileSize(
          file,
          PMWORLD_ARCHIVE_LIMITS.maxCompressedBytes,
          ".pmworld archive"
        );
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (bytes.byteLength > PMWORLD_ARCHIVE_LIMITS.maxCompressedBytes) {
          throw new Error("The selected .pmworld archive exceeds the 25 MiB limit.");
        }
        const result = await readPmWorldArchive(bytes);
        nextPreview = createPmWorldPreview(
          file.name,
          "pmworld-archive",
          result.document,
          result.warnings,
          result.migration
        );
      } else {
        assertSupportedFileSize(file, PMWORLD_ARCHIVE_LIMITS.maxMemberBytes, "world JSON");
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (bytes.byteLength > PMWORLD_ARCHIVE_LIMITS.maxMemberBytes) {
          throw new Error("The selected world JSON exceeds the 10 MiB limit.");
        }
        const value = parseStrictJson(bytes);
        if (isRecord(value) && value.format === PMWORLD_FORMAT) {
          const result = readPmWorldJsonWithMetadata(bytes);
          nextPreview = createPmWorldPreview(
            file.name,
            "pmworld-json",
            result.document,
            result.warnings,
            result.migration
          );
        } else {
          const result = importPlainProjectJson(value);
          if (!result.ok) throw new Error(result.errors.join(" "));
          nextPreview = createPlainProjectPreview(
            file.name,
            value,
            result.project,
            result.warnings,
            result.metadata
          );
        }
      }
      if (selectionRevision.current !== selectedRevision) return;
      setPreview(nextPreview);
      setStatus(
        "Import preview is ready. The current project and browser storage have not changed."
      );
    } catch (error) {
      if (inputRef.current) inputRef.current.value = "";
      setStatus(
        "The selected file was rejected without changing local data: " +
          (error instanceof Error ? error.message : "Unknown import failure.")
      );
    } finally {
      if (selectionRevision.current === selectedRevision) setBusy(false);
    }
  };

  const closeReplacementConfirmation = useCallback(() => {
    setReplaceConfirmationOpen(false);
    setStatus("Replacement canceled. No local data changed.");
  }, []);

  incoming.current = (file) => {
    void handleFileSelection(file);
  };
  const nativeOpen = (id?: string) => {
    void openNativeWorld(id)
      .then((file) => {
        if (file) void handleFileSelection(file);
        return nativeRecentFiles();
      })
      .then(setRecent)
      .catch(() =>
        setStatus("The native file could not be opened. Select an accessible local file.")
      );
  };
  const cancelPreview = () => {
    selectionRevision.current++;
    setBusy(false);
    setReplaceConfirmationOpen(false);
    setPreview(null);
    if (inputRef.current) inputRef.current.value = "";
    setStatus("Import canceled. The current project and browser storage remain unchanged.");
  };

  const commitImport = async (mode: PmWorldImportMode) => {
    if (!preview) return;
    const document = structuredClone(preview.document);
    const payload: WorldPortabilityImportPayload = {
      ...document,
      document: structuredClone(document),
      snapshot: structuredClone(preview.snapshot),
      projectId: preview.projectId,
      source: structuredClone(preview.source)
    };

    setBusy(true);
    try {
      const result = await onImport(payload, mode);
      setStatus(result.message);
      if (result.ok) {
        setPreview(null);
        if (inputRef.current) inputRef.current.value = "";
      }
    } catch (error) {
      setStatus(
        "The validated import was not applied: " +
          (error instanceof Error ? error.message : "Unknown import failure.")
      );
    } finally {
      setBusy(false);
    }
  };

  const confirmReplacement = () => {
    setReplaceConfirmationOpen(false);
    void commitImport("replace");
  };

  const importedId = preview?.projectId ?? null;
  const idConflict = importedId !== null && existingProjectIds.includes(importedId);
  const studio = preview?.snapshot.worldStudio;
  const decisionCount =
    studio === undefined ? 0 : studio.discoveryDecisions.length + studio.coherenceDecisions.length;

  return (
    <section
      ref={panelRef}
      className="card"
      aria-labelledby="world-portability-heading"
      tabIndex={-1}
    >
      <div className="card-header">
        <div>
          <h2 className="card-title" id="world-portability-heading">
            Portable world export and import
          </h2>
          <p className="card-subtitle">
            Packages contain accepted prose, World Studio branches, snapshots, questions and
            decisions, spatial data, semantic bindings, Markdown, and a standalone SVG. Editor
            drafts and previews are excluded.
          </p>
        </div>
      </div>

      <div className="section-editor-actions" aria-label="Portable world export actions">
        <button
          type="button"
          className="button-primary"
          disabled={busy || !allowExports}
          onClick={() => void handleArchiveExport()}
        >
          {desktop ? "Save portable copy as…" : "Export .pmworld"}
        </button>
        <button
          type="button"
          className="button-secondary"
          disabled={busy || !allowExports}
          onClick={handleJsonExport}
        >
          Export world JSON
        </button>
        <button
          type="button"
          className="button-secondary"
          disabled={busy || !allowExports}
          onClick={handleSvgExport}
        >
          Export map SVG
        </button>
        <button
          type="button"
          className="button-secondary"
          disabled={busy || !allowExports}
          onClick={handleMarkdownExport}
        >
          Export Markdown
        </button>
      </div>

      {desktop ? (
        <div className="section-editor-actions">
          <button
            type="button"
            className="button-primary"
            disabled={busy}
            onClick={() => nativeOpen()}
          >
            Open portable world
          </button>
          <details>
            <summary>Recent portable files</summary>
            <p>Choose the file again in the native dialog to authorize access.</p>
            {recent.map((file) => (
              <button
                type="button"
                className="button-secondary"
                key={file.id}
                onClick={() => nativeOpen(file.id)}
              >
                {file.name}
              </button>
            ))}
          </details>
          <p>Drop one local .pmworld or JSON file to preview it.</p>
        </div>
      ) : null}
      {!desktop ? (
        <div className="field portability-import">
          <label className="field-label" htmlFor="portable-world-file">
            Open portable world file
          </label>
          <input
            ref={inputRef}
            id="portable-world-file"
            className="input"
            type="file"
            accept=".pmworld,.json,.pmworld.json,application/json"
            disabled={busy}
            onChange={(event) => void handleFileSelection(event.target.files?.[0])}
          />
          <p className="field-hint">
            Selection creates a read-only preview first. No rejected or canceled import changes
            memory or browser storage.
          </p>
        </div>
      ) : null}

      {preview ? (
        <section className="import-preview" aria-labelledby="import-preview-heading">
          <h3 id="import-preview-heading">Import preview</h3>
          <dl className="import-preview-grid">
            <div>
              <dt>File</dt>
              <dd>{preview.filename}</dd>
            </div>
            <div>
              <dt>Project</dt>
              <dd>{preview.snapshot.projectName}</dd>
            </div>
            <div>
              <dt>Project ID</dt>
              <dd>{importedId ?? "Not supplied; a new local ID will be assigned"}</dd>
            </div>
            <div>
              <dt>Source format</dt>
              <dd>{sourceFormatLabel(preview.source)}</dd>
            </div>
            <div>
              <dt>Source schema</dt>
              <dd>{sourceSchemaLabel(preview.source)}</dd>
            </div>
            <div>
              <dt>Migration</dt>
              <dd>{migrationLabel(preview.source)}</dd>
            </div>
            <div>
              <dt>World Studio</dt>
              <dd>
                {preview.source.studioSource === "present"
                  ? "Present in the source"
                  : "Synthesized during migration"}
              </dd>
            </div>
            <div>
              <dt>Studio graph</dt>
              <dd>
                {studio?.branches.length ?? 0} branches / {studio?.snapshots.length ?? 0} snapshots
              </dd>
            </div>
            <div>
              <dt>Questions / decisions</dt>
              <dd>
                {studio?.openQuestions.length ?? 0} questions / {decisionCount} decisions
              </dd>
            </div>
            <div>
              <dt>Seed</dt>
              <dd>{preview.snapshot.generation.seed}</dd>
            </div>
            <div>
              <dt>Sections / revisions</dt>
              <dd>
                {Object.keys(preview.snapshot.summary).length} /{" "}
                {Object.values(preview.snapshot.summary).reduce(
                  (total, section) => total + section.revision,
                  0
                )}
              </dd>
            </div>
            <div>
              <dt>Spatial entities</dt>
              <dd>
                {preview.snapshot.spatial.regions.length} regions,{" "}
                {preview.snapshot.spatial.settlements.length} settlements,{" "}
                {preview.snapshot.spatial.routes.length} routes,{" "}
                {preview.snapshot.spatial.pointsOfInterest.length} POIs
              </dd>
            </div>
            <div>
              <dt>Grid</dt>
              <dd>
                {preview.snapshot.spatial.grid.width} × {preview.snapshot.spatial.grid.height}
              </dd>
            </div>
            <div>
              <dt>ID handling</dt>
              <dd>
                {idConflict
                  ? "Matches an existing local project; new or replace are available"
                  : "No matching local ID; import as new is available"}
              </dd>
            </div>
          </dl>
          {preview.warnings.length > 0 ? (
            <div className="field-hint">
              <p>Import warnings</p>
              <ul aria-label="Import warnings">
                {preview.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </div>
          ) : null}
          <p className="field-hint">
            Import as new assigns a separate local ID. Replace is available only for a matching ID
            and requires confirmation before any write.
          </p>
          <div className="section-editor-actions" aria-label="Import preview actions">
            <button
              type="button"
              className="button-primary"
              disabled={busy}
              onClick={() => void commitImport("new")}
            >
              Import as new project
            </button>
            <button
              type="button"
              className="button-secondary"
              disabled={busy || !idConflict}
              onClick={() => setReplaceConfirmationOpen(true)}
            >
              Replace matching project
            </button>
            <button
              type="button"
              className="button-secondary"
              disabled={busy}
              onClick={cancelPreview}
            >
              Cancel
            </button>
          </div>
        </section>
      ) : null}

      {replaceConfirmationOpen && preview && importedId ? (
        <WorldStudioDialog
          labelledBy={replacementHeadingId}
          describedBy={replacementDescriptionId}
          onClose={closeReplacementConfirmation}
        >
          <h2 id={replacementHeadingId}>Replace matching project?</h2>
          <p id={replacementDescriptionId}>
            Replace “{preview.snapshot.projectName}” ({importedId}) with this fully validated
            import? The existing project is written only after confirmation.
          </p>
          <div className="section-editor-actions">
            <button
              type="button"
              className="button-secondary"
              data-autofocus
              onClick={closeReplacementConfirmation}
            >
              Keep existing project
            </button>
            <button type="button" className="button-primary" onClick={confirmReplacement}>
              Replace project
            </button>
          </div>
        </WorldStudioDialog>
      ) : null}

      <p className="project-status" role="status" aria-live="polite">
        {status}
      </p>
    </section>
  );
});
