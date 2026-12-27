import { createSeededRandom } from "./random";
import {
  DEFAULT_WORLD_SEED,
  WORLD_SCHEMA_VERSION,
  WORLD_SECTION_KEYS,
  type PlanetConfig,
  type WorldSectionKey,
  type WorldSummary
} from "./schema";
import { createGeneratedSummary } from "./sections";

/**
 * Default configuration used when the user first opens the app.
 */
export const defaultPlanetConfig: PlanetConfig = {
  name: "Aetheryn",
  genre: "High Fantasy",
  tone: "Mythic, hopeful, edged with old scars",
  magicLevel: 7,
  techLevel: 3,
  weirdness: 5,
  themes:
    "Long memory of fallen empires; living storms that remember names; covenants older than the sun.",
  constraints: "No guns; no easy resurrection; gods are distant but real."
};

const genreHooks: Record<string, string> = {
  "High Fantasy": "an old, spell-haunted world where myth and landscape blur together",
  "Low Fantasy": "a grounded world where magic is rare, dangerous, and often misunderstood",
  "Hard Sci-Fi": "a physically constrained world shaped by orbital limits and scarce resources",
  "Space Opera": "a dramatic stage-world built for empires, wars, and legendary journeys",
  "Solar-Punk": "a world oriented toward ecosystems, resilience, and hopeful adaptation",
  "Post-Apocalyptic": "a broken world built atop the remains of a fallen civilization",
  Cyberpunk: "a stratified world of corporate power, dense cities, and contested networks",
  "Cosmic Horror": "a world shadowed by forces that its inhabitants cannot fully comprehend",
  "Dark Fantasy": "a grim world where survival carries moral and spiritual costs",
  "Military Sci-Fi": "a world organized around logistics, hierarchy, and persistent conflict",
  Steampunk: "a world of mechanical industry, pressure systems, and social upheaval",
  "Noir Mystery": "a shadowed world of institutions, secrets, and compromised loyalties",
  Superhero: "a world where exceptional individuals reshape law, culture, and power",
  "Alternate History": "a familiar world transformed by one consequential historical divergence"
};

const landformPatterns = [
  "a broken chain of crescent continents",
  "two broad continents divided by a storm-heavy equatorial ocean",
  "a dominant supercontinent surrounded by volcanic island arcs",
  "several compact continents clustered around an inland world-sea",
  "long north-south landmasses cut by narrow tectonic straits"
] as const;

const oceanPatterns = [
  "cold, nutrient-rich currents that support dense coastal settlement",
  "warm gyres that intensify seasonal storms and long-distance sailing",
  "deep enclosed seas whose salinity and tides vary sharply",
  "broad shallow shelves that expose temporary land bridges",
  "a circumpolar current that isolates one hemisphere"
] as const;

const landmarks = [
  "a mountain chain split by a luminous fault",
  "a salt basin containing the ruins of a former inland sea",
  "an ancient impact ring visible across an entire continent",
  "a forested escarpment that redirects weather systems",
  "a megastructure or sacred complex spanning a natural chokepoint",
  "an archipelago formed around a persistent atmospheric anomaly"
] as const;

const climatePatterns = [
  "strong seasonal bands with short, violent transitional periods",
  "mild maritime zones bordered by severe continental interiors",
  "a pronounced wet hemisphere and a drier rain-shadow hemisphere",
  "long polar winters balanced by highly productive summers",
  "unstable monsoon belts that migrate across major population centers"
] as const;

const climateAnomalies = [
  "a storm corridor that repeatedly follows the same migration route",
  "a high plateau with weather unlike the surrounding latitude",
  "a coastal region where fog controls agriculture and travel",
  "an inland sea that periodically reverses its prevailing winds",
  "a volcanic belt whose aerosols produce irregular cool decades"
] as const;

