import { describe, expect, it } from "vitest";
import { defaultPlanetConfig, generateWorldSummary } from "@/lib/worldgen/presets";
import { createEmptyWorldSpatial, WORLD_SCHEMA_VERSION } from "@/lib/worldgen/schema";
import { evaluateCoherence, recordCoherenceDecision } from "@/lib/worldstudio/coherence";
import {
  drawDiscoveryCard,
  recordDiscoveryDecision,
  resetDiscoveryDeck
} from "@/lib/worldstudio/discovery";
import {
  acceptTargetedIdea,
  acceptWhatIf,
  createWhatIfAcceptedStateTransform,
  generateTargetedIdeaAlternatives,
  generateWhatIfPrompts,
  previewTargetedIdeaTransform,
  previewWhatIfTransform,
  rejectTargetedIdea,
  rejectWhatIf
} from "@/lib/worldstudio/ideas";
import {
  createOpenQuestion,
  deleteOpenQuestion,
  setOpenQuestionStatus,
  updateOpenQuestion
} from "@/lib/worldstudio/questions";
import { createInitialStudioState } from "@/lib/worldstudio/snapshots";
import {
  createBlankWorldSummary,
  editSparkItem,
  generateWorldSparkProposal,
  previewSparkProposalTransform,
  previewSparkProposalProjectTransform,
  rerollSparkItem,
  setSparkItemLocked
} from "@/lib/worldstudio/spark";
import type { WorldAcceptedState } from "@/lib/worldstudio/types";

function acceptedState(seed = "creative-test"): WorldAcceptedState {
  const config = { ...defaultPlanetConfig, name: "Creative Test", techLevel: 5, magicLevel: 5 };
  const spatial = createEmptyWorldSpatial();
  spatial.regions = [
    {
      id: "region-delta",
      name: "Delta",
      polygon: [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 1 }
      ],
      tags: [],
      semanticKey: "region.delta"
    }
  ];
  spatial.settlements = [
    {
      id: "settlement-lantern",
      name: "Lantern",
      position: { x: 1, y: 1 },
      scale: "city",
      tags: [],
      semanticKey: "settlement.lantern"
    }
  ];
  spatial.routes = [
    {
      id: "route-lantern",
      name: "Lantern Way",
      kind: "road",
      path: [
        { x: 0, y: 0 },
        { x: 1, y: 1 }
      ],
      traversalCost: 1,
      semanticKey: "route.lantern"
    }
  ];
  spatial.pointsOfInterest = [
    {
      id: "poi-ledger",
      name: "Old Ledger",
      kind: "landmark",
      position: { x: 1, y: 0 },
      tags: [],
      dangerLevel: 0,
      semanticKey: "poi.ledger"
    }
  ];
  return {
    projectName: config.name,
    config,
    generation: { seed, schemaVersion: WORLD_SCHEMA_VERSION },
    summary: generateWorldSummary(config, seed),
    spatial,
    assetBindings: []
  };
}

const answers = {
  medium: "novel" as const,
  emotionalTone: "quietly defiant",
  strangeness: 4,
  requiredTruths: "maintenance matters",
  excludedConcepts: "prophecy"
};

