import { createSeededRandom } from "../worldgen/random";
import { replaceWorldSection, reviseWorldSection } from "../worldgen/sections";
import { WORLD_SECTION_KEYS, type WorldSectionKey } from "../worldgen/schema";
import { createStudioId } from "./ids";
import type { WorldAcceptedState } from "./types";

export type WorldIdeaLens = "grounded" | "dramatic" | "strange";

export type WorldCreativeTarget = { sectionKey: WorldSectionKey; entityId?: string };

export type WorldSpatialPreview = {
  kind: "route" | "settlement" | "region" | "point-of-interest" | "section-context";
  entityId?: string;
  action: string;
  detail: string;
};

export type WorldCreativeTransformMetadata = {
  acceptanceKind: "spark-accept" | "what-if-accept" | "world-transform";
  targetSection: WorldSectionKey;
  baseRevision: number;
  nextRevision: number;
  affectedSectionKeys: WorldSectionKey[];
  affectedEntityIds: string[];
  spatialPreview: WorldSpatialPreview[];
};

export type WorldIdeaProposal = {
  id: string;
  kind: "targeted-idea";
  lens: WorldIdeaLens;
  seed: string;
  variant: number;
  target: WorldCreativeTarget;
  title: string;
  text: string;
  affectedSectionKeys: WorldSectionKey[];
  affectedEntityIds: string[];
  transform: WorldCreativeTransformMetadata;
};

export type WorldWhatIfProposal = {
  id: string;
  kind: "what-if";
  seed: string;
  variant: number;
  title: string;
  prompt: string;
  target: WorldCreativeTarget;
  proposedText: string;
  affectedSectionKeys: WorldSectionKey[];
  affectedEntityIds: string[];
  spatialPreview: WorldSpatialPreview[];
  transform: WorldCreativeTransformMetadata;
};

export type WorldCreativeDecision = {
  proposalId: string;
  proposalKind: WorldIdeaProposal["kind"] | WorldWhatIfProposal["kind"];
  outcome: "accepted" | "rejected";
  decidedAt: string;
  seed: string;
  variant: number;
  target: WorldCreativeTarget;
  affectedSectionKeys: WorldSectionKey[];
  affectedEntityIds: string[];
  transform: WorldCreativeTransformMetadata;
};

export type WorldCreativeTransformPreview = {
  acceptedState: WorldAcceptedState;
  transform: WorldCreativeTransformMetadata;
};

export type WorldCreativeAcceptance = WorldCreativeTransformPreview & {
  provenance: WorldCreativeDecision;
};

const lenses: readonly WorldIdeaLens[] = ["grounded", "dramatic", "strange"];

const ideaTemplates: Record<WorldIdeaLens, readonly string[]> = {
  grounded: [
    "Give {focus} a practical supply chain, maintenance burden, and accountable group.",
    "Show how {focus} changes travel, work, waste, and the obligations people cannot refuse."
  ],
  dramatic: [
    "Make {focus} force two sympathetic groups into a choice where each outcome costs something essential.",
    "Turn {focus} into a deadline that rewards one commitment and closes another forever."
  ],
  strange: [
    "Give {focus} one observable physical behavior that remains useful and unsettling at the same time.",
    "Make {focus} obey an odd conservation rule that creates a profession, taboo, and opportunity."
  ]
};

function normalizeSeed(seed: string): string {
  return seed.trim() || "world-studio";
}

