import { createSeededRandom } from "../worldgen/random";
import { replaceWorldSection, reviseWorldSection } from "../worldgen/sections";
import { WORLD_SECTION_KEYS, type WorldSectionKey, type WorldSummary } from "../worldgen/schema";
import { createStudioId } from "./ids";
import type {
  WorldAcceptedState,
  WorldSparkAnswers,
  WorldSparkItem,
  WorldSparkItemKind,
  WorldSparkMode,
  WorldSparkProposal
} from "./types";

const premiseSubjects = [
  "a civilization built around a resource that remembers its owners",
  "a chain of settlements migrating across a living landscape",
  "a fractured world connected by dangerous seasonal routes",
  "an old empire surviving through infrastructure nobody fully understands",
  "rival cultures sharing one irreplaceable ecological system",
  "a frontier where ordinary geography and public myth disagree"
] as const;

const premisePressures = [
  "its most reliable system is beginning to fail",
  "the truth behind its prosperity is becoming public",
  "a suppressed interpretation of history is returning",
  "the environment no longer follows the expected cycle",
  "a new route threatens every existing center of power",
  "the cost of stability is becoming impossible to hide"
] as const;

const worldRules = [
  "Every major institution depends on a physical place that can be lost.",
  "Power always creates a visible maintenance burden.",
  "Travel changes culture more strongly than borders do.",
  "Public myths contain useful facts but hide their original purpose.",
  "Ecological exceptions must state the energy source that sustains them.",
  "Technology or magic solves one constraint by intensifying another.",
  "Names reveal historical relationships rather than existing as decoration.",
  "No settlement is independent of water, food, transport, and waste."
] as const;

const iconicLocations = [
  "a city suspended above the mechanism that powers its rivals",
  "a flooded archive whose rooms appear only during extreme tides",
  "a mountain pass where treaties are carved into moving stone",
  "a forest cultivated as both infrastructure and ancestor",
  "a ruined transit hub still obeying an unknown timetable",
  "an inland sea divided by a luminous fault visible for hundreds of miles"
] as const;

const conflicts = [
  "control of the system that makes long-distance travel possible",
  "whether the founding disaster should be repaired, repeated, or preserved",
  "who bears the ecological cost of the capital's survival",
  "whether public order depends on a historical lie",
  "which culture can define the rules of a newly accessible frontier",
  "whether scarce knowledge should remain ritual, become law, or be made public"
] as const;

const tensions = [
  "one culture treats maintenance as sacred while another treats it as invisible labor",
  "coastal and inland societies remember the same migration in incompatible ways",
  "the official language encodes hierarchy while the trade language erases it",
  "a minority tradition preserves the only accurate ecological calendar",
  "settled communities depend on mobile groups they publicly distrust",
  "the people who control infrastructure cannot legally own the land beneath it"
] as const;

const mysteries = [
  "Why do maps become less accurate near the oldest settlements?",
  "Who benefits when the seasonal cycle arrives late?",
  "What was removed from the public version of the founding story?",
  "Why does the most important species avoid the safest region?",
  "Which institution is maintaining a system it claims not to understand?",
  "What happens when the world's most trusted route reaches a place not present on older maps?"
] as const;

