import { validatePlanetConfig } from "../validation";
import {
  WORLD_SCHEMA_VERSION,
  WORLD_SECTION_KEYS,
  type PlanetConfig,
  type WorldProjectLineage,
  type WorldSection,
  type WorldSectionKey,
  type WorldSectionRevision,
  type WorldSummary
} from "../worldgen/schema";
import { isWorldAssetBindings, validateWorldSpatial } from "../worldgen/spatialValidation";
import { createStudioId } from "./ids";
import {
  WORLD_STUDIO_LIMITS,
  WORLD_STUDIO_SCHEMA_VERSION,
  createEmptyWorldStudioCreativeState,
  type WorldAcceptedState,
  type WorldStudioState
} from "./types";

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const MAX_ACCEPTED_TEXT_LENGTH = 1_000_000;
const MAX_SECTION_HISTORY = 10_000;
const MAX_SEED_LENGTH = 1_000;

const SECTION_ORIGINS = ["generated", "edited", "imported"] as const;
const SECTION_REVISION_REASONS = ["manual-edit", "regeneration", "restore", "import"] as const;
const SNAPSHOT_REASONS = [
  "manual",
  "before-snapshot-restore",
  "before-import-replacement",
  "before-world-regeneration",
  "before-spark-accept",
  "before-what-if-accept",
  "before-spatial-reset",
  "before-branch-restore",
  "spark-accept",
  "what-if-accept",
  "migration"
] as const;
const RESTORE_ACTIONS = [
  "snapshot-restore",
  "branch-switch",
  "import-replacement",
  "world-transform"
] as const;
const SPARK_MODES = ["quick", "guided", "blank"] as const;
const SPARK_MEDIA = ["novel", "tabletop", "video-game", "simulation", "pure-exploration"] as const;
const SPARK_ITEM_KINDS = [
  "premise",
  "world-rule",
  "iconic-location",
  "central-conflict",
  "cultural-tension",
  "mystery"
] as const;
const DISCOVERY_STATUSES = ["accepted", "dismissed", "converted-to-question"] as const;
const QUESTION_PRIORITIES = ["low", "medium", "high", "critical"] as const;
const QUESTION_STATUSES = ["open", "in-progress", "resolved", "deferred"] as const;
const QUESTION_SOURCES = ["manual", "spark", "discovery", "coherence", "import"] as const;
const COHERENCE_STATUSES = [
  "open",
  "acknowledged",
  "deferred",
  "intentionally-ignored",
  "resolved"
] as const;
const OUTPUT_PROFILES = [
  "writer-bible",
  "gm-packet",
  "game-design-brief",
  "one-page-pitch"
] as const;

export type WorldAcceptedStateValidationResult =
  | { ok: true; value: WorldAcceptedState }
  | { ok: false; errors: string[] };

export type WorldStudioValidationResult =
  | { ok: true; value: WorldStudioState }
  | { ok: false; errors: string[] };

export type WorldProjectLineageValidationResult =
  | { ok: true; value: WorldProjectLineage }
  | { ok: false; errors: string[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(value).every((key) => allowed.includes(key));
}

function isOneOf<const Values extends readonly string[]>(
  value: unknown,
  values: Values
): value is Values[number] {
  return typeof value === "string" && values.includes(value as Values[number]);
}

function isBoundedString(value: unknown, maximum: number, allowEmpty = false): value is string {
  return (
    typeof value === "string" && value.length <= maximum && (allowEmpty || value.trim().length > 0)
  );
}

function isIdentifier(value: unknown): value is string {
  return typeof value === "string" && ID_PATTERN.test(value);
}

function timestampEpoch(value: unknown): number | null {
  if (
    typeof value !== "string" ||
    value.length > 64 ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
  ) {
    return null;
  }
  const epoch = Date.parse(value);
  return Number.isFinite(epoch) && new Date(epoch).toISOString() === value ? epoch : null;
}

function isTimestamp(value: unknown): value is string {
  return timestampEpoch(value) !== null;
}

function isFiniteIntegerInRange(value: unknown, minimum: number, maximum: number): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isFinite(value) &&
    value >= minimum &&
    value <= maximum
  );
}

function isFiniteNumberInRange(value: unknown, minimum: number, maximum: number): value is number {
  return (
    typeof value === "number" && Number.isFinite(value) && value >= minimum && value <= maximum
  );
}

function validatePlanetConfigValue(
  value: unknown,
  errors: string[],
  path: string
): value is PlanetConfig {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, [
      "name",
      "genre",
      "tone",
      "magicLevel",
      "techLevel",
      "weirdness",
      "themes",
      "constraints"
    ]) ||
    !isBoundedString(value.name, 100) ||
    !isBoundedString(value.genre, 100) ||
    !isBoundedString(value.tone, 200, true) ||
    !isFiniteNumberInRange(value.magicLevel, 0, 10) ||
    !isFiniteNumberInRange(value.techLevel, 0, 10) ||
    !isFiniteNumberInRange(value.weirdness, 0, 10) ||
    !isBoundedString(value.themes, 1_000, true) ||
    !isBoundedString(value.constraints, 1_000, true) ||
    !validatePlanetConfig(value as PlanetConfig).isValid
  ) {
    errors.push(`${path} is invalid.`);
    return false;
  }

  return true;
}

