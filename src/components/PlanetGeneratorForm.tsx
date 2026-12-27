"use client";

import { useCallback, useEffect, useState } from "react";
import { validatePlanetConfig } from "../lib/validation";
import type { PlanetConfig } from "../lib/worldgen/schema";

type Props = {
  config: PlanetConfig;
  onChange: (cfg: PlanetConfig) => void;
  onGenerate: () => void;
};

type PlanetField = keyof PlanetConfig;

const FIELD_IDS: Record<PlanetField, string> = {
  name: "planet-name",
  genre: "genre-select",
  tone: "planet-tone",
  magicLevel: "magic-level",
  techLevel: "tech-level",
  weirdness: "weirdness-level",
  themes: "planet-themes",
  constraints: "planet-constraints"
};

const FIELD_LABELS: Record<PlanetField, string> = {
  name: "Planet name",
  genre: "Genre",
  tone: "Tone",
  magicLevel: "Magic level",
  techLevel: "Technology level",
  weirdness: "Weirdness",
  themes: "Key themes",
  constraints: "Notes and constraints"
};

const INITIAL_TOUCHED_STATE: Record<PlanetField, boolean> = {
  name: false,
  genre: false,
  tone: false,
  magicLevel: false,
  techLevel: false,
  weirdness: false,
  themes: false,
  constraints: false
};

const GENRE_PRESETS = [
  "High Fantasy",
  "Low Fantasy",
  "Hard Sci-Fi",
  "Space Opera",
  "Solar-Punk",
  "Post-Apocalyptic",
  "Cyberpunk",
  "Cosmic Horror",
  "Dark Fantasy",
  "Military Sci-Fi",
  "Steampunk",
  "Noir Mystery",
  "Superhero",
  "Alternate History"
];

