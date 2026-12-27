import { WORLD_SECTION_KEYS, type WorldSectionKey, type WorldSummary } from "../worldgen/schema";

export const MAX_EDITOR_DRAFT_CHARACTERS = 100_000;
export type SectionDraft = { text: string; baseRevision: number; baseText: string };
export type EditorDrafts = Partial<Record<WorldSectionKey, SectionDraft>>;

export function updateSectionDraft(
  drafts: EditorDrafts,
  key: WorldSectionKey,
  text: string,
  summary: WorldSummary
): EditorDrafts {
  if (text.length > MAX_EDITOR_DRAFT_CHARACTERS)
    throw new Error("This editor draft exceeds 100,000 characters.");
  const next = { ...drafts };
  if (text === summary[key].text) delete next[key];
  else
    next[key] = {
      text,
      baseRevision: drafts[key]?.baseRevision ?? summary[key].revision,
      baseText: drafts[key]?.baseText ?? summary[key].text
    };
  return next;
}

export function draftConflicts(
  draft: SectionDraft,
  section: WorldSummary[WorldSectionKey]
): boolean {
  return draft.baseRevision !== section.revision || draft.baseText !== section.text;
}

export function validateEditorDrafts(value: unknown): value is EditorDrafts {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  return Object.entries(value).every(
    ([key, draft]) =>
      WORLD_SECTION_KEYS.includes(key as WorldSectionKey) &&
      draft !== null &&
      typeof draft === "object" &&
      Object.keys(draft).length === 3 &&
      typeof draft.text === "string" &&
      draft.text.length <= MAX_EDITOR_DRAFT_CHARACTERS &&
      typeof draft.baseText === "string" &&
      draft.baseText.length <= MAX_EDITOR_DRAFT_CHARACTERS &&
      Number.isSafeInteger(draft.baseRevision) &&
      draft.baseRevision >= 0
  );
}
