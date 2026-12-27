import type { WorldSectionKey } from "../worldgen/schema";
import type {
  CoherenceChallenge,
  WorldAcceptedState,
  WorldOutputProfile,
  WorldStudioState
} from "./types";

function heading(title: string, level = 2): string {
  return `${"#".repeat(level)} ${title}`;
}

function bulletList(values: readonly string[]): string {
  return values.length === 0 ? "- None recorded." : values.map((value) => `- ${value}`).join("\n");
}

function section(title: string, text: string): string {
  return [heading(title), "", text.trim() || "No accepted content yet."].join("\n");
}

function sectionText(
  state: WorldAcceptedState,
  studio: WorldStudioState,
  key: WorldSectionKey,
  playerFacing = true
): string {
  if (
    playerFacing &&
    studio.outputProfileSettings.playerSafe &&
    studio.outputProfileSettings.gmHiddenSectionKeys.includes(key)
  ) {
    return "[GM-hidden accepted section omitted from this player-safe profile.]";
  }
  return state.summary[key].text;
}

function openQuestions(studio: WorldStudioState): string {
  const questions = studio.openQuestions.filter(
    (question) =>
      question.status !== "resolved" || studio.outputProfileSettings.includeResolvedQuestions
  );
  return bulletList(
    questions.map(
      (question) =>
        `[${question.priority.toUpperCase()} · ${question.status}] ${question.question}${
          question.linkedSections.length > 0 ? ` (${question.linkedSections.join(", ")})` : ""
        }${question.resolutionNotes ? ` — ${question.resolutionNotes}` : ""}`
    )
  );
}

function coherenceSummary(
  studio: WorldStudioState,
  challenges: readonly CoherenceChallenge[]
): string {
  const decisionMap = new Map(
    studio.coherenceDecisions.map((decision) => [decision.challengeId, decision])
  );
  return bulletList(
    challenges.map((challenge) => {
      const decision = decisionMap.get(challenge.id);
      const status = decision?.status ?? "open";
      const note = decision?.explanation ? ` — ${decision.explanation}` : "";
      return `${challenge.title} [${status}]${note}`;
    })
  );
}

function spatialSummary(state: WorldAcceptedState): string {
  return [
    `- Regions: ${state.spatial.regions.length}`,
    `- Settlements: ${state.spatial.settlements.length}`,
    `- Routes: ${state.spatial.routes.length}`,
    `- Points of interest: ${state.spatial.pointsOfInterest.length}`,
    `- Grid: ${state.spatial.grid.width} × ${state.spatial.grid.height}`
  ].join("\n");
}

function writerBible(
  state: WorldAcceptedState,
  studio: WorldStudioState,
  challenges: readonly CoherenceChallenge[]
): string {
  const content = [
    `# ${state.projectName}`,
    "",
    `**Genre:** ${state.config.genre}`,
    `**Tone:** ${state.config.tone}`,
    `**Seed:** ${state.generation.seed}`,
    "",
    section("Geography", sectionText(state, studio, "geography")),
    "",
    section("Climate", sectionText(state, studio, "climate")),
    "",
    section("Cultures and settlements", sectionText(state, studio, "cultures")),
    "",
    section("Languages and naming", sectionText(state, studio, "languages")),
    "",
    section("History and belief", sectionText(state, studio, "mythology")),
    "",
    section("Ecosystems", sectionText(state, studio, "ecosystems")),
    "",
    heading("Structured world"),
    "",
    spatialSummary(state),
    "",
    heading("Open questions"),
    "",
    openQuestions(studio)
  ];
  if (studio.outputProfileSettings.includeCoherenceNotes) {
    content.push("", heading("Coherence notes"), "", coherenceSummary(studio, challenges));
  }
  return content.join("\n");
}

