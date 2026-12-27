"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { WorldProjectSnapshot, WorldSectionKey } from "../lib/worldgen/schema";
import { replaceWorldSection, reviseWorldSection } from "../lib/worldgen/sections";
import { evaluateCoherence, recordCoherenceDecision } from "../lib/worldstudio/coherence";
import { drawDiscoveryCard, recordDiscoveryDecision } from "../lib/worldstudio/discovery";
import {
  createWhatIfAcceptedStateTransform,
  generateTargetedIdeaAlternatives,
  generateWhatIfPrompts,
  previewTargetedIdeaTransform,
  type WorldIdeaProposal,
  type WorldWhatIfProposal
} from "../lib/worldstudio/ideas";
import {
  createOpenQuestion,
  deleteOpenQuestion,
  setOpenQuestionStatus,
  updateOpenQuestion
} from "../lib/worldstudio/questions";
import { searchWorldStudio, type WorldStudioSearchResult } from "../lib/worldstudio/search";
import {
  applyAcceptedProjectTransformation,
  clearProjectRedo,
  createBranchAndRestore,
  createBranchFromSnapshot,
  createNamedSnapshot,
  deleteBranch,
  deleteSnapshot,
  previewSnapshotRestoreDetails,
  renameBranch,
  renameSnapshot,
  redoProjectRestore,
  restoreSnapshot,
  switchBranch,
  undoProjectRestore,
  withAcceptedState
} from "../lib/worldstudio/snapshots";
import {
  createSparkProjectAcceptedStateTransform,
  editSparkItem,
  generateWorldSparkProposal,
  rerollSparkItem,
  rerollUnlockedSparkItems,
  setSparkItemLocked
} from "../lib/worldstudio/spark";
import {
  DISCOVERY_CURSOR_CYCLE,
  DEFAULT_SPARK_ANSWERS,
  WORLD_STUDIO_CONFIG_FIELDS,
  WORLD_STUDIO_SECTION_KEYS,
  activeStudioHead,
  countOpenChallenges,
  countOpenQuestions,
  panelForSearchKind,
  recordedNow,
  recommendedStudioAction,
  spatialSummary,
  titleCaseStudioValue,
  type WorldStudioPanel
} from "../lib/worldstudio/workspaceModel";
import type {
  CoherenceChallenge,
  CoherenceDecisionStatus,
  DiscoveryCard,
  DiscoveryCategory,
  OpenQuestion,
  OpenQuestionPriority,
  OpenQuestionStatus,
  WorldSparkAnswers,
  WorldSparkProposal,
  WorldStudioState
} from "../lib/worldstudio/types";
import { CoherenceChallengesPanel } from "./CoherenceChallengesPanel";
import { WorldStudioDashboardPanel } from "./WorldStudioDashboardPanel";
import { WorldStudioDiscoveryPanel } from "./WorldStudioDiscoveryPanel";
import { WorldStudioHeader, WorldStudioNavigation } from "./WorldStudioChrome";
import { WorldStudioHistoryPanel } from "./WorldStudioHistoryPanel";
import { WorldStudioIdeasPanel } from "./WorldStudioIdeasPanel";
import { WorldStudioOutputsPanel } from "./WorldStudioOutputsPanel";
import { WorldStudioQuestionsPanel } from "./WorldStudioQuestionsPanel";
import { WorldSparkPanel } from "./WorldSparkPanel";
import { WorldStudioDialog } from "./WorldStudioDialog";

type ConfirmAction =
  | { type: "restore"; snapshotId: string }
  | { type: "switch"; branchId: string }
  | { type: "reset-discovery" }
  | null;
type QuestionEditState = {
  id: string;
  title: string;
  question: string;
  priority: OpenQuestionPriority;
  status: OpenQuestionStatus;
  linkedSections: WorldSectionKey[];
  linkedEntityIds: string[];
  resolutionNotes: string;
};
type RenameTarget = {
  kind: "snapshot" | "branch";
  id: string;
  name: string;
  description: string;
};

export type WorldStudioWorkspaceProps = {
  snapshot: WorldProjectSnapshot;
  saved: boolean;
  lastSavedAt?: string;
  lastBackupAt?: string;
  lastPortableExportAt?: string;
  onChange: (nextSnapshot: WorldProjectSnapshot, message: string) => void;
  onSave: () => void;
  onDuplicateAcceptedState: (targetSnapshotId?: string) => void;
  onPortableImport?: () => void;
  onPortableExport?: () => void;
  onJumpTo?: (id: string, kind: string) => void;
  initialSpark?: { mode: "guided"; answers: WorldSparkAnswers };
};

