"use client";

import type { WorldSparkProposal } from "../lib/worldstudio/types";

export type WorldSparkPanelProps = {
  proposal: WorldSparkProposal;
  onToggleLock: (itemId: string, locked: boolean) => void;
  onEditItem: (itemId: string, text: string) => void;
  onRerollItem: (itemId: string) => void;
  onRerollUnlocked: () => void;
  onAccept: () => void;
  onCancel: () => void;
};

export function WorldSparkPanel({
  proposal,
  onToggleLock,
  onEditItem,
  onRerollItem,
  onRerollUnlocked,
  onAccept,
  onCancel
}: WorldSparkPanelProps) {
  return (
    <section className="card" aria-labelledby="world-spark-heading">
      <div className="card-header">
        <div>
          <h2 className="card-title" id="world-spark-heading">
            World Spark proposal
          </h2>
          <p className="card-subtitle">
            Review and lock ideas before accepting any changes into the project.
          </p>
        </div>
        <span className="tag">{proposal.mode}</span>
      </div>

      <ul className="project-list" aria-label="World Spark ideas">
        {proposal.items.map((item, index) => {
          const inputId = `world-spark-${item.id}`;
          return (
            <li key={item.id} className="project-list-item">
              <div className="section-editor-heading-row">
                <div>
                  <h3>
                    {item.kind.replaceAll("-", " ")} {item.kind === "world-rule" ? index + 1 : ""}
                  </h3>
                  <p className="field-hint">
                    Variant {item.variant}.{" "}
                    {item.edited ? "User edited." : "Deterministically generated."}
                  </p>
                </div>
                <label>
                  <input
                    type="checkbox"
                    checked={item.locked}
                    onChange={(event) => onToggleLock(item.id, event.target.checked)}
                  />{" "}
                  Lock
                </label>
              </div>
              <label className="field-label" htmlFor={inputId}>
                Idea text
              </label>
              <textarea
                id={inputId}
                className="section-editor-textarea"
                rows={4}
                value={item.text}
                onChange={(event) => onEditItem(item.id, event.target.value)}
              />
              <div className="section-editor-actions">
                <button
                  type="button"
                  className="button-secondary"
                  onClick={() => onRerollItem(item.id)}
                  disabled={item.locked}
                >
                  Reroll this idea
                </button>
              </div>
            </li>
          );
        })}
      </ul>

      <div className="section-editor-actions" aria-label="World Spark proposal actions">
        <button type="button" className="button-secondary" onClick={onRerollUnlocked}>
          Reroll unlocked ideas
        </button>
        <button type="button" className="button-primary" onClick={onAccept}>
          Accept World Spark
        </button>
        <button type="button" className="button-secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
      <p className="field-hint">
        Accepting creates explicit section revisions plus a “Before Spark acceptance” project
        snapshot. Canceling leaves the accepted project unchanged.
      </p>
    </section>
  );
}