function gmPacket(state: WorldAcceptedState, studio: WorldStudioState): string {
  const settlements = state.spatial.settlements.map(
    (settlement) =>
      `${settlement.name} — ${settlement.scale}; ${settlement.tags.join(", ") || "no tags"}`
  );
  const points = state.spatial.pointsOfInterest.map(
    (point) => `${point.name} — ${point.kind}; danger ${point.dangerLevel}/10`
  );
  const hiddenSections = studio.outputProfileSettings.gmHiddenSectionKeys.map(
    (key) => `${key}: ${state.summary[key].text.trim() || "No accepted content yet."}`
  );
  return [
    `# ${state.projectName} — Tabletop GM Packet`,
    "",
    section("Player-facing overview", state.summary.geography.text),
    "",
    section("Cultures and factions", state.summary.cultures.text),
    "",
    heading("Settlements"),
    "",
    bulletList(settlements),
    "",
    heading("Important locations and hooks"),
    "",
    bulletList(points),
    "",
    heading("History, belief, and hidden truths"),
    "",
    state.summary.mythology.text,
    "",
    heading("Configured GM-hidden accepted sections"),
    "",
    bulletList(hiddenSections),
    "",
    heading("Unresolved GM questions"),
    "",
    openQuestions(studio)
  ].join("\n");
}

function gameDesignBrief(state: WorldAcceptedState, studio: WorldStudioState): string {
  return [
    `# ${state.projectName} — Game Design Brief`,
    "",
    heading("Core fantasy"),
    "",
    `${state.config.genre}; ${state.config.tone}.`,
    "",
    heading("World constraints"),
    "",
    `- Magic: ${state.config.magicLevel}/10`,
    `- Technology: ${state.config.techLevel}/10`,
    `- Weirdness: ${state.config.weirdness}/10`,
    `- Themes: ${state.config.themes || "None specified"}`,
    `- Hard constraints: ${state.config.constraints || "None specified"}`,
    "",
    heading("Environment and traversal"),
    "",
    spatialSummary(state),
    "",
    section("Cultures and institutions", sectionText(state, studio, "cultures")),
    "",
    section("Ecological rules", sectionText(state, studio, "ecosystems")),
    "",
    heading("Design questions"),
    "",
    openQuestions(studio)
  ].join("\n");
}

function onePagePitch(state: WorldAcceptedState, studio: WorldStudioState): string {
  const cultures = sectionText(state, studio, "cultures");
  const highestPriorityQuestions = studio.openQuestions
    .filter((question) => question.status !== "resolved")
    .sort((left, right) => {
      const priority = { critical: 4, high: 3, medium: 2, low: 1 } as const;
      return priority[right.priority] - priority[left.priority];
    })
    .slice(0, 3)
    .map((question) => question.question);
  return [
    `# ${state.projectName}`,
    "",
    `**${state.config.genre} · ${state.config.tone}**`,
    "",
    heading("Premise"),
    "",
    sectionText(state, studio, "geography").split("\n").filter(Boolean).slice(0, 2).join(" "),
    "",
    heading("Three defining traits"),
    "",
    bulletList([
      `Magic ${state.config.magicLevel}/10, technology ${state.config.techLevel}/10, weirdness ${state.config.weirdness}/10.`,
      studio.outputProfileSettings.playerSafe &&
      studio.outputProfileSettings.gmHiddenSectionKeys.includes("cultures")
        ? cultures
        : (cultures
            .split("\n")
            .find((line) => line.trim().startsWith("-"))
            ?.replace(/^[- ]+/, "") ?? "Cultures are still being defined."),
      sectionText(state, studio, "ecosystems")
        .split("\n")
        .find((line) => line.trim().startsWith("-"))
        ?.replace(/^[- ]+/, "") ?? "Ecological rules are still being defined."
    ]),
    "",
    heading("Key places"),
    "",
    bulletList(state.spatial.pointsOfInterest.slice(0, 5).map((point) => point.name)),
    "",
    heading("Questions that create momentum"),
    "",
    bulletList(highestPriorityQuestions)
  ].join("\n");
}

export function exportWorldStudioProfile(
  profile: WorldOutputProfile,
  state: WorldAcceptedState,
  studio: WorldStudioState,
  challenges: readonly CoherenceChallenge[] = []
): string {
  switch (profile) {
    case "writer-bible":
      return writerBible(state, studio, challenges);
    case "gm-packet":
      return gmPacket(state, studio);
    case "game-design-brief":
      return gameDesignBrief(state, studio);
    case "one-page-pitch":
      return onePagePitch(state, studio);
  }
}