describe("World Studio creative foundations", () => {
  it("keeps every Spark reroll deterministic, distinct, lock-stable, and isolated", () => {
    const proposal = generateWorldSparkProposal("guided", "spark-creative", {
      ...answers,
      strangeness: Number.NaN
    });
    expect(proposal.answers.strangeness).toBe(0);
    for (const item of proposal.items.filter(
      (candidate, index, all) => all.findIndex((other) => other.kind === candidate.kind) === index
    )) {
      const rerolled = rerollSparkItem(proposal, item.id);
      const changed = rerolled.items.find((candidate) => candidate.id === item.id);
      expect(changed?.text).not.toBe(item.text);
      expect(rerolled).not.toBe(proposal);
      expect(rerolled.items).not.toBe(proposal.items);
    }
    const locked = setSparkItemLocked(proposal, proposal.items[0]?.id ?? "", true);
    const lockedReroll = rerollSparkItem(locked, locked.items[0]?.id ?? "");
    expect(lockedReroll).toEqual(locked);
    expect(lockedReroll).not.toBe(locked);
    const edited = editSparkItem(locked, locked.items[0]?.id ?? "", "Authored premise");
    expect(edited.items[0]).toMatchObject({ edited: true, locked: true, text: "Authored premise" });
    expect(locked.items[0]?.text).not.toBe("Authored premise");
  });

  it("uses a bounded deterministic candidate set without repeating prior Spark rerolls", () => {
    const initial = generateWorldSparkProposal("guided", "spark-reroll-history", answers);
    const target = initial.items.find((item) => item.kind === "mystery");
    expect(target).toBeDefined();

    let current = initial;
    const seen = new Set<string>();
    let exhausted = false;
    for (let attempt = 0; attempt < 64; attempt += 1) {
      const item = current.items.find((candidate) => candidate.id === target!.id)!;
      expect(seen.has(item.text)).toBe(false);
      seen.add(item.text);
      try {
        current = rerollSparkItem(current, target!.id);
      } catch (error) {
        expect(error).toBeInstanceOf(Error);
        expect((error as Error).message).toContain("No distinct Spark mystery reroll remains.");
        exhausted = true;
        break;
      }
    }
    expect(exhausted).toBe(true);
    expect(seen.size).toBeLessThan(64);

    let replay = generateWorldSparkProposal("guided", "spark-reroll-history", answers);
    for (let attempt = 1; attempt < seen.size; attempt += 1) {
      replay = rerollSparkItem(replay, target!.id);
    }
    expect(replay).toEqual(current);
  });

  it("provides a blank six-section world and a scoped Spark transform", () => {
    const blank = createBlankWorldSummary(" blank ");
    expect(
      Object.values(blank).every((section) => section.text === "" && section.origin === "edited")
    ).toBe(true);
    const state = acceptedState();
    const proposal = generateWorldSparkProposal("guided", "transform", answers);
    const preview = previewSparkProposalTransform(state, proposal, {
      targetSection: "cultures",
      itemIds: [proposal.items[0]?.id ?? ""]
    });
    expect(preview.acceptedState.summary.cultures.revision).toBe(
      state.summary.cultures.revision + 1
    );
    expect(preview.acceptedState.summary.geography).toBe(state.summary.geography);
    expect(state.summary.cultures.text).not.toContain(preview.appliedText);

    const projectPreview = previewSparkProposalProjectTransform(state, proposal);
    expect(projectPreview.appliedSections.map((entry) => entry.sectionKey)).toEqual([
      "geography",
      "cultures",
      "mythology"
    ]);
    for (const key of ["geography", "cultures", "mythology"] as const) {
      expect(projectPreview.acceptedState.summary[key].revision).toBe(
        state.summary[key].revision + 1
      );
    }
    expect(projectPreview.acceptedState.summary.climate).toBe(state.summary.climate);
    expect(projectPreview.acceptedState.summary.languages).toBe(state.summary.languages);
    expect(projectPreview.acceptedState.summary.ecosystems).toBe(state.summary.ecosystems);
  });

  it("draws every Discovery prompt once before requiring an explicit reset and isolates decisions", () => {
    const exclusions = resetDiscoveryDeck();
    const cards = Array.from({ length: 3 }, () => {
      const card = drawDiscoveryCard("deck", "hidden-cost", 0, exclusions);
      exclusions.push(card.id);
      return card;
    });
    expect(new Set(cards.map((card) => card.prompt)).size).toBe(3);
    expect(() => drawDiscoveryCard("deck", "hidden-cost", 0, exclusions)).toThrow(/reset/i);
    expect(drawDiscoveryCard("deck", "hidden-cost", 0, resetDiscoveryDeck())).toEqual(cards[0]);
    const studio = createInitialStudioState(acceptedState(), "2026-08-02T00:00:00.000Z");
    const next = recordDiscoveryDecision(studio, cards[0]!, {
      status: "dismissed",
      decidedAt: "2026-08-02T00:01:00.000Z"
    });
    next.dismissedDiscoveryCardIds.push("local-change");
    expect(studio.dismissedDiscoveryCardIds).toEqual([]);
  });

  it("rejects blank question updates and supports an isolated lifecycle", () => {
    const studio = createInitialStudioState(acceptedState(), "2026-08-02T00:00:00.000Z");
    const created = createOpenQuestion(studio, {
      title: "Who repairs the road?",
      question: "Who repairs Lantern Way after the flood?",
      createdAt: "2026-08-02T00:01:00.000Z"
    });
    created.question.title = "Caller mutation";
    expect(created.studio.openQuestions[0]?.title).toBe("Who repairs the road?");
    expect(() => updateOpenQuestion(created.studio, created.question.id, { title: "  " })).toThrow(
      /required/i
    );
    const resolved = setOpenQuestionStatus(
      created.studio,
      created.question.id,
      "resolved",
      "2026-08-02T00:02:00.000Z"
    );
    const reopened = setOpenQuestionStatus(
      resolved,
      created.question.id,
      "in-progress",
      "2026-08-02T00:03:00.000Z"
    );
    expect(reopened.openQuestions[0]?.resolvedAt).toBeUndefined();
    expect(deleteOpenQuestion(reopened, created.question.id).openQuestions).toEqual([]);
  });
});