const socialStructures = [
  "river-city leagues linked by trade and mutual defense",
  "mobile confederations that control difficult interior routes",
  "ritual monarchies whose legitimacy depends on seasonal duties",
  "federated settlements governed through rotating councils",
  "industrial city-states competing for energy and raw materials",
  "diaspora networks that connect otherwise hostile regions"
] as const;

const culturalTensions = [
  "control of the safest route through a geographic chokepoint",
  "competing claims over a scarce ecological resource",
  "whether old treaties still bind descendants who never consented to them",
  "unequal access to infrastructure, magic, or technical education",
  "migration from a deteriorating climate zone",
  "conflicting interpretations of a shared catastrophe"
] as const;

const phoneticPalettes = [
  "open vowels with short, strongly stressed names",
  "dense consonant clusters softened in informal speech",
  "long compound names built from place and kinship roots",
  "tonal distinctions preserved in ritual and legal language",
  "alternating liquid consonants and clipped final syllables"
] as const;

const namingSystems = [
  "names combine a personal root with a river, district, or lineage marker",
  "formal names record occupation and place while everyday names are abbreviated",
  "settlement names preserve extinct ecological terms",
  "titles change after major life events and replace childhood names",
  "public names differ from private or ceremonial names"
] as const;

const mythPatterns = [
  "the world was repaired after an earlier age broke its natural order",
  "the first settlements were founded through a disputed covenant",
  "a celestial event divided time into a remembered before and after",
  "the major landmasses are understood as parts of a sleeping being",
  "civilization began when a dangerous knowledge was stolen or shared"
] as const;

const ritualPatterns = [
  "seasonal processions that reopen roads, canals, or sacred boundaries",
  "public recitations that preserve competing versions of history",
  "pilgrimages timed to storms, migrations, or orbital events",
  "household offerings tied to food storage and ecological renewal",
  "initiation rites that grant access to restricted tools or knowledge"
] as const;

const biomePatterns = [
  "wind-shaped grasslands surrounding saline inland wetlands",
  "temperate forests broken by mineral-rich highlands",
  "seasonal floodplains feeding dry interior plateaus",
  "cold coastal shelves with highly productive marine ecosystems",
  "volcanic island chains supporting rapid speciation",
  "fog deserts bordered by narrow but fertile river corridors"
] as const;

const speciesPatterns = [
  "a migratory grazer that links distant food webs",
  "a reef-building organism that creates habitable coastlines",
  "a fungal or microbial network that recycles scarce nutrients",
  "an apex scavenger adapted to periodic ecological collapse",
  "a domesticated pollinator central to agriculture and ritual",
  "a slow-growing keystone plant used for shelter, medicine, and fuel"
] as const;

function namespaceFor(key: WorldSectionKey, variant: number): string {
  return variant === 0 ? key : `${key}:variant:${variant}`;
}

function describeScale(magic: number, tech: number, weird: number): string {
  const magicTag =
    magic <= 2
      ? "almost no overt magic"
      : magic <= 5
        ? "subtle, ritual-bound magic"
        : magic <= 8
          ? "visible, socially important sorcery"
          : "reality-altering mythic forces";

  const techTag =
    tech <= 2
      ? "pre-industrial tools and local infrastructure"
      : tech <= 5
        ? "industrial systems and regional transport"
        : tech <= 8
          ? "digital networks and advanced engineering"
          : "interstellar or post-scarcity technologies";

  const weirdTag =
    weird <= 2
      ? "mostly familiar, Earth-like rules"
      : weird <= 5
        ? "noticeable deviations in biology or history"
        : weird <= 8
          ? "frequent exceptions to ordinary physical expectations"
          : "fundamentally alien metaphysics or causality";

  return `Magic is characterized by ${magicTag}. Technology is characterized by ${techTag}. Strangeness appears as ${weirdTag}.`;
}

