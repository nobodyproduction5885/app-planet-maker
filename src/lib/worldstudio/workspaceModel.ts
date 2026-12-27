import type { WorldProjectSnapshot, WorldSectionKey } from "../worldgen/schema";
import type {
  CoherenceChallenge,
  DiscoveryCategory,
  WorldSparkAnswers,
  WorldSparkProposal,
  WorldStudioState
} from "./types";

export type WorldStudioPanel =
  | "dashboard"
  | "history"
  | "spark"
  | "discovery"
  | "questions"
  | "coherence"
  | "ideas"
  | "outputs";

export const WORLD_STUDIO_SECTION_KEYS: WorldSectionKey[] = [
  "geography",
  "climate",
  "cultures",
  "languages",
  "mythology",
  "ecosystems"
];

export const WORLD_STUDIO_SECTION_LABELS: Record<WorldSectionKey, string> = {
  geography: "Geography",
  climate: "Climate",
  cultures: "Cultures and settlements",
  languages: "Languages and naming",
  mythology: "History and belief",
  ecosystems: "Ecosystems"
};

export const WORLD_STUDIO_CONFIG_FIELDS = [
  "name",
  "genre",
  "tone",
  "magicLevel",
  "techLevel",
  "weirdness",
  "themes",
  "constraints"
] as const;

export const DISCOVERY_CATEGORIES: DiscoveryCategory[] = [
  "hidden-cost",
  "local-custom",
  "historical-lie",
  "dangerous-resource",
  "forbidden-place",
  "ordinary-profession",
  "ecological-dependency",
  "religious-dispute",
  "infrastructure-problem",
  "technological-limitation"
];

export const DEFAULT_SPARK_ANSWERS: WorldSparkAnswers = {
  medium: "novel",
  emotionalTone: "",
  strangeness: 5,
  requiredTruths: "",
  excludedConcepts: ""
};

export const DISCOVERY_CURSOR_CYCLE = 1024;

export function recordedNow(): string {
  return new Date().toISOString();
}

export function activeStudioHead(studio: WorldStudioState): string {
  return (
    studio.branches.find((branch) => branch.id === studio.activeBranchId)?.headSnapshotId ?? ""
  );
}

export function titleCaseStudioValue(value: string): string {
  return value.replaceAll("-", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function formatRecordedAt(value?: string, empty = "not recorded"): string {
  if (!value) return empty;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(date);
}

export function spatialSummary(spatial: WorldProjectSnapshot["spatial"]): string {
  return (
    spatial.regions.length +
    " regions, " +
    spatial.settlements.length +
    " settlements, " +
    spatial.routes.length +
    " routes, " +
    spatial.pointsOfInterest.length +
    " POIs, grid " +
    spatial.grid.width +
    " × " +
    spatial.grid.height
  );
}

export function panelForSearchKind(kind: string): WorldStudioPanel {
  if (kind === "question") return "questions";
  if (kind === "coherence") return "coherence";
  if (kind === "snapshot" || kind === "branch") return "history";
  return "dashboard";
}

export function countOpenQuestions(studio: WorldStudioState): number {
  return studio.openQuestions.filter((question) => question.status !== "resolved").length;
}

export function countOpenChallenges(
  studio: WorldStudioState,
  challenges: readonly CoherenceChallenge[]
): number {
  return challenges.filter(
    (challenge) =>
      !["resolved", "intentionally-ignored"].includes(
        studio.coherenceDecisions.find((decision) => decision.challengeId === challenge.id)
          ?.status ?? "open"
      )
  ).length;
}

export function recommendedStudioAction(
  spark: WorldSparkProposal | null,
  openQuestions: number,
  openChallenges: number
): string {
  if (spark) return "Review the open World Spark preview.";
  if (openQuestions > 0) return "Resolve the next open question.";
  if (openChallenges > 0) return "Review the next coherence challenge.";
  return "Draw a Discovery prompt for a deliberate next decision.";
}