describe("World Studio coherence and alternatives", () => {
  it("evaluates all six versioned coherence rules in positive and negative cases", () => {
    const state = acceptedState();
    state.spatial.routes = [];
    state.spatial.pointsOfInterest = [];
    state.spatial.regions = [];
    state.spatial.settlements = [];
    state.spatial.grid = {
      width: 1,
      height: 1,
      cells: [
        { x: 0, y: 0, terrain: "plain", walkable: true, movementCost: 1, semanticKey: "plain" }
      ]
    };
    state.config.techLevel = 9;
    state.config.magicLevel = 9;
    state.summary.climate.text = "A tidal ocean monsoon governs the year.";
    state.summary.ecosystems.text = "The reeds define a fragile habitat.";
    state.summary.mythology.text = "An empire collapsed after a war.";
    state.summary.cultures.text = "Communities preserve inherited customs.";
    state.spatial.settlements = [
      {
        id: "capital",
        name: "Capital",
        position: { x: 0, y: 0 },
        scale: "capital",
        tags: [],
        semanticKey: "settlement.capital"
      }
    ];
    const categories = evaluateCoherence(state).map((challenge) => challenge.category);
    expect(categories).toEqual(
      expect.arrayContaining([
        "climate-geography",
        "technology-infrastructure",
        "population-resources",
        "magic-institutions",
        "species-habitat",
        "history-politics"
      ])
    );
    state.summary.mythology.text = "No institution, order, or law governs magic after the war.";
    expect(evaluateCoherence(state).map((challenge) => challenge.category)).toContain(
      "magic-institutions"
    );
    state.spatial.grid.cells[0]!.terrain = "water";
    state.spatial.grid.cells[0]!.walkable = false;
    state.spatial.routes = [
      { id: "route", name: "Route", kind: "road", path: [], traversalCost: 1, semanticKey: "route" }
    ];
    state.spatial.pointsOfInterest = [
      {
        id: "resource",
        name: "Farm",
        kind: "resource",
        position: { x: 0, y: 0 },
        tags: [],
        dangerLevel: 0,
        semanticKey: "resource"
      }
    ];
    state.spatial.regions = [
      { id: "region", name: "Wetland", polygon: [], tags: [], semanticKey: "region" }
    ];
    state.summary.mythology.text = "A temple remembers the war.";
    state.summary.cultures.text = "A council governs the cities.";
    expect(evaluateCoherence(state)).toEqual([]);
    const studio = createInitialStudioState(state, "2026-08-02T00:00:00.000Z");
    expect(() =>
      recordCoherenceDecision(
        studio,
        "coherence-test",
        "intentionally-ignored",
        " ",
        "2026-08-02T00:01:00.000Z"
      )
    ).toThrow(/explanation/i);
  });

  it("creates deterministic targeted alternatives and six branch-ready What-if previews", () => {
    const state = acceptedState("ideas");
    const ideas = generateTargetedIdeaAlternatives(
      state,
      { sectionKey: "cultures", entityId: "settlement-lantern" },
      "idea-seed"
    );
    expect(
      generateTargetedIdeaAlternatives(
        state,
        { sectionKey: "cultures", entityId: "settlement-lantern" },
        "idea-seed"
      )
    ).toEqual(ideas);
    expect(ideas.map((idea) => idea.lens)).toEqual(["grounded", "dramatic", "strange"]);
    const preview = previewTargetedIdeaTransform(state, ideas[0]!);
    expect(preview.acceptedState.summary.geography).toBe(state.summary.geography);
    expect(preview.transform.affectedEntityIds).toEqual(["settlement-lantern"]);
    expect(
      acceptTargetedIdea(state, ideas[0]!, "2026-08-02T00:01:00.000Z").provenance.outcome
    ).toBe("accepted");
    expect(rejectTargetedIdea(ideas[0]!, "2026-08-02T00:01:00.000Z").outcome).toBe("rejected");

    const whatIfs = generateWhatIfPrompts(state, "what-if-seed");
    expect(whatIfs).toHaveLength(6);
    expect(whatIfs.map((proposal) => proposal.title)).toEqual([
      "What if magic becomes illegal?",
      "What if the largest city loses water access?",
      "What if the founding myth is false?",
      "What if the empire never existed?",
      "What if a keystone species disappears?",
      "What if the main route becomes unusable?"
    ]);
    expect(whatIfs.every((proposal) => proposal.spatialPreview.length === 1)).toBe(true);
    const whatIfPreview = previewWhatIfTransform(state, whatIfs[0]!);
    expect(createWhatIfAcceptedStateTransform(whatIfs[0]!)(state)).toEqual(
      whatIfPreview.acceptedState
    );
    expect(
      acceptWhatIf(state, whatIfs[0]!, "2026-08-02T00:02:00.000Z").transform.acceptanceKind
    ).toBe("what-if-accept");
    expect(rejectWhatIf(whatIfs[0]!, "2026-08-02T00:02:00.000Z").outcome).toBe("rejected");

    const waterLoss = previewWhatIfTransform(state, whatIfs[1]!);
    expect(waterLoss.acceptedState.spatial.settlements[0]?.tags).toContain("water-access-lost");
    const routeLoss = previewWhatIfTransform(state, whatIfs[5]!);
    expect(routeLoss.acceptedState.spatial.routes[0]?.traversalCost).toBe(1_000_000);
    expect(state.spatial.settlements[0]?.tags).toEqual([]);
    expect(state.spatial.routes[0]?.traversalCost).toBe(1);
  });
});
