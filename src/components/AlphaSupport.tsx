"use client";
import { useEffect, useMemo, useState } from "react";
import packageInfo from "../../package.json";
import { WorldStudioDialog } from "./WorldStudioDialog";
import { createExampleWorld } from "../lib/projects/example";
import { copyLocalDiagnostics, localDiagnostics } from "../lib/platform/diagnostics";
import type { RawStoragePort } from "../lib/platform/storage";
import type { WorldProjectSnapshot } from "../lib/worldgen/schema";

export function AlphaSupport({
  port,
  backend,
  projectCount,
  lastSavedAt,
  onOpen,
  onExample
}: {
  port: RawStoragePort;
  backend: "browser" | "desktop";
  projectCount: number;
  lastSavedAt: string | null;
  onOpen: () => void;
  onExample: (snapshot: WorldProjectSnapshot) => void;
}) {
  const [dialog, setDialog] = useState<"help" | "example" | null>(null);
  const [guide, setGuide] = useState(true);
  const [status, setStatus] = useState("");
  const [diagnostics, setDiagnostics] = useState("");
  const example = useMemo(createExampleWorld, []);
  useEffect(() => {
    let active = true;
    void port
      .read("settings")
      .then((record) => {
        if (record.problem) return;
        const value = record.raw ? JSON.parse(record.raw) : {};
        if (active && value.guideDismissed === true) setGuide(false);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [port]);
  const dismiss = async () => {
    setGuide(false);
    try {
      const record = await port.read("settings");
      if (record.problem) throw Error();
      await port.write("settings", JSON.stringify({ guideDismissed: true }), record.revision);
    } catch {
      setStatus("Guide hidden for this session; settings could not be saved.");
    }
  };
  return (
    <section className="card" aria-label="Local alpha help and getting started">
      <div className="section-editor-actions">
        <button type="button" className="button-primary" onClick={onOpen}>
          Open portable world
        </button>
        <button type="button" className="button-secondary" onClick={() => setDialog("example")}>
          Explore local example
        </button>
        <button type="button" className="button-secondary" onClick={() => setDialog("help")}>
          Help / About
        </button>
        {!guide ? (
          <button type="button" className="button-secondary" onClick={() => setGuide(true)}>
            Show first-project guide
          </button>
        ) : null}
      </div>
      {guide ? (
        <div>
          <h2>Your first local world</h2>
          <p>
            Create with Quick Start, Guided Spark, or Blank World below. Edit a section, Apply it,
            then Save the project. Create a snapshot before a major change and save a portable
            .pmworld copy as a backup.
          </p>
          <p>
            Typing, accepting an edit, and saving are separate steps. Recovery keeps working drafts
            separately; portable exports contain accepted work only.
          </p>
          <button
            type="button"
            className="button-secondary"
            onClick={() => {
              void dismiss();
            }}
          >
            Dismiss first-project guide
          </button>
        </div>
      ) : null}
      {!dialog && status ? <p role="status">{status}</p> : null}
      {dialog ? (
        <WorldStudioDialog labelledBy="alpha-support-title" onClose={() => setDialog(null)}>
          <h2 id="alpha-support-title">
            {dialog === "help" ? "About Planet Maker" : "The Lantern Coast — read-only example"}
          </h2>
          {dialog === "help" ? (
            <>
              <p>
                Planet Maker {packageInfo.version} · world/storage v4 · .pmworld format v1 ·{" "}
                {backend} storage.
              </p>
              <p>
                Seeded procedural worldbuilding runs locally. There are no model calls, accounts,
                analytics, cloud storage, or synchronization.
              </p>
              <p>
                Save project stores accepted work in the local library. Recovery preserves working
                content and unapplied section drafts. A portable .pmworld copy is a separate backup
                that can move between browser and desktop.
              </p>
              <p>
                This unsigned Windows alpha is for local evaluation. Windows may show an
                unknown-publisher warning. WebView2 installation can require network access when the
                runtime is missing. Core worldbuilding does not require Node or a server in the
                installed app.
              </p>
              <p>
                The Windows shell includes Microsoft WebView2 and Microsoft Defender SmartScreen.
                The runtime can send security and diagnostic information to Microsoft under its
                privacy statement. Optional runtime diagnostics follow Windows settings. Planet
                Maker has no application analytics or remote project storage.
              </p>
              <p>
                Use Tab and arrow keys to navigate; Ctrl+F2 opens Commands. Back up portable files
                before removing browser data or changing devices.
              </p>
              <button
                type="button"
                className="button-secondary"
                onClick={() => {
                  const text = localDiagnostics(backend, projectCount, lastSavedAt);
                  setDiagnostics(text);
                  void copyLocalDiagnostics(text)
                    .then(() => setStatus("Redacted diagnostics copied locally."))
                    .catch(() =>
                      setStatus("Clipboard unavailable. Select and copy the displayed diagnostics.")
                    );
                }}
              >
                Copy local diagnostics
              </button>
              <p role="status">{status}</p>
              {diagnostics ? (
                <textarea
                  aria-label="Redacted local diagnostics"
                  readOnly
                  value={diagnostics}
                  rows={10}
                />
              ) : null}
              <p>
                Diagnostics include versions, backend, counts, and the last save time. They exclude
                project names, prose, file contents, paths, usernames, and environment values.
              </p>
            </>
          ) : (
            <>
              <p>
                This bundled example comes from the shared deterministic generator. Duplicate it to
                begin editing; exploring it does not change your library.
              </p>
              {Object.entries(example.summary).map(([key, section]) => (
                <section key={key}>
                  <h3>{key}</h3>
                  <p style={{ whiteSpace: "pre-wrap" }}>{section.text}</p>
                </section>
              ))}
              <button
                type="button"
                className="button-primary"
                onClick={() => {
                  setDialog(null);
                  onExample({ ...example, projectName: example.projectName + " Copy" });
                }}
              >
                Duplicate example to a new workspace
              </button>
            </>
          )}
          <button
            type="button"
            className="button-secondary"
            data-autofocus
            onClick={() => setDialog(null)}
          >
            Close
          </button>
        </WorldStudioDialog>
      ) : null}
    </section>
  );
}