export function WorldStudioWorkspace({
  snapshot,
  saved,
  lastSavedAt,
  lastBackupAt,
  lastPortableExportAt,
  onChange,
  onSave,
  onDuplicateAcceptedState,
  onPortableImport,
  onPortableExport,
  onJumpTo,
  initialSpark
}: WorldStudioWorkspaceProps) {
  const commandInputId = useId();
  const [panel, setPanel] = useState<WorldStudioPanel>(() =>
    initialSpark ? "spark" : "dashboard"
  );
  const [status, setStatus] = useState("World Studio is ready.");
  const [spark, setSpark] = useState<WorldSparkProposal | null>(() =>
    initialSpark
      ? generateWorldSparkProposal(
          initialSpark.mode,
          snapshot.generation.seed,
          initialSpark.answers
        )
      : null
  );
  const [sparkAnswers, setSparkAnswers] = useState<WorldSparkAnswers>(DEFAULT_SPARK_ANSWERS);
  const [discoveryCategory, setDiscoveryCategory] = useState<DiscoveryCategory>("hidden-cost");
  const [discoveryCard, setDiscoveryCard] = useState<DiscoveryCard | null>(null);
  const [discoveryCursors, setDiscoveryCursors] = useState<
    Partial<Record<DiscoveryCategory, number>>
  >({});
  const [discoverySection, setDiscoverySection] = useState<WorldSectionKey>("cultures");
  const [discoveryDraft, setDiscoveryDraft] = useState("");
  const [ideaSection, setIdeaSection] = useState<WorldSectionKey>("cultures");
  const [rejectedIdeaIds, setRejectedIdeaIds] = useState<Set<string>>(() => new Set());
  const [rejectedWhatIfIds, setRejectedWhatIfIds] = useState<Set<string>>(() => new Set());
  const [questionTitle, setQuestionTitle] = useState("");
  const [questionText, setQuestionText] = useState("");
  const [questionFilter, setQuestionFilter] = useState("all");
  const [questionSearch, setQuestionSearch] = useState("");
  const [questionEdit, setQuestionEdit] = useState<QuestionEditState | null>(null);
  const [renameTarget, setRenameTarget] = useState<RenameTarget | null>(null);
  const [query, setQuery] = useState("");
  const [selectedResult, setSelectedResult] = useState(0);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [searchTarget, setSearchTarget] = useState<WorldStudioSearchResult | null>(null);
  const [confirm, setConfirm] = useState<ConfirmAction>(null);
  const [snapshotName, setSnapshotName] = useState("Checkpoint");
  const [snapshotDescription, setSnapshotDescription] = useState("");
  const [snapshotFilter, setSnapshotFilter] = useState("");
  const [branchName, setBranchName] = useState("Alternate timeline");
  const [branchDescription, setBranchDescription] = useState("");
  const previousSnapshotRef = useRef(snapshot);

  useEffect(() => {
    if (previousSnapshotRef.current === snapshot) return;
    previousSnapshotRef.current = snapshot;
    // Drafts and previews are derived from the prior accepted state. They must
    // never survive an import, restore, branch switch, or another accepted edit.
    setSpark(null);
    setDiscoveryCard(null);
    setDiscoveryDraft("");
    setDiscoveryCursors({});
    setRejectedIdeaIds(new Set());
    setRejectedWhatIfIds(new Set());
    setQuestionEdit(null);
    setRenameTarget(null);
    setConfirm(null);
  }, [snapshot]);

  useEffect(() => {
    if (!searchTarget) return;
    const targetPanel = panelForSearchKind(searchTarget.kind);
    if (targetPanel === "dashboard" || panel !== targetPanel) return;
    const target = document.getElementById(
      `world-studio-search-target-${searchTarget.kind}-${searchTarget.id}`
    );
    if (target instanceof HTMLElement) {
      target.scrollIntoView?.({ block: "nearest" });
      target.focus();
    }
    setSearchTarget(null);
  }, [panel, searchTarget]);

  const accepted = useMemo(
    () => ({
      projectName: snapshot.projectName,
      config: snapshot.config,
      generation: snapshot.generation,
      summary: snapshot.summary,
      spatial: snapshot.spatial,
      assetBindings: snapshot.assetBindings
    }),
    [snapshot]
  );
  const studio = snapshot.worldStudio;
  const challenges = useMemo(() => evaluateCoherence(accepted), [accepted]);
  const alternatives = useMemo(
    () =>
      generateTargetedIdeaAlternatives(
        accepted,
        { sectionKey: ideaSection },
        accepted.generation.seed
      ),
    [accepted, ideaSection]
  );
  const whatIfs = useMemo(
    () => generateWhatIfPrompts(accepted, accepted.generation.seed),
    [accepted]
  );
  const spatialEntityOptions = useMemo(
    () => [
      ...accepted.spatial.regions.map((entity) => ({ id: entity.id, name: entity.name })),
      ...accepted.spatial.settlements.map((entity) => ({ id: entity.id, name: entity.name })),
      ...accepted.spatial.routes.map((entity) => ({ id: entity.id, name: entity.name })),
      ...accepted.spatial.pointsOfInterest.map((entity) => ({
        id: entity.id,
        name: entity.name
      }))
    ],
    [accepted.spatial]
  );
  const searchResults = useMemo(
    () => (query.trim() ? searchWorldStudio(query, accepted, studio, challenges).slice(0, 12) : []),
    [accepted, challenges, query, studio]
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      const inEditable =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        (target instanceof HTMLElement && target.isContentEditable);
      if (
        event.ctrlKey &&
        !event.altKey &&
        !event.metaKey &&
        !event.shiftKey &&
        event.key === "F2" &&
        !inEditable
      ) {
        event.preventDefault();
        setPaletteOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const publish = (nextStudio: WorldStudioState, nextAccepted = accepted, message = status) => {
    onChange(withAcceptedState({ ...snapshot, worldStudio: nextStudio }, nextAccepted), message);
    setStatus(message);
  };

  const updateOutputSettings = (
    changes: Partial<WorldStudioState["outputProfileSettings"]>,
    message: string
  ) => {
    publish(
      clearProjectRedo({
        ...studio,
        outputProfileSettings: { ...studio.outputProfileSettings, ...changes }
      }),
      accepted,
      message
    );
  };

  const createSnapshot = (name: string, description: string) => {
    try {
      publish(
        createNamedSnapshot(studio, accepted, {
          name,
          description,
          createdAt: recordedNow()
        }),
        accepted,
        `Created snapshot ${name.trim() || "Checkpoint"}.`
      );
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Snapshot could not be created.");
    }
  };

  const createInactiveBranch = (name: string, description: string) => {
    try {
      const created = createBranchFromSnapshot(studio, {
        name,
        description,
        createdAt: recordedNow(),
        fromSnapshotId: activeStudioHead(studio)
      });
      publish(
        { ...created, activeBranchId: studio.activeBranchId },
        accepted,
        `Created inactive branch ${name.trim() || "Alternate timeline"}.`
      );
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Branch could not be created.");
    }
  };

  const removeSnapshot = (snapshotId: string, name: string) => {
    try {
      publish(deleteSnapshot(studio, snapshotId), accepted, `Deleted ${name}.`);
    } catch (error) {
      setStatus(
        error instanceof Error
          ? error.message
          : "Snapshot cannot be deleted while it is referenced."
      );
    }
  };

  const removeBranch = (branchId: string, name: string) => {
    try {
      publish(deleteBranch(studio, branchId), accepted, `Deleted ${name}.`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Branch cannot be deleted.");
    }
  };

  const undo = () => {
    const result = undoProjectRestore(studio);
    if (!result) return setStatus("There is no project restore action to undo.");
    publish(result.studio, result.acceptedState, "Undid the last project restore action.");
  };

  const redo = () => {
    const result = redoProjectRestore(studio);
    if (!result) return setStatus("There is no project restore action to redo.");
    publish(result.studio, result.acceptedState, "Redid the last project restore action.");
  };

  const openSpark = () => {
    setSpark(generateWorldSparkProposal("guided", accepted.generation.seed, sparkAnswers));
    setPanel("spark");
    setStatus("World Spark proposal is ready for review.");
  };

  const acceptSpark = () => {
    if (!spark) return;
    try {
      const result = applyAcceptedProjectTransformation(studio, accepted, {
        kind: "spark-accept",
        currentSnapshotId: activeStudioHead(studio),
        createdAt: recordedNow(),
        transformAcceptedState: createSparkProjectAcceptedStateTransform(spark),
        transformCreativeState: (creative) => ({
          ...creative,
          sparkHistory: [...creative.sparkHistory, structuredClone(spark)].slice(-100)
        })
      });
      publish(
        result.studio,
        result.acceptedState,
        "Accepted World Spark with a reversible project snapshot."
      );
      setSpark(null);
      setPanel("dashboard");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "World Spark could not be accepted.");
    }
  };

  const drawDiscovery = () => {
    try {
      const currentCardId =
        discoveryCard?.category === discoveryCategory ? discoveryCard.id : undefined;
      const excluded = Array.from(
        new Set([
          ...studio.dismissedDiscoveryCardIds,
          ...studio.discoveryDecisions.map((decision) => decision.cardId),
          ...(currentCardId ? [currentCardId] : [])
        ])
      );
      const card = drawDiscoveryCard(
        accepted.generation.seed,
        discoveryCategory,
        discoveryCursors[discoveryCategory] ?? 0,
        excluded
      );
      setDiscoveryCard(card);
      setDiscoveryDraft(card.prompt);
      setDiscoveryCursors((current) => ({
        ...current,
        [discoveryCategory]: (card.variant + 1) % DISCOVERY_CURSOR_CYCLE
      }));
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "No Discovery card is available.");
    }
  };

  const chooseDiscoveryCategory = (category: DiscoveryCategory) => {
    setDiscoveryCategory(category);
    setDiscoveryCard(null);
  };

  const acceptDiscovery = () => {
    if (!discoveryCard) return;
    try {
      const card = discoveryCard;
      const result = applyAcceptedProjectTransformation(studio, accepted, {
        kind: "world-transform",
        currentSnapshotId: activeStudioHead(studio),
        createdAt: recordedNow(),
        transformAcceptedState: (current) => {
          const section = current.summary[discoverySection];
          const next = reviseWorldSection(
            section,
            `${section.text}\n\n${discoveryDraft.trim() || card.prompt}`,
            "edited",
            "manual-edit"
          );
          return {
            ...current,
            summary: replaceWorldSection(current.summary, discoverySection, next)
          };
        },
        transformCreativeState: (creative) => ({
          ...creative,
          discoveryDecisions: [
            ...creative.discoveryDecisions.filter((decision) => decision.cardId !== card.id),
            {
              cardId: card.id,
              status: "accepted" as const,
              acceptedText: discoveryDraft.trim() || card.prompt,
              targetSection: discoverySection,
              decidedAt: recordedNow()
            }
          ].slice(-500)
        })
      });
      publish(
        result.studio,
        result.acceptedState,
        `Added Discovery prompt to ${titleCaseStudioValue(discoverySection)}.`
      );
      setDiscoveryCard(null);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Discovery prompt could not be added.");
    }
  };

  const convertDiscoveryQuestion = () => {
    if (!discoveryCard) return;
    try {
      const card = discoveryCard;
      const createdAt = recordedNow();
      const decisionStudio = recordDiscoveryDecision(studio, card, {
        status: "converted-to-question",
        decidedAt: createdAt
      });
      const existingQuestion = decisionStudio.openQuestions.find(
        (question) => question.source === "discovery" && question.sourceId === card.id
      );
      if (existingQuestion) {
        publish(
          decisionStudio,
          accepted,
          `Discovery prompt is already tracked by ${existingQuestion.title}.`
        );
      } else {
        const result = createOpenQuestion(decisionStudio, {
          title: card.title,
          question: discoveryDraft.trim() || card.prompt,
          linkedSections: card.linkedSections,
          source: "discovery",
          sourceId: card.id,
          createdAt
        });
        publish(result.studio, accepted, "Saved Discovery prompt as an open question.");
      }
      setDiscoveryCard(null);
    } catch (error) {
      setStatus(
        error instanceof Error ? error.message : "Discovery card could not become a question."
      );
    }
  };

  const dismissDiscovery = () => {
    if (!discoveryCard) return;
    const next = recordDiscoveryDecision(studio, discoveryCard, {
      status: "dismissed",
      decidedAt: recordedNow()
    });
    publish(next, accepted, "Dismissed Discovery card.");
    setDiscoveryCard(null);
    setDiscoveryDraft("");
  };

  const addQuestion = () => {
    try {
      const result = createOpenQuestion(studio, {
        title: questionTitle,
        question: questionText,
        createdAt: recordedNow()
      });
      publish(result.studio, accepted, "Created an open question.");
      setQuestionTitle("");
      setQuestionText("");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Question could not be created.");
    }
  };

  const toggleQuestionResolved = (question: OpenQuestion) => {
    const nextStatus = question.status === "resolved" ? "open" : "resolved";
    publish(
      setOpenQuestionStatus(studio, question.id, nextStatus, recordedNow()),
      accepted,
      nextStatus === "open" ? "Reopened question." : "Resolved question."
    );
  };

  const deferQuestion = (question: OpenQuestion) => {
    publish(
      setOpenQuestionStatus(studio, question.id, "deferred", recordedNow()),
      accepted,
      "Deferred question."
    );
  };

  const toggleQuestionPriority = (question: OpenQuestion) => {
    publish(
      updateOpenQuestion(studio, question.id, {
        priority: question.priority === "critical" ? "low" : "critical"
      }),
      accepted,
      "Updated question priority."
    );
  };

  const editQuestion = (question: OpenQuestion) => {
    setQuestionEdit({
      id: question.id,
      title: question.title,
      question: question.question,
      priority: question.priority,
      status: question.status,
      linkedSections: [...question.linkedSections],
      linkedEntityIds: [...question.linkedEntityIds],
      resolutionNotes: question.resolutionNotes
    });
  };

  const removeQuestion = (question: OpenQuestion) => {
    publish(deleteOpenQuestion(studio, question.id), accepted, "Deleted question.");
  };

  const decideCoherence = (
    challengeId: string,
    decision: CoherenceDecisionStatus,
    explanation: string
  ) => {
    try {
      publish(
        recordCoherenceDecision(studio, challengeId, decision, explanation, recordedNow()),
        accepted,
        `Marked coherence challenge ${decision}.`
      );
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Coherence decision was not recorded.");
    }
  };

  const acceptAlternative = (proposal: WorldIdeaProposal) => {
    try {
      const result = applyAcceptedProjectTransformation(studio, accepted, {
        kind: "world-transform",
        currentSnapshotId: activeStudioHead(studio),
        createdAt: recordedNow(),
        name: `Idea ${proposal.lens}: ${proposal.id}`,
        description: `Proposal ${proposal.id}; seed ${proposal.seed}; variant ${proposal.variant}; target ${proposal.target.sectionKey}${proposal.target.entityId ? `/${proposal.target.entityId}` : ""}; affected ${proposal.affectedEntityIds.join(", ") || "no spatial entity"}.`,
        transformAcceptedState: (current) =>
          previewTargetedIdeaTransform(current, proposal).acceptedState
      });
      publish(
        result.studio,
        result.acceptedState,
        `Accepted ${proposal.lens} alternative into ${titleCaseStudioValue(ideaSection)}.`
      );
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Alternative could not be accepted.");
    }
  };

  const rejectAlternative = (proposal: WorldIdeaProposal) => {
    setRejectedIdeaIds((current) => new Set([...current, proposal.id]));
    setStatus("Rejected alternative; the accepted world was not changed.");
  };

  const acceptWhatIf = (proposal: WorldWhatIfProposal) => {
    try {
      const branch = createBranchAndRestore(studio, activeStudioHead(studio), {
        name: `What-if: ${proposal.title}`,
        description: "Created for a deterministic What-if preview.",
        createdAt: recordedNow(),
        fromSnapshotId: activeStudioHead(studio)
      });
      const result = applyAcceptedProjectTransformation(branch.studio, branch.acceptedState, {
        kind: "what-if-accept",
        currentSnapshotId: activeStudioHead(branch.studio),
        createdAt: recordedNow(),
        name: `What-if: ${proposal.id}`,
        description: `Prompt ${proposal.title}; proposal ${proposal.id}; seed ${proposal.seed}; variant ${proposal.variant}; target ${proposal.target.sectionKey}${proposal.target.entityId ? `/${proposal.target.entityId}` : ""}; affected ${proposal.affectedEntityIds.join(", ") || "no spatial entity"}.`,
        transformAcceptedState: createWhatIfAcceptedStateTransform(proposal)
      });
      publish(
        result.studio,
        result.acceptedState,
        `Accepted What-if on branch ${branch.branch.name}.`
      );
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "What-if could not be accepted.");
    }
  };

  const rejectWhatIf = (proposal: WorldWhatIfProposal) => {
    setRejectedWhatIfIds((current) => new Set([...current, proposal.id]));
    setStatus("Rejected What-if preview; the accepted world was not changed.");
  };

  const selectResult = (result: WorldStudioSearchResult) => {
    setPaletteOpen(false);
    setPanel(panelForSearchKind(result.kind));
    if (result.kind === "snapshot") setSnapshotFilter("");
    if (result.kind === "question") {
      setQuestionFilter("all");
      setQuestionSearch("");
    }
    if (["snapshot", "branch", "question", "coherence"].includes(result.kind)) {
      setSearchTarget(result);
    }
    onJumpTo?.(result.sectionKey ?? result.id, result.kind);
    setStatus(`Opened ${result.kind} from global search.`);
  };

  const selectedSnapshot =
    confirm?.type === "restore"
      ? studio.snapshots.find((item) => item.id === confirm.snapshotId)
      : undefined;
  const restorePreview = selectedSnapshot
    ? previewSnapshotRestoreDetails(studio, selectedSnapshot.id, accepted)
    : null;
  const restoreSectionChanges = restorePreview
    ? WORLD_STUDIO_SECTION_KEYS.filter(
        (key) =>
          JSON.stringify(restorePreview.sections[key]) !==
          JSON.stringify(restorePreview.whatWillBeReplaced.acceptedState.summary[key])
      )
    : [];
  const restoreConfigChanges = restorePreview
    ? WORLD_STUDIO_CONFIG_FIELDS.filter(
        (key) =>
          restorePreview.config[key] !== restorePreview.whatWillBeReplaced.acceptedState.config[key]
      )
    : [];
  const restoreCurrentChallengeCount = restorePreview
    ? evaluateCoherence(restorePreview.whatWillBeReplaced.acceptedState).length
    : 0;
  const restoreTargetChallengeCount = restorePreview
    ? evaluateCoherence(restorePreview.acceptedState).length
    : 0;
  const selectedBranch =
    confirm?.type === "switch"
      ? studio.branches.find((item) => item.id === confirm.branchId)
      : undefined;
  const selectedBranchPreview = selectedBranch
    ? previewSnapshotRestoreDetails(studio, selectedBranch.headSnapshotId, accepted)
    : null;
  const activeBranch = studio.branches.find((branch) => branch.id === studio.activeBranchId);
  const openQuestions = countOpenQuestions(studio);
  const openChallenges = countOpenChallenges(studio, challenges);
  const recommendedAction = recommendedStudioAction(spark, openQuestions, openChallenges);

  return (
    <section className="world-studio-workspace" aria-label="World Studio workspace">
      <WorldStudioHeader
        projectName={snapshot.projectName}
        seed={accepted.generation.seed}
        saved={saved}
        onSave={onSave}
        onPortableImport={onPortableImport}
        onOpenCommands={() => setPaletteOpen(true)}
      />

      <div className="world-studio-workspace__shell">
        <WorldStudioNavigation
          panel={panel}
          onSelect={(nextPanel) => {
            setPanel(nextPanel);
            if (nextPanel === "discovery" && !discoveryCard) drawDiscovery();
          }}
        />

        <div
          className="world-studio-workspace__content"
          id="world-studio-main"
          role="region"
          aria-label="World Studio content"
        >
          {panel === "dashboard" ? (
            <WorldStudioDashboardPanel
              accepted={accepted}
              studio={studio}
              saved={saved}
              sparkOpen={Boolean(spark)}
              discoveryOpen={Boolean(discoveryCard)}
              activeBranchName={activeBranch?.name}
              openQuestions={openQuestions}
              openChallenges={openChallenges}
              lastSavedAt={lastSavedAt}
              lastBackupAt={lastBackupAt}
              lastPortableExportAt={lastPortableExportAt}
              recommendedAction={recommendedAction}
              onQuickSpark={openSpark}
              onDiscover={() => {
                setPanel("discovery");
                drawDiscovery();
              }}
              onReviewCoherence={() => setPanel("coherence")}
              onUndo={undo}
              onRedo={redo}
            />
          ) : null}

          {panel === "history" ? (
            <WorldStudioHistoryPanel
              studio={studio}
              snapshotName={snapshotName}
              snapshotDescription={snapshotDescription}
              snapshotFilter={snapshotFilter}
              branchName={branchName}
              branchDescription={branchDescription}
              onBranchNameChange={setBranchName}
              onBranchDescriptionChange={setBranchDescription}
              onSnapshotNameChange={setSnapshotName}
              onSnapshotDescriptionChange={setSnapshotDescription}
              onSnapshotFilterChange={setSnapshotFilter}
              onDuplicateAcceptedState={onDuplicateAcceptedState}
              onCreateSnapshot={createSnapshot}
              onReviewRestore={(snapshotId) => setConfirm({ type: "restore", snapshotId })}
              onRename={(kind, id, name, description) =>
                setRenameTarget({ kind, id, name, description })
              }
              onDeleteSnapshot={removeSnapshot}
              onCreateBranch={createInactiveBranch}
              onReviewSwitch={(branchId) => setConfirm({ type: "switch", branchId })}
              onDeleteBranch={removeBranch}
            />
          ) : null}

          {panel === "spark" ? (
            <section className="studio-panel" aria-labelledby="spark-workspace-heading">
              <div className="studio-panel__heading">
                <div>
                  <h2 id="spark-workspace-heading">World Spark</h2>
                  <p>Lock, edit, and reroll a proposal before a reversible acceptance.</p>
                </div>
              </div>
              {!spark ? (
                <div className="studio-form-row">
                  <label>
                    Emotional tone
                    <input
                      value={sparkAnswers.emotionalTone}
                      onChange={(event) =>
                        setSparkAnswers((current) => ({
                          ...current,
                          emotionalTone: event.target.value
                        }))
                      }
                    />
                  </label>
                  <button type="button" className="button-primary" onClick={openSpark}>
                    Generate Spark
                  </button>
                </div>
              ) : (
                <>
                  <p className="studio-note">
                    Accepting applies the proposal’s reviewed geography, cultures, and mythology
                    changes as one reversible project update.
                  </p>
                  <WorldSparkPanel
                    proposal={spark}
                    onToggleLock={(id, locked) =>
                      setSpark((current) =>
                        current ? setSparkItemLocked(current, id, locked) : current
                      )
                    }
                    onEditItem={(id, text) =>
                      setSpark((current) => (current ? editSparkItem(current, id, text) : current))
                    }
                    onRerollItem={(id) =>
                      setSpark((current) => (current ? rerollSparkItem(current, id) : current))
                    }
                    onRerollUnlocked={() =>
                      setSpark((current) => (current ? rerollUnlockedSparkItems(current) : current))
                    }
                    onAccept={acceptSpark}
                    onCancel={() => {
                      setSpark(null);
                      setStatus("Canceled World Spark without changing the accepted world.");
                    }}
                  />
                </>
              )}
            </section>
          ) : null}

          {panel === "discovery" ? (
            <WorldStudioDiscoveryPanel
              category={discoveryCategory}
              card={discoveryCard}
              draft={discoveryDraft}
              section={discoverySection}
              onCategoryChange={chooseDiscoveryCategory}
              onDraw={drawDiscovery}
              onReset={() => setConfirm({ type: "reset-discovery" })}
              onDraftChange={setDiscoveryDraft}
              onSectionChange={setDiscoverySection}
              onAccept={acceptDiscovery}
              onConvertToQuestion={convertDiscoveryQuestion}
              onDismiss={dismissDiscovery}
            />
          ) : null}

          {panel === "questions" ? (
            <WorldStudioQuestionsPanel
              questions={studio.openQuestions}
              questionTitle={questionTitle}
              questionText={questionText}
              questionFilter={questionFilter}
              questionSearch={questionSearch}
              onQuestionTitleChange={setQuestionTitle}
              onQuestionTextChange={setQuestionText}
              onQuestionFilterChange={setQuestionFilter}
              onQuestionSearchChange={setQuestionSearch}
              onCreateQuestion={addQuestion}
              onToggleResolved={toggleQuestionResolved}
              onDefer={deferQuestion}
              onTogglePriority={toggleQuestionPriority}
              onEdit={editQuestion}
              onDelete={removeQuestion}
            />
          ) : null}

          {panel === "coherence" ? (
            <CoherenceChallengesPanel
              challenges={challenges}
              studio={studio}
              onSetDecision={decideCoherence}
              onCreateQuestion={(challenge: CoherenceChallenge) => {
                try {
                  const result = createOpenQuestion(studio, {
                    title: challenge.title,
                    question: challenge.explanation,
                    linkedSections: challenge.affectedSections,
                    linkedEntityIds: challenge.affectedEntityIds,
                    source: "coherence",
                    sourceId: challenge.id,
                    createdAt: recordedNow()
                  });
                  publish(result.studio, accepted, "Created a question from coherence review.");
                } catch (error) {
                  setStatus(
                    error instanceof Error
                      ? error.message
                      : "Coherence question could not be created."
                  );
                }
              }}
              onJumpToTarget={(challenge) => {
                setPanel("dashboard");
                const entityId = challenge.affectedEntityIds[0];
                const entityKind = entityId
                  ? accepted.spatial.regions.some((entity) => entity.id === entityId)
                    ? "region"
                    : accepted.spatial.settlements.some((entity) => entity.id === entityId)
                      ? "settlement"
                      : accepted.spatial.routes.some((entity) => entity.id === entityId)
                        ? "route"
                        : accepted.spatial.pointsOfInterest.some((entity) => entity.id === entityId)
                          ? "point-of-interest"
                          : undefined
                  : undefined;
                if (entityId && entityKind) {
                  onJumpTo?.(entityId, entityKind);
                } else if (challenge.affectedSections[0]) {
                  onJumpTo?.(challenge.affectedSections[0], "section");
                }
                setStatus("Jumped to the affected accepted content.");
              }}
            />
          ) : null}

          {panel === "ideas" ? (
            <WorldStudioIdeasPanel
              section={ideaSection}
              alternatives={alternatives}
              whatIfs={whatIfs}
              rejectedIdeaIds={rejectedIdeaIds}
              rejectedWhatIfIds={rejectedWhatIfIds}
              baseSnapshotId={activeStudioHead(studio)}
              onSectionChange={setIdeaSection}
              onAcceptAlternative={acceptAlternative}
              onRejectAlternative={rejectAlternative}
              onAcceptWhatIf={acceptWhatIf}
              onRejectWhatIf={rejectWhatIf}
            />
          ) : null}

          {panel === "outputs" ? (
            <WorldStudioOutputsPanel
              projectName={snapshot.projectName}
              accepted={accepted}
              studio={studio}
              challenges={challenges}
              onUpdateSettings={updateOutputSettings}
              onStatus={setStatus}
              onPortableImport={onPortableImport}
              onPortableExport={onPortableExport}
            />
          ) : null}
        </div>
      </div>

      <p className="studio-live-status" role="status" aria-live="polite">
        {status}
      </p>

      {paletteOpen ? (
        <WorldStudioDialog
          labelledBy="world-studio-command-heading"
          onClose={() => setPaletteOpen(false)}
        >
          <div className="studio-command-palette">
            <h2 id="world-studio-command-heading">World Studio commands</h2>
            <label htmlFor={commandInputId}>Search commands and world content</label>
            <input
              data-autofocus
              id={commandInputId}
              role="combobox"
              aria-autocomplete="list"
              aria-controls={`${commandInputId}-results`}
              aria-expanded={searchResults.length > 0}
              aria-activedescendant={
                searchResults[selectedResult]
                  ? `${commandInputId}-result-${selectedResult}`
                  : undefined
              }
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setSelectedResult(0);
              }}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  setSelectedResult((current) =>
                    Math.min(current + 1, Math.max(searchResults.length - 1, 0))
                  );
                }
                if (event.key === "ArrowUp") {
                  event.preventDefault();
                  setSelectedResult((current) => Math.max(current - 1, 0));
                }
                if (event.key === "Enter" && searchResults[selectedResult]) {
                  event.preventDefault();
                  const result = searchResults[selectedResult]!;
                  selectResult(result);
                }
              }}
            />
            <div className="studio-command-list" aria-label="World Studio commands">
              <button
                type="button"
                onClick={() => {
                  onSave();
                  setStatus("Requested local save.");
                  setPaletteOpen(false);
                }}
              >
                Save locally
              </button>
              <button
                type="button"
                onClick={() => {
                  createSnapshot(snapshotName, snapshotDescription);
                  setPaletteOpen(false);
                }}
              >
                Create snapshot
              </button>
              <button
                type="button"
                onClick={() => {
                  setPanel("history");
                  setPaletteOpen(false);
                }}
              >
                Open branches
              </button>
              <button
                type="button"
                onClick={() => {
                  undo();
                  setPaletteOpen(false);
                }}
              >
                Undo project restore
              </button>
              <button
                type="button"
                onClick={() => {
                  redo();
                  setPaletteOpen(false);
                }}
              >
                Redo project restore
              </button>
              <button
                type="button"
                onClick={() => {
                  openSpark();
                  setPaletteOpen(false);
                }}
              >
                Open World Spark
              </button>
              <button
                type="button"
                onClick={() => {
                  setPanel("discovery");
                  drawDiscovery();
                  setPaletteOpen(false);
                }}
              >
                Open Discovery deck
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = studio.openQuestions.find(
                    (question) => question.status !== "resolved"
                  );
                  setPanel("questions");
                  setStatus(
                    next
                      ? `Opened next question: ${next.title}.`
                      : "No unresolved question is available."
                  );
                  setPaletteOpen(false);
                }}
              >
                Open next question
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = challenges.find(
                    (challenge) =>
                      !["resolved", "intentionally-ignored"].includes(
                        studio.coherenceDecisions.find(
                          (decision) => decision.challengeId === challenge.id
                        )?.status ?? "open"
                      )
                  );
                  setPanel("coherence");
                  setStatus(
                    next
                      ? `Opened next coherence challenge: ${next.title}.`
                      : "No open coherence challenge is available."
                  );
                  setPaletteOpen(false);
                }}
              >
                Open next coherence challenge
              </button>
              <button
                type="button"
                onClick={() => {
                  if (onPortableExport) {
                    onPortableExport();
                    setStatus("Requested portable export.");
                  } else {
                    setStatus("Portable export is unavailable in this integration.");
                  }
                  setPaletteOpen(false);
                }}
              >
                Portable export
              </button>
              <button
                type="button"
                onClick={() => {
                  if (onPortableImport) {
                    onPortableImport();
                    setStatus("Requested portable import.");
                  } else {
                    setStatus("Portable import is unavailable in this integration.");
                  }
                  setPaletteOpen(false);
                }}
              >
                Open portable world
              </button>
              <button
                type="button"
                onClick={() => {
                  setPanel("history");
                  setPaletteOpen(false);
                }}
              >
                Open snapshots & branches
              </button>
              <button
                type="button"
                onClick={() => {
                  setPanel("outputs");
                  setPaletteOpen(false);
                }}
              >
                Open outputs
              </button>
            </div>
            {searchResults.length > 0 ? (
              <div
                className="studio-command-list"
                id={`${commandInputId}-results`}
                role="listbox"
                aria-label="Search results"
              >
                {searchResults.map((result, index) => (
                  <button
                    className={
                      index === selectedResult
                        ? "studio-command-result studio-command-result--selected"
                        : "studio-command-result"
                    }
                    id={`${commandInputId}-result-${index}`}
                    role="option"
                    aria-selected={index === selectedResult}
                    type="button"
                    key={`${result.kind}:${result.id}`}
                    onClick={() => selectResult(result)}
                  >
                    {result.title}
                    <small>
                      {result.kind} · {result.excerpt}
                    </small>
                  </button>
                ))}
              </div>
            ) : null}
            <button
              type="button"
              className="button-secondary"
              onClick={() => setPaletteOpen(false)}
            >
              Close
            </button>
          </div>
        </WorldStudioDialog>
      ) : null}

      {renameTarget ? (
        <WorldStudioDialog
          labelledBy="rename-studio-record-heading"
          onClose={() => setRenameTarget(null)}
        >
          <form
            className="studio-confirm-dialog studio-form-stack"
            onSubmit={(event) => {
              event.preventDefault();
              try {
                const next =
                  renameTarget.kind === "snapshot"
                    ? renameSnapshot(
                        studio,
                        renameTarget.id,
                        renameTarget.name,
                        renameTarget.description
                      )
                    : renameBranch(
                        studio,
                        renameTarget.id,
                        renameTarget.name,
                        renameTarget.description
                      );
                publish(
                  next,
                  accepted,
                  `Renamed ${renameTarget.kind} ${renameTarget.name.trim() || "record"}.`
                );
                setRenameTarget(null);
              } catch (error) {
                setStatus(
                  error instanceof Error
                    ? error.message
                    : `${renameTarget.kind} could not be renamed.`
                );
              }
            }}
          >
            <h2 id="rename-studio-record-heading">
              Rename {renameTarget.kind === "snapshot" ? "snapshot" : "branch"}
            </h2>
            <label>
              Name
              <input
                data-autofocus
                value={renameTarget.name}
                onChange={(event) =>
                  setRenameTarget((current) =>
                    current ? { ...current, name: event.target.value } : current
                  )
                }
              />
            </label>
            <label>
              Description
              <textarea
                value={renameTarget.description}
                onChange={(event) =>
                  setRenameTarget((current) =>
                    current ? { ...current, description: event.target.value } : current
                  )
                }
              />
            </label>
            <div className="studio-action-row">
              <button type="submit" className="button-primary">
                Save rename
              </button>
              <button
                type="button"
                className="button-secondary"
                onClick={() => setRenameTarget(null)}
              >
                Cancel
              </button>
            </div>
          </form>
        </WorldStudioDialog>
      ) : null}

      {questionEdit ? (
        <WorldStudioDialog labelledBy="edit-question-heading" onClose={() => setQuestionEdit(null)}>
          <form
            className="studio-confirm-dialog studio-form-stack"
            onSubmit={(event) => {
              event.preventDefault();
              try {
                let next = updateOpenQuestion(studio, questionEdit.id, {
                  title: questionEdit.title,
                  question: questionEdit.question,
                  priority: questionEdit.priority,
                  linkedSections: questionEdit.linkedSections,
                  linkedEntityIds: questionEdit.linkedEntityIds,
                  resolutionNotes: questionEdit.resolutionNotes
                });
                next = setOpenQuestionStatus(
                  next,
                  questionEdit.id,
                  questionEdit.status,
                  recordedNow(),
                  questionEdit.resolutionNotes
                );
                publish(next, accepted, "Updated open question.");
                setQuestionEdit(null);
              } catch (error) {
                setStatus(
                  error instanceof Error ? error.message : "Open question could not be updated."
                );
              }
            }}
          >
            <h2 id="edit-question-heading">Edit open question</h2>
            <label>
              Question title
              <input
                value={questionEdit.title}
                onChange={(event) =>
                  setQuestionEdit((current) =>
                    current ? { ...current, title: event.target.value } : current
                  )
                }
              />
            </label>
            <label>
              Question
              <textarea
                value={questionEdit.question}
                onChange={(event) =>
                  setQuestionEdit((current) =>
                    current ? { ...current, question: event.target.value } : current
                  )
                }
              />
            </label>
            <label>
              Priority
              <select
                value={questionEdit.priority}
                onChange={(event) =>
                  setQuestionEdit((current) =>
                    current
                      ? {
                          ...current,
                          priority: event.target.value as OpenQuestionPriority
                        }
                      : current
                  )
                }
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
            </label>
            <label>
              Status
              <select
                value={questionEdit.status}
                onChange={(event) =>
                  setQuestionEdit((current) =>
                    current
                      ? { ...current, status: event.target.value as OpenQuestionStatus }
                      : current
                  )
                }
              >
                <option value="open">Open</option>
                <option value="in-progress">In progress</option>
                <option value="deferred">Deferred</option>
                <option value="resolved">Resolved</option>
              </select>
            </label>
            <fieldset>
              <legend>Linked sections</legend>
              <div className="studio-action-row">
                {WORLD_STUDIO_SECTION_KEYS.map((sectionKey) => (
                  <label key={sectionKey}>
                    <input
                      type="checkbox"
                      checked={questionEdit.linkedSections.includes(sectionKey)}
                      onChange={(event) =>
                        setQuestionEdit((current) => {
                          if (!current) return current;
                          return {
                            ...current,
                            linkedSections: event.target.checked
                              ? [...current.linkedSections, sectionKey]
                              : current.linkedSections.filter((item) => item !== sectionKey)
                          };
                        })
                      }
                    />
                    {titleCaseStudioValue(sectionKey)}
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend>Linked spatial entities</legend>
              {spatialEntityOptions.length ? (
                <div className="studio-action-row">
                  {spatialEntityOptions.map((entity) => (
                    <label key={entity.id}>
                      <input
                        type="checkbox"
                        checked={questionEdit.linkedEntityIds.includes(entity.id)}
                        onChange={(event) =>
                          setQuestionEdit((current) => {
                            if (!current) return current;
                            return {
                              ...current,
                              linkedEntityIds: event.target.checked
                                ? [...current.linkedEntityIds, entity.id]
                                : current.linkedEntityIds.filter((item) => item !== entity.id)
                            };
                          })
                        }
                      />
                      {entity.name} ({entity.id})
                    </label>
                  ))}
                </div>
              ) : (
                <p>No accepted spatial entities are available to link.</p>
              )}
            </fieldset>
            <label>
              Resolution notes
              <textarea
                value={questionEdit.resolutionNotes}
                onChange={(event) =>
                  setQuestionEdit((current) =>
                    current ? { ...current, resolutionNotes: event.target.value } : current
                  )
                }
              />
            </label>
            <div className="studio-action-row">
              <button type="submit" className="button-primary">
                Save question
              </button>
              <button
                type="button"
                className="button-secondary"
                onClick={() => setQuestionEdit(null)}
              >
                Cancel
              </button>
            </div>
          </form>
        </WorldStudioDialog>
      ) : null}

      {confirm ? (
        <WorldStudioDialog
          labelledBy="world-studio-confirm-heading"
          onClose={() => setConfirm(null)}
        >
          <div className="studio-confirm-dialog">
            <h2 id="world-studio-confirm-heading">
              {confirm.type === "reset-discovery"
                ? "Reset Discovery deck"
                : confirm.type === "switch"
                  ? "Confirm branch switch"
                  : "Confirm restore"}
            </h2>
            {confirm.type === "restore" && restorePreview ? (
              <>
                <p>
                  Restore <strong>{restorePreview.targetSnapshot.name}</strong> and replace the
                  active accepted world?
                </p>
                <dl>
                  <dt>Sections that will change</dt>
                  <dd>
                    {restoreSectionChanges.length
                      ? restoreSectionChanges.map(titleCaseStudioValue).join(", ")
                      : "No accepted section changes"}
                  </dd>
                  <dt>Configuration changes</dt>
                  <dd>
                    {restoreConfigChanges.length
                      ? restoreConfigChanges.map(titleCaseStudioValue).join(", ")
                      : "No configuration changes"}
                  </dd>
                  <dt>Spatial changes</dt>
                  <dd>
                    {spatialSummary(restorePreview.whatWillBeReplaced.acceptedState.spatial)} →{" "}
                    {spatialSummary(restorePreview.spatial)}
                  </dd>
                  <dt>Questions</dt>
                  <dd>
                    {restorePreview.whatWillBeReplaced.creativeState.openQuestions.length} →{" "}
                    {restorePreview.questions.length}
                  </dd>
                  <dt>Coherence challenges</dt>
                  <dd>
                    {restoreCurrentChallengeCount} → {restoreTargetChallengeCount}
                  </dd>
                  <dt>Discovery / coherence decisions</dt>
                  <dd>
                    {restorePreview.whatWillBeReplaced.creativeState.discoveryDecisions.length} /{" "}
                    {restorePreview.whatWillBeReplaced.creativeState.coherenceDecisions.length} →{" "}
                    {restorePreview.decisions.discoveryDecisions.length} /{" "}
                    {restorePreview.decisions.coherenceDecisions.length}
                  </dd>
                  <dt>Branch effect</dt>
                  <dd>
                    {restorePreview.branch.current.name} → {restorePreview.branch.target.name}
                  </dd>
                  <dt>What will be replaced</dt>
                  <dd>
                    {restorePreview.whatWillBeReplaced.snapshotName} (
                    {restorePreview.whatWillBeReplaced.snapshotId})
                  </dd>
                </dl>
              </>
            ) : confirm.type === "switch" && selectedBranch && selectedBranchPreview ? (
              <>
                <p>
                  Switch to <strong>{selectedBranch.name}</strong> at its accepted head snapshot?
                </p>
                <dl>
                  <dt>Head snapshot</dt>
                  <dd>{selectedBranch.headSnapshotId}</dd>
                  <dt>Base snapshot</dt>
                  <dd>{selectedBranch.baseSnapshotId}</dd>
                  <dt>Description</dt>
                  <dd>{selectedBranch.description || "No description"}</dd>
                  <dt>Sections that differ</dt>
                  <dd>
                    {WORLD_STUDIO_SECTION_KEYS.filter(
                      (key) =>
                        JSON.stringify(selectedBranchPreview.sections[key]) !==
                        JSON.stringify(
                          selectedBranchPreview.whatWillBeReplaced.acceptedState.summary[key]
                        )
                    )
                      .map(titleCaseStudioValue)
                      .join(", ") || "No accepted section changes"}
                  </dd>
                  <dt>Spatial effect</dt>
                  <dd>
                    {spatialSummary(selectedBranchPreview.whatWillBeReplaced.acceptedState.spatial)}{" "}
                    → {spatialSummary(selectedBranchPreview.spatial)}
                  </dd>
                  <dt>Questions</dt>
                  <dd>
                    {selectedBranchPreview.whatWillBeReplaced.creativeState.openQuestions.length} →{" "}
                    {selectedBranchPreview.questions.length}
                  </dd>
                </dl>
              </>
            ) : (
              <p>
                Resetting allows previously reviewed Discovery prompts to appear again. It does not
                change accepted world text.
              </p>
            )}
            <div className="studio-action-row">
              <button type="button" className="button-secondary" onClick={() => setConfirm(null)}>
                Cancel
              </button>
              <button
                data-autofocus
                type="button"
                className="button-primary"
                onClick={() => {
                  if (confirm.type === "reset-discovery") {
                    publish(
                      clearProjectRedo({
                        ...studio,
                        dismissedDiscoveryCardIds: [],
                        discoveryDecisions: []
                      }),
                      accepted,
                      "Reset Discovery deck."
                    );
                    setDiscoveryCard(null);
                    setDiscoveryDraft("");
                    setDiscoveryCursors({});
                  } else if (confirm.type === "restore" && selectedSnapshot) {
                    try {
                      const checkpoint = createNamedSnapshot(studio, accepted, {
                        name: `Before restoring ${selectedSnapshot.name}`,
                        description: "Automatic checkpoint created before snapshot restore.",
                        reason: "before-snapshot-restore",
                        createdAt: recordedNow()
                      });
                      const result = restoreSnapshot(
                        checkpoint,
                        activeStudioHead(checkpoint),
                        selectedSnapshot.id,
                        recordedNow()
                      );
                      publish(
                        result.studio,
                        result.acceptedState,
                        `Restored ${selectedSnapshot.name}.`
                      );
                    } catch (error) {
                      setStatus(
                        error instanceof Error
                          ? error.message
                          : "Snapshot restore could not complete."
                      );
                    }
                  } else if (confirm.type === "switch" && selectedBranch) {
                    try {
                      const checkpoint = createNamedSnapshot(studio, accepted, {
                        name: `Before restoring ${selectedBranch.name} branch`,
                        description: "Automatic checkpoint created before branch switch.",
                        reason: "before-branch-restore",
                        createdAt: recordedNow()
                      });
                      const result = switchBranch(
                        checkpoint,
                        activeStudioHead(checkpoint),
                        selectedBranch.id,
                        recordedNow()
                      );
                      publish(
                        result.studio,
                        result.acceptedState,
                        `Switched to ${selectedBranch.name}.`
                      );
                    } catch (error) {
                      setStatus(
                        error instanceof Error ? error.message : "Branch switch could not complete."
                      );
                    }
                  }
                  setConfirm(null);
                }}
              >
                {confirm.type === "reset-discovery"
                  ? "Reset deck"
                  : confirm.type === "switch"
                    ? "Confirm switch"
                    : "Confirm restore"}
              </button>
            </div>
          </div>
        </WorldStudioDialog>
      ) : null}
    </section>
  );
}
