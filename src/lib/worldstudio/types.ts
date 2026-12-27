import type {
  GenerationMetadata,
  PlanetConfig,
  WorldAssetBinding,
  WorldSectionKey,
  WorldSpatial,
  WorldSummary
} from "../worldgen/schema";

export const WORLD_STUDIO_SCHEMA_VERSION = 1 as const;

/**
 * History is stored in browser-local JSON alongside the accepted world, so
 * each collection has a deliberate, conservative upper bound. Mutators and
 * runtime validation must both enforce these limits; imports are rejected
 * rather than silently truncating a project's history.
 */
export const WORLD_STUDIO_LIMITS = {
  maxSnapshots: 100,
  maxBranches: 32,
  maxRestoreEntries: 100,
  maxSparkHistory: 100,
  maxDiscoveryDecisions: 500,
  maxDismissedDiscoveryCards: 500,
  maxOpenQuestions: 500,
  maxCoherenceDecisions: 500,
  maxSparkItems: 64,
  maxTextLength: 10_000,
  maxNameLength: 100,
  maxDescriptionLength: 1_000
} as const;

export type WorldAcceptedState = {
  projectName: string;
  config: PlanetConfig;
  generation: GenerationMetadata;
  summary: WorldSummary;
  spatial: WorldSpatial;
  assetBindings: WorldAssetBinding[];
};

export type WorldSnapshotReason =
  | "manual"
  | "before-snapshot-restore"
  | "before-import-replacement"
  | "before-world-regeneration"
  | "before-spark-accept"
  | "before-what-if-accept"
  | "before-spatial-reset"
  | "before-branch-restore"
  | "spark-accept"
  | "what-if-accept"
  | "migration";

export type WorldSnapshotRecord = {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  reason: WorldSnapshotReason;
  branchId: string;
  parentSnapshotId?: string;
  state: WorldAcceptedState;
  creativeState: WorldStudioCreativeState;
};

export type WorldBranchRecord = {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  parentBranchId?: string;
  baseSnapshotId: string;
  headSnapshotId: string;
  isMain: boolean;
};

export type ProjectRestoreEntry = {
  id: string;
  action: "snapshot-restore" | "branch-switch" | "import-replacement" | "world-transform";
  createdAt: string;
  fromBranchId: string;
  toBranchId: string;
  fromSnapshotId: string;
  toSnapshotId: string;
};

export type WorldSparkMode = "quick" | "guided" | "blank";

export type WorldSparkAnswers = {
  medium: "novel" | "tabletop" | "video-game" | "simulation" | "pure-exploration";
  emotionalTone: string;
  strangeness: number;
  requiredTruths: string;
  excludedConcepts: string;
};

export type WorldSparkItemKind =
  | "premise"
  | "world-rule"
  | "iconic-location"
  | "central-conflict"
  | "cultural-tension"
  | "mystery";

export type WorldSparkItem = {
  id: string;
  kind: WorldSparkItemKind;
  text: string;
  variant: number;
  locked: boolean;
  edited: boolean;
  /** Optional for v4 compatibility; records generated candidates already shown. */
  rerollHistory?: string[];
};

export type WorldSparkProposal = {
  id: string;
  mode: WorldSparkMode;
  seed: string;
  answers: WorldSparkAnswers;
  items: WorldSparkItem[];
};

export type DiscoveryCategory =
  | "hidden-cost"
  | "local-custom"
  | "historical-lie"
  | "dangerous-resource"
  | "forbidden-place"
  | "ordinary-profession"
  | "ecological-dependency"
  | "religious-dispute"
  | "infrastructure-problem"
  | "technological-limitation";

export type DiscoveryCard = {
  id: string;
  category: DiscoveryCategory;
  title: string;
  prompt: string;
  linkedSections: WorldSectionKey[];
  variant: number;
};

export type DiscoveryDecision = {
  cardId: string;
  status: "accepted" | "dismissed" | "converted-to-question";
  acceptedText?: string;
  targetSection?: WorldSectionKey;
  decidedAt: string;
};

