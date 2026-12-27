import { createStudioId } from "./ids";
import { clearProjectRedo } from "./snapshots";
import type {
  CoherenceChallenge,
  CoherenceDecision,
  CoherenceDecisionStatus,
  WorldAcceptedState,
  WorldStudioState
} from "./types";
import { WORLD_STUDIO_LIMITS } from "./types";

/** Increment when a rule's semantics change so prior decisions cannot mask it. */
export const COHERENCE_RULE_VERSION = 1 as const;

function normalizedText(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ");
}

function includesAny(value: string, terms: readonly string[]): boolean {
  const text = normalizedText(value);
  return terms.some((term) => text.includes(term));
}

function includesInstitutionalControl(value: string): boolean {
  const terms = ["institution", "temple", "order", "guild", "law", "office", "ritual"];
  return normalizedText(value)
    .split(/[.!?]/)
    .some(
      (sentence) =>
        includesAny(sentence, terms) && !/\b(no|none|without|lack(?:s|ing)?|not)\b/.test(sentence)
    );
}

function challenge(
  ruleId: string,
  values: Omit<CoherenceChallenge, "id" | "ruleId" | "ruleVersion">
): CoherenceChallenge {
  return {
    ...values,
    id: createStudioId(
      "coherence",
      ruleId,
      COHERENCE_RULE_VERSION,
      values.affectedSections.join(","),
      values.affectedEntityIds.join(","),
      values.evidence.join("|")
    ),
    ruleId,
    ruleVersion: COHERENCE_RULE_VERSION
  };
}

function technologyInfrastructure(state: WorldAcceptedState): CoherenceChallenge[] {
  if (state.config.techLevel < 7 || state.spatial.routes.length > 0) {
    return [];
  }
  return [
    challenge("technology.infrastructure.no-routes", {
      category: "technology-infrastructure",
      classification: "likely-gap",
      severity: "warning",
      title: "Advanced technology has no represented transport network",
      explanation:
        "The accepted configuration describes advanced technology, but the structured world contains no routes. This may be intentional, but transport, energy, and maintenance implications are not yet represented spatially.",
      affectedSections: ["geography", "cultures"],
      affectedEntityIds: [],
      evidence: [
        `Technology level is ${state.config.techLevel}/10.`,
        "Structured route count is 0."
      ],
      suggestedResolutions: [
        "Add roads, rail, sea lanes, air routes, or another explicit network.",
        "Explain why advanced systems remain local or disconnected.",
        "Mark the missing network as an intentional constraint driving the setting."
      ]
    })
  ];
}

function populationResources(state: WorldAcceptedState): CoherenceChallenge[] {
  const majorSettlements = state.spatial.settlements.filter(
    (settlement) => settlement.scale === "city" || settlement.scale === "capital"
  );
  if (majorSettlements.length === 0) {
    return [];
  }
  const resourcePoints = state.spatial.pointsOfInterest.filter(
    (point) =>
      point.kind === "resource" ||
      point.semanticKey.includes("resource") ||
      point.tags.some((tag) => /food|water|energy|resource|farm|mine/i.test(tag))
  );
  if (resourcePoints.length > 0) {
    return [];
  }
  return [
    challenge("population.resources.major-settlement-without-source", {
      category: "population-resources",
      classification: "creative-tension",
      severity: "warning",
      title: "Major settlements have no represented resource base",
      explanation:
        "At least one city or capital exists, but no structured point of interest is marked as a food, water, energy, agricultural, mining, or other resource source.",
      affectedSections: ["cultures", "ecosystems", "geography"],
      affectedEntityIds: majorSettlements.map((settlement) => settlement.id).sort(),
      evidence: [
        `Major settlements: ${majorSettlements.map((settlement) => settlement.name).join(", ")}.`,
        "Structured resource POI count is 0."
      ],
      suggestedResolutions: [
        "Add agricultural, water, energy, trade, or extraction sources.",
        "Describe imported resources and the routes that sustain them.",
        "Make scarcity or dependence an explicit central conflict."
      ]
    })
  ];
}

function magicInstitutions(state: WorldAcceptedState): CoherenceChallenge[] {
  if (state.config.magicLevel < 7) {
    return [];
  }
  const beliefText = state.summary.mythology.text;
  if (includesInstitutionalControl(beliefText)) {
    return [];
  }
  return [
    challenge("magic.institutions.high-magic-without-governance", {
      category: "magic-institutions",
      classification: "likely-gap",
      severity: "warning",
      title: "High magic has no clear institutional control",
      explanation:
        "Magic is configured as socially significant, but the accepted history and belief text does not identify a law, office, guild, order, temple, or ritual institution that governs access or consequences.",
      affectedSections: ["mythology", "cultures"],
      affectedEntityIds: [],
      evidence: [`Magic level is ${state.config.magicLevel}/10.`],
      suggestedResolutions: [
        "Define an institution that licenses, teaches, suppresses, or records magic.",
        "Explain why magic resists institutional control.",
        "Make competing institutions a cultural or political tension."
      ]
    })
  ];
}

