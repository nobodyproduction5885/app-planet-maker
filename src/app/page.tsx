"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AlphaSupport } from "../components/AlphaSupport";
import { createExampleWorld } from "../lib/projects/example";
import { MapPreview } from "../components/MapPreview";
import { createMapPreviewModel } from "../lib/worldgen/mapModel";
import { PlanetGeneratorForm } from "../components/PlanetGeneratorForm";
import { ProjectLibrary, type ProjectSaveStatus } from "../components/ProjectLibrary";
import { SpatialWorldEditor } from "../components/SpatialWorldEditor";
import {
  WorldExportPanel,
  type PmWorldImportMode,
  type PmWorldImportResult,
  type WorldExportPanelHandle,
  type WorldPortabilityImportPayload
} from "../components/WorldExportPanel";
import { WorldSummaryView } from "../components/WorldSummaryView";
import { WorldStudioDialog } from "../components/WorldStudioDialog";
import {
  WorldStudioStartScreen,
  type WorldStudioStartRequest
} from "../components/WorldStudioStartScreen";
import { WorldStudioWorkspace } from "../components/WorldStudioWorkspace";
import { WorkspaceSessionDialogs } from "../components/WorkspaceSessionDialogs";
import {
  PROJECT_STORAGE_UNAVAILABLE_ERROR,
  createPersistedProject,
  duplicatePersistedProject,
  renamePersistedProject,
  updatePersistedProject
} from "../lib/projects/localProjectStore";
import { createProjectId } from "../lib/projects/localProjectStore";
import { updateSectionDraft, type EditorDrafts } from "../lib/projects/editorDrafts";
import { AsyncProjectStore } from "../lib/projects/asyncProjectStore";
import { platformStoragePort, type RawBackup } from "../lib/platform/storage";
import { closeApplication, onNativeClose } from "../lib/platform/events";
import { useWorkspaceRecovery } from "../lib/projects/useWorkspaceRecovery";
import type { RecoveryEnvelope } from "../lib/projects/recovery";
import { isSavedProjectSnapshot } from "../lib/projects/projectSaveState";
import {
  activeWorkspaceHeadSnapshotId,
  createAcceptedWorkspaceState,
  createFreshWorkspaceSnapshot,
  createInspirationSeed,
  toWorkspaceSnapshot,
  workspaceConfigsMatch
} from "../lib/projects/workspaceModel";
import {
  DEFAULT_WORLD_SEED,
  type PersistedWorldProject,
  type PlanetConfig,
  type WorldProjectSnapshot,
  type WorldSectionKey,
  type WorldSpatial,
  type WorldSummary
} from "../lib/worldgen/schema";
import { defaultPlanetConfig } from "../lib/worldgen/presets";
import {
  applyAcceptedProjectTransformation,
  clearProjectRedo,
  createNamedSnapshot,
  replaceProjectFromImport,
  restoreSnapshot,
  toWorldAcceptedState,
  withAcceptedState
} from "../lib/worldstudio/snapshots";
import type { WorldAcceptedState, WorldSparkAnswers } from "../lib/worldstudio/types";

