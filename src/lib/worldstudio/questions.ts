import type { WorldSectionKey } from "../worldgen/schema";
import { createStudioId } from "./ids";
import { clearProjectRedo } from "./snapshots";
import {
  WORLD_STUDIO_LIMITS,
  type OpenQuestion,
  type OpenQuestionPriority,
  type OpenQuestionStatus,
  type WorldStudioState
} from "./types";

export type CreateQuestionInput = {
  title: string;
  question: string;
  priority?: OpenQuestionPriority;
  linkedSections?: WorldSectionKey[];
  linkedEntityIds?: string[];
  source?: OpenQuestion["source"];
  sourceId?: string;
  createdAt: string;
};

function unique(values: readonly string[]): string[] {
  return Array.from(new Set(values));
}

function requireQuestionText(title: string, question: string): void {
  if (!title || !question) {
    throw new Error("Question title and text are required.");
  }
}

function questionIndex(studio: WorldStudioState, questionId: string): number {
  const index = studio.openQuestions.findIndex((question) => question.id === questionId);
  if (index < 0) throw new Error(`Open question not found: ${questionId}`);
  return index;
}

export function createOpenQuestion(
  studio: WorldStudioState,
  input: CreateQuestionInput
): { studio: WorldStudioState; question: OpenQuestion } {
  const title = input.title.trim();
  const questionText = input.question.trim();
  requireQuestionText(title, questionText);
  if (studio.openQuestions.length >= WORLD_STUDIO_LIMITS.maxOpenQuestions) {
    throw new Error(
      `World Studio supports at most ${WORLD_STUDIO_LIMITS.maxOpenQuestions} open questions.`
    );
  }
  const next = clearProjectRedo(studio);
  const question: OpenQuestion = {
    id: createStudioId(
      "question",
      input.source ?? "manual",
      input.sourceId ?? "",
      title,
      input.createdAt,
      next.openQuestions.length
    ),
    title,
    question: questionText,
    status: "open",
    priority: input.priority ?? "medium",
    linkedSections: unique(input.linkedSections ?? []) as WorldSectionKey[],
    linkedEntityIds: unique(input.linkedEntityIds ?? []),
    source: input.source ?? "manual",
    sourceId: input.sourceId,
    createdAt: input.createdAt,
    resolutionNotes: ""
  };
  if (next.openQuestions.some((candidate) => candidate.id === question.id)) {
    throw new Error(`Open question id collision: ${question.id}`);
  }
  next.openQuestions.push(structuredClone(question));
  return { studio: next, question: structuredClone(question) };
}

export function updateOpenQuestion(
  studio: WorldStudioState,
  questionId: string,
  updates: Partial<
    Pick<
      OpenQuestion,
      "title" | "question" | "priority" | "linkedSections" | "linkedEntityIds" | "resolutionNotes"
    >
  >
): WorldStudioState {
  questionIndex(studio, questionId);
  const next = clearProjectRedo(studio);
  const question = next.openQuestions[questionIndex(next, questionId)] as OpenQuestion;
  const title = updates.title === undefined ? question.title : updates.title.trim();
  const questionText = updates.question === undefined ? question.question : updates.question.trim();
  requireQuestionText(title, questionText);
  question.title = title;
  question.question = questionText;
  question.priority = updates.priority ?? question.priority;
  question.linkedSections =
    updates.linkedSections === undefined
      ? [...question.linkedSections]
      : (unique(updates.linkedSections) as WorldSectionKey[]);
  question.linkedEntityIds =
    updates.linkedEntityIds === undefined
      ? [...question.linkedEntityIds]
      : unique(updates.linkedEntityIds);
  question.resolutionNotes =
    updates.resolutionNotes === undefined
      ? question.resolutionNotes
      : updates.resolutionNotes.trim();
  return next;
}

export function setOpenQuestionStatus(
  studio: WorldStudioState,
  questionId: string,
  status: OpenQuestionStatus,
  updatedAt: string,
  resolutionNotes?: string
): WorldStudioState {
  questionIndex(studio, questionId);
  const next = clearProjectRedo(studio);
  const question = next.openQuestions[questionIndex(next, questionId)] as OpenQuestion;
  question.status = status;
  question.resolvedAt = status === "resolved" ? updatedAt : undefined;
  if (resolutionNotes !== undefined) question.resolutionNotes = resolutionNotes.trim();
  return next;
}

export function deleteOpenQuestion(studio: WorldStudioState, questionId: string): WorldStudioState {
  questionIndex(studio, questionId);
  const next = clearProjectRedo(studio);
  next.openQuestions.splice(questionIndex(next, questionId), 1);
  return next;
}