function speciesHabitat(state: WorldAcceptedState): CoherenceChallenge[] {
  if (!state.summary.ecosystems.text.trim() || state.spatial.regions.length > 0) {
    return [];
  }
  return [
    challenge("species.habitat.no-regions", {
      category: "species-habitat",
      classification: "likely-gap",
      severity: "info",
      title: "Ecosystems have no structured habitat regions",
      explanation:
        "The accepted ecosystem section describes life and habitat assumptions, but the structured map has no regions to connect species, biomes, or ecological limits to place.",
      affectedSections: ["ecosystems", "geography", "climate"],
      affectedEntityIds: [],
      evidence: ["Ecosystem text is present.", "Structured region count is 0."],
      suggestedResolutions: [
        "Create one or more habitat regions.",
        "Link keystone species or biome tags to existing regions.",
        "Explain why habitat boundaries are mobile, hidden, or non-spatial."
      ]
    })
  ];
}

function climateGeography(state: WorldAcceptedState): CoherenceChallenge[] {
  const climateText = state.summary.climate.text;
  const expectsOcean = includesAny(climateText, ["ocean", "coast", "monsoon", "tide", "maritime"]);
  if (!expectsOcean || state.spatial.grid.cells.length === 0) {
    return [];
  }
  const waterCells = state.spatial.grid.cells.filter(
    (cell) => !cell.walkable || /water|ocean|sea/i.test(`${cell.terrain} ${cell.semanticKey}`)
  );
  if (waterCells.length > 0) {
    return [];
  }
  return [
    challenge("climate.geography.ocean-without-water", {
      category: "climate-geography",
      classification: "contradiction",
      severity: "high",
      title: "Ocean-driven climate has no represented water cells",
      explanation:
        "The accepted climate describes an oceanic, coastal, tidal, or monsoon influence, but the structured grid contains no cells classified as water or non-walkable water terrain.",
      affectedSections: ["climate", "geography"],
      affectedEntityIds: [],
      evidence: ["Climate text contains an ocean/coastal indicator.", "Water-cell count is 0."],
      suggestedResolutions: [
        "Add water cells or coastal boundaries to the spatial model.",
        "Revise the climate explanation to use another driver.",
        "Record an intentional magical or technological climate exception."
      ]
    })
  ];
}

function historyPolitics(state: WorldAcceptedState): CoherenceChallenge[] {
  const historyText = state.summary.mythology.text;
  if (
    !includesAny(historyText, ["empire", "war", "collapse", "revolution", "conquest", "conflict"])
  ) {
    return [];
  }
  const cultureText = state.summary.cultures.text;
  if (
    includesAny(cultureText, [
      "government",
      "council",
      "state",
      "king",
      "queen",
      "republic",
      "authority",
      "politic"
    ])
  ) {
    return [];
  }
  return [
    challenge("history.politics.event-without-current-structure", {
      category: "history-politics",
      classification: "creative-tension",
      severity: "info",
      title: "Major historical conflict has no current political consequence",
      explanation:
        "The accepted history references a major conflict or collapse, but the culture section does not yet identify a current authority, state, council, government, or political structure shaped by it.",
      affectedSections: ["mythology", "cultures"],
      affectedEntityIds: [],
      evidence: ["History text contains a major-conflict indicator."],
      suggestedResolutions: [
        "Define the current political settlement created by the historical event.",
        "Describe why formal authority collapsed or became irrelevant.",
        "Turn the unresolved legacy into an active faction conflict."
      ]
    })
  ];
}

export function evaluateCoherence(state: WorldAcceptedState): CoherenceChallenge[] {
  return [
    ...climateGeography(state),
    ...technologyInfrastructure(state),
    ...populationResources(state),
    ...magicInstitutions(state),
    ...speciesHabitat(state),
    ...historyPolitics(state)
  ].sort((left, right) => left.id.localeCompare(right.id));
}

export function recordCoherenceDecision(
  studio: WorldStudioState,
  challengeId: string,
  status: CoherenceDecisionStatus,
  explanation: string,
  updatedAt: string
): WorldStudioState {
  const normalizedExplanation = explanation.trim();
  if (status === "intentionally-ignored" && !normalizedExplanation) {
    throw new Error("An intentional coherence exception requires an explanation.");
  }
  const decision: CoherenceDecision = {
    challengeId,
    status,
    explanation: normalizedExplanation,
    updatedAt
  };
  const next = clearProjectRedo(studio);
  return {
    ...next,
    coherenceDecisions: [
      ...next.coherenceDecisions.filter((candidate) => candidate.challengeId !== challengeId),
      decision
    ].slice(-WORLD_STUDIO_LIMITS.maxCoherenceDecisions)
  };
}

export function effectiveChallengeStatus(
  challenge: CoherenceChallenge,
  studio: WorldStudioState
): CoherenceDecisionStatus {
  return (
    studio.coherenceDecisions.find((decision) => decision.challengeId === challenge.id)?.status ??
    "open"
  );
}
