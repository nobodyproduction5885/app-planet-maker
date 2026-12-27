import {
  WORLD_SECTION_KEYS,
  type WorldSection,
  type WorldSectionKey,
  type WorldSectionOrigin,
  type WorldSectionRevisionReason,
  type WorldSummary
} from "./schema";

export function createGeneratedSection(
  key: WorldSectionKey,
  text: string,
  generationSeed: string,
  generationVariant = 0
): WorldSection {
  return {
    key,
    text,
    origin: "generated",
    generationSeed,
    generationVariant,
    revision: 0,
    history: []
  };
}

export function createGeneratedSummary(
  values: Record<WorldSectionKey, string>,
  generationSeed: string
): WorldSummary {
  return Object.fromEntries(
    WORLD_SECTION_KEYS.map((key) => [key, createGeneratedSection(key, values[key], generationSeed)])
  ) as WorldSummary;
}

export function reviseWorldSection(
  section: WorldSection,
  nextText: string,
  origin: WorldSectionOrigin,
  reason: WorldSectionRevisionReason,
  generationSeed = section.generationSeed,
  generationVariant = section.generationVariant
): WorldSection {
  const normalizedText = nextText.trim();
  if (!normalizedText || normalizedText === section.text) {
    return section;
  }

  return {
    ...section,
    text: normalizedText,
    origin,
    generationSeed,
    generationVariant,
    revision: section.revision + 1,
    history: [
      ...section.history,
      {
        id: `${section.key}-revision-${section.revision}`,
        text: section.text,
        origin: section.origin,
        generationSeed: section.generationSeed,
        generationVariant: section.generationVariant,
        reason
      }
    ]
  };
}

export function undoWorldSection(section: WorldSection): WorldSection {
  const previous = section.history[section.history.length - 1];
  if (!previous) {
    return section;
  }

  return {
    ...section,
    text: previous.text,
    origin: previous.origin,
    generationSeed: previous.generationSeed,
    generationVariant: previous.generationVariant,
    revision: Math.max(0, section.revision - 1),
    history: section.history.slice(0, -1)
  };
}

export function replaceWorldSection(
  summary: WorldSummary,
  key: WorldSectionKey,
  section: WorldSection
): WorldSummary {
  return {
    ...summary,
    [key]: section
  };
}
