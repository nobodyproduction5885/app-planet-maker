"use client";

import { downloadBytes, safeExportFilename } from "../lib/export/download";
import { exportWorldStudioProfile } from "../lib/worldstudio/outputs";
import {
  WORLD_STUDIO_SECTION_KEYS,
  WORLD_STUDIO_SECTION_LABELS,
  titleCaseStudioValue
} from "../lib/worldstudio/workspaceModel";
import type {
  CoherenceChallenge,
  WorldAcceptedState,
  WorldStudioState
} from "../lib/worldstudio/types";

export type WorldStudioOutputsPanelProps = {
  projectName: string;
  accepted: WorldAcceptedState;
  studio: WorldStudioState;
  challenges: CoherenceChallenge[];
  onUpdateSettings: (
    changes: Partial<WorldStudioState["outputProfileSettings"]>,
    message: string
  ) => void;
  onStatus: (message: string) => void;
  onPortableImport?: () => void;
  onPortableExport?: () => void;
};

export function WorldStudioOutputsPanel({
  projectName,
  accepted,
  studio,
  challenges,
  onUpdateSettings,
  onStatus,
  onPortableImport,
  onPortableExport
}: WorldStudioOutputsPanelProps) {
  return (
    <section className="studio-panel" aria-labelledby="outputs-heading">
      <div className="studio-panel__heading">
        <div>
          <h2 id="outputs-heading">Outputs</h2>
          <p>Generate a portable writing view from accepted state and retained Studio decisions.</p>
        </div>
      </div>

      <fieldset className="studio-output-settings">
        <legend>Output settings</legend>
        <label>
          Default profile
          <select
            value={studio.outputProfileSettings.defaultProfile}
            onChange={(event) =>
              onUpdateSettings(
                {
                  defaultProfile: event.target
                    .value as typeof studio.outputProfileSettings.defaultProfile
                },
                "Updated default output profile."
              )
            }
          >
            <option value="writer-bible">Writer bible</option>
            <option value="gm-packet">GM packet</option>
            <option value="game-design-brief">Game design brief</option>
            <option value="one-page-pitch">One-page pitch</option>
          </select>
        </label>

        {(
          [
            ["includeResolvedQuestions", "Include resolved questions"],
            ["includeCoherenceNotes", "Include coherence notes"],
            ["playerSafe", "Player-safe output"]
          ] as const
        ).map(([key, label]) => (
          <label key={key}>
            <input
              type="checkbox"
              checked={studio.outputProfileSettings[key]}
              onChange={(event) =>
                onUpdateSettings({ [key]: event.target.checked }, `Updated ${label.toLowerCase()}.`)
              }
            />
            {label}
          </label>
        ))}

        <fieldset>
          <legend>GM-hidden accepted sections</legend>
          <p>
            Selected sections are omitted from player-facing profiles when Player-safe output is
            enabled and remain available in the GM Packet.
          </p>
          {WORLD_STUDIO_SECTION_KEYS.map((key) => (
            <label key={key}>
              <input
                type="checkbox"
                checked={studio.outputProfileSettings.gmHiddenSectionKeys.includes(key)}
                onChange={(event) => {
                  const checked = event.currentTarget.checked;
                  const current = studio.outputProfileSettings.gmHiddenSectionKeys;
                  const nextHiddenSectionKeys = WORLD_STUDIO_SECTION_KEYS.filter((candidate) =>
                    candidate === key ? checked : current.includes(candidate)
                  );
                  onUpdateSettings(
                    { gmHiddenSectionKeys: nextHiddenSectionKeys },
                    checked
                      ? `Marked ${WORLD_STUDIO_SECTION_LABELS[key]} as GM-hidden.`
                      : `Included ${WORLD_STUDIO_SECTION_LABELS[key]} in player-facing outputs.`
                  );
                }}
              />
              {WORLD_STUDIO_SECTION_LABELS[key]}
            </label>
          ))}
        </fieldset>
      </fieldset>

      <div className="studio-output-grid">
        {(["writer-bible", "gm-packet", "game-design-brief", "one-page-pitch"] as const).map(
          (profile) => (
            <button
              type="button"
              className="button-secondary"
              key={profile}
              onClick={async () => {
                try {
                  const content = exportWorldStudioProfile(profile, accepted, studio, challenges);
                  const exported = await downloadBytes(
                    `${safeExportFilename(projectName)}-${profile}.md`,
                    content,
                    "text/markdown;charset=utf-8"
                  );
                  onStatus(
                    exported
                      ? "Saved " + titleCaseStudioValue(profile) + " output."
                      : "Export canceled."
                  );
                } catch {
                  onStatus("Output could not be saved. Choose an accessible destination.");
                }
              }}
            >
              {titleCaseStudioValue(profile)}
            </button>
          )
        )}
      </div>

      <div className="studio-action-row">
        <button type="button" className="button-secondary" onClick={onPortableImport}>
          Open portable world
        </button>
        <button type="button" className="button-secondary" onClick={onPortableExport}>
          Export portable world
        </button>
      </div>
    </section>
  );
}
