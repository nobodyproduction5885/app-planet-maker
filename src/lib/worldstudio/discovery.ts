import { createSeededRandom } from "../worldgen/random";
import { createStudioId } from "./ids";
import { clearProjectRedo } from "./snapshots";
import type {
  DiscoveryCard,
  DiscoveryCategory,
  DiscoveryDecision,
  OpenQuestion,
  WorldStudioState
} from "./types";
import { WORLD_STUDIO_LIMITS } from "./types";

const prompts: Record<DiscoveryCategory, readonly string[]> = {
  "hidden-cost": [
    "The system that keeps the largest settlement safe damages a place its citizens rarely see.",
    "A widely celebrated convenience quietly transfers risk to a politically weak region.",
    "The world's most reliable technology or ritual consumes something that cannot be replaced quickly."
  ],
  "local-custom": [
    "Travelers are expected to perform a practical courtesy that outsiders mistake for superstition.",
    "A common greeting records a person's relationship to weather, water, or public maintenance.",
    "Residents mark important decisions with an ordinary object rather than a formal document."
  ],
  "historical-lie": [
    "The official account of a founding victory hides that both sides depended on the same institution.",
    "A famous disaster occurred, but its accepted cause was invented later for political reasons.",
    "A revered explorer reached a place that was already inhabited and carefully mapped."
  ],
  "dangerous-resource": [
    "A valuable material becomes hazardous only after repeated use, making the harm easy to deny.",
    "The resource required for long-distance travel is produced by an unstable ecosystem.",
    "A seemingly abundant resource can be harvested safely only by a marginalized specialist group."
  ],
  "forbidden-place": [
    "An abandoned infrastructure site is forbidden because it still performs one essential function.",
    "A sacred boundary conceals a practical quarantine whose original reason has been forgotten.",
    "A place is illegal to map because maps alter who can claim responsibility for it."
  ],
  "ordinary-profession": [
    "A maintenance profession quietly decides which settlements remain connected to the wider world.",
    "A routine translator interprets not only language but competing systems of measurement and law.",
    "A seasonal worker knows more about political stability than the officials who employ them."
  ],
  "ecological-dependency": [
    "The dominant settlement depends on a species that reproduces only during disruptive weather.",
    "A predator considered dangerous is the only effective control on a crop-destroying organism.",
    "A celebrated landscape exists because of an unpopular decomposer or scavenger."
  ],
  "religious-dispute": [
    "Two traditions agree on the sacred event but disagree about which physical evidence counts.",
    "A minority interpretation treats a public miracle as an engineering failure with moral meaning.",
    "A religious office controls maintenance records that could contradict the official calendar."
  ],
  "infrastructure-problem": [
    "The fastest route bypasses the communities responsible for maintaining it.",
    "A city's water, waste, or energy system crosses a border that did not exist when it was built.",
    "An old standard still governs new construction because replacing it would isolate remote settlements."
  ],
  "technological-limitation": [
    "The most advanced technology works reliably only near a scarce environmental condition.",
    "A powerful system cannot distinguish legitimate authority from inherited access credentials.",
    "Automation handles routine cases well but fails around a culturally important exception."
  ]
};

const categorySections: Record<DiscoveryCategory, DiscoveryCard["linkedSections"]> = {
  "hidden-cost": ["cultures", "ecosystems"],
  "local-custom": ["cultures", "languages"],
  "historical-lie": ["mythology", "cultures"],
  "dangerous-resource": ["ecosystems", "cultures"],
  "forbidden-place": ["geography", "mythology"],
  "ordinary-profession": ["cultures"],
  "ecological-dependency": ["ecosystems", "climate"],
  "religious-dispute": ["mythology", "cultures"],
  "infrastructure-problem": ["geography", "cultures"],
  "technological-limitation": ["cultures", "geography"]
};

function normalizeVariant(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

function titleFor(category: DiscoveryCategory): string {
  return category
    .split("-")
    .map((part) => `${part.charAt(0).toUpperCase()}${part.slice(1)}`)
    .join(" ");
}

function orderedPromptIndexes(seed: string, category: DiscoveryCategory): number[] {
  const choices = prompts[category];
  return choices
    .map((_, index) => ({
      index,
      rank: createSeededRandom(seed, `world-studio:discovery:${category}:order:${index}`).next()
    }))
    .sort((left, right) => left.rank - right.rank || left.index - right.index)
    .map(({ index }) => index);
}

/** A reset is explicit: callers start a new deterministic deck by passing this empty list. */
export function resetDiscoveryDeck(): string[] {
  return [];
}

/**
 * Each category has a seeded order. Exclusions refer to stable prompt IDs, so
 * a prompt cannot repeat until the complete category deck is exhausted or the
 * caller deliberately resets its exclusion list.
 */
export function drawDiscoveryCard(
  seed: string,
  category: DiscoveryCategory,
  variant: number,
  excludedIds: readonly string[] = []
): DiscoveryCard {
  const normalizedSeed = seed.trim() || "world-studio";
  const choices = prompts[category];
  const order = orderedPromptIndexes(normalizedSeed, category);
  const excluded = new Set(excludedIds);
  const start = normalizeVariant(variant) % choices.length;

  for (let offset = 0; offset < choices.length; offset += 1) {
    const promptIndex = order[(start + offset) % choices.length] as number;
    const id = createStudioId("discovery", normalizedSeed, category, promptIndex);
    if (!excluded.has(id)) {
      return {
        id,
        category,
        title: titleFor(category),
        prompt: choices[promptIndex] as string,
        linkedSections: [...categorySections[category]],
        variant: normalizeVariant(variant) + offset
      };
    }
  }
  throw new Error(
    `No available discovery card remains for ${category}; reset the deck to draw again.`
  );
}

export function recordDiscoveryDecision(
  studio: WorldStudioState,
  card: DiscoveryCard,
  decision: Omit<DiscoveryDecision, "cardId">
): WorldStudioState {
  const next = clearProjectRedo(studio);
  const nextDecision: DiscoveryDecision = { ...structuredClone(decision), cardId: card.id };
  next.discoveryDecisions = [
    ...next.discoveryDecisions.filter((candidate) => candidate.cardId !== card.id),
    nextDecision
  ].slice(-WORLD_STUDIO_LIMITS.maxDiscoveryDecisions);
  next.dismissedDiscoveryCardIds =
    decision.status === "dismissed"
      ? Array.from(new Set([...next.dismissedDiscoveryCardIds, card.id])).slice(
          -WORLD_STUDIO_LIMITS.maxDismissedDiscoveryCards
        )
      : next.dismissedDiscoveryCardIds.filter((id) => id !== card.id);
  return next;
}

export function discoveryCardToQuestion(
  card: DiscoveryCard,
  createdAt: string,
  priority: OpenQuestion["priority"] = "medium"
): OpenQuestion {
  return {
    id: createStudioId("question", "discovery", card.id),
    title: card.title,
    question: card.prompt,
    status: "open",
    priority,
    linkedSections: [...card.linkedSections],
    linkedEntityIds: [],
    source: "discovery",
    sourceId: card.id,
    createdAt,
    resolutionNotes: ""
  };
}
