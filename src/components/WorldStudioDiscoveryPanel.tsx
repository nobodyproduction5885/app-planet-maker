"use client";

import type { WorldSectionKey } from "../lib/worldgen/schema";
import {
  DISCOVERY_CATEGORIES,
  WORLD_STUDIO_SECTION_KEYS,
  titleCaseStudioValue
} from "../lib/worldstudio/workspaceModel";
import type { DiscoveryCard, DiscoveryCategory } from "../lib/worldstudio/types";

export type WorldStudioDiscoveryPanelProps = {
  category: DiscoveryCategory;
  card: DiscoveryCard | null;
  draft: string;
  section: WorldSectionKey;
  onCategoryChange: (category: DiscoveryCategory) => void;
  onDraw: () => void;
  onReset: () => void;
  onDraftChange: (draft: string) => void;
  onSectionChange: (section: WorldSectionKey) => void;
  onAccept: () => void;
  onConvertToQuestion: () => void;
  onDismiss: () => void;
};

export function WorldStudioDiscoveryPanel({
  category,
  card,
  draft,
  section,
  onCategoryChange,
  onDraw,
  onReset,
  onDraftChange,
  onSectionChange,
  onAccept,
  onConvertToQuestion,
  onDismiss
}: WorldStudioDiscoveryPanelProps) {
  return (
    <section className="studio-panel" aria-labelledby="discovery-heading">
      <div className="studio-panel__heading">
        <div>
          <h2 id="discovery-heading">Discovery deck</h2>
          <p>Draw one deterministic prompt per category until you deliberately reset the deck.</p>
        </div>
      </div>
      <div className="studio-form-row">
        <label>
          Category
          <select
            value={category}
            onChange={(event) => onCategoryChange(event.target.value as DiscoveryCategory)}
          >
            {DISCOVERY_CATEGORIES.map((category) => (
              <option value={category} key={category}>
                {titleCaseStudioValue(category)}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="button-primary" onClick={onDraw}>
          Draw a card
        </button>
        <button type="button" className="button-secondary" onClick={onReset}>
          Reset deck
        </button>
      </div>
      {card ? (
        <article className="studio-discovery-card">
          <h3>{card.title}</h3>
          <label>
            Editable prompt draft
            <textarea value={draft} onChange={(event) => onDraftChange(event.target.value)} />
          </label>
          <label>
            Add to section
            <select
              value={section}
              onChange={(event) => onSectionChange(event.target.value as WorldSectionKey)}
            >
              {WORLD_STUDIO_SECTION_KEYS.map((key) => (
                <option value={key} key={key}>
                  {titleCaseStudioValue(key)}
                </option>
              ))}
            </select>
          </label>
          <div className="studio-action-row">
            <button type="button" className="button-primary" onClick={onAccept}>
              Add to accepted world
            </button>
            <button type="button" className="button-secondary" onClick={onConvertToQuestion}>
              Create question
            </button>
            <button type="button" className="button-secondary" onClick={onDismiss}>
              Dismiss
            </button>
          </div>
        </article>
      ) : (
        <p className="studio-empty-state">Draw a category prompt to begin a review.</p>
      )}
    </section>
  );
}