function normalizeNonNegativeInteger(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

function normalizeAnswers(answers: WorldSparkAnswers): WorldSparkAnswers {
  return {
    ...answers,
    emotionalTone: answers.emotionalTone.trim(),
    strangeness: Number.isFinite(answers.strangeness)
      ? Math.min(10, Math.max(0, Math.round(answers.strangeness)))
      : 0,
    requiredTruths: answers.requiredTruths.trim(),
    excludedConcepts: answers.excludedConcepts.trim()
  };
}

function mediumLabel(medium: WorldSparkAnswers["medium"]): string {
  switch (medium) {
    case "novel":
      return "a story-focused setting";
    case "tabletop":
      return "a campaign-ready setting";
    case "video-game":
      return "an explorable game setting";
    case "simulation":
      return "a systems-focused simulated setting";
    case "pure-exploration":
      return "a setting built for open-ended discovery";
  }
}

function premiseText(subject: string, pressure: string, answers: WorldSparkAnswers): string {
  const tone = answers.emotionalTone || "unresolved but compelling";
  const truth = answers.requiredTruths ? ` Preserve this truth: ${answers.requiredTruths}` : "";
  const exclusion = answers.excludedConcepts
    ? ` Avoid or invert these concepts: ${answers.excludedConcepts}`
    : "";
  return `${mediumLabel(answers.medium)} about ${subject} where ${pressure}. The dominant emotional tone is ${tone}.${truth}${exclusion}`;
}

function itemTextCandidates(kind: WorldSparkItemKind, answers: WorldSparkAnswers): string[] {
  switch (kind) {
    case "premise":
      return premiseSubjects.flatMap((subject) =>
        premisePressures.map((pressure) => premiseText(subject, pressure, answers))
      );
    case "world-rule":
      return [...worldRules];
    case "iconic-location":
      return iconicLocations.map((location) => `Iconic location: ${location}.`);
    case "central-conflict":
      return conflicts.map((conflict) => `Central conflict: ${conflict}.`);
    case "cultural-tension":
      return tensions.map((tension) => `Cultural tension: ${tension}.`);
    case "mystery":
      return [...mysteries];
  }
}

function generateItemText(
  kind: WorldSparkItemKind,
  seed: string,
  answers: WorldSparkAnswers,
  variant: number,
  ordinal: number
): string {
  return createSeededRandom(
    seed,
    `world-studio:spark:${kind}:${normalizeNonNegativeInteger(variant)}:${ordinal}`
  ).pick(itemTextCandidates(kind, answers));
}

function createItem(
  proposalId: string,
  kind: WorldSparkItemKind,
  seed: string,
  answers: WorldSparkAnswers,
  variant: number,
  ordinal: number
): WorldSparkItem {
  const normalizedVariant = normalizeNonNegativeInteger(variant);
  const text = generateItemText(kind, seed, answers, normalizedVariant, ordinal);
  return {
    id: createStudioId("spark-item", proposalId, kind, ordinal),
    kind,
    text,
    variant: normalizedVariant,
    locked: false,
    edited: false,
    rerollHistory: [text]
  };
}

function cloneSparkProposal(proposal: WorldSparkProposal): WorldSparkProposal {
  return structuredClone(proposal);
}

function nextDistinctItemText(
  proposal: WorldSparkProposal,
  item: WorldSparkItem,
  nextVariant: number,
  ordinal: number
): string {
  // The finite curated candidate list is searched deterministically after
  // excluding every generated value already shown for this item. Older v4
  // proposals did not retain this history, so their current value is the safe
  // initial exclusion when they are reopened.
  const seen = new Set([...(item.rerollHistory ?? []), item.text]);
  const candidates = itemTextCandidates(item.kind, proposal.answers).filter(
    (candidate) => !seen.has(candidate)
  );
  if (candidates.length === 0) {
    throw new Error(`No distinct Spark ${item.kind} reroll remains.`);
  }
  return createSeededRandom(
    proposal.seed,
    `world-studio:spark:reroll:${item.kind}:${nextVariant}:${ordinal}`
  ).pick(candidates);
}

export function generateWorldSparkProposal(
  mode: WorldSparkMode,
  seed: string,
  answers: WorldSparkAnswers,
  variant = 0
): WorldSparkProposal {
  const normalizedAnswers = normalizeAnswers(answers);
  const normalizedSeed = seed.trim() || "world-studio";
  const normalizedVariant = normalizeNonNegativeInteger(variant);
  const proposalId = createStudioId(
    "spark",
    mode,
    normalizedSeed,
    JSON.stringify(normalizedAnswers),
    normalizedVariant
  );
  const kinds: Array<{ kind: WorldSparkItemKind; count: number }> = [
    { kind: "premise", count: 1 },
    { kind: "world-rule", count: 3 },
    { kind: "iconic-location", count: 1 },
    { kind: "central-conflict", count: 1 },
    { kind: "cultural-tension", count: 1 },
    { kind: "mystery", count: 1 }
  ];
  let ordinal = 0;
  const items = kinds.flatMap(({ kind, count }) =>
    Array.from({ length: count }, () => {
      const item = createItem(
        proposalId,
        kind,
        normalizedSeed,
        normalizedAnswers,
        normalizedVariant,
        ordinal
      );
      ordinal += 1;
      return item;
    })
  );
  return { id: proposalId, mode, seed: normalizedSeed, answers: normalizedAnswers, items };
}

export function setSparkItemLocked(
  proposal: WorldSparkProposal,
  itemId: string,
  locked: boolean
): WorldSparkProposal {
  const next = cloneSparkProposal(proposal);
  const item = next.items.find((candidate) => candidate.id === itemId);
  if (item) item.locked = locked;
  return next;
}

export function editSparkItem(
  proposal: WorldSparkProposal,
  itemId: string,
  text: string
): WorldSparkProposal {
  const normalizedText = text.trim();
  if (!normalizedText) throw new Error("Spark item text is required.");
  const next = cloneSparkProposal(proposal);
  const item = next.items.find((candidate) => candidate.id === itemId);
  if (item) {
    item.text = normalizedText;
    item.edited = true;
    item.locked = true;
  }
  return next;
}

export function rerollSparkItem(proposal: WorldSparkProposal, itemId: string): WorldSparkProposal {
  const ordinal = proposal.items.findIndex((candidate) => candidate.id === itemId);
  if (ordinal < 0) throw new Error(`Spark item not found: ${itemId}`);
  const next = cloneSparkProposal(proposal);
  const item = next.items[ordinal] as WorldSparkItem;
  if (item.locked) return next;
  const nextVariant = normalizeNonNegativeInteger(item.variant) + 1;
  const nextText = nextDistinctItemText(next, item, nextVariant, ordinal);
  item.text = nextText;
  item.variant = nextVariant;
  item.edited = false;
  item.rerollHistory = Array.from(new Set([...(item.rerollHistory ?? []), nextText]));
  return next;
}

export function rerollUnlockedSparkItems(proposal: WorldSparkProposal): WorldSparkProposal {
  return proposal.items
    .filter((item) => !item.locked)
    .reduce((current, item) => rerollSparkItem(current, item.id), cloneSparkProposal(proposal));
}

/** Creates the six editable-but-empty sections used by the intentional blank-world path. */
export function createBlankWorldSummary(seed = "world-studio"): WorldSummary {
  const normalizedSeed = seed.trim() || "world-studio";
  return Object.fromEntries(
    WORLD_SECTION_KEYS.map((key) => [
      key,
      {
        key,
        text: "",
        origin: "edited",
        generationSeed: normalizedSeed,
        generationVariant: 0,
        revision: 0,
        history: []
      }
    ])
  ) as unknown as WorldSummary;
}

export function createBlankWorldAcceptedState(state: WorldAcceptedState): WorldAcceptedState {
  return { ...state, summary: createBlankWorldSummary(state.generation.seed) };
}

export type SparkProposalTransformInput = {
  targetSection: WorldSectionKey;
  itemIds?: readonly string[];
};

export type SparkProposalTransformPreview = {
  acceptedState: WorldAcceptedState;
  proposalId: string;
  targetSection: WorldSectionKey;
  appliedItemIds: string[];
  appliedText: string;
};

function selectedSparkItems(
  proposal: WorldSparkProposal,
  itemIds: readonly string[] | undefined
): WorldSparkItem[] {
  if (!itemIds) return proposal.items.map((item) => structuredClone(item));
  const requestedIds = new Set(itemIds);
  const selected = proposal.items.filter((item) => requestedIds.has(item.id));
  if (selected.length !== requestedIds.size) {
    throw new Error("Spark transform references an item that is not in the proposal.");
  }
  if (selected.length === 0) throw new Error("Spark transform requires at least one item.");
  return selected.map((item) => structuredClone(item));
}

/**
 * Builds an explicit section-scoped accepted-state preview. Unrelated section
 * objects are deliberately retained for stable, reviewable branch transforms.
 */
export function previewSparkProposalTransform(
  state: WorldAcceptedState,
  proposal: WorldSparkProposal,
  input: SparkProposalTransformInput
): SparkProposalTransformPreview {
  const items = selectedSparkItems(proposal, input.itemIds);
  const appliedText = items
    .map((item) => item.text.trim())
    .filter(Boolean)
    .join("\n\n");
  if (!appliedText) throw new Error("Spark transform requires non-empty item text.");
  const currentSection = state.summary[input.targetSection];
  const nextText = currentSection.text.trim()
    ? `${currentSection.text.trim()}\n\n${appliedText}`
    : appliedText;
  const nextSection = reviseWorldSection(currentSection, nextText, "edited", "manual-edit");
  return {
    acceptedState: {
      ...state,
      summary: replaceWorldSection(state.summary, input.targetSection, nextSection)
    },
    proposalId: proposal.id,
    targetSection: input.targetSection,
    appliedItemIds: items.map((item) => item.id),
    appliedText
  };
}

export function applySparkProposalToAcceptedState(
  state: WorldAcceptedState,
  proposal: WorldSparkProposal,
  targetSection: WorldSectionKey,
  itemIds?: readonly string[]
): WorldAcceptedState {
  return previewSparkProposalTransform(state, proposal, { targetSection, itemIds }).acceptedState;
}

export function createSparkAcceptedStateTransform(
  proposal: WorldSparkProposal,
  input: SparkProposalTransformInput
): (state: WorldAcceptedState) => WorldAcceptedState {
  return (state) => previewSparkProposalTransform(state, proposal, input).acceptedState;
}

export type SparkProjectTransformPreview = {
  acceptedState: WorldAcceptedState;
  proposalId: string;
  appliedSections: Array<{
    sectionKey: WorldSectionKey;
    itemIds: string[];
    appliedText: string;
  }>;
};

function projectSectionForSparkItem(kind: WorldSparkItemKind): WorldSectionKey {
  switch (kind) {
    case "premise":
    case "iconic-location":
      return "geography";
    case "world-rule":
    case "central-conflict":
    case "cultural-tension":
      return "cultures";
    case "mystery":
      return "mythology";
  }
}

/**
 * Applies the complete Spark to the three sections it directly informs.
 * Climate, language, and ecosystem records remain byte-stable, while each
 * changed section receives one explicit accepted revision.
 */
export function previewSparkProposalProjectTransform(
  state: WorldAcceptedState,
  proposal: WorldSparkProposal
): SparkProjectTransformPreview {
  let acceptedState = state;
  const appliedSections: SparkProjectTransformPreview["appliedSections"] = [];
  for (const sectionKey of ["geography", "cultures", "mythology"] as const) {
    const items = proposal.items.filter(
      (item) => projectSectionForSparkItem(item.kind) === sectionKey
    );
    if (items.length === 0) continue;
    const appliedText = items
      .map((item) => item.text.trim())
      .filter(Boolean)
      .join("\n\n");
    if (!appliedText) continue;
    const current = acceptedState.summary[sectionKey];
    const nextText = current.text.trim() ? `${current.text.trim()}\n\n${appliedText}` : appliedText;
    acceptedState = {
      ...acceptedState,
      summary: replaceWorldSection(
        acceptedState.summary,
        sectionKey,
        reviseWorldSection(current, nextText, "edited", "manual-edit")
      )
    };
    appliedSections.push({
      sectionKey,
      itemIds: items.map((item) => item.id),
      appliedText
    });
  }
  if (appliedSections.length === 0) {
    throw new Error("Spark project transform requires non-empty item text.");
  }
  return { acceptedState, proposalId: proposal.id, appliedSections };
}

export function createSparkProjectAcceptedStateTransform(
  proposal: WorldSparkProposal
): (state: WorldAcceptedState) => WorldAcceptedState {
  return (state) => previewSparkProposalProjectTransform(state, proposal).acceptedState;
}
