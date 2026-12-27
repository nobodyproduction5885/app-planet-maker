"use client";

import { useEffect, useRef, useState } from "react";
import { draftConflicts, type SectionDraft } from "../lib/projects/editorDrafts";
import { generateWorldSection } from "../lib/worldgen/presets";
import type { PlanetConfig, WorldSection } from "../lib/worldgen/schema";
import { reviseWorldSection, undoWorldSection } from "../lib/worldgen/sections";

type Props = {
  section: WorldSection;
  label: string;
  config: PlanetConfig;
  seed: string;
  onChange: (section: WorldSection) => void;
  draft?: SectionDraft;
  onDraftChange?: (text: string | null) => void;
  onRebaseDraft?: () => void;
};

type Preview = {
  text: string;
  variant: number;
};

function describeAcceptedSection(label: string, section: WorldSection): string {
  if (section.origin === "edited") {
    return `Accepted ${label} contains user edits.`;
  }
  if (section.origin === "imported") {
    return `Accepted ${label} was imported.`;
  }
  return `Accepted ${label} is generated variant ${section.generationVariant}.`;
}

export function SectionEditor({
  section,
  label,
  config,
  seed,
  onChange,
  draft,
  onDraftChange,
  onRebaseDraft
}: Props) {
  const [localDraftText, setLocalDraftText] = useState(section.text);
  const draftText = onDraftChange ? (draft?.text ?? section.text) : localDraftText;
  const setDraftText = (text: string) =>
    onDraftChange ? onDraftChange(text) : setLocalDraftText(text);
  const conflict = draft ? draftConflicts(draft, section) : false;
  const [preview, setPreview] = useState<Preview | null>(null);
  const [statusMessage, setStatusMessage] = useState(describeAcceptedSection(label, section));
  const [lastPreviewVariant, setLastPreviewVariant] = useState(section.generationVariant);
  const pendingSectionRef = useRef<WorldSection | null>(null);
  const idPrefix = `section-${section.key}`;

  useEffect(() => {
    if (pendingSectionRef.current === section) {
      pendingSectionRef.current = null;
      return;
    }

    setLocalDraftText(section.text);
    setPreview(null);
    setLastPreviewVariant(section.generationVariant);
    setStatusMessage(describeAcceptedSection(label, section));
  }, [label, section]);

  const hasDraftChanges = draftText !== section.text;

  const acceptSectionChange = (nextSection: WorldSection) => {
    pendingSectionRef.current = nextSection;
    onDraftChange?.(null);
    onChange(nextSection);
  };

  const handleApplyEdit = () => {
    const nextSection = reviseWorldSection(section, draftText, "edited", "manual-edit");
    if (nextSection === section) {
      return;
    }

    setDraftText(nextSection.text);
    setPreview(null);
    setLastPreviewVariant(nextSection.generationVariant);
    acceptSectionChange(nextSection);
    setStatusMessage(`${label} edit accepted. Save the project to preserve it across sessions.`);
  };

  const handleRegenerate = () => {
    let variant = lastPreviewVariant;

    for (let offset = 1; offset <= 20; offset += 1) {
      variant += 1;
      const text = generateWorldSection(section.key, config, seed, variant);
      if (text === section.text) {
        continue;
      }

      setLastPreviewVariant(variant);
      setPreview({ text, variant });
      setStatusMessage(
        `${label} variant ${variant} is ready for review. The accepted text has not changed.`
      );
      return;
    }

    setLastPreviewVariant(variant);
    setPreview(null);
    setStatusMessage(
      `No distinct ${label} alternative was found in the next 20 deterministic variants. The accepted text was not changed.`
    );
  };

  const handleAcceptPreview = () => {
    if (!preview) {
      return;
    }

    const nextSection = reviseWorldSection(
      section,
      preview.text,
      "generated",
      "regeneration",
      seed,
      preview.variant
    );
    if (nextSection === section) {
      setPreview(null);
      setStatusMessage(`The preview matched the accepted ${label}, so no revision was created.`);
      return;
    }

    setDraftText(nextSection.text);
    setLastPreviewVariant(nextSection.generationVariant);
    acceptSectionChange(nextSection);
    setPreview(null);
    setStatusMessage(
      `${label} variant ${preview.variant} accepted. The previous accepted value is available through Undo.`
    );
  };

  const handleRejectPreview = () => {
    setPreview(null);
    setStatusMessage(`${label} preview rejected. The accepted project content was not changed.`);
  };

  const handleUndo = () => {
    const previous = undoWorldSection(section);
    if (previous === section) {
      return;
    }

    setDraftText(previous.text);
    setLastPreviewVariant(previous.generationVariant);
    acceptSectionChange(previous);
    setPreview(null);
    setStatusMessage(`The previous accepted ${label} revision was restored.`);
  };

  return (
    <div className="section-editor" aria-labelledby={`${idPrefix}-editor-heading`}>
      <div className="section-editor-heading-row">
        <div>
          <h4 id={`${idPrefix}-editor-heading`}>Edit accepted {label}</h4>
          <p className="field-hint" id={`${idPrefix}-editor-context`}>
            Origin: {section.origin}. Revision {section.revision}. Generation variant{" "}
            {section.generationVariant}.
          </p>
        </div>
        <span className="tag">{section.origin}</span>
      </div>

      <label className="field-label" htmlFor={`${idPrefix}-content`}>
        {label} content
      </label>
      <textarea
        id={`${idPrefix}-content`}
        className="section-editor-textarea"
        value={draftText}
        onChange={(event) => setDraftText(event.target.value)}
        rows={15}
        maxLength={100000}
        aria-describedby={`${idPrefix}-editor-context ${idPrefix}-editor-help ${idPrefix}-editor-status`}
      />
      <p className="field-hint" id={`${idPrefix}-editor-help`}>
        Typing changes only this draft. Select Apply edit to create a recoverable accepted revision.
      </p>

      {conflict ? (
        <p role="alert">
          The accepted section changed since this draft began. Review both versions before applying.{" "}
          <button type="button" onClick={onRebaseDraft}>
            Use draft with current accepted section
          </button>
        </p>
      ) : null}
      {hasDraftChanges ? (
        <p>
          Unapplied draft retained separately.{" "}
          <button
            type="button"
            className="button-secondary"
            onClick={() => {
              onDraftChange?.(null);
              setLocalDraftText(section.text);
            }}
          >
            Discard draft
          </button>
        </p>
      ) : null}
      <div className="section-editor-actions" aria-label={`${label} editing actions`}>
        <button
          type="button"
          className="button-primary"
          onClick={handleApplyEdit}
          disabled={
            !hasDraftChanges || !draftText.trim() || draftText.trim() === section.text || conflict
          }
        >
          Apply edit
        </button>
        <button type="button" className="button-secondary" onClick={handleRegenerate}>
          Preview regeneration
        </button>
        <button
          type="button"
          className="button-secondary"
          onClick={handleUndo}
          disabled={section.history.length === 0 || hasDraftChanges}
        >
          Undo accepted change
        </button>
      </div>

      <p
        id={`${idPrefix}-editor-status`}
        className="project-status"
        role="status"
        aria-live="polite"
      >
        {statusMessage}
      </p>

      {preview ? (
        <section className="section-preview" aria-labelledby={`${idPrefix}-preview-heading`}>
          <div className="section-editor-heading-row">
            <div>
              <h4 id={`${idPrefix}-preview-heading`}>
                Proposed {label} variant {preview.variant}
              </h4>
              <p className="field-hint">
                Review this deterministic candidate before replacing the accepted text.
              </p>
            </div>
            <span className="tag">preview</span>
          </div>
          <pre className="section-preview-content">{preview.text}</pre>
          <div className="section-editor-actions" aria-label={`${label} preview actions`}>
            <button
              type="button"
              className="button-primary"
              onClick={handleAcceptPreview}
              disabled={hasDraftChanges}
            >
              Accept preview
            </button>
            <button type="button" className="button-secondary" onClick={handleRejectPreview}>
              Reject preview
            </button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
