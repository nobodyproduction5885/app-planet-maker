import { describe, expect, it } from "vitest";
import {
  defaultPlanetConfig,
  generateWorldSection,
  generateWorldSummary
} from "@/lib/worldgen/presets";
import { replaceWorldSection, reviseWorldSection, undoWorldSection } from "@/lib/worldgen/sections";

const UNRELATED_SECTION_KEYS = [
  "climate",
  "cultures",
  "languages",
  "mythology",
  "ecosystems"
] as const;

function serializeUnrelatedSections(summary: ReturnType<typeof generateWorldSummary>): string {
  return JSON.stringify(
    Object.fromEntries(UNRELATED_SECTION_KEYS.map((key) => [key, summary[key]]))
  );
}

describe("world section revisions", () => {
  it("records an explicit edit while retaining generation provenance", () => {
    const summary = generateWorldSummary(defaultPlanetConfig, "revision-seed");
    const unrelatedBefore = serializeUnrelatedSections(summary);
    const originalGeography = structuredClone(summary.geography);
    const edited = reviseWorldSection(
      summary.geography,
      "  A carefully edited geography.\nWith two deliberate lines.  ",
      "edited",
      "manual-edit"
    );
    const next = replaceWorldSection(summary, "geography", edited);

    expect(edited).toMatchObject({
      text: "A carefully edited geography.\nWith two deliberate lines.",
      origin: "edited",
      generationSeed: originalGeography.generationSeed,
      generationVariant: originalGeography.generationVariant,
      revision: 1
    });
    expect(edited.history).toEqual([
      {
        id: "geography-revision-0",
        text: originalGeography.text,
        origin: "generated",
        generationSeed: originalGeography.generationSeed,
        generationVariant: 0,
        reason: "manual-edit"
      }
    ]);
    expect(serializeUnrelatedSections(next)).toBe(unrelatedBefore);
  });

  it("does not create a revision for identical, empty, or normalized-identical text", () => {
    const summary = generateWorldSummary(defaultPlanetConfig, "unchanged-seed");
    const geography = summary.geography;

    expect(reviseWorldSection(geography, geography.text, "edited", "manual-edit")).toBe(geography);
    expect(reviseWorldSection(geography, " \n\t ", "edited", "manual-edit")).toBe(geography);
    expect(reviseWorldSection(geography, ` \n${geography.text}\n `, "edited", "manual-edit")).toBe(
      geography
    );
  });

  it("accepts a deterministic regeneration and leaves unrelated records byte-for-byte stable", () => {
    const seed = "regeneration-seed";
    const summary = generateWorldSummary(defaultPlanetConfig, seed);
    const unrelatedBefore = serializeUnrelatedSections(summary);
    const candidate = generateWorldSection("geography", defaultPlanetConfig, seed, 2);
    const regenerated = reviseWorldSection(
      summary.geography,
      candidate,
      "generated",
      "regeneration",
      seed,
      2
    );
    const next = replaceWorldSection(summary, "geography", regenerated);

    expect(regenerated).toMatchObject({
      text: candidate,
      origin: "generated",
      generationSeed: seed,
      generationVariant: 2,
      revision: 1
    });
    expect(regenerated.history[0]).toMatchObject({
      text: summary.geography.text,
      origin: "generated",
      generationVariant: 0,
      reason: "regeneration"
    });
    expect(serializeUnrelatedSections(next)).toBe(unrelatedBefore);
  });

  it("restores edit and original generation through repeated undo", () => {
    const seed = "undo-sequence-seed";
    const initial = generateWorldSummary(defaultPlanetConfig, seed).geography;
    const edited = reviseWorldSection(
      initial,
      "Manual geography with fjords, passes, and inland seas.",
      "edited",
      "manual-edit"
    );
    const candidate = generateWorldSection("geography", defaultPlanetConfig, seed, 3);
    const regenerated = reviseWorldSection(edited, candidate, "generated", "regeneration", seed, 3);

    expect(regenerated.revision).toBe(2);
    expect(regenerated.history).toHaveLength(2);

    const firstUndo = undoWorldSection(regenerated);
    expect(firstUndo).toMatchObject({
      text: edited.text,
      origin: "edited",
      generationSeed: seed,
      generationVariant: 0,
      revision: 1
    });
    expect(firstUndo.history).toHaveLength(1);

    const secondUndo = undoWorldSection(firstUndo);
    expect(secondUndo).toEqual(initial);
    expect(secondUndo.revision).toBe(secondUndo.history.length);
    expect(undoWorldSection(secondUndo)).toBe(secondUndo);
  });

  it("replaces only the selected section object", () => {
    const summary = generateWorldSummary(defaultPlanetConfig, "replace-seed");
    const edited = reviseWorldSection(
      summary.geography,
      "Changed geography only.",
      "edited",
      "manual-edit"
    );
    const next = replaceWorldSection(summary, "geography", edited);

    expect(next).not.toBe(summary);
    expect(next.geography).toBe(edited);
    UNRELATED_SECTION_KEYS.forEach((key) => {
      expect(next[key]).toBe(summary[key]);
      expect(JSON.stringify(next[key])).toBe(JSON.stringify(summary[key]));
    });
  });
});
