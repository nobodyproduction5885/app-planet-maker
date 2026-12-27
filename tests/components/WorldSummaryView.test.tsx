import { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorldSummaryView } from "@/components/WorldSummaryView";
import * as presets from "@/lib/worldgen/presets";
import type { WorldSectionKey, WorldSummary } from "@/lib/worldgen/schema";

const { defaultPlanetConfig, generateWorldSummary } = presets;

const SECTIONS: Array<{ key: WorldSectionKey; label: string }> = [
  { key: "geography", label: "Geography" },
  { key: "climate", label: "Climate" },
  { key: "cultures", label: "Cultures" },
  { key: "languages", label: "Languages" },
  { key: "mythology", label: "History & belief" },
  { key: "ecosystems", label: "Ecosystems" }
];

const UNRELATED_SECTION_KEYS = [
  "climate",
  "cultures",
  "languages",
  "mythology",
  "ecosystems"
] as const;

type ControlledViewProps = {
  summary: WorldSummary;
  seed: string;
  onSummaryChange: (summary: WorldSummary) => void;
};

function ControlledView({ summary, seed, onSummaryChange }: ControlledViewProps) {
  const [acceptedSummary, setAcceptedSummary] = useState(summary);

  return (
    <WorldSummaryView
      summary={acceptedSummary}
      config={defaultPlanetConfig}
      seed={seed}
      onSummaryChange={(nextSummary) => {
        onSummaryChange(nextSummary);
        setAcceptedSummary(nextSummary);
      }}
    />
  );
}

function selectSection(label: string) {
  const tab = screen.getByRole("tab", { name: new RegExp(`^${label},`) });
  fireEvent.click(tab);
  return tab;
}

function previewVariant(label: string): number {
  const heading = screen.getByRole("heading", { name: new RegExp(`Proposed ${label} variant`) });
  const match = heading.textContent?.match(/variant (\d+)/);
  if (!match) {
    throw new Error("Preview heading did not include a numeric variant");
  }
  return Number(match[1]);
}

