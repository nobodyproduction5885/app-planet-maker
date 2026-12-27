"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { downloadBytes, safeExportFilename } from "../lib/export/download";
import type { EditorDrafts } from "../lib/projects/editorDrafts";
import { SectionEditor } from "./SectionEditor";
import type {
  PlanetConfig,
  WorldSection,
  WorldSectionKey,
  WorldSummary
} from "../lib/worldgen/schema";
import { exportWorldAsMarkdown } from "../lib/worldgen/presets";
import { replaceWorldSection } from "../lib/worldgen/sections";

type Props = {
  summary: WorldSummary;
  config: PlanetConfig;
  seed: string;
  onSummaryChange: (summary: WorldSummary) => void;
  requestedSectionKey?: WorldSectionKey;
  drafts?: EditorDrafts;
  onDraftChange?: (key: WorldSectionKey, text: string | null) => void;
  onRebaseDraft?: (key: WorldSectionKey) => void;
};

const SECTIONS: Array<{ key: WorldSectionKey; label: string }> = [
  { key: "geography", label: "Geography" },
  { key: "climate", label: "Climate" },
  { key: "cultures", label: "Cultures" },
  { key: "languages", label: "Languages" },
  { key: "mythology", label: "History & belief" },
  { key: "ecosystems", label: "Ecosystems" }
];

function sectionStatus(section: WorldSection): string {
  if (section.origin === "edited") {
    return `edited, revision ${section.revision}`;
  }
  if (section.origin === "imported") {
    return `imported, revision ${section.revision}`;
  }
  return `generated variant ${section.generationVariant}, revision ${section.revision}`;
}

export function WorldSummaryView({
  summary,
  config,
  seed,
  onSummaryChange,
  requestedSectionKey,
  drafts,
  onDraftChange,
  onRebaseDraft
}: Props) {
  const [activeKey, setActiveKey] = useState<WorldSectionKey>("geography");
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const idPrefix = useId().replaceAll(":", "");
  const editedCount = SECTIONS.filter(({ key }) => summary[key].origin === "edited").length;
  const generatedCount = SECTIONS.filter(({ key }) => summary[key].origin === "generated").length;
  const importedCount = SECTIONS.filter(({ key }) => summary[key].origin === "imported").length;
  const revisableCount = SECTIONS.filter(({ key }) => summary[key].history.length > 0).length;

  useEffect(() => {
    if (!requestedSectionKey) return;
    const index = SECTIONS.findIndex((section) => section.key === requestedSectionKey);
    if (index < 0) return;
    setActiveKey(requestedSectionKey);
    requestAnimationFrame(() => tabRefs.current[index]?.focus());
  }, [requestedSectionKey]);

  const [exportStatus, setExportStatus] = useState("");
  const handleExportMarkdown = async () => {
    try {
      const ok = await downloadBytes(
        safeExportFilename(config.name) + ".md",
        exportWorldAsMarkdown(config, summary, seed),
        "text/markdown;charset=utf-8"
      );
      setExportStatus(ok ? "Markdown saved." : "Export canceled.");
    } catch {
      setExportStatus("Markdown could not be saved. Choose an accessible destination.");
    }
  };

  const activateTab = (index: number) => {
    const normalizedIndex = (index + SECTIONS.length) % SECTIONS.length;
    const section = SECTIONS[normalizedIndex];

    if (!section) {
      return;
    }

    setActiveKey(section.key);
    tabRefs.current[normalizedIndex]?.focus();
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    switch (event.key) {
      case "ArrowRight":
      case "ArrowDown":
        event.preventDefault();
        activateTab(index + 1);
        break;
      case "ArrowLeft":
      case "ArrowUp":
        event.preventDefault();
        activateTab(index - 1);
        break;
      case "Home":
        event.preventDefault();
        activateTab(0);
        break;
      case "End":
        event.preventDefault();
        activateTab(SECTIONS.length - 1);
        break;
    }
  };

  const handleSectionChange = (section: WorldSection) => {
    onSummaryChange(replaceWorldSection(summary, section.key, section));
  };

  return (
    <div>
      <div className="card-header world-summary-header">
        <div>
          <h3 className="card-title">Accepted world draft</h3>
          <p className="card-subtitle">
            {config.name || "Untitled world"} · seed {seed}
          </p>
        </div>
        <button
          type="button"
          className="button-primary"
          onClick={handleExportMarkdown}
          aria-label={`Export ${config.name || "world"} as Markdown`}
        >
          Export Markdown
        </button>
      </div>

      {exportStatus ? <p role="status">{exportStatus}</p> : null}
      <section className="world-progress" aria-labelledby={`${idPrefix}-progress-heading`}>
        <div>
          <h4 id={`${idPrefix}-progress-heading`}>World editing progress</h4>
          <p>All six sections are editable and preserve accepted revision history independently.</p>
        </div>
        <dl className="world-progress-stats">
          <div>
            <dt>Generated</dt>
            <dd>{generatedCount}</dd>
          </div>
          <div>
            <dt>Edited</dt>
            <dd>{editedCount}</dd>
          </div>
          <div>
            <dt>Imported</dt>
            <dd>{importedCount}</dd>
          </div>
          <div>
            <dt>Undo available</dt>
            <dd>{revisableCount}</dd>
          </div>
        </dl>
      </section>

      <div className="tabs" role="tablist" aria-label="World summary sections">
        {SECTIONS.map((section, index) => {
          const acceptedSection = summary[section.key];
          const isActive = section.key === activeKey;
          const tabId = `${idPrefix}-${section.key}-tab`;
          const panelId = `${idPrefix}-${section.key}-panel`;
          const status = sectionStatus(acceptedSection);

          return (
            <button
              key={section.key}
              ref={(element) => {
                tabRefs.current[index] = element;
              }}
              id={tabId}
              type="button"
              role="tab"
              className={`tab ${isActive ? "tab--active" : ""}`}
              aria-label={`${section.label}, ${status}`}
              aria-selected={isActive}
              aria-controls={panelId}
              tabIndex={isActive ? 0 : -1}
              onClick={() => setActiveKey(section.key)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
            >
              <span>{section.label}</span>
              <span className="tab-status" aria-hidden="true">
                {acceptedSection.origin === "generated" ? "generated" : acceptedSection.origin}
              </span>
              <span className="sr-only">, {status}</span>
            </button>
          );
        })}
      </div>

      {SECTIONS.map((section) => {
        const isActive = section.key === activeKey;
        return (
          <div
            key={section.key}
            id={`${idPrefix}-${section.key}-panel`}
            role="tabpanel"
            aria-labelledby={`${idPrefix}-${section.key}-tab`}
            tabIndex={isActive ? 0 : -1}
            hidden={!isActive}
          >
            <h3 className="section-heading">{section.label}</h3>
            <SectionEditor
              section={summary[section.key]}
              label={section.label}
              config={config}
              seed={seed}
              onChange={handleSectionChange}
              draft={drafts?.[section.key]}
              onDraftChange={onDraftChange ? (text) => onDraftChange(section.key, text) : undefined}
              onRebaseDraft={() => onRebaseDraft?.(section.key)}
            />
          </div>
        );
      })}
    </div>
  );
}