function validateSectionRevision(
  value: unknown,
  errors: string[],
  path: string
): value is WorldSectionRevision {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, [
      "id",
      "text",
      "origin",
      "generationSeed",
      "generationVariant",
      "reason"
    ]) ||
    !isIdentifier(value.id) ||
    !isBoundedString(value.text, MAX_ACCEPTED_TEXT_LENGTH, true) ||
    !isOneOf(value.origin, SECTION_ORIGINS) ||
    !isBoundedString(value.generationSeed, MAX_SEED_LENGTH) ||
    !isFiniteIntegerInRange(value.generationVariant, 0, Number.MAX_SAFE_INTEGER) ||
    !isOneOf(value.reason, SECTION_REVISION_REASONS)
  ) {
    errors.push(`${path} is invalid.`);
    return false;
  }

  return true;
}

function validateWorldSection(
  value: unknown,
  expectedKey: WorldSectionKey,
  errors: string[],
  path: string
): value is WorldSection {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, [
      "key",
      "text",
      "origin",
      "generationSeed",
      "generationVariant",
      "revision",
      "history"
    ]) ||
    value.key !== expectedKey ||
    !isBoundedString(value.text, MAX_ACCEPTED_TEXT_LENGTH, true) ||
    !isOneOf(value.origin, SECTION_ORIGINS) ||
    !isBoundedString(value.generationSeed, MAX_SEED_LENGTH) ||
    !isFiniteIntegerInRange(value.generationVariant, 0, Number.MAX_SAFE_INTEGER) ||
    !isFiniteIntegerInRange(value.revision, 0, MAX_SECTION_HISTORY) ||
    !Array.isArray(value.history) ||
    value.history.length > MAX_SECTION_HISTORY
  ) {
    errors.push(`${path} is invalid.`);
    return false;
  }

  const revisionIds = new Set<string>();
  value.history.forEach((revision, index) => {
    if (!validateSectionRevision(revision, errors, `${path}.history[${index}]`)) {
      return;
    }
    if (revisionIds.has(revision.id)) {
      errors.push(`${path}.history contains duplicate revision id ${revision.id}.`);
      return;
    }
    revisionIds.add(revision.id);
  });

  if (value.revision !== value.history.length) {
    errors.push(`${path}.revision must equal its accepted history length.`);
    return false;
  }

  return true;
}

function validateWorldSummary(
  value: unknown,
  errors: string[],
  path: string
): value is WorldSummary {
  if (!isRecord(value) || !hasOnlyKeys(value, WORLD_SECTION_KEYS)) {
    errors.push(`${path} must contain exactly the six supported world sections.`);
    return false;
  }

  let valid = true;
  for (const key of WORLD_SECTION_KEYS) {
    if (!validateWorldSection(value[key], key, errors, `${path}.${key}`)) {
      valid = false;
    }
  }
  return valid;
}

export function validateWorldAcceptedState(value: unknown): WorldAcceptedStateValidationResult {
  const errors: string[] = [];
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, [
      "projectName",
      "config",
      "generation",
      "summary",
      "spatial",
      "assetBindings"
    ])
  ) {
    return { ok: false, errors: ["accepted state contains unsupported fields."] };
  }

  if (!isBoundedString(value.projectName, 100)) {
    errors.push("accepted state projectName is invalid.");
  }
  validatePlanetConfigValue(value.config, errors, "accepted state config");
  if (
    !isRecord(value.generation) ||
    !hasOnlyKeys(value.generation, ["seed", "schemaVersion"]) ||
    !isBoundedString(value.generation.seed, MAX_SEED_LENGTH) ||
    value.generation.schemaVersion !== WORLD_SCHEMA_VERSION
  ) {
    errors.push("accepted state generation metadata is invalid or unsupported.");
  }
  validateWorldSummary(value.summary, errors, "accepted state summary");

  const spatial = validateWorldSpatial(value.spatial);
  if (!spatial.ok) {
    errors.push(...spatial.errors.map((error) => `accepted state ${error}`));
  }
  if (!isWorldAssetBindings(value.assetBindings)) {
    errors.push("accepted state assetBindings are invalid.");
  }

  return errors.length === 0
    ? { ok: true, value: value as unknown as WorldAcceptedState }
    : { ok: false, errors: [...new Set(errors)] };
}

function entityIdsFor(state: WorldAcceptedState): Set<string> {
  return new Set([
    ...state.spatial.regions.map((entry) => entry.id),
    ...state.spatial.settlements.map((entry) => entry.id),
    ...state.spatial.routes.map((entry) => entry.id),
    ...state.spatial.pointsOfInterest.map((entry) => entry.id)
  ]);
}