export default function Page() {
  const [config, setConfig] = useState<PlanetConfig>(defaultPlanetConfig);
  const [seed, setSeed] = useState(DEFAULT_WORLD_SEED);
  const importPlaceholder = useMemo(createExampleWorld, []);
  const [store] = useState(() => new AsyncProjectStore(platformStoragePort()));
  const storageLoaded = useRef(false);
  const [backend, setBackend] = useState<"browser" | "desktop">("browser");
  const [backups, setBackups] = useState<RawBackup[]>([]);
  const [pendingBackup, setPendingBackup] = useState<RawBackup | null>(null);
  const [saving, setSaving] = useState(false);
  const saveInFlight = useRef<Promise<boolean> | null>(null);
  const [pendingTransition, setPendingTransition] = useState<{
    label: string;
    resolve: (allowed: boolean) => void;
  } | null>(null);
  const [workspaceId, setWorkspaceId] = useState(createProjectId);
  const [drafts, setDrafts] = useState<EditorDrafts>({});
  const [spatialDirty, setSpatialDirty] = useState(false);
  const [snapshot, setSnapshot] = useState<WorldProjectSnapshot | null>(null);
  const [projects, setProjects] = useState<PersistedWorldProject[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [projectStatus, setProjectStatus] = useState<ProjectSaveStatus>({
    kind: "idle",
    message: "Loading local projects…"
  });
  const [pendingRegeneration, setPendingRegeneration] = useState<WorldAcceptedState | null>(null);
  const [pendingSpatialReset, setPendingSpatialReset] = useState<WorldSpatial | null>(null);
  const [initialSpark, setInitialSpark] = useState<
    { mode: "guided"; answers: WorldSparkAnswers } | undefined
  >();
  const [lastPortableExportAt, setLastPortableExportAt] = useState<string>();
  const [requestedSection, setRequestedSection] = useState<WorldSectionKey>();
  const portabilityRef = useRef<WorldExportPanelHandle>(null);
  const focusWorkspaceAfterOpen = useRef(false);
  const summaryRef = useRef<HTMLElement>(null);
  const spatialRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    setBackend(store.port.kind);
    void store.read().then((result) => {
      if (!active) return;
      storageLoaded.current = true;
      setBackups(result.backups ?? []);
      if (!result.ok) {
        setProjectStatus({ kind: "error", message: result.error });
        return;
      }
      setProjects(result.projects);
      setProjectStatus(
        result.warnings.length
          ? {
              kind: "error",
              message: "Loaded valid projects with warnings: " + result.warnings.join(" ")
            }
          : {
              kind: "idle",
              message:
                result.projects.length === 0
                  ? "No local projects saved yet."
                  : "Loaded " +
                    result.projects.length +
                    " local project" +
                    (result.projects.length === 1 ? "" : "s") +
                    "."
            }
      );
    });
    return () => {
      active = false;
    };
  }, [store]);

  useEffect(() => {
    if (!focusWorkspaceAfterOpen.current || !snapshot) return;
    focusWorkspaceAfterOpen.current = false;
    const heading = document.getElementById("world-studio-heading");
    if (heading instanceof HTMLElement) {
      heading.focus();
      heading.scrollIntoView?.({ block: "start" });
    }
  }, [snapshot]);

  const requireStorage = (): AsyncProjectStore | null => {
    if (!storageLoaded.current) {
      setProjectStatus({ kind: "error", message: "Wait for the local library to finish loading." });
      return null;
    }
    return store;
  };
  const markInputsChanged = () => {
    setProjectStatus({
      kind: "error",
      message: "Inputs changed. Generate again before saving this version."
    });
  };

  const handleConfigChange = (nextConfig: PlanetConfig) => {
    setConfig(nextConfig);
    markInputsChanged();
  };

  const handleSeedChange = (nextSeed: string) => {
    setSeed(nextSeed);
    markInputsChanged();
  };

  const handleGenerate = () => {
    const normalizedSeed = seed.trim() || DEFAULT_WORLD_SEED;
    const configSnapshot = structuredClone(config);
    const nextAccepted = createAcceptedWorkspaceState(configSnapshot, normalizedSeed);

    setSeed(normalizedSeed);
    if (snapshot) {
      setPendingRegeneration(nextAccepted);
      setProjectStatus({
        kind: "idle",
        message:
          "World regeneration is ready for confirmation. The accepted project has not changed."
      });
      return;
    }

    setSnapshot(createFreshWorkspaceSnapshot(nextAccepted, new Date().toISOString()));
    setProjectStatus({
      kind: "idle",
      message: "Generated draft is ready. Save it to keep it across browser restarts."
    });
  };

  const handleSummaryChange = (summary: WorldSummary) => {
    if (!snapshot) {
      return;
    }

    setSnapshot({ ...snapshot, summary, worldStudio: clearProjectRedo(snapshot.worldStudio) });
    setProjectStatus({
      kind: "idle",
      message: "Accepted section changes are ready to save."
    });
  };

  const handleSpatialChange = (spatial: WorldSpatial, kind: "manual" | "scaffold-reset") => {
    if (!snapshot) {
      return;
    }

    if (kind === "scaffold-reset") {
      setPendingSpatialReset(structuredClone(spatial));
      setProjectStatus({
        kind: "idle",
        message:
          "Spatial reset is ready for confirmation. Saving it will create a reversible checkpoint."
      });
      return;
    }

    setSnapshot({ ...snapshot, spatial, worldStudio: clearProjectRedo(snapshot.worldStudio) });
    setProjectStatus({
      kind: "idle",
      message: "Accepted spatial changes are ready to save."
    });
  };

  const handlePortableImport = async (
    payload: WorldPortabilityImportPayload,
    mode: PmWorldImportMode
  ): Promise<PmWorldImportResult> => {
    if (!(await approveTransition("Open imported world")))
      return { ok: false, message: "Import canceled. Working changes remain open." };
    const captured = latest.current;
    const storage = requireStorage();
    if (!storage) {
      return { ok: false, message: PROJECT_STORAGE_UNAVAILABLE_ERROR };
    }

    const importedSnapshot = structuredClone(payload.snapshot);

    let project: PersistedWorldProject;
    if (mode === "replace") {
      const importedId = payload.projectId;
      const existing = importedId
        ? projects.find((candidate) => candidate.id === importedId)
        : undefined;
      if (!existing) {
        return {
          ok: false,
          message: "Replacement was not performed because no matching local project exists."
        };
      }
      try {
        const currentTarget =
          activeProjectId === existing.id && snapshot ? snapshot : toWorkspaceSnapshot(existing);
        const replacement = replaceProjectFromImport({
          current: currentTarget,
          imported: importedSnapshot,
          createdAt: new Date().toISOString(),
          beforeDescription:
            "Automatic checkpoint created before a matching-ID portable import replacement.",
          importedDescription:
            "Accepted state and World Studio history loaded from " + payload.source.filename + "."
        });
        project = updatePersistedProject(existing, replacement.snapshot);
      } catch (error) {
        return {
          ok: false,
          message:
            "Replacement was not performed: " +
            (error instanceof Error ? error.message : "Unknown replacement failure.")
        };
      }
    } else {
      project = createPersistedProject(importedSnapshot);
    }

    const result = await storage.save(project);
    if (!result.ok) {
      return { ok: false, message: result.error };
    }

    setProjects(result.projects);
    if (
      latest.current.workspaceId !== captured.workspaceId ||
      latest.current.snapshot !== captured.snapshot ||
      latest.current.drafts !== captured.drafts
    )
      return { ok: true, message: "Imported into the library. Newer working changes remain open." };
    setWorkspaceId(createProjectId());
    setDrafts({});
    setActiveProjectId(project.id);
    setConfig(project.config);
    setSeed(project.generation.seed);
    setSnapshot(toWorkspaceSnapshot(project));
    setInitialSpark(undefined);
    setProjectStatus({
      kind: "saved",
      message: `${project.projectName} was imported and saved locally.`
    });
    return {
      ok: true,
      message:
        mode === "replace"
          ? `Replaced the matching local project with ${project.projectName}.`
          : `Imported ${project.projectName} as a new local project.`
    };
  };

  const handleSave = (): Promise<boolean> => {
    if (saveInFlight.current) return saveInFlight.current;
    if (
      !snapshot ||
      !workspaceConfigsMatch(config, snapshot.config) ||
      (seed.trim() || DEFAULT_WORLD_SEED) !== snapshot.generation.seed
    ) {
      setProjectStatus({
        kind: "error",
        message: "Generate the current inputs before saving so no changes are lost."
      });
      return Promise.resolve(false);
    }
    const storage = requireStorage();
    if (!storage) return Promise.resolve(false);
    const captured = { snapshot, workspaceId, drafts };
    const existing = projects.find((project) => project.id === activeProjectId);
    const project = existing
      ? updatePersistedProject(existing, snapshot)
      : createPersistedProject(snapshot, { id: workspaceId });
    setSaving(true);
    setProjectStatus({ kind: "saving", message: "Saving accepted project…" });
    const pending = (async () => {
      try {
        const result = await storage.save(project);
        if (!result.ok) {
          setProjectStatus({ kind: "error", message: result.error });
          return false;
        }
        setProjects(result.projects);
        if (latest.current.workspaceId !== captured.workspaceId) return false;
        let recoveryNote = "";
        if (
          latest.current.snapshot === captured.snapshot &&
          latest.current.drafts === captured.drafts &&
          Object.keys(captured.drafts).length === 0
        ) {
          try {
            await recovery.clearCurrent();
          } catch {
            recoveryNote =
              " The accepted Save succeeded, but previous recovery could not be cleared.";
          }
        }
        if (latest.current.workspaceId !== captured.workspaceId) return false;
        setActiveProjectId(project.id);
        setProjectStatus({
          kind: "saved",
          message:
            project.projectName +
            " was saved " +
            (store.port.kind === "desktop" ? "on this device." : "in this browser.") +
            recoveryNote
        });
        return (
          latest.current.snapshot === captured.snapshot && latest.current.drafts === captured.drafts
        );
      } finally {
        setSaving(false);
        saveInFlight.current = null;
      }
    })();
    saveInFlight.current = pending;
    return pending;
  };
  const performNew = () => {
    setWorkspaceId(createProjectId());
    setDrafts({});
    setConfig({ ...defaultPlanetConfig });
    setSeed(DEFAULT_WORLD_SEED);
    setSnapshot(null);
    setActiveProjectId(null);
    setInitialSpark(undefined);
    setLastPortableExportAt(undefined);
    setPendingRegeneration(null);
    setPendingSpatialReset(null);
    setProjectStatus({
      kind: "idle",
      message: "Started a new unsaved project. Existing local projects were not changed."
    });
  };

  const performOpen = (project: PersistedWorldProject) => {
    focusWorkspaceAfterOpen.current = true;
    setWorkspaceId(createProjectId());
    setDrafts({});
    setConfig({ ...project.config });
    setSeed(project.generation.seed);
    setSnapshot(toWorkspaceSnapshot(project));
    setActiveProjectId(project.id);
    setInitialSpark(undefined);
    setLastPortableExportAt(undefined);
    setPendingRegeneration(null);
    setPendingSpatialReset(null);
    setProjectStatus({
      kind: "saved",
      message: `${project.projectName} was opened from local storage.`
    });
  };

  const handleRename = async (project: PersistedWorldProject, name: string) => {
    const storage = requireStorage();
    if (!storage) {
      return;
    }

    const renamed = renamePersistedProject(project, name);
    const result = await storage.rename(project.id, name);

    if (!result.ok) {
      setProjectStatus({ kind: "error", message: result.error });
      return;
    }

    setProjects(result.projects);
    if (latest.current.activeProjectId === renamed.id) {
      // Rename only the library label. Keep accepted unsaved content and child
      // section references, so neither working history nor editor drafts reset.
      setSnapshot((current) =>
        current ? { ...current, projectName: renamed.projectName } : current
      );
    }
    setProjectStatus({
      kind: "saved",
      message: `Renamed the local project to ${renamed.projectName}.`
    });
  };

  const handleDuplicate = async (project: PersistedWorldProject) => {
    const storage = requireStorage();
    if (!storage) {
      return;
    }

    const duplicate = duplicatePersistedProject(project);
    const result = await storage.save(duplicate);

    if (!result.ok) {
      setProjectStatus({ kind: "error", message: result.error });
      return;
    }

    setProjects(result.projects);
    setProjectStatus({
      kind: "saved",
      message: `Created ${duplicate.projectName} as a separate local project.`
    });
  };

  const handleDelete = async (project: PersistedWorldProject) => {
    const storage = requireStorage();
    if (!storage) {
      return;
    }

    const result = await storage.delete(project.id);

    if (!result.ok) {
      setProjectStatus({ kind: "error", message: result.error });
      return;
    }

    setProjects(result.projects);
    if (latest.current.activeProjectId === project.id) {
      setActiveProjectId(null);
      setProjectStatus({
        kind: "idle",
        message: `Deleted the saved copy of ${project.projectName}. The current draft remains open but unsaved.`
      });
      return;
    }

    setProjectStatus({
      kind: "saved",
      message: `Deleted ${project.projectName} from local storage.`
    });
  };

  const handleStudioStart = (request: WorldStudioStartRequest) => {
    if (request.mode === "continue") {
      const recent = projects.find((project) => project.id === request.recentProjectId);
      if (recent) {
        handleOpen(recent);
      } else {
        setProjectStatus({
          kind: "error",
          message: "That recent local project is no longer available."
        });
      }
      return;
    }

    const nextConfig: PlanetConfig = {
      ...defaultPlanetConfig,
      name: request.name,
      genre: request.genre,
      tone:
        request.mode === "guided" && request.answers.emotionalTone.trim()
          ? request.answers.emotionalTone.trim()
          : request.tone,
      weirdness:
        request.mode === "guided" ? request.answers.strangeness : defaultPlanetConfig.weirdness
    };
    const normalizedRequestSeed = request.seed.trim() || DEFAULT_WORLD_SEED;
    const accepted = createAcceptedWorkspaceState(
      nextConfig,
      normalizedRequestSeed,
      request.mode === "blank" || request.mode === "guided"
    );
    setConfig(nextConfig);
    setSeed(normalizedRequestSeed);
    setSnapshot(createFreshWorkspaceSnapshot(accepted, new Date().toISOString()));
    setActiveProjectId(null);
    setLastPortableExportAt(undefined);
    setInitialSpark(
      request.mode === "guided"
        ? { mode: "guided", answers: structuredClone(request.answers) }
        : undefined
    );
    setProjectStatus({
      kind: "idle",
      message:
        request.mode === "guided"
          ? "Guided World Spark is ready for review; nothing from the proposal is accepted yet."
          : request.mode === "blank"
            ? "Blank World is open with six empty accepted sections."
            : "Quick Start created a deterministic accepted world."
    });
  };

  const confirmRegeneration = () => {
    if (!snapshot || !pendingRegeneration) return;
    try {
      const result = applyAcceptedProjectTransformation(
        snapshot.worldStudio,
        toWorldAcceptedState(snapshot),
        {
          kind: "world-transform",
          currentSnapshotId: activeWorkspaceHeadSnapshotId(snapshot),
          createdAt: new Date().toISOString(),
          beforeName: "Before world regeneration",
          beforeDescription:
            "Automatic checkpoint created before replacing the accepted generated world.",
          name: "World regeneration accepted",
          transformAcceptedState: () => structuredClone(pendingRegeneration)
        }
      );
      const nextSnapshot = withAcceptedState(
        { ...snapshot, worldStudio: result.studio },
        result.acceptedState
      );
      setSnapshot(nextSnapshot);
      setConfig(structuredClone(nextSnapshot.config));
      setSeed(nextSnapshot.generation.seed);
      setPendingRegeneration(null);
      setProjectStatus({
        kind: "idle",
        message: "Regenerated the accepted world with a reversible pre-regeneration snapshot."
      });
    } catch (error) {
      setProjectStatus({
        kind: "error",
        message:
          "World regeneration was not applied: " +
          (error instanceof Error ? error.message : "Unknown regeneration failure.")
      });
    }
  };

  const confirmSpatialReset = () => {
    if (!snapshot || !pendingSpatialReset) return;
    try {
      const proposedSpatial = structuredClone(pendingSpatialReset);
      const result = applyAcceptedProjectTransformation(
        snapshot.worldStudio,
        toWorldAcceptedState(snapshot),
        {
          kind: "spatial-reset",
          currentSnapshotId: activeWorkspaceHeadSnapshotId(snapshot),
          createdAt: new Date().toISOString(),
          beforeName: "Before spatial reset",
          beforeDescription:
            "Automatic checkpoint created before accepting a replacement spatial scaffold.",
          transformAcceptedState: (current) => ({ ...current, spatial: proposedSpatial })
        }
      );
      setSnapshot(
        withAcceptedState({ ...snapshot, worldStudio: result.studio }, result.acceptedState)
      );
      setPendingSpatialReset(null);
      setProjectStatus({
        kind: "idle",
        message: "Accepted the spatial reset with a reversible pre-reset snapshot."
      });
    } catch (error) {
      setProjectStatus({
        kind: "error",
        message:
          "Spatial reset was not applied: " +
          (error instanceof Error ? error.message : "Unknown spatial reset failure.")
      });
    }
  };

  const handleWorkspaceChange = (nextSnapshot: WorldProjectSnapshot, message: string) => {
    const copied = structuredClone(nextSnapshot);
    // Keep unaffected editor bases stable across history and metadata transitions.
    if (snapshot && JSON.stringify(copied.spatial) === JSON.stringify(snapshot.spatial))
      copied.spatial = snapshot.spatial;
    setSnapshot(copied);
    setConfig(structuredClone(copied.config));
    setSeed(copied.generation.seed);
    setInitialSpark(undefined);
    setProjectStatus({ kind: "idle", message });
  };

  const handleDuplicateAcceptedState = async (targetSnapshotId?: string) => {
    if (!snapshot) return;
    const storage = requireStorage();
    if (!storage) return;

    try {
      const createdAt = new Date().toISOString();
      let sourceSnapshot = structuredClone(snapshot);
      if (targetSnapshotId) {
        const checkpointStudio = createNamedSnapshot(
          sourceSnapshot.worldStudio,
          toWorldAcceptedState(sourceSnapshot),
          {
            name: "Duplicate source checkpoint",
            description:
              "Temporary source checkpoint retained in the duplicate project history only.",
            createdAt
          }
        );
        const checkpointHead = checkpointStudio.branches.find(
          (branch) => branch.id === checkpointStudio.activeBranchId
        )?.headSnapshotId;
        if (!checkpointHead) {
          throw new Error("The duplicate source branch head is unavailable.");
        }
        const result = restoreSnapshot(
          checkpointStudio,
          checkpointHead,
          targetSnapshotId,
          createdAt
        );
        sourceSnapshot = withAcceptedState(
          { ...sourceSnapshot, worldStudio: result.studio },
          result.acceptedState
        );
      }

      const existing = projects.find((project) => project.id === activeProjectId);
      const sourceProject = existing
        ? updatePersistedProject(existing, sourceSnapshot, createdAt)
        : createPersistedProject(sourceSnapshot, { now: createdAt });
      const duplicate = duplicatePersistedProject(sourceProject, { now: createdAt });
      const result = await storage.save(duplicate);
      if (!result.ok) {
        setProjectStatus({ kind: "error", message: result.error });
        return;
      }
      setProjects(result.projects);
      setProjectStatus({
        kind: "saved",
        message: "Created " + duplicate.projectName + " as an independent local project."
      });
    } catch (error) {
      setProjectStatus({
        kind: "error",
        message:
          "The project copy was not created: " +
          (error instanceof Error ? error.message : "Unknown duplication failure.")
      });
    }
  };

  const handleStudioJump = (id: string, kind: string) => {
    const target =
      kind === "section"
        ? summaryRef.current
        : ["region", "settlement", "route", "point-of-interest"].includes(kind)
          ? spatialRef.current
          : null;
    if (kind === "section") {
      setRequestedSection(id as WorldSectionKey);
    }
    if (target) {
      requestAnimationFrame(() => {
        target.scrollIntoView({ block: "start" });
        target.focus();
      });
    }
  };

  const normalizedSeed = seed.trim() || DEFAULT_WORLD_SEED;
  const inputsMatchSnapshot =
    snapshot !== null &&
    workspaceConfigsMatch(config, snapshot.config) &&
    normalizedSeed === snapshot.generation.seed;
  const mapConfig = snapshot?.config ?? config;
  const mapSeed = snapshot?.generation.seed ?? normalizedSeed;
  const activeProject = projects.find((project) => project.id === activeProjectId);
  const acceptedSnapshotSaved = useMemo(
    () => isSavedProjectSnapshot(snapshot, activeProject),
    [snapshot, activeProject]
  );

  const latest = useRef({ snapshot, workspaceId, drafts, activeProjectId });
  latest.current = { snapshot, workspaceId, drafts, activeProjectId };
  const capture = useRef({ snapshot, drafts, workspaceId, revision: 0 });
  if (
    capture.current.snapshot !== snapshot ||
    capture.current.drafts !== drafts ||
    capture.current.workspaceId !== workspaceId
  )
    capture.current = { snapshot, drafts, workspaceId, revision: capture.current.revision + 1 };
  const hasDrafts = Object.keys(drafts).length > 0 || spatialDirty;
  const dirty = snapshot !== null && (!acceptedSnapshotSaved || hasDrafts || !inputsMatchSnapshot);
  const libraryRevision = store.currentRevision;
  const recoveryEnvelope = useMemo<RecoveryEnvelope | null>(
    () =>
      snapshot
        ? {
            version: 1,
            workspaceId,
            projectId: activeProjectId,
            baseRevision: libraryRevision,
            captureRevision: capture.current.revision,
            capturedAt: new Date().toISOString(),
            snapshot,
            drafts
          }
        : null,
    [snapshot, drafts, workspaceId, activeProjectId, libraryRevision]
  );
  const recovery = useWorkspaceRecovery(store.port, recoveryEnvelope, dirty);
  const approveTransition = (label: string): Promise<boolean> => {
    if (!dirty && !saving) return Promise.resolve(true);
    return new Promise((resolve) => setPendingTransition({ label, resolve }));
  };
  const guardTransition = (label: string, run: () => void) => {
    if (!dirty && !saving) {
      run();
      return;
    }
    void approveTransition(label).then((allowed) => {
      if (allowed) run();
    });
  };
  const handleNew = () => guardTransition("Start a new project", performNew);
  const handleOpen = (project: PersistedWorldProject) =>
    guardTransition("Open " + project.projectName, () => performOpen(project));
  const closeHandler = useRef(() => {});
  closeHandler.current = () =>
    guardTransition("Close Planet Maker", () => {
      void closeApplication();
    });
  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (dirty) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [dirty]);
  useEffect(() => {
    let remove: (() => void) | undefined;
    let active = true;
    void onNativeClose(() => closeHandler.current()).then((unlisten) => {
      if (active) remove = unlisten;
      else unlisten();
    });
    return () => {
      active = false;
      remove?.();
    };
  }, []);

  const keepEditing = () => {
    pendingTransition?.resolve(false);
    setPendingTransition(null);
  };

  const saveAcceptedAndContinue = () => {
    void handleSave().then((ok) => {
      pendingTransition?.resolve(ok);
      setPendingTransition(null);
    });
  };

  const discardWorkingChanges = () => {
    void recovery
      .clearCurrent()
      .then(() => {
        pendingTransition?.resolve(true);
        setPendingTransition(null);
      })
      .catch(() =>
        setProjectStatus({
          kind: "error",
          message:
            "Recovery could not be cleared. Keep editing or retry the discard before continuing."
        })
      );
  };

  const restoreWorkingRecovery = () => {
    void recovery
      .restore()
      .then((value) => {
        if (!value) return;
        setWorkspaceId(value.workspaceId);
        setActiveProjectId(value.projectId);
        setSnapshot(value.snapshot);
        setDrafts(value.drafts);
        setConfig(value.snapshot.config);
        setSeed(value.snapshot.generation.seed);
      })
      .catch(() =>
        setProjectStatus({
          kind: "error",
          message: "Recovery could not be restored. Its files remain preserved."
        })
      );
  };

  const discardRecovery = () => {
    void recovery.discard().catch(() =>
      setProjectStatus({
        kind: "error",
        message: "Recovery could not be discarded. Its data remains preserved."
      })
    );
  };

  return (
    <div className="app-shell">
      <header className="app-shell-header">
        <h1 className="app-shell-title">Planet Maker</h1>
        <p className="app-shell-subtitle">
          Build and preserve reproducible procedural worlds locally for fiction, tabletop games, or
          simulation design. No AI service or account is required.
        </p>
      </header>

      <AlphaSupport
        port={store.port}
        backend={backend}
        projectCount={projects.length}
        lastSavedAt={activeProject?.updatedAt ?? null}
        onOpen={() => portabilityRef.current?.openImportPicker()}
        onExample={(value) =>
          guardTransition("Open an example copy", () => {
            setWorkspaceId(createProjectId());
            setActiveProjectId(null);
            setDrafts({});
            setSnapshot(structuredClone(value));
            setConfig(value.config);
            setSeed(value.generation.seed);
            setInitialSpark(undefined);
          })
        }
      />
      <ProjectLibrary
        backend={backend}
        projects={projects}
        activeProjectId={activeProjectId}
        canSave={inputsMatchSnapshot && !saving}
        status={projectStatus}
        onReload={() => {
          void store.read().then((result) => {
            setBackups(result.backups ?? []);
            if (result.ok) setProjects(result.projects);
            setProjectStatus(
              result.ok
                ? {
                    kind: "idle",
                    message: "Reloaded the saved library. This working copy remains open."
                  }
                : { kind: "error", message: result.error }
            );
          });
        }}
        onSave={handleSave}
        onNew={handleNew}
        onOpen={handleOpen}
        onRename={handleRename}
        onDuplicate={handleDuplicate}
        onDelete={handleDelete}
      />

      {snapshot ? (
        <p role="status">
          {acceptedSnapshotSaved ? "Accepted work saved." : "Accepted work has unsaved changes."}{" "}
          {hasDrafts
            ? Object.keys(drafts).length + " unapplied section draft(s)."
            : "No unapplied section drafts."}{" "}
          {spatialDirty
            ? "Unapplied spatial draft; apply it before closing to include it in recovery. "
            : ""}
          {recovery.status === "Accepted work is saved." ? "" : recovery.status}
        </p>
      ) : null}
      {!snapshot ? (
        <WorldStudioStartScreen
          recentProjects={projects.slice(0, 4).map((project) => ({
            id: project.id,
            name: project.projectName,
            updatedAt: project.updatedAt
          }))}
          onStart={handleStudioStart}
        />
      ) : (
        <WorldStudioWorkspace
          key={"studio-" + workspaceId}
          snapshot={snapshot}
          saved={acceptedSnapshotSaved && inputsMatchSnapshot}
          lastSavedAt={activeProject?.updatedAt}
          lastBackupAt={lastPortableExportAt}
          lastPortableExportAt={lastPortableExportAt}
          onChange={handleWorkspaceChange}
          onSave={() => void handleSave()}
          onDuplicateAcceptedState={handleDuplicateAcceptedState}
          onPortableImport={() => portabilityRef.current?.openImportPicker()}
          onPortableExport={() => portabilityRef.current?.exportArchive()}
          onJumpTo={handleStudioJump}
          initialSpark={initialSpark}
        />
      )}

      <div className="app-shell-grid">
        <section className="card" aria-labelledby="planet-seed-heading">
          <div className="card-header">
            <div>
              <h2 className="card-title" id="planet-seed-heading">
                Planet seed
              </h2>
              <p className="card-subtitle">
                Configure the world and keep the generation seed to reproduce the same draft.
              </p>
            </div>
          </div>

          <div className="field">
            <label htmlFor="generation-seed" className="field-label">
              Generation seed
            </label>
            <div
              className="slider-row"
              style={{
                display: "grid",
                gridTemplateColumns: "minmax(0, 1fr) auto",
                minWidth: 0
              }}
            >
              <input
                id="generation-seed"
                className="input"
                style={{ minWidth: 0, width: "100%" }}
                value={seed}
                onChange={(event) => handleSeedChange(event.target.value)}
                aria-describedby="generation-seed-hint"
              />
              <button
                type="button"
                className="button-primary"
                style={{ whiteSpace: "nowrap" }}
                onClick={() => handleSeedChange(createInspirationSeed())}
              >
                New seed
              </button>
            </div>
            <p className="field-hint" id="generation-seed-hint">
              The same seed and configuration produce the same section text and map layout.
            </p>
          </div>

          <PlanetGeneratorForm
            config={config}
            onChange={handleConfigChange}
            onGenerate={handleGenerate}
          />
        </section>

        <section
          ref={summaryRef}
          tabIndex={-1}
          className="card"
          aria-labelledby="world-layers-heading"
          style={{ minWidth: 0, overflowWrap: "anywhere" }}
        >
          <div className="card-header">
            <div>
              <h2 className="card-title" id="world-layers-heading">
                World layers
              </h2>
              <p className="card-subtitle">
                Geography, climate, cultures, language, belief, and ecosystems.
              </p>
            </div>
          </div>

          {snapshot ? (
            <WorldSummaryView
              key={workspaceId}
              summary={snapshot.summary}
              config={snapshot.config}
              seed={snapshot.generation.seed}
              onSummaryChange={handleSummaryChange}
              drafts={drafts}
              onDraftChange={(key, text) =>
                setDrafts((current) => {
                  if (text === null) {
                    const next = { ...current };
                    delete next[key];
                    return next;
                  }
                  return updateSectionDraft(current, key, text, snapshot.summary);
                })
              }
              onRebaseDraft={(key) =>
                setDrafts((current) => {
                  const draft = current[key];
                  if (!draft) return current;
                  const next = { ...current };
                  delete next[key];
                  return updateSectionDraft(next, key, draft.text, snapshot.summary);
                })
              }
              requestedSectionKey={requestedSection}
            />
          ) : (
            <div className="loading-container">
              <p>
                Adjust the inputs and select <strong>Generate planet</strong> to create a procedural
                draft.
              </p>
            </div>
          )}
        </section>
      </div>

      <section
        className="map-preview-section"
        aria-label={snapshot ? "Generated snapshot map preview" : "Current input map preview"}
      >
        <MapPreview config={mapConfig} seed={mapSeed} />
      </section>

      {snapshot ? (
        <>
          <div ref={spatialRef} tabIndex={-1}>
            <SpatialWorldEditor
              onDirtyChange={setSpatialDirty}
              key={"spatial-" + workspaceId}
              spatial={snapshot.spatial}
              mapSource={createMapPreviewModel(snapshot.config, snapshot.generation.seed)}
              onSpatialChange={handleSpatialChange}
            />
          </div>
        </>
      ) : null}

      <WorldExportPanel
        ref={portabilityRef}
        snapshot={snapshot ?? importPlaceholder}
        allowExports={snapshot !== null}
        projectId={activeProjectId}
        createdAt={activeProject?.createdAt ?? null}
        updatedAt={activeProject?.updatedAt ?? null}
        existingProjectIds={projects.map((project) => project.id)}
        onImport={handlePortableImport}
        onExported={setLastPortableExportAt}
      />
      {pendingRegeneration ? (
        <WorldStudioDialog
          labelledBy="world-regeneration-heading"
          describedBy="world-regeneration-description"
          onClose={() => setPendingRegeneration(null)}
        >
          <h2 id="world-regeneration-heading">Regenerate the accepted world?</h2>
          <p id="world-regeneration-description">
            Planet Maker will first create “Before world regeneration”, then replace the accepted
            sections, configuration, and spatial state. Project undo can restore the prior world.
          </p>
          <div className="section-editor-actions">
            <button
              type="button"
              className="button-secondary"
              data-autofocus
              onClick={() => {
                setPendingRegeneration(null);
                setProjectStatus({
                  kind: "idle",
                  message: "World regeneration canceled. The accepted project is unchanged."
                });
              }}
            >
              Keep accepted world
            </button>
            <button type="button" className="button-primary" onClick={confirmRegeneration}>
              Create snapshot and regenerate
            </button>
          </div>
        </WorldStudioDialog>
      ) : null}

      {pendingSpatialReset ? (
        <WorldStudioDialog
          labelledBy="spatial-reset-heading"
          describedBy="spatial-reset-description"
          onClose={() => setPendingSpatialReset(null)}
        >
          <h2 id="spatial-reset-heading">Accept the spatial reset?</h2>
          <p id="spatial-reset-description">
            Planet Maker will create “Before spatial reset” before replacing the accepted spatial
            scaffold. Canceling leaves the accepted project unchanged.
          </p>
          <div className="section-editor-actions">
            <button
              type="button"
              className="button-secondary"
              data-autofocus
              onClick={() => {
                setPendingSpatialReset(null);
                setProjectStatus({
                  kind: "idle",
                  message: "Spatial reset canceled. The accepted project is unchanged."
                });
              }}
            >
              Keep accepted spatial world
            </button>
            <button type="button" className="button-primary" onClick={confirmSpatialReset}>
              Create snapshot and accept reset
            </button>
          </div>
        </WorldStudioDialog>
      ) : null}

      {recovery.error ? (
        <p role="status">
          {recovery.error}{" "}
          <button
            type="button"
            onClick={() => {
              void recovery.discard().catch(() => {});
            }}
          >
            Discard unreadable recovery
          </button>
        </p>
      ) : null}
      {backups.length > 0 ? (
        <details>
          <summary>Previous saved generations</summary>
          <p>Restoring replaces the saved library. The working project remains open.</p>
          {backups.map((backup, index) => {
            const projectCount = JSON.parse(backup.raw).length;
            return (
              <button
                type="button"
                className="button-secondary"
                key={backup.id}
                onClick={() => setPendingBackup(backup)}
              >
                Preview previous generation {index + 1}: {projectCount}{" "}
                {projectCount === 1 ? "project" : "projects"} · {backup.id.slice(0, 8)}
              </button>
            );
          })}
        </details>
      ) : null}
      {pendingBackup ? (
        <WorldStudioDialog labelledBy="backup-title" onClose={() => setPendingBackup(null)}>
          <h2 id="backup-title">Restore previous library?</h2>
          <p>
            This generation contains {JSON.parse(pendingBackup.raw).length} validated projects. The
            current saved library will be replaced. The working copy remains open.
          </p>
          <button
            type="button"
            className="button-secondary"
            data-autofocus
            onClick={() => setPendingBackup(null)}
          >
            Keep current library
          </button>
          <button
            type="button"
            className="button-danger"
            onClick={() => {
              void store.restore(pendingBackup.id).then((result) => {
                if (result.ok) {
                  setProjects(result.projects);
                  setProjectStatus({
                    kind: "idle",
                    message: "Previous library restored. The working copy remains open."
                  });
                } else setProjectStatus({ kind: "error", message: result.error });
                setPendingBackup(null);
              });
            }}
          >
            Restore previous library
          </button>
        </WorldStudioDialog>
      ) : null}
      <WorkspaceSessionDialogs
        pendingTransitionLabel={pendingTransition?.label ?? null}
        disableSaveAndContinue={hasDrafts || !inputsMatchSnapshot || saving}
        recoveryPending={recovery.pending}
        recoveryFromBackup={recovery.fromBackup}
        libraryRevision={store.currentRevision}
        onKeepEditing={keepEditing}
        onSaveAndContinue={saveAcceptedAndContinue}
        onDiscardWorkingChanges={discardWorkingChanges}
        onRestoreRecovery={restoreWorkingRecovery}
        onDiscardRecovery={discardRecovery}
      />
    </div>
  );
}
