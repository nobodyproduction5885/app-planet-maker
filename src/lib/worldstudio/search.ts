import { WORLD_SECTION_KEYS, type WorldSectionKey } from "../worldgen/schema";
import type { CoherenceChallenge, WorldAcceptedState, WorldStudioState } from "./types";

export type WorldStudioSearchKind =
  | "section"
  | "snapshot"
  | "branch"
  | "question"
  | "coherence"
  | "region"
  | "settlement"
  | "route"
  | "point-of-interest";

export type WorldStudioSearchResult = {
  id: string;
  kind: WorldStudioSearchKind;
  title: string;
  excerpt: string;
  sectionKey?: WorldSectionKey;
  score: number;
};

function normalized(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

function scoreText(query: string, title: string, body: string): number {
  const normalizedQuery = normalized(query);
  if (!normalizedQuery) {
    return 0;
  }
  const titleText = normalized(title);
  const bodyText = normalized(body);
  let score = 0;
  if (titleText === normalizedQuery) score += 100;
  if (titleText.startsWith(normalizedQuery)) score += 50;
  if (titleText.includes(normalizedQuery)) score += 30;
  if (bodyText.includes(normalizedQuery)) score += 10;
  for (const term of normalizedQuery.split(" ")) {
    if (titleText.includes(term)) score += 5;
    if (bodyText.includes(term)) score += 2;
  }
  return score;
}

function excerpt(value: string, query: string): string {
  const compact = value.replace(/\s+/g, " ").trim();
  if (compact.length <= 180) {
    return compact;
  }
  const index = compact.toLowerCase().indexOf(query.toLowerCase());
  const start = Math.max(0, index < 0 ? 0 : index - 60);
  const selected = compact.slice(start, start + 180);
  return `${start > 0 ? "…" : ""}${selected}${start + 180 < compact.length ? "…" : ""}`;
}

export function searchWorldStudio(
  query: string,
  acceptedState: WorldAcceptedState,
  studio: WorldStudioState,
  challenges: readonly CoherenceChallenge[]
): WorldStudioSearchResult[] {
  const results: WorldStudioSearchResult[] = [];

  for (const key of WORLD_SECTION_KEYS) {
    const section = acceptedState.summary[key];
    const score = scoreText(query, key, section.text);
    if (score > 0) {
      results.push({
        id: `section:${key}`,
        kind: "section",
        title: key,
        excerpt: excerpt(section.text, query),
        sectionKey: key,
        score
      });
    }
  }

  for (const snapshot of studio.snapshots) {
    const score = scoreText(query, snapshot.name, `${snapshot.description} ${snapshot.reason}`);
    if (score > 0) {
      results.push({
        id: snapshot.id,
        kind: "snapshot",
        title: snapshot.name,
        excerpt: excerpt(`${snapshot.description} ${snapshot.reason}`, query),
        score
      });
    }
  }

  for (const branch of studio.branches) {
    const score = scoreText(query, branch.name, branch.description);
    if (score > 0) {
      results.push({
        id: branch.id,
        kind: "branch",
        title: branch.name,
        excerpt: excerpt(branch.description, query),
        score
      });
    }
  }

  for (const question of studio.openQuestions) {
    const score = scoreText(
      query,
      question.title,
      `${question.question} ${question.resolutionNotes}`
    );
    if (score > 0) {
      results.push({
        id: question.id,
        kind: "question",
        title: question.title,
        excerpt: excerpt(question.question, query),
        score
      });
    }
  }

  for (const item of challenges) {
    const score = scoreText(
      query,
      item.title,
      `${item.explanation} ${item.evidence.join(" ")} ${item.suggestedResolutions.join(" ")}`
    );
    if (score > 0) {
      results.push({
        id: item.id,
        kind: "coherence",
        title: item.title,
        excerpt: excerpt(item.explanation, query),
        score
      });
    }
  }

  const spatialGroups: Array<{
    kind: Exclude<
      WorldStudioSearchKind,
      "section" | "snapshot" | "branch" | "question" | "coherence"
    >;
    values: Array<{ id: string; name: string; text: string }>;
  }> = [
    {
      kind: "region",
      values: acceptedState.spatial.regions.map((region) => ({
        id: region.id,
        name: region.name,
        text: `${region.semanticKey} ${region.tags.join(" ")}`
      }))
    },
    {
      kind: "settlement",
      values: acceptedState.spatial.settlements.map((settlement) => ({
        id: settlement.id,
        name: settlement.name,
        text: `${settlement.scale} ${settlement.semanticKey} ${settlement.tags.join(" ")}`
      }))
    },
    {
      kind: "route",
      values: acceptedState.spatial.routes.map((route) => ({
        id: route.id,
        name: route.name,
        text: `${route.kind} ${route.semanticKey}`
      }))
    },
    {
      kind: "point-of-interest",
      values: acceptedState.spatial.pointsOfInterest.map((point) => ({
        id: point.id,
        name: point.name,
        text: `${point.kind} ${point.semanticKey} ${point.tags.join(" ")}`
      }))
    }
  ];

  for (const group of spatialGroups) {
    for (const value of group.values) {
      const score = scoreText(query, value.name, value.text);
      if (score > 0) {
        results.push({
          id: value.id,
          kind: group.kind,
          title: value.name,
          excerpt: excerpt(value.text, query),
          score
        });
      }
    }
  }

  return results.sort(
    (left, right) => right.score - left.score || left.title.localeCompare(right.title)
  );
}