function validateOutputProfileSettings(value: unknown, errors: string[], path: string): boolean {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, [
      "defaultProfile",
      "includeResolvedQuestions",
      "includeCoherenceNotes",
      "playerSafe",
      "gmHiddenSectionKeys"
    ]) ||
    !isOneOf(value.defaultProfile, OUTPUT_PROFILES) ||
    typeof value.includeResolvedQuestions !== "boolean" ||
    typeof value.includeCoherenceNotes !== "boolean" ||
    typeof value.playerSafe !== "boolean" ||
    !Array.isArray(value.gmHiddenSectionKeys)
  ) {
    errors.push(`${path} is invalid.`);
    return false;
  }

  const hiddenKeys = new Set<WorldSectionKey>();
  value.gmHiddenSectionKeys.forEach((key, index) => {
    if (
      !WORLD_SECTION_KEYS.includes(key as WorldSectionKey) ||
      hiddenKeys.has(key as WorldSectionKey)
    ) {
      errors.push(`${path}.gmHiddenSectionKeys[${index}] is invalid or duplicated.`);
      return;
    }
    hiddenKeys.add(key as WorldSectionKey);
  });
  return true;
}

function validateSparkProposal(value: unknown, errors: string[], path: string): boolean {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, ["id", "mode", "seed", "answers", "items"]) ||
    !isIdentifier(value.id) ||
    !isOneOf(value.mode, SPARK_MODES) ||
    !isBoundedString(value.seed, MAX_SEED_LENGTH) ||
    !isRecord(value.answers) ||
    !hasOnlyKeys(value.answers, [
      "medium",
      "emotionalTone",
      "strangeness",
      "requiredTruths",
      "excludedConcepts"
    ]) ||
    !isOneOf(value.answers.medium, SPARK_MEDIA) ||
    !isBoundedString(value.answers.emotionalTone, WORLD_STUDIO_LIMITS.maxTextLength, true) ||
    !isFiniteNumberInRange(value.answers.strangeness, 0, 10) ||
    !isBoundedString(value.answers.requiredTruths, WORLD_STUDIO_LIMITS.maxTextLength, true) ||
    !isBoundedString(value.answers.excludedConcepts, WORLD_STUDIO_LIMITS.maxTextLength, true) ||
    !Array.isArray(value.items) ||
    value.items.length === 0 ||
    value.items.length > WORLD_STUDIO_LIMITS.maxSparkItems
  ) {
    errors.push(`${path} is invalid.`);
    return false;
  }

  const itemIds = new Set<string>();
  let valid = true;
  value.items.forEach((item, index) => {
    if (
      !isRecord(item) ||
      !hasOnlyKeys(item, ["id", "kind", "text", "variant", "locked", "edited", "rerollHistory"]) ||
      !isIdentifier(item.id) ||
      !isOneOf(item.kind, SPARK_ITEM_KINDS) ||
      !isBoundedString(item.text, WORLD_STUDIO_LIMITS.maxTextLength) ||
      !isFiniteIntegerInRange(item.variant, 0, Number.MAX_SAFE_INTEGER) ||
      typeof item.locked !== "boolean" ||
      typeof item.edited !== "boolean" ||
      (item.rerollHistory !== undefined &&
        (!Array.isArray(item.rerollHistory) ||
          item.rerollHistory.length > WORLD_STUDIO_LIMITS.maxSparkItems ||
          item.rerollHistory.some(
            (text) => !isBoundedString(text, WORLD_STUDIO_LIMITS.maxTextLength)
          ) ||
          new Set(item.rerollHistory).size !== item.rerollHistory.length))
    ) {
      errors.push(`${path}.items[${index}] is invalid.`);
      valid = false;
      return;
    }
    if (itemIds.has(item.id)) {
      errors.push(`${path}.items contains duplicate Spark item id ${item.id}.`);
      valid = false;
      return;
    }
    itemIds.add(item.id);
  });
  return valid;
}

function validateDiscoveryDecision(value: unknown, errors: string[], path: string): boolean {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, ["cardId", "status", "acceptedText", "targetSection", "decidedAt"]) ||
    !isIdentifier(value.cardId) ||
    !isOneOf(value.status, DISCOVERY_STATUSES) ||
    !isTimestamp(value.decidedAt)
  ) {
    errors.push(`${path} is invalid.`);
    return false;
  }

  if (value.status === "accepted") {
    if (
      !isBoundedString(value.acceptedText, WORLD_STUDIO_LIMITS.maxTextLength) ||
      !WORLD_SECTION_KEYS.includes(value.targetSection as WorldSectionKey)
    ) {
      errors.push(`${path} must retain accepted text and a target section.`);
      return false;
    }
  } else if (value.acceptedText !== undefined || value.targetSection !== undefined) {
    errors.push(`${path} may only contain accepted text and a target section when accepted.`);
    return false;
  }
  return true;
}