function unrelatedKeys(key: WorldSectionKey): WorldSectionKey[] {
  return SECTIONS.map((section) => section.key).filter((candidate) => candidate !== key);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("WorldSummaryView", () => {
  it("implements Arrow, Home, and End navigation for labeled editable tabpanels", () => {
    const summary = generateWorldSummary(defaultPlanetConfig, "keyboard-seed");

    render(
      <WorldSummaryView
        summary={summary}
        config={defaultPlanetConfig}
        seed="keyboard-seed"
        onSummaryChange={vi.fn()}
      />
    );

    const geographyTab = screen.getByRole("tab", { name: /^Geography,/ });
    const climateTab = screen.getByRole("tab", { name: /^Climate,/ });
    const ecosystemsTab = screen.getByRole("tab", { name: /^Ecosystems,/ });

    expect(geographyTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel")).toContainElement(
      screen.getByRole("textbox", { name: "Geography content" })
    );

    fireEvent.keyDown(geographyTab, { key: "ArrowRight" });
    expect(climateTab).toHaveFocus();
    expect(climateTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel")).toContainElement(
      screen.getByRole("textbox", { name: "Climate content" })
    );

    fireEvent.keyDown(climateTab, { key: "End" });
    expect(ecosystemsTab).toHaveFocus();
    expect(ecosystemsTab).toHaveAttribute("aria-selected", "true");

    fireEvent.keyDown(ecosystemsTab, { key: "Home" });
    expect(geographyTab).toHaveFocus();
    expect(geographyTab).toHaveAttribute("aria-selected", "true");
  });

  it("reports generated, edited, imported, and revisable section progress", () => {
    const summary = generateWorldSummary(defaultPlanetConfig, "progress-seed");
    summary.climate = {
      ...summary.climate,
      origin: "edited",
      revision: 1,
      history: [
        {
          id: "climate-revision-0",
          text: summary.climate.text,
          origin: "generated",
          generationSeed: "progress-seed",
          generationVariant: 0,
          reason: "manual-edit"
        }
      ]
    };
    summary.languages = { ...summary.languages, origin: "imported" };

    render(
      <WorldSummaryView
        summary={summary}
        config={defaultPlanetConfig}
        seed="progress-seed"
        onSummaryChange={vi.fn()}
      />
    );

    const progress = screen.getByRole("region", { name: "World editing progress" });
    expect(within(progress).getByText("Generated").nextElementSibling).toHaveTextContent("4");
    expect(within(progress).getByText("Edited").nextElementSibling).toHaveTextContent("1");
    expect(within(progress).getByText("Imported").nextElementSibling).toHaveTextContent("1");
    expect(within(progress).getByText("Undo available").nextElementSibling).toHaveTextContent("1");
    expect(screen.getByRole("tab", { name: /Climate, edited, revision 1/ })).toBeInTheDocument();
    expect(
      screen.getByRole("tab", { name: /Languages, imported, revision 0/ })
    ).toBeInTheDocument();
  });

  it("enables Apply only for a different non-empty normalized draft", () => {
    const summary = generateWorldSummary(defaultPlanetConfig, "edit-enablement");
    const onSummaryChange = vi.fn();

    render(
      <WorldSummaryView
        summary={summary}
        config={defaultPlanetConfig}
        seed="edit-enablement"
        onSummaryChange={onSummaryChange}
      />
    );

    const textarea = screen.getByRole("textbox", { name: "Geography content" });
    const apply = screen.getByRole("button", { name: "Apply edit" });
    expect(apply).toBeDisabled();

    fireEvent.change(textarea, { target: { value: ` \n${summary.geography.text}\n ` } });
    expect(apply).toBeDisabled();

    fireEvent.change(textarea, { target: { value: " \n\t " } });
    expect(apply).toBeDisabled();

    fireEvent.change(textarea, {
      target: { value: "User-authored coastlines and mountain passes." }
    });
    expect(apply).toBeEnabled();
    expect(onSummaryChange).not.toHaveBeenCalled();
  });

  it.each(SECTIONS)(
    "applies an explicit $label edit once without mutating unrelated sections",
    ({ key, label }) => {
      const seed = `edit-${key}`;
      const summary = generateWorldSummary(defaultPlanetConfig, seed);
      const editedText = `${label} accepted user revision.\nUnicode evidence: São Tomé — 星.`;
      const untouched = Object.fromEntries(
        unrelatedKeys(key).map((unrelatedKey) => [
          unrelatedKey,
          JSON.stringify(summary[unrelatedKey])
        ])
      );
      const onSummaryChange = vi.fn();

      render(<ControlledView summary={summary} seed={seed} onSummaryChange={onSummaryChange} />);
      selectSection(label);

      fireEvent.change(screen.getByRole("textbox", { name: `${label} content` }), {
        target: { value: editedText }
      });
      expect(onSummaryChange).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "Apply edit" }));

      expect(onSummaryChange).toHaveBeenCalledTimes(1);
      const nextSummary = onSummaryChange.mock.calls[0]?.[0] as WorldSummary;
      expect(nextSummary[key]).toMatchObject({
        text: editedText,
        origin: "edited",
        revision: 1,
        generationVariant: 0
      });
      expect(nextSummary[key].history).toHaveLength(1);
      unrelatedKeys(key).forEach((unrelatedKey) => {
        expect(JSON.stringify(nextSummary[unrelatedKey])).toBe(untouched[unrelatedKey]);
      });
      expect(screen.getByRole("status")).toHaveTextContent(`${label} edit accepted.`);
      expect(
        screen.getByRole("tab", { name: new RegExp(`${label}, edited, revision 1`) })
      ).toBeInTheDocument();
    }
  );

  it("moves Geography previews forward deterministically and rejects without a revision", () => {
    const summary = generateWorldSummary(defaultPlanetConfig, "preview-seed");
    const acceptedBefore = JSON.stringify(summary);
    const onSummaryChange = vi.fn();

    render(
      <WorldSummaryView
        summary={summary}
        config={defaultPlanetConfig}
        seed="preview-seed"
        onSummaryChange={onSummaryChange}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Preview regeneration" }));
    const firstVariant = previewVariant("Geography");
    expect(screen.getByRole("textbox", { name: "Geography content" })).toHaveValue(
      summary.geography.text
    );
    expect(onSummaryChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Preview regeneration" }));
    const secondVariant = previewVariant("Geography");
    expect(secondVariant).toBeGreaterThan(firstVariant);

    fireEvent.click(screen.getByRole("button", { name: "Reject preview" }));
    expect(
      screen.queryByRole("heading", { name: /Proposed Geography variant/ })
    ).not.toBeInTheDocument();
    expect(onSummaryChange).not.toHaveBeenCalled();
    expect(JSON.stringify(summary)).toBe(acceptedBefore);

    fireEvent.click(screen.getByRole("button", { name: "Preview regeneration" }));
    expect(previewVariant("Geography")).toBeGreaterThan(secondVariant);
  });

  it.each(SECTIONS)(
    "accepts and undoes a targeted $label regeneration independently",
    ({ key, label }) => {
      const seed = `regenerate-${key}`;
      const summary = generateWorldSummary(defaultPlanetConfig, seed);
      const original = structuredClone(summary[key]);
      const untouched = Object.fromEntries(
        unrelatedKeys(key).map((unrelatedKey) => [
          unrelatedKey,
          JSON.stringify(summary[unrelatedKey])
        ])
      );
      const onSummaryChange = vi.fn();

      render(<ControlledView summary={summary} seed={seed} onSummaryChange={onSummaryChange} />);
      selectSection(label);
      fireEvent.click(screen.getByRole("button", { name: "Preview regeneration" }));
      const rejectedVariant = previewVariant(label);
      expect(screen.getByRole("textbox", { name: `${label} content` })).toHaveValue(
        summary[key].text
      );
      expect(onSummaryChange).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "Reject preview" }));
      expect(onSummaryChange).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole("button", { name: "Preview regeneration" }));
      const acceptedVariant = previewVariant(label);
      expect(acceptedVariant).toBeGreaterThan(rejectedVariant);
      fireEvent.click(screen.getByRole("button", { name: "Accept preview" }));

      const regenerated = onSummaryChange.mock.calls[0]?.[0] as WorldSummary;
      expect(regenerated[key]).toMatchObject({
        origin: "generated",
        generationVariant: acceptedVariant,
        revision: 1
      });
      expect(regenerated[key].history).toHaveLength(1);
      unrelatedKeys(key).forEach((unrelatedKey) => {
        expect(JSON.stringify(regenerated[unrelatedKey])).toBe(untouched[unrelatedKey]);
      });

      fireEvent.click(screen.getByRole("button", { name: "Undo accepted change" }));
      const undone = onSummaryChange.mock.calls[1]?.[0] as WorldSummary;
      expect(undone[key]).toEqual(original);
      expect(screen.getByRole("button", { name: "Undo accepted change" })).toBeDisabled();
    }
  );

  it("searches at most 20 variants and announces when no distinct preview exists", () => {
    const summary = generateWorldSummary(defaultPlanetConfig, "no-distinct-preview");
    const generationSpy = vi
      .spyOn(presets, "generateWorldSection")
      .mockReturnValue(summary.geography.text);

    render(
      <WorldSummaryView
        summary={summary}
        config={defaultPlanetConfig}
        seed="no-distinct-preview"
        onSummaryChange={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Preview regeneration" }));

    expect(generationSpy).toHaveBeenCalledTimes(20);
    expect(screen.getByRole("textbox", { name: "Geography content" })).toHaveValue(
      summary.geography.text
    );
    expect(
      screen.queryByRole("heading", { name: /Proposed Geography variant/ })
    ).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "No distinct Geography alternative was found in the next 20 deterministic variants."
    );
  });

  it("restores edit then original generation through repeated Geography undo", () => {
    const seed = "accept-and-undo-seed";
    const summary = generateWorldSummary(defaultPlanetConfig, seed);
    const original = structuredClone(summary.geography);
    const unrelatedBefore = Object.fromEntries(
      UNRELATED_SECTION_KEYS.map((key) => [key, JSON.stringify(summary[key])])
    );
    const onSummaryChange = vi.fn();

    render(<ControlledView summary={summary} seed={seed} onSummaryChange={onSummaryChange} />);

    const textarea = screen.getByRole("textbox", { name: "Geography content" });
    fireEvent.change(textarea, { target: { value: "Accepted manual Geography." } });
    fireEvent.click(screen.getByRole("button", { name: "Apply edit" }));
    fireEvent.click(screen.getByRole("button", { name: "Preview regeneration" }));
    const acceptedVariant = previewVariant("Geography");
    fireEvent.click(screen.getByRole("button", { name: "Accept preview" }));

    const regenerated = onSummaryChange.mock.calls[1]?.[0] as WorldSummary;
    expect(regenerated.geography).toMatchObject({
      origin: "generated",
      generationVariant: acceptedVariant,
      revision: 2
    });
    expect(regenerated.geography.history).toHaveLength(2);

    fireEvent.click(screen.getByRole("button", { name: "Undo accepted change" }));
    const firstUndo = onSummaryChange.mock.calls[2]?.[0] as WorldSummary;
    expect(firstUndo.geography).toMatchObject({
      text: "Accepted manual Geography.",
      origin: "edited",
      generationVariant: 0,
      revision: 1
    });
    expect(firstUndo.geography.history).toHaveLength(1);
    expect(screen.getByRole("status")).toHaveTextContent(
      "The previous accepted Geography revision was restored."
    );

    fireEvent.click(screen.getByRole("button", { name: "Undo accepted change" }));
    const secondUndo = onSummaryChange.mock.calls[3]?.[0] as WorldSummary;
    expect(secondUndo.geography).toEqual(original);
    expect(secondUndo.geography.history).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Undo accepted change" })).toBeDisabled();

    onSummaryChange.mock.calls.forEach(([nextSummary]) => {
      UNRELATED_SECTION_KEYS.forEach((key) => {
        expect(JSON.stringify((nextSummary as WorldSummary)[key])).toBe(unrelatedBefore[key]);
      });
    });
  });

  it("exports accepted content while excluding an open draft and preview", () => {
    const seed = "export-exclusion";
    const summary = generateWorldSummary(defaultPlanetConfig, seed);
    const exportSpy = vi
      .spyOn(presets, "exportWorldAsMarkdown")
      .mockReturnValue("# accepted export");
    const createObjectURL = vi.fn().mockReturnValue("blob:accepted-export");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: createObjectURL
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: revokeObjectURL
    });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <WorldSummaryView
        summary={summary}
        config={defaultPlanetConfig}
        seed={seed}
        onSummaryChange={vi.fn()}
      />
    );

    fireEvent.change(screen.getByRole("textbox", { name: "Geography content" }), {
      target: { value: "Unaccepted Geography draft must not export" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Preview regeneration" }));

    selectSection("Climate");
    fireEvent.change(screen.getByRole("textbox", { name: "Climate content" }), {
      target: { value: "Unaccepted draft must not export" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Preview regeneration" }));
    const preview = within(
      screen.getByRole("region", { name: /Proposed Climate variant/ })
    ).getByText(/Climate overview:/).textContent;

    selectSection("Cultures");
    fireEvent.change(screen.getByRole("textbox", { name: "Cultures content" }), {
      target: { value: "Unaccepted Cultures draft must not export" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Preview regeneration" }));

    fireEvent.click(
      screen.getByRole("button", { name: `Export ${defaultPlanetConfig.name} as Markdown` })
    );

    expect(exportSpy).toHaveBeenCalledWith(defaultPlanetConfig, summary, seed);
    expect(summary.climate.text).not.toBe("Unaccepted draft must not export");
    expect(summary.climate.text).not.toBe(preview);
    expect(summary.geography.text).not.toBe("Unaccepted Geography draft must not export");
    expect(summary.cultures.text).not.toBe("Unaccepted Cultures draft must not export");
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:accepted-export");
  });
});
