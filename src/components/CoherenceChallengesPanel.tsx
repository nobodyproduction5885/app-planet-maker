"use client";

import { useEffect, useState } from "react";
import type {
  CoherenceChallenge,
  CoherenceDecisionStatus,
  WorldStudioState
} from "../lib/worldstudio/types";

export type CoherenceChallengesPanelProps = {
  challenges: CoherenceChallenge[];
  studio: WorldStudioState;
  onSetDecision: (
    challengeId: string,
    status: CoherenceDecisionStatus,
    explanation: string
  ) => void;
  onCreateQuestion: (challenge: CoherenceChallenge) => void;
  onJumpToTarget?: (challenge: CoherenceChallenge) => void;
};

export function CoherenceChallengesPanel({
  challenges,
  studio,
  onSetDecision,
  onCreateQuestion,
  onJumpToTarget
}: CoherenceChallengesPanelProps) {
  const decisions = new Map(
    studio.coherenceDecisions.map((decision) => [decision.challengeId, decision])
  );
  const [explanations, setExplanations] = useState<Record<string, string>>({});

  useEffect(() => {
    setExplanations(
      Object.fromEntries(
        challenges.map((challenge) => [
          challenge.id,
          decisions.get(challenge.id)?.explanation ?? ""
        ])
      )
    );
    // The decision contents are the source of truth when a saved snapshot or
    // branch is opened. Re-keying on the serialized decisions also resets
    // stale drafts without querying the document.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [challenges, studio.coherenceDecisions]);

  return (
    <section className="card" aria-labelledby="coherence-heading">
      <div className="card-header">
        <div>
          <h2 className="card-title" id="coherence-heading">
            Coherence challenges
          </h2>
          <p className="card-subtitle">
            Explain contradictions, gaps, and intentional exceptions without silently changing
            authored content.
          </p>
        </div>
      </div>

      {challenges.length === 0 ? (
        <p>No deterministic coherence challenges are currently open.</p>
      ) : (
        <ul className="project-list">
          {challenges.map((challenge) => {
            const decision = decisions.get(challenge.id);
            const explanationId = `coherence-explanation-${challenge.id}`;
            return (
              <li
                id={`world-studio-search-target-coherence-${challenge.id}`}
                key={challenge.id}
                className="project-list-item"
                tabIndex={-1}
              >
                <div className="section-editor-heading-row">
                  <div>
                    <h3>{challenge.title}</h3>
                    <p className="field-hint">
                      {challenge.category.replaceAll("-", " ")} ·{" "}
                      {challenge.classification.replaceAll("-", " ")} · {challenge.severity}
                    </p>
                    <p className="field-hint">
                      Rule {challenge.ruleId} v{challenge.ruleVersion} · sections{" "}
                      {challenge.affectedSections.join(", ") || "none"} · entities{" "}
                      {challenge.affectedEntityIds.join(", ") || "none"}
                    </p>
                  </div>
                  <span className="tag">{decision?.status ?? "open"}</span>
                </div>
                <p>{challenge.explanation}</p>
                <details>
                  <summary>Evidence and resolution paths</summary>
                  <h4>Evidence</h4>
                  <ul>
                    {challenge.evidence.map((value) => (
                      <li key={value}>{value}</li>
                    ))}
                  </ul>
                  <h4>Possible resolutions</h4>
                  <ul>
                    {challenge.suggestedResolutions.map((value) => (
                      <li key={value}>{value}</li>
                    ))}
                  </ul>
                </details>
                <label className="field-label" htmlFor={explanationId}>
                  Decision explanation
                </label>
                <textarea
                  id={explanationId}
                  className="section-editor-textarea"
                  rows={3}
                  value={explanations[challenge.id] ?? ""}
                  onChange={(event) =>
                    setExplanations((current) => ({
                      ...current,
                      [challenge.id]: event.target.value
                    }))
                  }
                />
                <div className="section-editor-actions" aria-label={`${challenge.title} actions`}>
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={() =>
                      onSetDecision(challenge.id, "acknowledged", explanations[challenge.id] ?? "")
                    }
                  >
                    Acknowledge
                  </button>
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={() =>
                      onSetDecision(challenge.id, "deferred", explanations[challenge.id] ?? "")
                    }
                  >
                    Defer
                  </button>
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={() =>
                      onSetDecision(
                        challenge.id,
                        "intentionally-ignored",
                        explanations[challenge.id] ?? ""
                      )
                    }
                  >
                    Mark intentional
                  </button>
                  <button
                    type="button"
                    className="button-primary"
                    onClick={() =>
                      onSetDecision(challenge.id, "resolved", explanations[challenge.id] ?? "")
                    }
                  >
                    Mark resolved
                  </button>
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={() => onCreateQuestion(challenge)}
                  >
                    Create open question
                  </button>
                  {decision && decision.status !== "open" ? (
                    <button
                      type="button"
                      className="button-secondary"
                      onClick={() =>
                        onSetDecision(challenge.id, "open", explanations[challenge.id] ?? "")
                      }
                    >
                      Reopen
                    </button>
                  ) : null}
                  {onJumpToTarget ? (
                    <button
                      type="button"
                      className="button-secondary"
                      onClick={() => onJumpToTarget(challenge)}
                    >
                      Jump to affected content
                    </button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