function validateOpenQuestion(
  value: unknown,
  entityIds: ReadonlySet<string>,
  errors: string[],
  path: string
): boolean {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, [
      "id",
      "title",
      "question",
      "status",
      "priority",
      "linkedSections",
      "linkedEntityIds",
      "source",
      "sourceId",
      "createdAt",
      "resolvedAt",
      "resolutionNotes"
    ]) ||
    !isIdentifier(value.id) ||
    !isBoundedString(value.title, WORLD_STUDIO_LIMITS.maxNameLength) ||
    !isBoundedString(value.question, WORLD_STUDIO_LIMITS.maxTextLength) ||
    !isOneOf(value.status, QUESTION_STATUSES) ||
    !isOneOf(value.priority, QUESTION_PRIORITIES) ||
    !Array.isArray(value.linkedSections) ||
    !Array.isArray(value.linkedEntityIds) ||
    !isOneOf(value.source, QUESTION_SOURCES) ||
    !isTimestamp(value.createdAt) ||
    !isBoundedString(value.resolutionNotes, WORLD_STUDIO_LIMITS.maxTextLength, true)
  ) {
    errors.push(`${path} is invalid.`);
    return false;
  }

  const sectionKeys = new Set<WorldSectionKey>();
  value.linkedSections.forEach((key, index) => {
    if (
      !WORLD_SECTION_KEYS.includes(key as WorldSectionKey) ||
      sectionKeys.has(key as WorldSectionKey)
    ) {
      errors.push(`${path}.linkedSections[${index}] is invalid or duplicated.`);
      return;
    }
    sectionKeys.add(key as WorldSectionKey);
  });

  const linkedEntityIds = new Set<string>();
  value.linkedEntityIds.forEach((entityId, index) => {
    if (!isIdentifier(entityId) || linkedEntityIds.has(entityId) || !entityIds.has(entityId)) {
      errors.push(`${path}.linkedEntityIds[${index}] does not reference a current spatial entity.`);
      return;
    }
    linkedEntityIds.add(entityId);
  });

  if (value.source === "manual") {
    if (value.sourceId !== undefined && !isIdentifier(value.sourceId)) {
      errors.push(`${path}.sourceId is invalid.`);
    }
  } else if (!isIdentifier(value.sourceId)) {
    errors.push(`${path}.sourceId is required for non-manual questions.`);
  }

  if (value.status === "resolved") {
    const resolvedAt = timestampEpoch(value.resolvedAt);
    const createdAt = timestampEpoch(value.createdAt);
    if (resolvedAt === null) {
      errors.push(`${path}.resolvedAt is required for resolved questions.`);
    } else if (createdAt !== null && resolvedAt < createdAt) {
      errors.push(`${path}.resolvedAt may not be earlier than createdAt.`);
    }
  } else if (value.resolvedAt !== undefined) {
    errors.push(`${path}.resolvedAt is only valid for resolved questions.`);
  }
  return true;
}

function validateCoherenceDecision(value: unknown, errors: string[], path: string): boolean {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, ["challengeId", "status", "explanation", "updatedAt"]) ||
    !isIdentifier(value.challengeId) ||
    !isOneOf(value.status, COHERENCE_STATUSES) ||
    !isBoundedString(value.explanation, WORLD_STUDIO_LIMITS.maxTextLength, true) ||
    !isTimestamp(value.updatedAt)
  ) {
    errors.push(`${path} is invalid.`);
    return false;
  }
  if (value.status === "intentionally-ignored" && value.explanation.trim().length === 0) {
    errors.push(`${path}.explanation is required for an intentional exception.`);
    return false;
  }
  return true;
}

