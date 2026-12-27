"use client";

import type { OpenQuestion } from "../lib/worldstudio/types";

export type WorldStudioQuestionsPanelProps = {
  questions: OpenQuestion[];
  questionTitle: string;
  questionText: string;
  questionFilter: string;
  questionSearch: string;
  onQuestionTitleChange: (title: string) => void;
  onQuestionTextChange: (text: string) => void;
  onQuestionFilterChange: (filter: string) => void;
  onQuestionSearchChange: (search: string) => void;
  onCreateQuestion: () => void;
  onToggleResolved: (question: OpenQuestion) => void;
  onDefer: (question: OpenQuestion) => void;
  onTogglePriority: (question: OpenQuestion) => void;
  onEdit: (question: OpenQuestion) => void;
  onDelete: (question: OpenQuestion) => void;
};

export function WorldStudioQuestionsPanel({
  questions,
  questionTitle,
  questionText,
  questionFilter,
  questionSearch,
  onQuestionTitleChange,
  onQuestionTextChange,
  onQuestionFilterChange,
  onQuestionSearchChange,
  onCreateQuestion,
  onToggleResolved,
  onDefer,
  onTogglePriority,
  onEdit,
  onDelete
}: WorldStudioQuestionsPanelProps) {
  return (
    <section className="studio-panel" aria-labelledby="questions-heading">
      <div className="studio-panel__heading">
        <div>
          <h2 id="questions-heading">Open questions</h2>
          <p>Keep unresolved decisions visible without changing authored world text.</p>
        </div>
      </div>
      <div className="studio-form-stack">
        <label>
          Question title
          <input
            value={questionTitle}
            onChange={(event) => onQuestionTitleChange(event.target.value)}
          />
        </label>
        <label>
          Question
          <textarea
            value={questionText}
            onChange={(event) => onQuestionTextChange(event.target.value)}
          />
        </label>
        <button type="button" className="button-primary" onClick={onCreateQuestion}>
          Create question
        </button>
      </div>
      <label className="studio-search-label">
        Filter by status
        <select
          value={questionFilter}
          onChange={(event) => onQuestionFilterChange(event.target.value)}
        >
          <option value="all">All questions</option>
          <option value="open">Open</option>
          <option value="in-progress">In progress</option>
          <option value="deferred">Deferred</option>
          <option value="resolved">Resolved</option>
        </select>
      </label>
      <label className="studio-search-label">
        Search questions
        <input
          type="search"
          value={questionSearch}
          onChange={(event) => onQuestionSearchChange(event.target.value)}
          placeholder="Search title, question, or resolution notes"
        />
      </label>
      <ul className="studio-record-list">
        {questions
          .filter((item) => questionFilter === "all" || item.status === questionFilter)
          .filter((item) =>
            (item.title + " " + item.question + " " + item.resolutionNotes)
              .toLowerCase()
              .includes(questionSearch.trim().toLowerCase())
          )
          .map((question) => (
            <li
              id={`world-studio-search-target-question-${question.id}`}
              key={question.id}
              tabIndex={-1}
            >
              <div>
                <strong>{question.title}</strong>
                <span>{question.question}</span>
                <small>
                  {question.priority} · {question.status} ·{" "}
                  {question.linkedSections.join(", ") || "no section link"} · entities{" "}
                  {question.linkedEntityIds.join(", ") || "none"}
                </small>
                {question.resolutionNotes ? (
                  <small>Resolution notes: {question.resolutionNotes}</small>
                ) : null}
              </div>
              <div className="studio-action-row">
                <button
                  type="button"
                  className="button-secondary"
                  onClick={() => onToggleResolved(question)}
                >
                  {question.status === "resolved" ? "Reopen" : "Resolve"}
                </button>
                <button
                  type="button"
                  className="button-secondary"
                  onClick={() => onDefer(question)}
                >
                  Defer
                </button>
                <button
                  type="button"
                  className="button-secondary"
                  onClick={() => onTogglePriority(question)}
                >
                  Priority: {question.priority}
                </button>
                <button type="button" className="button-secondary" onClick={() => onEdit(question)}>
                  Edit
                </button>
                <button
                  type="button"
                  className="button-secondary"
                  onClick={() => onDelete(question)}
                >
                  Delete
                </button>
              </div>
            </li>
          ))}
      </ul>
    </section>
  );
}
