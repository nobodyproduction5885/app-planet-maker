import { describe, expect, it } from "vitest";
import { defaultPlanetConfig, generateWorldSummary } from "@/lib/worldgen/presets";
import { createEmptyWorldSpatial, WORLD_SCHEMA_VERSION } from "@/lib/worldgen/schema";
import { evaluateCoherence } from "@/lib/worldstudio/coherence";
import { exportWorldStudioProfile } from "@/lib/worldstudio/outputs";
import {
  createOpenQuestion,
  setOpenQuestionStatus,
  updateOpenQuestion
} from "@/lib/worldstudio/questions";
import { searchWorldStudio } from "@/lib/worldstudio/search";
import { createInitialStudioState, createNamedSnapshot } from "@/lib/worldstudio/snapshots";
import type { WorldAcceptedState } from "@/lib/worldstudio/types";

function acceptedState(): WorldAcceptedState {
  const config = { ...defaultPlanetConfig, name: "The Glass Meridian", techLevel: 8 };
  const spatial = createEmptyWorldSpatial();
  spatial.regions = [
    {
      id: "region-glass-coast",
      name: "Glass Coast",
      polygon: [
        { x: 10, y: 10 },
        { x: 40, y: 10 },
        { x: 40, y: 40 },
        { x: 10, y: 40 }
      ],
      tags: ["coastal", "stormglass"],
      semanticKey: "region.coast"
    }
  ];
  spatial.settlements = [
    {
      id: "settlement-lantern-port",
      name: "Lantern Port",
      position: { x: 24, y: 25 },
      scale: "city",
      regionId: "region-glass-coast",
      tags: ["trade", "canals"],
      semanticKey: "settlement.city"
    }
  ];
  spatial.pointsOfInterest = [
    {
      id: "poi-broken-beacon",
      name: "Broken Beacon",
      kind: "landmark",
      position: { x: 28, y: 18 },
      tags: ["sacred", "navigation"],
      dangerLevel: 3,
      semanticKey: "poi.beacon"
    }
  ];
  return {
    projectName: config.name,
    config,
    generation: { seed: "glass-meridian", schemaVersion: WORLD_SCHEMA_VERSION },
    summary: generateWorldSummary(config, "glass-meridian"),
    spatial,
    assetBindings: []
  };
}

describe("World Studio open questions", () => {
  it("creates, edits, and resolves questions with stable links", () => {
    const state = acceptedState();
    let studio = createInitialStudioState(state, "2026-08-01T12:00:00.000Z");
    const created = createOpenQuestion(studio, {
      title: "Canal maintenance",
      question: "Who maintains the storm canals when the trade guild refuses?",
      priority: "high",
      linkedSections: ["cultures", "geography", "cultures"],
      linkedEntityIds: ["settlement-lantern-port"],
      createdAt: "2026-08-01T12:01:00.000Z"
    });
    studio = created.studio;
    expect(created.question.linkedSections).toEqual(["cultures", "geography"]);

    studio = updateOpenQuestion(studio, created.question.id, {
      resolutionNotes: "The canal wardens are independent of the guild."
    });
    studio = setOpenQuestionStatus(
      studio,
      created.question.id,
      "resolved",
      "2026-08-01T12:02:00.000Z"
    );
    expect(studio.openQuestions[0]).toMatchObject({
      status: "resolved",
      resolvedAt: "2026-08-01T12:02:00.000Z",
      resolutionNotes: "The canal wardens are independent of the guild."
    });
  });
});