function validateCreativeState(
  value: Record<string, unknown>,
  acceptedState: WorldAcceptedState,
  errors: string[],
  path: string,
  requireExactKeys: boolean
): void {
  const creativeKeys = [
    "sparkHistory",
    "discoveryDecisions",
    "dismissedDiscoveryCardIds",
    "openQuestions",
    "coherenceDecisions",
    "outputProfileSettings"
  ];
  if (requireExactKeys && !hasOnlyKeys(value, creativeKeys)) {
    errors.push(`${path} contains unsupported fields.`);
  }

  if (
    !Array.isArray(value.sparkHistory) ||
    value.sparkHistory.length > WORLD_STUDIO_LIMITS.maxSparkHistory
  ) {
    errors.push(`${path}.sparkHistory is invalid or exceeds the supported limit.`);
  } else {
    const proposalIds = new Set<string>();
    value.sparkHistory.forEach((proposal, index) => {
      validateSparkProposal(proposal, errors, `${path}.sparkHistory[${index}]`);
      if (isRecord(proposal) && isIdentifier(proposal.id)) {
        if (proposalIds.has(proposal.id)) {
          errors.push(`${path}.sparkHistory contains duplicate proposal id ${proposal.id}.`);
        }
        proposalIds.add(proposal.id);
      }
    });
  }

  const discoveryStatuses = new Map<string, string>();
  if (
    !Array.isArray(value.discoveryDecisions) ||
    value.discoveryDecisions.length > WORLD_STUDIO_LIMITS.maxDiscoveryDecisions
  ) {
    errors.push(`${path}.discoveryDecisions is invalid or exceeds the supported limit.`);
  } else {
    value.discoveryDecisions.forEach((decision, index) => {
      validateDiscoveryDecision(decision, errors, `${path}.discoveryDecisions[${index}]`);
      if (
        isRecord(decision) &&
        isIdentifier(decision.cardId) &&
        typeof decision.status === "string"
      ) {
        if (discoveryStatuses.has(decision.cardId)) {
          errors.push(`${path}.discoveryDecisions contains duplicate card id ${decision.cardId}.`);
        }
        discoveryStatuses.set(decision.cardId, decision.status);
      }
    });
  }

  if (
    !Array.isArray(value.dismissedDiscoveryCardIds) ||
    value.dismissedDiscoveryCardIds.length > WORLD_STUDIO_LIMITS.maxDismissedDiscoveryCards
  ) {
    errors.push(`${path}.dismissedDiscoveryCardIds is invalid or exceeds the supported limit.`);
  } else {
    const dismissedIds = new Set<string>();
    value.dismissedDiscoveryCardIds.forEach((cardId, index) => {
      if (
        !isIdentifier(cardId) ||
        dismissedIds.has(cardId) ||
        discoveryStatuses.get(cardId) !== "dismissed"
      ) {
        errors.push(`${path}.dismissedDiscoveryCardIds[${index}] is invalid or inconsistent.`);
        return;
      }
      dismissedIds.add(cardId);
    });
    discoveryStatuses.forEach((status, cardId) => {
      if (status === "dismissed" && !dismissedIds.has(cardId)) {
        errors.push(`${path}.dismissedDiscoveryCardIds must include dismissed card ${cardId}.`);
      }
    });
  }

  if (
    !Array.isArray(value.openQuestions) ||
    value.openQuestions.length > WORLD_STUDIO_LIMITS.maxOpenQuestions
  ) {
    errors.push(`${path}.openQuestions is invalid or exceeds the supported limit.`);
  } else {
    const questionIds = new Set<string>();
    const entityIds = entityIdsFor(acceptedState);
    value.openQuestions.forEach((question, index) => {
      validateOpenQuestion(question, entityIds, errors, `${path}.openQuestions[${index}]`);
      if (isRecord(question) && isIdentifier(question.id)) {
        if (questionIds.has(question.id)) {
          errors.push(`${path}.openQuestions contains duplicate question id ${question.id}.`);
        }
        questionIds.add(question.id);
      }
    });
  }

  if (
    !Array.isArray(value.coherenceDecisions) ||
    value.coherenceDecisions.length > WORLD_STUDIO_LIMITS.maxCoherenceDecisions
  ) {
    errors.push(`${path}.coherenceDecisions is invalid or exceeds the supported limit.`);
  } else {
    const challengeIds = new Set<string>();
    value.coherenceDecisions.forEach((decision, index) => {
      validateCoherenceDecision(decision, errors, `${path}.coherenceDecisions[${index}]`);
      if (isRecord(decision) && isIdentifier(decision.challengeId)) {
        if (challengeIds.has(decision.challengeId)) {
          errors.push(
            `${path}.coherenceDecisions contains duplicate challenge id ${decision.challengeId}.`
          );
        }
        challengeIds.add(decision.challengeId);
      }
    });
  }

  validateOutputProfileSettings(
    value.outputProfileSettings,
    errors,
    `${path}.outputProfileSettings`
  );
}

type SnapshotReference = {
  id: string;
  parentSnapshotId?: string;
  branchId: string;
};

type BranchReference = {
  id: string;
  parentBranchId?: string;
  baseSnapshotId: string;
  headSnapshotId: string;
  isMain: boolean;
};

type RestoreReference = {
  id: string;
  fromBranchId: string;
  toBranchId: string;
  fromSnapshotId: string;
  toSnapshotId: string;
};

function validateSnapshotRecord(
  value: unknown,
  errors: string[],
  path: string
): SnapshotReference | null {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, [
      "id",
      "name",
      "description",
      "createdAt",
      "reason",
      "branchId",
      "parentSnapshotId",
      "state",
      "creativeState"
    ]) ||
    !isIdentifier(value.id) ||
    !isBoundedString(value.name, WORLD_STUDIO_LIMITS.maxNameLength) ||
    !isBoundedString(value.description, WORLD_STUDIO_LIMITS.maxDescriptionLength, true) ||
    !isTimestamp(value.createdAt) ||
    !isOneOf(value.reason, SNAPSHOT_REASONS) ||
    !isIdentifier(value.branchId) ||
    (value.parentSnapshotId !== undefined && !isIdentifier(value.parentSnapshotId))
  ) {
    errors.push(`${path} is invalid.`);
    return null;
  }

  const accepted = validateWorldAcceptedState(value.state);
  if (!accepted.ok) {
    errors.push(...accepted.errors.map((error) => `${path}.state ${error}`));
  }
  if (!isRecord(value.creativeState)) {
    errors.push(`${path}.creativeState is required and must be an object.`);
  } else if (accepted.ok) {
    validateCreativeState(
      value.creativeState,
      accepted.value,
      errors,
      `${path}.creativeState`,
      true
    );
  }
  return { id: value.id, parentSnapshotId: value.parentSnapshotId, branchId: value.branchId };
}