function generateGeography(config: PlanetConfig, seed: string, variant: number): string {
  const random = createSeededRandom(seed, namespaceFor("geography", variant));
  const hook = genreHooks[config.genre] ?? "a world whose surface mirrors its central conflicts";
  const continentCount = random.int(2, 5);

  return [
    `${config.name || "This world"} is ${hook}.`,
    "",
    "Major geography:",
    `- ${continentCount} major landmasses arranged as ${random.pick(landformPatterns)}.`,
    `- Ocean circulation is dominated by ${random.pick(oceanPatterns)}.`,
    `- The defining landmark is ${random.pick(landmarks)}.`,
    "- Natural chokepoints should shape migration, trade, and conflict rather than exist as decoration.",
    "",
    config.constraints
      ? `User constraint to preserve: ${config.constraints}`
      : "No additional hard geographic constraint was supplied."
  ].join("\n");
}

function generateClimate(config: PlanetConfig, seed: string, variant: number): string {
  const random = createSeededRandom(seed, namespaceFor("climate", variant));

  return [
    "Climate overview:",
    "",
    `- The broad pattern is ${random.pick(climatePatterns)}.`,
    `- A setting-defining exception is ${random.pick(climateAnomalies)}.`,
    "- Latitude, elevation, prevailing winds, and ocean access should remain the primary explanation for regional climates.",
    "- Magical or technological effects are treated as explicit exceptions, not silent replacements for climate logic.",
    "",
    describeScale(config.magicLevel, config.techLevel, config.weirdness)
  ].join("\n");
}

function generateCultures(config: PlanetConfig, seed: string, variant: number): string {
  const random = createSeededRandom(seed, namespaceFor("cultures", variant));
  const cultureCount = random.int(3, 6);

  return [
    "Cultures and settlements:",
    "",
    `- Begin with ${cultureCount} major cultural regions rather than treating every border as a separate civilization.`,
    `- One influential political pattern is ${random.pick(socialStructures)}.`,
    `- A major source of conflict is ${random.pick(culturalTensions)}.`,
    `- The intended tone is ${config.tone || "not yet specified"}; institutions and daily life should reinforce that tone through concrete practices.`,
    "- Settlements should reflect water, food, transport, defense, and energy constraints.",
    "",
    config.themes ? `Themes to emphasize: ${config.themes}` : "No additional themes were supplied."
  ].join("\n");
}

function generateLanguages(config: PlanetConfig, seed: string, variant: number): string {
  const random = createSeededRandom(seed, namespaceFor("languages", variant));
  const familyCount = random.int(2, 4);

  return [
    "Languages and naming conventions:",
    "",
    `- Use ${familyCount} primary language families with regional dialect continua rather than isolated one-off languages.`,
    `- A useful sound palette is ${random.pick(phoneticPalettes)}.`,
    `- Naming convention: ${random.pick(namingSystems)}.`,
    "- A trade language, court language, or technical register should reveal which institutions hold power.",
    `- Names should fit the ${config.genre} genre without relying on random apostrophes or unreadable spelling.`,
    "- Define a small reusable root vocabulary before producing long name lists."
  ].join("\n");
}

function generateMythology(config: PlanetConfig, seed: string, variant: number): string {
  const random = createSeededRandom(seed, namespaceFor("mythology", variant));

  return [
    "History, mythology, and belief:",
    "",
    `- A dominant origin account claims that ${random.pick(mythPatterns)}.`,
    `- A recurring public practice is ${random.pick(ritualPatterns)}.`,
    "- Preserve at least one minority or suppressed interpretation of the same foundational event.",
    "- Tie sacred places and historical memory to actual geography, resources, and political authority.",
    `- With magic at ${config.magicLevel}/10 and weirdness at ${config.weirdness}/10, decide which claims are observable, disputed, or symbolic.`,
    `- The setting tone remains ${config.tone || "undefined"}; belief systems should not contradict it without an intentional reason.`
  ].join("\n");
}