export function PlanetGeneratorForm({ config, onChange, onGenerate }: Props) {
  const [errors, setErrors] = useState<Partial<Record<PlanetField, string>>>({});
  const [touched, setTouched] = useState<Record<PlanetField, boolean>>({
    ...INITIAL_TOUCHED_STATE
  });
  const [showSummary, setShowSummary] = useState(false);

  const update = <K extends PlanetField>(key: K, value: PlanetConfig[K]) => {
    onChange({ ...config, [key]: value });
  };

  const resetTouched = () => {
    setTouched({ ...INITIAL_TOUCHED_STATE });
  };

  const runValidation = useCallback(() => {
    const result = validatePlanetConfig(config);
    const nextErrors: Partial<Record<PlanetField, string>> = {};
    result.errors.forEach(({ field, message }) => {
      nextErrors[field] = message;
    });
    setErrors(nextErrors);
    return result;
  }, [config]);

  useEffect(() => {
    runValidation();
  }, [runValidation]);

  useEffect(() => {
    if (Object.keys(errors).length === 0 && showSummary) {
      setShowSummary(false);
    }
  }, [errors, showSummary]);

  const handleBlur = (field: PlanetField) => {
    setTouched((prev) => ({ ...prev, [field]: true }));
    runValidation();
  };

  const focusField = (field: PlanetField) => {
    const element = document.getElementById(FIELD_IDS[field]);
    if (element) {
      (element as HTMLElement).focus();
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const validationResult = runValidation();

    if (!validationResult.isValid) {
      setTouched({
        name: true,
        genre: true,
        tone: true,
        magicLevel: true,
        techLevel: true,
        weirdness: true,
        themes: true,
        constraints: true
      });
      setShowSummary(true);
      if (validationResult.errors[0]) {
        focusField(validationResult.errors[0].field);
      }
      return;
    }

    setShowSummary(false);
    onGenerate();
  };

  const handleRandomize = () => {
    const genres = GENRE_PRESETS;
    const randomGenre = genres[Math.floor(Math.random() * genres.length)];

    const randomConfig: PlanetConfig = {
      name: [
        "Aetheryn",
        "Kestrel-9",
        "Viridian Reach",
        "Nebulon",
        "Terra Nova",
        "Elysium",
        "Chronos",
        "Avalon",
        "Zephyria",
        "Quantum",
        "Nexus",
        "Aurora",
        "Titan",
        "Phoenix",
        "Orion",
        "Luna",
        "Atlas",
        "Helios"
      ][Math.floor(Math.random() * 18)],
      genre: randomGenre,
      tone: [
        "Hopeful, luminous, edged with old scars",
        "Grim, determined, morally complex",
        "Mysterious, enigmatic, full of secrets",
        "Heroic, epic, larger than life",
        "Melancholic, reflective, bittersweet",
        "Chaotic, unpredictable, wildly creative",
        "Serene, balanced, harmonious",
        "Dark, brooding, full of shadows"
      ][Math.floor(Math.random() * 8)],
      magicLevel: Math.floor(Math.random() * 11),
      techLevel: Math.floor(Math.random() * 11),
      weirdness: Math.floor(Math.random() * 11),
      themes: "",
      constraints: ""
    };

    onChange(randomConfig);
    resetTouched();
    setShowSummary(false);
  };

  const getFieldMeta = (field: PlanetField, hintIds: string[]) => {
    const error = touched[field] ? errors[field] : undefined;
    const errorId = `${FIELD_IDS[field]}-error`;
    const describedBy = [...hintIds];
    if (error) {
      describedBy.push(errorId);
    }
    return {
      error,
      errorId,
      describedBy: describedBy.join(" "),
      isInvalid: Boolean(error)
    };
  };

  const errorEntries = (Object.entries(errors) as Array<[PlanetField, string | undefined]>).filter(
    (entry): entry is [PlanetField, string] => Boolean(entry[1])
  );

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      aria-describedby={showSummary ? "form-validation-summary" : undefined}
    >
      {showSummary && errorEntries.length > 0 && (
        <div className="form-alert" role="alert" id="form-validation-summary" aria-live="assertive">
          <p className="form-alert-title">We need a few fixes before generating:</p>
          <ul className="form-alert-list">
            {errorEntries.map(([field]) => (
              <li key={field}>
                <button type="button" className="form-alert-link" onClick={() => focusField(field)}>
                  Review {FIELD_LABELS[field]}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="field">
        <label htmlFor="planet-name" className="field-label">
          Planet name
        </label>
        {(() => {
          const meta = getFieldMeta("name", ["planet-name-hint"]);
          return (
            <>
              <input
                id="planet-name"
                className="input"
                value={config.name}
                onChange={(e) => update("name", e.target.value)}
                onBlur={() => handleBlur("name")}
                placeholder="E.g., Aetheryn, Kestrel-9, Viridian Reach"
                aria-describedby={meta.describedBy}
                aria-invalid={meta.isInvalid}
              />
              <p className="field-hint" id="planet-name-hint">
                Give it a working codename or legendary title. We&apos;ll echo it across every
                section.
              </p>
              {meta.error && (
                <p className="field-error" id={meta.errorId}>
                  {meta.error}
                </p>
              )}
            </>
          );
        })()}
      </div>

      <div className="field">
        <label htmlFor="genre-select" className="field-label">
          Genre
        </label>
        {(() => {
          const meta = getFieldMeta("genre", ["genre-hint"]);
          return (
            <>
              <select
                id="genre-select"
                className="select"
                value={config.genre}
                onChange={(e) => update("genre", e.target.value)}
                onBlur={() => handleBlur("genre")}
                aria-label="Select planet genre"
                aria-describedby={meta.describedBy}
                aria-invalid={meta.isInvalid}
              >
                {GENRE_PRESETS.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
              <p className="field-hint" id="genre-hint">
                Pick the overall storytelling lane. Presets feed hooks to the generation logic.
              </p>
              {meta.error && (
                <p className="field-error" id={meta.errorId}>
                  {meta.error}
                </p>
              )}
            </>
          );
        })()}
        <div className="tag-row">
          <span className="tag">drives tone + tech</span>
          <span className="tag">affects myths & cultures</span>
        </div>
      </div>

      <div className="field">
        <label htmlFor="planet-tone" className="field-label">
          Tone
        </label>
        {(() => {
          const meta = getFieldMeta("tone", ["planet-tone-hint"]);
          return (
            <>
              <input
                id="planet-tone"
                className="input"
                value={config.tone}
                onChange={(e) => update("tone", e.target.value)}
                onBlur={() => handleBlur("tone")}
                placeholder="Hopeful, grim, mysterious, heroic, melancholic..."
                aria-describedby={meta.describedBy}
                aria-invalid={meta.isInvalid}
              />
              <p className="field-hint" id="planet-tone-hint">
                Describe the emotional register people feel on the ground. We&apos;ll echo it in
                every section.
              </p>
              {meta.error && (
                <p className="field-error" id={meta.errorId}>
                  {meta.error}
                </p>
              )}
            </>
          );
        })()}
      </div>

      <div className="field">
        <label htmlFor="magic-level" className="field-label">
          Magic level
        </label>
        {(() => {
          const meta = getFieldMeta("magicLevel", ["magic-level-hint"]);
          return (
            <>
              <div className="slider-row">
                <input
                  id="magic-level"
                  className="slider"
                  type="range"
                  min={0}
                  max={10}
                  value={config.magicLevel}
                  onChange={(e) => update("magicLevel", Number(e.target.value))}
                  onBlur={() => handleBlur("magicLevel")}
                  aria-label="Magic level slider"
                  aria-describedby={meta.describedBy}
                  aria-invalid={meta.isInvalid}
                />
                <span>{config.magicLevel}/10</span>
              </div>
              <p className="field-hint" id="magic-level-hint">
                0 = no magic, 10 = reality is fluid and mythic laws dominate physics.
              </p>
              {meta.error && (
                <p className="field-error" id={meta.errorId}>
                  {meta.error}
                </p>
              )}
            </>
          );
        })()}
      </div>

      <div className="field">
        <label htmlFor="tech-level" className="field-label">
          Technology level
        </label>
        {(() => {
          const meta = getFieldMeta("techLevel", ["tech-level-hint"]);
          return (
            <>
              <div className="slider-row">
                <input
                  id="tech-level"
                  className="slider"
                  type="range"
                  min={0}
                  max={10}
                  value={config.techLevel}
                  onChange={(e) => update("techLevel", Number(e.target.value))}
                  onBlur={() => handleBlur("techLevel")}
                  aria-label="Technology level slider"
                  aria-describedby={meta.describedBy}
                  aria-invalid={meta.isInvalid}
                />
                <span>{config.techLevel}/10</span>
              </div>
              <p className="field-hint" id="tech-level-hint">
                0 = stone/bronze age, 5 = industrial, 10 = interstellar / post-scarcity.
              </p>
              {meta.error && (
                <p className="field-error" id={meta.errorId}>
                  {meta.error}
                </p>
              )}
            </>
          );
        })()}
      </div>

      <div className="field">
        <label htmlFor="weirdness-level" className="field-label">
          Weirdness / strangeness
        </label>
        {(() => {
          const meta = getFieldMeta("weirdness", ["weirdness-level-hint"]);
          return (
            <>
              <div className="slider-row">
                <input
                  id="weirdness-level"
                  className="slider"
                  type="range"
                  min={0}
                  max={10}
                  value={config.weirdness}
                  onChange={(e) => update("weirdness", Number(e.target.value))}
                  onBlur={() => handleBlur("weirdness")}
                  aria-label="Weirdness level slider"
                  aria-describedby={meta.describedBy}
                  aria-invalid={meta.isInvalid}
                />
                <span>{config.weirdness}/10</span>
              </div>
              <p className="field-hint" id="weirdness-level-hint">
                How far the planet diverges from Earth-like norms in physics, biology, and culture.
              </p>
              {meta.error && (
                <p className="field-error" id={meta.errorId}>
                  {meta.error}
                </p>
              )}
            </>
          );
        })()}
      </div>

      <div className="field">
        <label htmlFor="planet-themes" className="field-label">
          Key themes
        </label>
        {(() => {
          const meta = getFieldMeta("themes", ["planet-themes-hint"]);
          return (
            <>
              <textarea
                id="planet-themes"
                className="textarea"
                value={config.themes}
                onChange={(e) => update("themes", e.target.value)}
                onBlur={() => handleBlur("themes")}
                placeholder="e.g., empire in decline, forbidden sky gods, memory as currency, living storms..."
                aria-describedby={meta.describedBy}
                aria-invalid={meta.isInvalid}
              />
              <p className="field-hint" id="planet-themes-hint">
                List comma-separated concepts to reinforce. We&apos;ll weave them into cultures and
                hooks.
              </p>
              {meta.error && (
                <p className="field-error" id={meta.errorId}>
                  {meta.error}
                </p>
              )}
            </>
          );
        })()}
      </div>

      <div className="field">
        <label htmlFor="planet-constraints" className="field-label">
          Notes & constraints
        </label>
        {(() => {
          const meta = getFieldMeta("constraints", ["planet-constraints-hint"]);
          return (
            <>
              <textarea
                id="planet-constraints"
                className="textarea"
                value={config.constraints}
                onChange={(e) => update("constraints", e.target.value)}
                onBlur={() => handleBlur("constraints")}
                placeholder="Anything non-negotiable: no elves, no FTL travel, must have a single supercontinent, etc."
                aria-describedby={meta.describedBy}
                aria-invalid={meta.isInvalid}
              />
              <p className="field-hint" id="planet-constraints-hint">
                Capture hard limits or must-have features so generators respect them (no-FLT, only
                one continent, etc.).
              </p>
              {meta.error && (
                <p className="field-error" id={meta.errorId}>
                  {meta.error}
                </p>
              )}
            </>
          );
        })()}
      </div>

      <div className="button-group">
        <button type="button" className="button-primary" onClick={handleRandomize}>
          🎲 Randomize
        </button>
        <button type="submit" className="button-primary">
          <span>Generate planet</span>
        </button>
      </div>
    </form>
  );
}