function validateBranchRecord(
  value: unknown,
  errors: string[],
  path: string
): BranchReference | null {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, [
      "id",
      "name",
      "description",
      "createdAt",
      "parentBranchId",
      "baseSnapshotId",
      "headSnapshotId",
      "isMain"
    ]) ||
    !isIdentifier(value.id) ||
    !isBoundedString(value.name, WORLD_STUDIO_LIMITS.maxNameLength) ||
    !isBoundedString(value.description, WORLD_STUDIO_LIMITS.maxDescriptionLength, true) ||
    !isTimestamp(value.createdAt) ||
    (value.parentBranchId !== undefined && !isIdentifier(value.parentBranchId)) ||
    !isIdentifier(value.baseSnapshotId) ||
    !isIdentifier(value.headSnapshotId) ||
    typeof value.isMain !== "boolean"
  ) {
    errors.push(`${path} is invalid.`);
    return null;
  }
  return {
    id: value.id,
    parentBranchId: value.parentBranchId,
    baseSnapshotId: value.baseSnapshotId,
    headSnapshotId: value.headSnapshotId,
    isMain: value.isMain
  };
}

function validateRestoreEntry(
  value: unknown,
  errors: string[],
  path: string
): RestoreReference | null {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, [
      "id",
      "action",
      "createdAt",
      "fromBranchId",
      "toBranchId",
      "fromSnapshotId",
      "toSnapshotId"
    ]) ||
    !isIdentifier(value.id) ||
    !isOneOf(value.action, RESTORE_ACTIONS) ||
    !isTimestamp(value.createdAt) ||
    !isIdentifier(value.fromBranchId) ||
    !isIdentifier(value.toBranchId) ||
    !isIdentifier(value.fromSnapshotId) ||
    !isIdentifier(value.toSnapshotId)
  ) {
    errors.push(`${path} is invalid.`);
    return null;
  }
  return {
    id: value.id,
    fromBranchId: value.fromBranchId,
    toBranchId: value.toBranchId,
    fromSnapshotId: value.fromSnapshotId,
    toSnapshotId: value.toSnapshotId
  };
}

function containsCycle(parentById: ReadonlyMap<string, string | undefined>): boolean {
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (id: string): boolean => {
    if (visiting.has(id)) return true;
    if (visited.has(id)) return false;
    visiting.add(id);
    const parent = parentById.get(id);
    if (parent && visit(parent)) return true;
    visiting.delete(id);
    visited.add(id);
    return false;
  };
  return [...parentById.keys()].some((id) => visit(id));
}

function isSnapshotDescendantOf(
  headSnapshotId: string,
  baseSnapshotId: string,
  parentById: ReadonlyMap<string, string | undefined>
): boolean {
  const visited = new Set<string>();
  let current: string | undefined = headSnapshotId;
  while (current && !visited.has(current)) {
    if (current === baseSnapshotId) return true;
    visited.add(current);
    current = parentById.get(current);
  }
  return false;
}

function hasBranchOwnedHeadLineage(
  headSnapshotId: string,
  baseSnapshotId: string,
  branchId: string,
  snapshots: ReadonlyMap<string, SnapshotReference>
): boolean {
  let current: string | undefined = headSnapshotId;
  const visited = new Set<string>();
  while (current && !visited.has(current)) {
    if (current === baseSnapshotId) {
      return true;
    }
    visited.add(current);
    const snapshot = snapshots.get(current);
    if (!snapshot || snapshot.branchId !== branchId) {
      return false;
    }
    current = snapshot.parentSnapshotId;
  }
  return false;
}

function isValidBranchSnapshotEndpoint(
  snapshotId: string,
  branch: BranchReference,
  parentById: ReadonlyMap<string, string | undefined>,
  snapshots: ReadonlyMap<string, SnapshotReference>
): boolean {
  return (
    isSnapshotDescendantOf(snapshotId, branch.baseSnapshotId, parentById) &&
    hasBranchOwnedHeadLineage(snapshotId, branch.baseSnapshotId, branch.id, snapshots)
  );
}

/**
 * Validates the persisted graph and every snapshot's immutable accepted state.
 * Historic coherence decisions intentionally do not need to match a currently
 * derived challenge, because a resolved challenge may disappear after edits.
 */