function generateEcosystems(config: PlanetConfig, seed: string, variant: number): string {
  const random = createSeededRandom(seed, namespaceFor("ecosystems", variant));

  return [
    "Ecosystems and lifeforms:",
    "",
    `- A representative biome network is ${random.pick(biomePatterns)}.`,
    `- One keystone species is ${random.pick(speciesPatterns)}.`,
    "- Define producers, consumers, decomposers, seasonal pressures, and the resource limits that affect settlement.",
    "- Species should match habitat and available energy unless the exception is explicitly magical, engineered, or alien.",
    `- Technology at ${config.techLevel}/10 should visibly alter extraction, agriculture, transport, and habitat pressure.`,
    `- Weirdness at ${config.weirdness}/10 may change biology, but the result should still state its own rules.`
  ].join("\n");
}

export function generateWorldSection(
  key: WorldSectionKey,
  config: PlanetConfig,
  seed = DEFAULT_WORLD_SEED,
  variant = 0
): string {
  const normalizedSeed = seed.trim() || DEFAULT_WORLD_SEED;
  const normalizedVariant = Number.isInteger(variant) && variant >= 0 ? variant : 0;

  switch (key) {
    case "geography":
      return generateGeography(config, normalizedSeed, normalizedVariant);
    case "climate":
      return generateClimate(config, normalizedSeed, normalizedVariant);
    case "cultures":
      return generateCultures(config, normalizedSeed, normalizedVariant);
    case "languages":
      return generateLanguages(config, normalizedSeed, normalizedVariant);
    case "mythology":
      return generateMythology(config, normalizedSeed, normalizedVariant);
    case "ecosystems":
      return generateEcosystems(config, normalizedSeed, normalizedVariant);
  }
}

/**
 * Generates a reproducible procedural draft. This is curated preset assembly
 * driven by a deterministic seed; it does not call an AI model.
 */
export function generateWorldSummary(
  config: PlanetConfig,
  seed = DEFAULT_WORLD_SEED
): WorldSummary {
  const normalizedSeed = seed.trim() || DEFAULT_WORLD_SEED;
  const values = Object.fromEntries(
    WORLD_SECTION_KEYS.map((key) => [key, generateWorldSection(key, config, normalizedSeed)])
  ) as Record<WorldSectionKey, string>;

  return createGeneratedSummary(values, normalizedSeed);
}

/**
 * Export the currently accepted world draft as formatted Markdown.
 */
export function exportWorldAsMarkdown(
  config: PlanetConfig,
  summary: WorldSummary,
  seed = DEFAULT_WORLD_SEED,
  exportedAt = new Date().toISOString()
): string {
  const sections = [
    `# ${config.name || "Untitled World"}`,
    "",
    `**Genre:** ${config.genre}`,
    `**Tone:** ${config.tone}`,
    `**Generation Seed:** ${seed.trim() || DEFAULT_WORLD_SEED}`,
    `**Schema Version:** ${WORLD_SCHEMA_VERSION}`,
    `**Magic Level:** ${config.magicLevel}/10`,
    `**Technology Level:** ${config.techLevel}/10`,
    `**Weirdness:** ${config.weirdness}/10`,
    "",
    `**Themes:** ${config.themes.trim() || "None specified"}`,
    "",
    `**Constraints:** ${config.constraints.trim() || "None specified"}`,
    "",
    "## Geography",
    summary.geography.text,
    "",
    "## Climate",
    summary.climate.text,
    "",
    "## Cultures and Settlements",
    summary.cultures.text,
    "",
    "## Languages and Naming",
    summary.languages.text,
    "",
    "## History, Mythology, and Belief",
    summary.mythology.text,
    "",
    "## Ecosystems",
    summary.ecosystems.text,
    "",
    "---",
    `*Exported on ${exportedAt} from Planet Maker's deterministic procedural generator.*`
  ].filter((section) => section !== "");

  return sections.join("\n");
}