function normalizeVariant(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

function assertTarget(target: WorldCreativeTarget): void {
  if (!WORLD_SECTION_KEYS.includes(target.sectionKey)) {
    throw new Error("Creative target must identify one of the six world sections.");
  }
}

function entityFor(state: WorldAcceptedState, entityId: string | undefined) {
  if (!entityId) return undefined;
  return [
    ...state.spatial.regions,
    ...state.spatial.settlements,
    ...state.spatial.routes,
    ...state.spatial.pointsOfInterest
  ].find((entity) => entity.id === entityId);
}

function transformSection(
  state: WorldAcceptedState,
  target: WorldCreativeTarget,
  text: string,
  acceptanceKind: WorldCreativeTransformMetadata["acceptanceKind"],
  spatialPreview: readonly WorldSpatialPreview[]
): WorldCreativeTransformPreview {
  assertTarget(target);
  const addedText = text.trim();
  if (!addedText) throw new Error("Creative transforms require non-empty proposed text.");
  const previous = state.summary[target.sectionKey];
  const nextText = previous.text.trim() ? `${previous.text.trim()}\n\n${addedText}` : addedText;
  const nextSection = reviseWorldSection(previous, nextText, "edited", "manual-edit");
  return {
    acceptedState: {
      ...state,
      summary: replaceWorldSection(state.summary, target.sectionKey, nextSection)
    },
    transform: {
      acceptanceKind,
      targetSection: target.sectionKey,
      baseRevision: previous.revision,
      nextRevision: nextSection.revision,
      affectedSectionKeys: [target.sectionKey],
      affectedEntityIds: target.entityId ? [target.entityId] : [],
      spatialPreview: structuredClone([...spatialPreview])
    }
  };
}

function decisionFor(
  proposal: WorldIdeaProposal | WorldWhatIfProposal,
  outcome: WorldCreativeDecision["outcome"],
  decidedAt: string
): WorldCreativeDecision {
  return {
    proposalId: proposal.id,
    proposalKind: proposal.kind,
    outcome,
    decidedAt,
    seed: proposal.seed,
    variant: proposal.variant,
    target: structuredClone(proposal.target),
    affectedSectionKeys: [...proposal.affectedSectionKeys],
    affectedEntityIds: [...proposal.affectedEntityIds],
    transform: structuredClone(proposal.transform)
  };
}

/** Returns deterministic Grounded, Dramatic, and Strange alternatives for a selected section or entity. */
export function generateTargetedIdeaAlternatives(
  state: WorldAcceptedState,
  target: WorldCreativeTarget,
  seed: string,
  variant = 0
): WorldIdeaProposal[] {
  assertTarget(target);
  const normalizedSeed = normalizeSeed(seed);
  const normalizedVariant = normalizeVariant(variant);
  const entity = entityFor(state, target.entityId);
  if (target.entityId && !entity) {
    throw new Error(`Creative target references missing spatial entity ${target.entityId}.`);
  }
  const focus = entity?.name ?? target.sectionKey;
  const section = state.summary[target.sectionKey];
  return lenses.map((lens) => {
    const template = createSeededRandom(
      normalizedSeed,
      `world-studio:idea:${lens}:${target.sectionKey}:${target.entityId ?? "section"}:${normalizedVariant}`
    ).pick(ideaTemplates[lens]);
    const spatialPreview: WorldSpatialPreview[] = target.entityId
      ? [
          {
            kind: "section-context",
            entityId: target.entityId,
            action: "contextualized",
            detail: focus
          }
        ]
      : [];
    const transform: WorldCreativeTransformMetadata = {
      acceptanceKind: "world-transform",
      targetSection: target.sectionKey,
      baseRevision: section.revision,
      nextRevision: section.revision + 1,
      affectedSectionKeys: [target.sectionKey],
      affectedEntityIds: target.entityId ? [target.entityId] : [],
      spatialPreview: structuredClone(spatialPreview)
    };
    return {
      id: createStudioId(
        "idea",
        normalizedSeed,
        lens,
        target.sectionKey,
        target.entityId ?? "section",
        normalizedVariant
      ),
      kind: "targeted-idea",
      lens,
      seed: normalizedSeed,
      variant: normalizedVariant,
      target: structuredClone(target),
      title: `${lens.charAt(0).toUpperCase()}${lens.slice(1)} alternative for ${focus}`,
      text: template.replace("{focus}", focus),
      affectedSectionKeys: [target.sectionKey],
      affectedEntityIds: target.entityId ? [target.entityId] : [],
      transform
    };
  });
}

export function previewTargetedIdeaTransform(
  state: WorldAcceptedState,
  proposal: WorldIdeaProposal
): WorldCreativeTransformPreview {
  return transformSection(
    state,
    proposal.target,
    proposal.text,
    "world-transform",
    proposal.transform.spatialPreview
  );
}

export function acceptTargetedIdea(
  state: WorldAcceptedState,
  proposal: WorldIdeaProposal,
  decidedAt: string
): WorldCreativeAcceptance {
  return {
    ...previewTargetedIdeaTransform(state, proposal),
    provenance: decisionFor(proposal, "accepted", decidedAt)
  };
}

export function rejectTargetedIdea(
  proposal: WorldIdeaProposal,
  decidedAt: string
): WorldCreativeDecision {
  return decisionFor(proposal, "rejected", decidedAt);
}

type WhatIfSpec = {
  id: string;
  title: string;
  prompt: string;
  sectionKey: WorldSectionKey;
  entityKind: WorldSpatialPreview["kind"];
  action: string;
  fallback: string;
};

const whatIfSpecs: readonly WhatIfSpec[] = [
  {
    id: "magic-illegal",
    title: "What if magic becomes illegal?",
    prompt:
      "What if the practice of magic becomes illegal across every institution that once depended on it?",
    sectionKey: "cultures",
    entityKind: "section-context",
    action: "criminalized",
    fallback: "the prohibition changes institutions before it has a single mapped location"
  },
  {
    id: "largest-city-water-loss",
    title: "What if the largest city loses water access?",
    prompt: "What if the largest city loses reliable access to the water that keeps it alive?",
    sectionKey: "geography",
    entityKind: "settlement",
    action: "water-access-lost",
    fallback: "no city is represented, so the water crisis begins as an open spatial question"
  },
  {
    id: "founding-myth-false",
    title: "What if the founding myth is false?",
    prompt: "What if physical evidence makes the founding myth impossible to defend?",
    sectionKey: "mythology",
    entityKind: "point-of-interest",
    action: "reveals-counterevidence",
    fallback: "the evidence must be made portable or archival before it has a location"
  },
  {
    id: "empire-never-existed",
    title: "What if the empire never existed?",
    prompt: "What if the empire that organizes public history never existed at all?",
    sectionKey: "mythology",
    entityKind: "section-context",
    action: "historically-disproved",
    fallback: "the historical revision spreads through records, borders, and inherited names"
  },
  {
    id: "keystone-loss",
    title: "What if a keystone species disappears?",
    prompt:
      "What if an ordinary-looking species disappears and exposes a hidden ecosystem dependency?",
    sectionKey: "ecosystems",
    entityKind: "region",
    action: "ecologically-destabilized",
    fallback: "the hidden dependency becomes an open mapping question"
  },
  {
    id: "main-route-unusable",
    title: "What if the main route becomes unusable?",
    prompt:
      "What if the main route becomes unusable before its maintenance burden can be transferred?",
    sectionKey: "geography",
    entityKind: "route",
    action: "unusable",
    fallback: "the missing transport network becomes the pressure"
  }
];

function spatialCandidates(
  state: WorldAcceptedState,
  kind: WhatIfSpec["entityKind"]
): Array<{ id: string; name: string }> {
  switch (kind) {
    case "route":
      return [...state.spatial.routes].sort((left, right) => left.id.localeCompare(right.id));
    case "settlement":
      return [...state.spatial.settlements].sort((left, right) => left.id.localeCompare(right.id));
    case "region":
      return [...state.spatial.regions].sort((left, right) => left.id.localeCompare(right.id));
    case "point-of-interest":
      return [...state.spatial.pointsOfInterest].sort((left, right) =>
        left.id.localeCompare(right.id)
      );
    case "section-context":
      return [];
  }
}

/** Generates the fixed six deterministic What-if prompts and their branch-ready transform metadata. */
export function generateWhatIfPrompts(
  state: WorldAcceptedState,
  seed: string,
  variant = 0
): WorldWhatIfProposal[] {
  const normalizedSeed = normalizeSeed(seed);
  const normalizedVariant = normalizeVariant(variant);
  return whatIfSpecs.map((spec, index) => {
    const candidates = spatialCandidates(state, spec.entityKind);
    const entity =
      spec.id === "largest-city-water-loss"
        ? [...state.spatial.settlements]
            .filter((settlement) => settlement.scale === "city" || settlement.scale === "capital")
            .sort((left, right) => {
              const scale = { village: 0, town: 1, city: 2, capital: 3 };
              return scale[right.scale] - scale[left.scale] || left.id.localeCompare(right.id);
            })[0]
        : spec.id === "main-route-unusable"
          ? candidates[0]
          : candidates.length
            ? createSeededRandom(
                normalizedSeed,
                `world-studio:what-if:${spec.id}:${normalizedVariant}:${index}`
              ).pick(candidates)
            : undefined;
    const detail = entity ? `${entity.name} (${entity.id})` : spec.fallback;
    const spatialPreview: WorldSpatialPreview[] = [
      {
        kind: entity ? spec.entityKind : "section-context",
        ...(entity ? { entityId: entity.id } : {}),
        action: spec.action,
        detail
      }
    ];
    const target: WorldCreativeTarget = {
      sectionKey: spec.sectionKey,
      ...(entity ? { entityId: entity.id } : {})
    };
    const section = state.summary[spec.sectionKey];
    const transform: WorldCreativeTransformMetadata = {
      acceptanceKind: "what-if-accept",
      targetSection: spec.sectionKey,
      baseRevision: section.revision,
      nextRevision: section.revision + 1,
      affectedSectionKeys: [spec.sectionKey],
      affectedEntityIds: entity ? [entity.id] : [],
      spatialPreview: structuredClone(spatialPreview)
    };
    return {
      id: createStudioId(
        "what-if",
        normalizedSeed,
        spec.id,
        normalizedVariant,
        entity?.id ?? "none"
      ),
      kind: "what-if",
      seed: normalizedSeed,
      variant: normalizedVariant,
      title: spec.title,
      prompt: spec.prompt,
      target,
      proposedText: `${spec.prompt} Spatial pressure: ${detail}.`,
      affectedSectionKeys: [spec.sectionKey],
      affectedEntityIds: entity ? [entity.id] : [],
      spatialPreview,
      transform
    };
  });
}

export function previewWhatIfTransform(
  state: WorldAcceptedState,
  proposal: WorldWhatIfProposal
): WorldCreativeTransformPreview {
  const preview = transformSection(
    state,
    proposal.target,
    proposal.proposedText,
    "what-if-accept",
    proposal.spatialPreview
  );
  const spatial = structuredClone(preview.acceptedState.spatial);
  for (const change of proposal.spatialPreview) {
    if (!change.entityId) continue;
    if (change.kind === "route") {
      spatial.routes = spatial.routes.map((route) =>
        route.id === change.entityId ? { ...route, traversalCost: 1_000_000 } : route
      );
    } else if (change.kind === "settlement") {
      spatial.settlements = spatial.settlements.map((settlement) =>
        settlement.id === change.entityId
          ? { ...settlement, tags: [...new Set([...settlement.tags, change.action])] }
          : settlement
      );
    } else if (change.kind === "region") {
      spatial.regions = spatial.regions.map((region) =>
        region.id === change.entityId
          ? {
              ...region,
              tags: [...new Set([...region.tags, change.action])],
              traversalCost: Math.min(1_000_000, (region.traversalCost ?? 1) + 5)
            }
          : region
      );
    } else if (change.kind === "point-of-interest") {
      spatial.pointsOfInterest = spatial.pointsOfInterest.map((point) =>
        point.id === change.entityId
          ? {
              ...point,
              tags: [...new Set([...point.tags, change.action])],
              dangerLevel: Math.max(point.dangerLevel, 3)
            }
          : point
      );
    }
  }
  return {
    ...preview,
    acceptedState: {
      ...preview.acceptedState,
      spatial
    }
  };
}

export function createWhatIfAcceptedStateTransform(
  proposal: WorldWhatIfProposal
): (state: WorldAcceptedState) => WorldAcceptedState {
  return (state) => previewWhatIfTransform(state, proposal).acceptedState;
}

export function acceptWhatIf(
  state: WorldAcceptedState,
  proposal: WorldWhatIfProposal,
  decidedAt: string
): WorldCreativeAcceptance {
  return {
    ...previewWhatIfTransform(state, proposal),
    provenance: decisionFor(proposal, "accepted", decidedAt)
  };
}

export function rejectWhatIf(
  proposal: WorldWhatIfProposal,
  decidedAt: string
): WorldCreativeDecision {
  return decisionFor(proposal, "rejected", decidedAt);
}
