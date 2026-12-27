"use client";

import type { WorldSectionKey } from "../lib/worldgen/schema";
import type { WorldIdeaProposal, WorldWhatIfProposal } from "../lib/worldstudio/ideas";
import { WORLD_STUDIO_SECTION_KEYS, titleCaseStudioValue } from "../lib/worldstudio/workspaceModel";

export type WorldStudioIdeasPanelProps = {
  section: WorldSectionKey;
  alternatives: readonly WorldIdeaProposal[];
  whatIfs: readonly WorldWhatIfProposal[];
  rejectedIdeaIds: ReadonlySet<string>;
  rejectedWhatIfIds: ReadonlySet<string>;
  baseSnapshotId: string;
  onSectionChange: (section: WorldSectionKey) => void;
  onAcceptAlternative: (proposal: WorldIdeaProposal) => void;
  onRejectAlternative: (proposal: WorldIdeaProposal) => void;
  onAcceptWhatIf: (proposal: WorldWhatIfProposal) => void;
  onRejectWhatIf: (proposal: WorldWhatIfProposal) => void;
};

export function WorldStudioIdeasPanel({
  section,
  alternatives,
  whatIfs,
  rejectedIdeaIds,
  rejectedWhatIfIds,
  baseSnapshotId,
  onSectionChange,
  onAcceptAlternative,
  onRejectAlternative,
  onAcceptWhatIf,
  onRejectWhatIf
}: WorldStudioIdeasPanelProps) {
  return (
    <section className="studio-panel" aria-labelledby="ideas-heading">
      <div className="studio-panel__heading">
        <div>
          <h2 id="ideas-heading">Alternatives &amp; What-if</h2>
          <p>Preview deterministic changes before accepting them into a branch.</p>
        </div>
      </div>
      <label>
        Target section
        <select
          value={section}
          onChange={(event) => onSectionChange(event.target.value as WorldSectionKey)}
        >
          {WORLD_STUDIO_SECTION_KEYS.map((key) => (
            <option key={key} value={key}>
              {titleCaseStudioValue(key)}
            </option>
          ))}
        </select>
      </label>
      <div className="studio-alternative-grid">
        {alternatives
          .filter((proposal) => !rejectedIdeaIds.has(proposal.id))
          .map((proposal) => (
            <article key={proposal.id} className="studio-section-card">
              <h3>{titleCaseStudioValue(proposal.lens)}</h3>
              <p>{proposal.text}</p>
              <button
                type="button"
                className="button-secondary"
                onClick={() => onAcceptAlternative(proposal)}
              >
                Accept alternative
              </button>
              <button
                type="button"
                className="button-secondary"
                onClick={() => onRejectAlternative(proposal)}
              >
                Reject
              </button>
            </article>
          ))}
      </div>
      <h3>What-if prompts</h3>
      <ul className="studio-record-list">
        {whatIfs
          .filter((proposal) => !rejectedWhatIfIds.has(proposal.id))
          .map((proposal) => (
            <li key={proposal.id}>
              <div>
                <strong>{proposal.title}</strong>
                <span>{proposal.prompt}</span>
                <small>
                  Base snapshot {baseSnapshotId} · affected sections{" "}
                  {proposal.affectedSectionKeys.map(titleCaseStudioValue).join(", ")} · affected
                  entities {proposal.affectedEntityIds.join(", ") || "none"}
                </small>
                <p>
                  <strong>Proposed text change:</strong> {proposal.proposedText}
                </p>
                <ul aria-label={"Proposed spatial changes for " + proposal.title}>
                  {proposal.spatialPreview.map((change) => (
                    <li key={change.action + ":" + (change.entityId ?? "section")}>
                      {titleCaseStudioValue(change.kind)} {change.entityId ?? "context"}:{" "}
                      {titleCaseStudioValue(change.action)} — {change.detail}
                    </li>
                  ))}
                </ul>
              </div>
              <button
                type="button"
                className="button-primary"
                onClick={() => onAcceptWhatIf(proposal)}
              >
                Accept on new branch
              </button>
              <button
                type="button"
                className="button-secondary"
                onClick={() => onRejectWhatIf(proposal)}
              >
                Reject
              </button>
            </li>
          ))}
      </ul>
    </section>
  );
}