export function validateWorldStudioState(
  value: unknown,
  acceptedState: WorldAcceptedState
): WorldStudioValidationResult {
  const accepted = validateWorldAcceptedState(acceptedState);
  if (!accepted.ok) {
    return {
      ok: false,
      errors: accepted.errors.map((error) => `current accepted state ${error}`)
    };
  }

  const studioKeys = [
    "schemaVersion",
    "activeBranchId",
    "snapshots",
    "branches",
    "undoStack",
    "redoStack",
    "sparkHistory",
    "discoveryDecisions",
    "dismissedDiscoveryCardIds",
    "openQuestions",
    "coherenceDecisions",
    "outputProfileSettings"
  ];
  if (!isRecord(value) || !hasOnlyKeys(value, studioKeys)) {
    return { ok: false, errors: ["worldStudio contains unsupported fields."] };
  }

  const errors: string[] = [];
  if (value.schemaVersion !== WORLD_STUDIO_SCHEMA_VERSION) {
    errors.push(`worldStudio.schemaVersion must equal ${WORLD_STUDIO_SCHEMA_VERSION}.`);
  }
  if (!isIdentifier(value.activeBranchId)) {
    errors.push("worldStudio.activeBranchId is invalid.");
  }
  validateCreativeState(value, accepted.value, errors, "worldStudio", false);

  const snapshotById = new Map<string, SnapshotReference>();
  if (
    !Array.isArray(value.snapshots) ||
    value.snapshots.length === 0 ||
    value.snapshots.length > WORLD_STUDIO_LIMITS.maxSnapshots
  ) {
    errors.push("worldStudio.snapshots is invalid or exceeds the supported limit.");
  } else {
    value.snapshots.forEach((snapshot, index) => {
      const record = validateSnapshotRecord(snapshot, errors, `worldStudio.snapshots[${index}]`);
      if (!record) return;
      if (snapshotById.has(record.id)) {
        errors.push(`worldStudio.snapshots contains duplicate snapshot id ${record.id}.`);
        return;
      }
      snapshotById.set(record.id, record);
    });
  }

  const branchById = new Map<string, BranchReference>();
  if (
    !Array.isArray(value.branches) ||
    value.branches.length === 0 ||
    value.branches.length > WORLD_STUDIO_LIMITS.maxBranches
  ) {
    errors.push("worldStudio.branches is invalid or exceeds the supported limit.");
  } else {
    value.branches.forEach((branch, index) => {
      const record = validateBranchRecord(branch, errors, `worldStudio.branches[${index}]`);
      if (!record) return;
      if (branchById.has(record.id)) {
        errors.push(`worldStudio.branches contains duplicate branch id ${record.id}.`);
        return;
      }
      branchById.set(record.id, record);
    });
  }

  const snapshotParents = new Map<string, string | undefined>();
  snapshotById.forEach((snapshot) => {
    snapshotParents.set(snapshot.id, snapshot.parentSnapshotId);
    if (!branchById.has(snapshot.branchId)) {
      errors.push(`Snapshot ${snapshot.id} references missing branch ${snapshot.branchId}.`);
    }
    if (snapshot.parentSnapshotId && !snapshotById.has(snapshot.parentSnapshotId)) {
      errors.push(
        `Snapshot ${snapshot.id} references missing parent snapshot ${snapshot.parentSnapshotId}.`
      );
    }
  });
  if (containsCycle(snapshotParents)) {
    errors.push("worldStudio snapshot parent references contain a cycle.");
  }

  const branchParents = new Map<string, string | undefined>();
  let mainBranches = 0;
  branchById.forEach((branch) => {
    branchParents.set(branch.id, branch.parentBranchId);
    if (branch.isMain) {
      mainBranches += 1;
      if (branch.parentBranchId !== undefined) {
        errors.push(`Main branch ${branch.id} may not have a parent branch.`);
      }
    }
    if (branch.parentBranchId && !branchById.has(branch.parentBranchId)) {
      errors.push(`Branch ${branch.id} references missing parent branch ${branch.parentBranchId}.`);
    }
    const base = snapshotById.get(branch.baseSnapshotId);
    const head = snapshotById.get(branch.headSnapshotId);
    if (!base)
      errors.push(`Branch ${branch.id} references missing base snapshot ${branch.baseSnapshotId}.`);
    if (!head)
      errors.push(`Branch ${branch.id} references missing head snapshot ${branch.headSnapshotId}.`);
    if (base && head && !isSnapshotDescendantOf(head.id, base.id, snapshotParents)) {
      errors.push(`Branch ${branch.id} head is not descended from its base snapshot.`);
    }
    if (base && head && !hasBranchOwnedHeadLineage(head.id, base.id, branch.id, snapshotById)) {
      errors.push(`Branch ${branch.id} head lineage contains snapshots owned by another branch.`);
    }
    if (branch.isMain && base && base.branchId !== branch.id) {
      errors.push(`Main branch ${branch.id} must originate from one of its own snapshots.`);
    }
    if (!branch.isMain && base && branch.parentBranchId !== base.branchId) {
      errors.push(`Branch ${branch.id} parent does not match its base snapshot lineage.`);
    }
  });

  snapshotById.forEach((snapshot) => {
    const branch = branchById.get(snapshot.branchId);
    if (!branch) return;
    const parentId = snapshot.parentSnapshotId;
    if (!parentId) {
      if (!branch.isMain || branch.baseSnapshotId !== snapshot.id) {
        errors.push(`Snapshot ${snapshot.id} is missing its branch lineage parent.`);
      }
      return;
    }
    const parent = snapshotById.get(parentId);
    if (parent && parent.branchId !== snapshot.branchId && parentId !== branch.baseSnapshotId) {
      errors.push(
        `Snapshot ${snapshot.id} may only cross branches through base snapshot ${branch.baseSnapshotId}.`
      );
    }
  });
  if (mainBranches !== 1) errors.push("worldStudio must contain exactly one main branch.");
  if (containsCycle(branchParents))
    errors.push("worldStudio branch parent references contain a cycle.");
  if (isIdentifier(value.activeBranchId) && !branchById.has(value.activeBranchId)) {
    errors.push(`worldStudio.activeBranchId references missing branch ${value.activeBranchId}.`);
  }

  const restoreIds = new Set<string>();
  const validateRestoreStack = (stack: unknown, name: "undoStack" | "redoStack") => {
    if (!Array.isArray(stack) || stack.length > WORLD_STUDIO_LIMITS.maxRestoreEntries) {
      errors.push(`worldStudio.${name} is invalid or exceeds the supported limit.`);
      return;
    }
    stack.forEach((entry, index) => {
      const record = validateRestoreEntry(entry, errors, `worldStudio.${name}[${index}]`);
      if (!record) return;
      if (restoreIds.has(record.id)) {
        errors.push("worldStudio restore stacks contain duplicate entry ids.");
      }
      restoreIds.add(record.id);
      if (!snapshotById.has(record.fromSnapshotId)) {
        errors.push(`worldStudio.${name}[${index}] references a missing source snapshot.`);
      }
      if (!snapshotById.has(record.toSnapshotId)) {
        errors.push(`worldStudio.${name}[${index}] references a missing target snapshot.`);
      }
      if (!branchById.has(record.fromBranchId)) {
        errors.push(`worldStudio.${name}[${index}] references a missing source branch.`);
      }
      if (!branchById.has(record.toBranchId)) {
        errors.push(`worldStudio.${name}[${index}] references a missing target branch.`);
      }
      const source = snapshotById.get(record.fromSnapshotId);
      const sourceBranch = branchById.get(record.fromBranchId);
      if (
        source &&
        sourceBranch &&
        !isValidBranchSnapshotEndpoint(source.id, sourceBranch, snapshotParents, snapshotById)
      ) {
        errors.push(`worldStudio.${name}[${index}] source endpoint is outside its branch lineage.`);
      }
      const target = snapshotById.get(record.toSnapshotId);
      const targetBranch = branchById.get(record.toBranchId);
      if (
        target &&
        targetBranch &&
        !isValidBranchSnapshotEndpoint(target.id, targetBranch, snapshotParents, snapshotById)
      ) {
        errors.push(`worldStudio.${name}[${index}] target endpoint is outside its branch lineage.`);
      }
    });
  };
  validateRestoreStack(value.undoStack, "undoStack");
  validateRestoreStack(value.redoStack, "redoStack");

  return errors.length === 0
    ? { ok: true, value: value as unknown as WorldStudioState }
    : { ok: false, errors: [...new Set(errors)] };
}