export type OpenQuestionPriority = "low" | "medium" | "high" | "critical";
export type OpenQuestionStatus = "open" | "in-progress" | "resolved" | "deferred";

export type OpenQuestion = {
  id: string;
  title: string;
  question: string;
  status: OpenQuestionStatus;
  priority: OpenQuestionPriority;
  linkedSections: WorldSectionKey[];
  linkedEntityIds: string[];
  source: "manual" | "spark" | "discovery" | "coherence" | "import";
  sourceId?: string;
  createdAt: string;
  resolvedAt?: string;
  resolutionNotes: string;
};

export type CoherenceCategory =
  | "climate-geography"
  | "technology-infrastructure"
  | "population-resources"
  | "magic-institutions"
  | "species-habitat"
  | "history-politics";

export type CoherenceClassification =
  | "contradiction"
  | "likely-gap"
  | "creative-tension"
  | "intentional-exception-candidate";

export type CoherenceSeverity = "info" | "warning" | "high";

export type CoherenceChallenge = {
  id: string;
  ruleId: string;
  ruleVersion: number;
  category: CoherenceCategory;
  classification: CoherenceClassification;
  severity: CoherenceSeverity;
  title: string;
  explanation: string;
  affectedSections: WorldSectionKey[];
  affectedEntityIds: string[];
  evidence: string[];
  suggestedResolutions: string[];
};

export type CoherenceDecisionStatus =
  | "open"
  | "acknowledged"
  | "deferred"
  | "intentionally-ignored"
  | "resolved";

export type CoherenceDecision = {
  challengeId: string;
  status: CoherenceDecisionStatus;
  explanation: string;
  updatedAt: string;
};

export type WorldOutputProfile =
  | "writer-bible"
  | "gm-packet"
  | "game-design-brief"
  | "one-page-pitch";

export type WorldOutputProfileSettings = {
  defaultProfile: WorldOutputProfile;
  includeResolvedQuestions: boolean;
  includeCoherenceNotes: boolean;
  playerSafe: boolean;
  gmHiddenSectionKeys: WorldSectionKey[];
};

export const DEFAULT_WORLD_OUTPUT_PROFILE_SETTINGS: WorldOutputProfileSettings = {
  defaultProfile: "writer-bible",
  includeResolvedQuestions: false,
  includeCoherenceNotes: true,
  playerSafe: false,
  gmHiddenSectionKeys: []
};

/**
 * Accepted creative metadata that travels with a full-project snapshot. The
 * graph itself (snapshots, branches, and restore stacks) is intentionally not
 * nested here, preventing recursive history payloads.
 */
export type WorldStudioCreativeState = {
  sparkHistory: WorldSparkProposal[];
  discoveryDecisions: DiscoveryDecision[];
  dismissedDiscoveryCardIds: string[];
  openQuestions: OpenQuestion[];
  coherenceDecisions: CoherenceDecision[];
  outputProfileSettings: WorldOutputProfileSettings;
};

export function createEmptyWorldStudioCreativeState(): WorldStudioCreativeState {
  return {
    sparkHistory: [],
    discoveryDecisions: [],
    dismissedDiscoveryCardIds: [],
    openQuestions: [],
    coherenceDecisions: [],
    outputProfileSettings: {
      ...DEFAULT_WORLD_OUTPUT_PROFILE_SETTINGS,
      gmHiddenSectionKeys: [...DEFAULT_WORLD_OUTPUT_PROFILE_SETTINGS.gmHiddenSectionKeys]
    }
  };
}

export type WorldStudioState = {
  schemaVersion: typeof WORLD_STUDIO_SCHEMA_VERSION;
  activeBranchId: string;
  snapshots: WorldSnapshotRecord[];
  branches: WorldBranchRecord[];
  undoStack: ProjectRestoreEntry[];
  redoStack: ProjectRestoreEntry[];
  sparkHistory: WorldSparkProposal[];
  discoveryDecisions: DiscoveryDecision[];
  dismissedDiscoveryCardIds: string[];
  openQuestions: OpenQuestion[];
  coherenceDecisions: CoherenceDecision[];
  outputProfileSettings: WorldOutputProfileSettings;
};
