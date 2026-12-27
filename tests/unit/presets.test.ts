import { describe, expect, it } from "vitest";
import {
  defaultPlanetConfig,
  exportWorldAsMarkdown,
  generateWorldSection,
  generateWorldSummary
} from "@/lib/worldgen/presets";
import { WORLD_SCHEMA_VERSION, WORLD_SECTION_KEYS } from "@/lib/worldgen/schema";
import { reviseWorldSection, undoWorldSection } from "@/lib/worldgen/sections";

const SUPPORTED_GENRES = [
  "High Fantasy",
  "Low Fantasy",
  "Hard Sci-Fi",
  "Space Opera",
  "Solar-Punk",
  "Post-Apocalyptic",
  "Cyberpunk",
  "Cosmic Horror",
  "Dark Fantasy",
  "Military Sci-Fi",
  "Steampunk",
  "Noir Mystery",
  "Superhero",
  "Alternate History"
] as const;

function compatibilityHash(value: string): number {
  let hash = 2166136261;

  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }

  return hash >>> 0;
}

describe("generateWorldSummary", () => {
  it("generates every current world summary section as a provenance-aware record", () => {
    const summary = generateWorldSummary(defaultPlanetConfig, "section-check");

    expect(Object.keys(summary)).toEqual([
      "geography",
      "climate",
      "cultures",
      "languages",
      "mythology",
      "ecosystems"
    ]);
    Object.values(summary).forEach((section) => {
      expect(section.text.length).toBeGreaterThan(100);
      expect(section.origin).toBe("generated");
      expect(section.generationSeed).toBe("section-check");
      expect(section.generationVariant).toBe(0);
      expect(section.revision).toBe(0);
      expect(section.history).toEqual([]);
    });
  });

  it("reproduces identical output for the same seed and configuration", () => {
    const first = generateWorldSummary(defaultPlanetConfig, "repeatable-seed");
    const second = generateWorldSummary({ ...defaultPlanetConfig }, "repeatable-seed");

    expect(second).toStrictEqual(first);
  });

  it("preserves the pre-authoring variant-zero text compatibility vectors", () => {
    const expectedHashes = {
      geography: 671198840,
      climate: 1809580058,
      cultures: 3740147084,
      languages: 355917196,
      mythology: 2681705878,
      ecosystems: 506956845
    };
    const summary = generateWorldSummary(defaultPlanetConfig, "variant-zero-compatibility");

    WORLD_SECTION_KEYS.forEach((key) => {
      expect(generateWorldSection(key, defaultPlanetConfig, "variant-zero-compatibility", 0)).toBe(
        summary[key].text
      );
      expect(compatibilityHash(summary[key].text)).toBe(expectedHashes[key]);
    });
  });

  it("changes procedural choices when the seed changes", () => {
    const first = generateWorldSummary(defaultPlanetConfig, "seed-alpha");
    const second = generateWorldSummary(defaultPlanetConfig, "seed-beta");

    expect(second).not.toEqual(first);
  });

  it("generates deterministic targeted Geography variants", () => {
    const first = generateWorldSection("geography", defaultPlanetConfig, "variant-seed", 1);
    const repeated = generateWorldSection("geography", defaultPlanetConfig, "variant-seed", 1);
    const secondVariant = generateWorldSection("geography", defaultPlanetConfig, "variant-seed", 2);

    expect(repeated).toBe(first);
    expect(secondVariant).not.toBe(first);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, -1, 1.5])(
    "normalizes invalid variant %s to variant zero",
    (variant) => {
      expect(
        generateWorldSection("geography", defaultPlanetConfig, "invalid-variant", variant)
      ).toBe(generateWorldSection("geography", defaultPlanetConfig, "invalid-variant", 0));
    }
  );

  it("does not mutate any accepted section while generating a targeted candidate", () => {
    const summary = generateWorldSummary(defaultPlanetConfig, "targeted-stability");
    const before = JSON.stringify(summary);

    generateWorldSection("geography", defaultPlanetConfig, "targeted-stability", 7);

    expect(JSON.stringify(summary)).toBe(before);
  });

  it("includes the planet name and hard constraints in geography", () => {
    const config = {
      ...defaultPlanetConfig,
      name: "TestWorld",
      constraints: "exactly two inhabited continents"
    };
    const summary = generateWorldSummary(config, "geography-seed");

    expect(summary.geography.text).toContain("TestWorld");
    expect(summary.geography.text).toContain("exactly two inhabited continents");
  });

  it("reflects scale changes in the climate description", () => {
    const highMagic = generateWorldSummary(
      { ...defaultPlanetConfig, magicLevel: 10 },
      "scale-seed"
    );
    const lowMagic = generateWorldSummary({ ...defaultPlanetConfig, magicLevel: 0 }, "scale-seed");

    expect(highMagic.climate.text).not.toBe(lowMagic.climate.text);
  });

  it("carries user themes and tone into cultural output", () => {
    const config = {
      ...defaultPlanetConfig,
      tone: "Quietly optimistic",
      themes: "repair after institutional collapse"
    };
    const summary = generateWorldSummary(config, "culture-seed");

    expect(summary.cultures.text).toContain("Quietly optimistic");
    expect(summary.cultures.text).toContain("repair after institutional collapse");
  });

  it.each(SUPPORTED_GENRES)("supports the %s curated preset", (genre) => {
    const summary = generateWorldSummary({ ...defaultPlanetConfig, genre }, `genre-${genre}`);

    expect(summary.geography.text).toContain(defaultPlanetConfig.name);
    expect(summary.languages.text).toContain(genre);
  });
});

