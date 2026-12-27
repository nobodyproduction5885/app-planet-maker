"use client";

import { useId, useState } from "react";
import type { WorldSparkAnswers, WorldSparkMode } from "../lib/worldstudio/types";

export type WorldStudioStartRequest = {
  mode: WorldSparkMode | "continue";
  name: string;
  genre: string;
  tone: string;
  seed: string;
  answers: WorldSparkAnswers;
  recentProjectId?: string;
};

export type WorldStudioRecentProject = {
  id: string;
  name: string;
  updatedAt?: string;
};

export type WorldStudioStartScreenProps = {
  recentProjects?: readonly WorldStudioRecentProject[];
  onStart: (request: WorldStudioStartRequest) => void;
};

const defaultAnswers: WorldSparkAnswers = {
  medium: "novel",
  emotionalTone: "",
  strangeness: 5,
  requiredTruths: "",
  excludedConcepts: ""
};

function formatUpdatedAt(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(date);
}

export function WorldStudioStartScreen({
  recentProjects = [],
  onStart
}: WorldStudioStartScreenProps) {
  const ids = {
    name: useId(),
    genre: useId(),
    tone: useId(),
    seed: useId(),
    medium: useId(),
    emotionalTone: useId(),
    strangeness: useId(),
    truths: useId(),
    exclusions: useId()
  };
  const [mode, setMode] = useState<WorldSparkMode>("quick");
  const [name, setName] = useState("Untitled World");
  const [genre, setGenre] = useState("Fantasy");
  const [tone, setTone] = useState("Wonder tempered by consequence");
  const [seed, setSeed] = useState("world-studio");
  const [answers, setAnswers] = useState<WorldSparkAnswers>(defaultAnswers);

  const submit = () => {
    onStart({
      mode,
      name: name.trim() || "Untitled World",
      genre: genre.trim(),
      tone: tone.trim(),
      seed: seed.trim() || "world-studio",
      answers: structuredClone(answers)
    });
  };

  return (
    <section className="world-studio-start" aria-labelledby="world-studio-start-heading">
      <header className="world-studio-start__header">
        <p className="world-studio-kicker">Planet Maker</p>
        <h2 id="world-studio-start-heading">Begin a world in World Studio</h2>
        <p>Start from a reproducible seed, shape a guided Spark, or open a locally saved world.</p>
      </header>

      <div className="world-studio-start__modes" role="radiogroup" aria-label="World creation mode">
        {(
          [
            [
              "quick",
              "Quick Start",
              "Begin from the essentials and generate a deterministic baseline."
            ],
            [
              "guided",
              "Guided World Spark",
              "Set creative constraints before reviewing generated ideas."
            ],
            ["blank", "Blank World", "Open six empty, editable sections with no generated prose."]
          ] as const
        ).map(([value, title, detail]) => (
          <label className="world-studio-start__mode" key={value}>
            <input
              type="radio"
              name="world-studio-mode"
              value={value}
              checked={mode === value}
              onChange={() => setMode(value)}
            />
            <span>
              <strong>{title}</strong>
              <small>{detail}</small>
            </span>
          </label>
        ))}
      </div>

      <div className="world-studio-start__form">
        <label htmlFor={ids.name}>World name</label>
        <input id={ids.name} value={name} onChange={(event) => setName(event.target.value)} />
        <label htmlFor={ids.genre}>Genre</label>
        <input id={ids.genre} value={genre} onChange={(event) => setGenre(event.target.value)} />
        <label htmlFor={ids.tone}>Tone</label>
        <input id={ids.tone} value={tone} onChange={(event) => setTone(event.target.value)} />
        <label htmlFor={ids.seed}>Seed</label>
        <input id={ids.seed} value={seed} onChange={(event) => setSeed(event.target.value)} />
      </div>

      {mode === "guided" ? (
        <fieldset className="world-studio-start__guided">
          <legend>Guided World Spark</legend>
          <label htmlFor={ids.medium}>Medium</label>
          <select
            id={ids.medium}
            value={answers.medium}
            onChange={(event) =>
              setAnswers((current) => ({
                ...current,
                medium: event.target.value as WorldSparkAnswers["medium"]
              }))
            }
          >
            <option value="novel">Novel</option>
            <option value="tabletop">Tabletop</option>
            <option value="video-game">Video game</option>
            <option value="simulation">Simulation</option>
            <option value="pure-exploration">Pure exploration</option>
          </select>
          <label htmlFor={ids.emotionalTone}>Emotional tone</label>
          <input
            id={ids.emotionalTone}
            value={answers.emotionalTone}
            onChange={(event) =>
              setAnswers((current) => ({ ...current, emotionalTone: event.target.value }))
            }
          />
          <label htmlFor={ids.strangeness}>Strangeness: {answers.strangeness}</label>
          <input
            id={ids.strangeness}
            type="range"
            min="0"
            max="10"
            value={answers.strangeness}
            onChange={(event) =>
              setAnswers((current) => ({ ...current, strangeness: Number(event.target.value) }))
            }
          />
          <label htmlFor={ids.truths}>Required truths</label>
          <textarea
            id={ids.truths}
            value={answers.requiredTruths}
            onChange={(event) =>
              setAnswers((current) => ({ ...current, requiredTruths: event.target.value }))
            }
          />
          <label htmlFor={ids.exclusions}>Excluded concepts</label>
          <textarea
            id={ids.exclusions}
            value={answers.excludedConcepts}
            onChange={(event) =>
              setAnswers((current) => ({ ...current, excludedConcepts: event.target.value }))
            }
          />
        </fieldset>
      ) : null}

      <div className="world-studio-start__actions">
        <button type="button" className="button-primary" onClick={submit}>
          {mode === "blank"
            ? "Open blank world"
            : mode === "guided"
              ? "Generate guided Spark"
              : "Quick start"}
        </button>
      </div>

      {recentProjects.length > 0 ? (
        <section aria-labelledby="world-studio-recent-heading">
          <h2 id="world-studio-recent-heading">Continue recent</h2>
          <ul className="world-studio-start__recent">
            {recentProjects.map((project) => (
              <li key={project.id}>
                <button
                  type="button"
                  className="button-secondary"
                  onClick={() =>
                    onStart({
                      mode: "continue",
                      name: project.name,
                      genre: "",
                      tone: "",
                      seed: "",
                      answers: structuredClone(defaultAnswers),
                      recentProjectId: project.id
                    })
                  }
                >
                  Continue {project.name}
                </button>
                {project.updatedAt ? (
                  <span>Last changed {formatUpdatedAt(project.updatedAt)}</span>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </section>
  );
}