describe("World Studio search", () => {
  it("searches sections, snapshots, questions, warnings, and spatial entities", () => {
    const state = acceptedState();
    state.summary.cultures.text += "\nThe canal wardens maintain public infrastructure.";
    let studio = createInitialStudioState(state, "2026-08-01T12:00:00.000Z");
    studio = createNamedSnapshot(studio, state, {
      name: "Before canal reform",
      description: "The city still depends on the old canal guild.",
      createdAt: "2026-08-01T12:01:00.000Z"
    });
    studio = createOpenQuestion(studio, {
      title: "Canal authority",
      question: "Who controls the canal gates?",
      linkedEntityIds: ["settlement-lantern-port"],
      createdAt: "2026-08-01T12:02:00.000Z"
    }).studio;

    const results = searchWorldStudio("canal", state, studio, evaluateCoherence(state));
    expect(results.map((result) => result.kind)).toEqual(
      expect.arrayContaining(["section", "snapshot", "question", "settlement"])
    );
    expect(results[0]?.score).toBeGreaterThan(0);
  });
});

describe("World Studio output profiles", () => {
  it("produces writer, GM, design, and pitch outputs from accepted data", () => {
    const state = acceptedState();
    let studio = createInitialStudioState(state, "2026-08-01T12:00:00.000Z");
    studio = createOpenQuestion(studio, {
      title: "Beacon history",
      question: "Why was the Broken Beacon abandoned?",
      priority: "critical",
      linkedSections: ["mythology", "geography"],
      linkedEntityIds: ["poi-broken-beacon"],
      createdAt: "2026-08-01T12:01:00.000Z"
    }).studio;
    const challenges = evaluateCoherence(state);

    const writer = exportWorldStudioProfile("writer-bible", state, studio, challenges);
    const gm = exportWorldStudioProfile("gm-packet", state, studio, challenges);
    const design = exportWorldStudioProfile("game-design-brief", state, studio, challenges);
    const pitch = exportWorldStudioProfile("one-page-pitch", state, studio, challenges);

    expect(writer).toContain("# The Glass Meridian");
    expect(writer).toContain("## Open questions");
    expect(gm).toContain("Lantern Port");
    expect(gm).toContain("Broken Beacon");
    expect(design).toContain("## World constraints");
    expect(pitch).toContain("## Questions that create momentum");
    expect(pitch).toContain("Why was the Broken Beacon abandoned?");
  });

  it("honors player-safe, GM-hidden, resolved-question, and coherence settings", () => {
    const state = acceptedState();
    const marker = "Acceptance GM-hidden domain marker";
    state.summary.cultures.text += `\n${marker}`;
    let studio = createInitialStudioState(state, "2026-08-01T12:00:00.000Z");
    studio = createOpenQuestion(studio, {
      title: "Resolved route",
      question: "Who restored the route?",
      linkedSections: ["geography"],
      createdAt: "2026-08-01T12:01:00.000Z"
    }).studio;
    studio.openQuestions[0]!.status = "resolved";
    studio.openQuestions[0]!.resolutionNotes = "The tide guild restored it.";
    studio.outputProfileSettings = {
      ...studio.outputProfileSettings,
      playerSafe: true,
      gmHiddenSectionKeys: ["cultures"],
      includeResolvedQuestions: true,
      includeCoherenceNotes: false
    };

    const challenges = evaluateCoherence(state);
    const writer = exportWorldStudioProfile("writer-bible", state, studio, challenges);
    const gm = exportWorldStudioProfile("gm-packet", state, studio, challenges);
    const design = exportWorldStudioProfile("game-design-brief", state, studio, challenges);
    const pitch = exportWorldStudioProfile("one-page-pitch", state, studio, challenges);
    expect(writer).toContain("GM-hidden accepted section omitted");
    expect(design).toContain("GM-hidden accepted section omitted");
    expect(pitch).toContain("GM-hidden accepted section omitted");
    expect(writer).not.toContain(marker);
    expect(design).not.toContain(marker);
    expect(pitch).not.toContain(marker);
    expect(writer).toContain("Who restored the route?");
    expect(writer).toContain("The tide guild restored it.");
    expect(writer).not.toContain("## Coherence notes");
    expect(gm).toContain(marker);
    expect(gm).toContain("## Configured GM-hidden accepted sections");
    expect(gm).toContain("cultures:");

    studio.outputProfileSettings.gmHiddenSectionKeys = [];
    expect(exportWorldStudioProfile("writer-bible", state, studio, challenges)).toContain(marker);
  });
});