export function validateWorldProjectLineage(value: unknown): WorldProjectLineageValidationResult {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, ["sourceProjectId", "sourceSnapshotId", "duplicatedAt"]) ||
    !isIdentifier(value.sourceProjectId) ||
    (value.sourceSnapshotId !== undefined && !isIdentifier(value.sourceSnapshotId)) ||
    !isTimestamp(value.duplicatedAt)
  ) {
    return { ok: false, errors: ["project lineage is invalid."] };
  }
  return { ok: true, value: value as WorldProjectLineage };
}

/**
 * Deterministic migration helper shared by browser storage and future portable
 * imports. It keeps the established Main/initial ID sequence while adding the
 * v4 creative-state payload to both root and initial snapshot.
 */
export function createInitialWorldStudioState(
  acceptedState: WorldAcceptedState,
  createdAt: string
): WorldStudioState {
  const branchId = createStudioId("branch", "main", acceptedState.generation.seed);
  const snapshotId = createStudioId("snapshot", branchId, "initial", createdAt);
  const rootCreativeState = createEmptyWorldStudioCreativeState();

  return {
    schemaVersion: WORLD_STUDIO_SCHEMA_VERSION,
    activeBranchId: branchId,
    snapshots: [
      {
        id: snapshotId,
        name: "Initial accepted world",
        description: "The first accepted full-project state tracked by World Studio.",
        createdAt,
        reason: "migration",
        branchId,
        state: structuredClone(acceptedState),
        creativeState: createEmptyWorldStudioCreativeState()
      }
    ],
    branches: [
      {
        id: branchId,
        name: "Main",
        description: "Primary accepted world timeline.",
        createdAt,
        baseSnapshotId: snapshotId,
        headSnapshotId: snapshotId,
        isMain: true
      }
    ],
    undoStack: [],
    redoStack: [],
    ...rootCreativeState
  };
}