describe("exportWorldAsMarkdown", () => {
  it("includes reproducibility metadata and the configured title", () => {
    const config = { ...defaultPlanetConfig, name: "Test Planet" };
    const summary = generateWorldSummary(config, "export-seed");
    const markdown = exportWorldAsMarkdown(config, summary, "export-seed");

    expect(markdown).toContain("# Test Planet");
    expect(markdown).toContain("**Generation Seed:** export-seed");
    expect(markdown).toContain(`**Schema Version:** ${WORLD_SCHEMA_VERSION}`);
  });

  it("exports the currently accepted edited Geography text", () => {
    const summary = generateWorldSummary(defaultPlanetConfig, "edited-export");
    summary.geography = reviseWorldSection(
      summary.geography,
      "Accepted user-authored geography",
      "edited",
      "manual-edit"
    );

    const markdown = exportWorldAsMarkdown(defaultPlanetConfig, summary, "edited-export");
    expect(markdown).toContain("Accepted user-authored geography");
  });

  it("exports accepted regeneration and reflects undo restoration", () => {
    const seed = "regenerated-export";
    const summary = generateWorldSummary(defaultPlanetConfig, seed);
    const originalText = summary.geography.text;
    const candidate = generateWorldSection("geography", defaultPlanetConfig, seed, 4);
    const accepted = reviseWorldSection(
      summary.geography,
      candidate,
      "generated",
      "regeneration",
      seed,
      4
    );
    const acceptedMarkdown = exportWorldAsMarkdown(
      defaultPlanetConfig,
      { ...summary, geography: accepted },
      seed
    );
    const restoredMarkdown = exportWorldAsMarkdown(
      defaultPlanetConfig,
      { ...summary, geography: undoWorldSection(accepted) },
      seed
    );

    expect(acceptedMarkdown).toContain(candidate);
    expect(acceptedMarkdown).not.toContain(originalText);
    expect(restoredMarkdown).toContain(originalText);
    expect(restoredMarkdown).not.toContain(candidate);
    WORLD_SECTION_KEYS.filter((key) => key !== "geography").forEach((key) => {
      expect(acceptedMarkdown).toContain(summary[key].text);
      expect(restoredMarkdown).toContain(summary[key].text);
    });
  });

  it("preserves a 120-character unbroken seed in Markdown metadata", () => {
    const seed = "S".repeat(120);
    const summary = generateWorldSummary(defaultPlanetConfig, seed);
    const markdown = exportWorldAsMarkdown(defaultPlanetConfig, summary, seed);

    expect(markdown).toContain(`**Generation Seed:** ${seed}`);
  });

  it("includes every world summary section", () => {
    const summary = generateWorldSummary(defaultPlanetConfig, "export-sections");
    const markdown = exportWorldAsMarkdown(defaultPlanetConfig, summary, "export-sections");

    expect(markdown).toContain("## Geography");
    expect(markdown).toContain("## Climate");
    expect(markdown).toContain("## Cultures and Settlements");
    expect(markdown).toContain("## Languages and Naming");
    expect(markdown).toContain("## History, Mythology, and Belief");
    expect(markdown).toContain("## Ecosystems");
  });

  it("includes user configuration values", () => {
    const config = {
      ...defaultPlanetConfig,
      magicLevel: 8,
      techLevel: 3,
      weirdness: 7,
      themes: "Test themes",
      constraints: "Test constraints"
    };
    const summary = generateWorldSummary(config, "config-export");
    const markdown = exportWorldAsMarkdown(config, summary, "config-export");

    expect(markdown).toContain("**Magic Level:** 8/10");
    expect(markdown).toContain("**Technology Level:** 3/10");
    expect(markdown).toContain("**Weirdness:** 7/10");
    expect(markdown).toContain("**Themes:** Test themes");
    expect(markdown).toContain("**Constraints:** Test constraints");
  });

  it("keeps empty themes and constraints explicit", () => {
    const config = { ...defaultPlanetConfig, themes: "", constraints: "" };
    const summary = generateWorldSummary(config, "empty-config-export");
    const markdown = exportWorldAsMarkdown(config, summary, "empty-config-export");

    expect(markdown).toContain("**Themes:** None specified");
    expect(markdown).toContain("**Constraints:** None specified");
  });

  it("uses an unambiguous ISO export timestamp", () => {
    const summary = generateWorldSummary(defaultPlanetConfig, "timestamp-export");
    const markdown = exportWorldAsMarkdown(defaultPlanetConfig, summary, "timestamp-export");

    expect(markdown).toMatch(/\*Exported on \d{4}-\d{2}-\d{2}T/);
  });
});
