import { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { WorldSummaryView } from "@/components/WorldSummaryView";
import { defaultPlanetConfig, generateWorldSummary } from "@/lib/worldgen/presets";
import type { WorldSummary } from "@/lib/worldgen/schema";

function Workspace({
  initialSummary,
  onSummaryChange = () => undefined
}: {
  initialSummary: WorldSummary;
  onSummaryChange?: (summary: WorldSummary) => void;
}) {
  const [summary, setSummary] = useState(initialSummary);
  return (
    <WorldSummaryView
      summary={summary}
      config={defaultPlanetConfig}
      seed="workspace-state"
      onSummaryChange={(nextSummary) => {
        onSummaryChange(nextSummary);
        setSummary(nextSummary);
      }}
    />
  );
}

function selectTab(label: string) {
  fireEvent.click(screen.getByRole("tab", { name: new RegExp(`^${label},`) }));
}

function expectProgress(label: string, value: number) {
  const progress = screen.getByRole("region", { name: "World editing progress" });
  const stat = within(progress).getByText(label).parentElement;
  expect(stat).not.toBeNull();
  expect(within(stat as HTMLElement).getByText(String(value))).toBeInTheDocument();
}

describe("complete section editor workspace", () => {
  it("preserves three independent drafts without changing accepted content or progress", () => {
    const summary = generateWorldSummary(defaultPlanetConfig, "workspace-state");
    const acceptedBefore = JSON.stringify(summary);
    const onSummaryChange = vi.fn();
    render(<Workspace initialSummary={summary} onSummaryChange={onSummaryChange} />);

    fireEvent.change(screen.getByRole("textbox", { name: "Geography content" }), {
      target: { value: "Unaccepted Geography draft" }
    });

    selectTab("Climate");
    fireEvent.change(screen.getByRole("textbox", { name: "Climate content" }), {
      target: { value: "Unaccepted Climate draft\nSão Tomé — 星" }
    });

    selectTab("Cultures");
    fireEvent.change(screen.getByRole("textbox", { name: "Cultures content" }), {
      target: { value: "Unaccepted Cultures draft" }
    });

    selectTab("Geography");
    expect(screen.getByRole("textbox", { name: "Geography content" })).toHaveValue(
      "Unaccepted Geography draft"
    );

    selectTab("Climate");
    expect(screen.getByRole("textbox", { name: "Climate content" })).toHaveValue(
      "Unaccepted Climate draft\nSão Tomé — 星"
    );

    selectTab("Cultures");
    expect(screen.getByRole("textbox", { name: "Cultures content" })).toHaveValue(
      "Unaccepted Cultures draft"
    );
    expectProgress("Generated", 6);
    expectProgress("Edited", 0);
    expectProgress("Undo available", 0);
    expect(onSummaryChange).not.toHaveBeenCalled();
    expect(JSON.stringify(summary)).toBe(acceptedBefore);

    fireEvent.click(screen.getByRole("button", { name: "Apply edit" }));
    expect(onSummaryChange).toHaveBeenCalledTimes(1);
    const accepted = onSummaryChange.mock.calls[0]?.[0] as WorldSummary;
    expect(accepted.cultures.text).toBe("Unaccepted Cultures draft");
    expect(accepted.geography).toEqual(summary.geography);
    expect(accepted.climate).toEqual(summary.climate);
  });

  it("preserves independent previews and accepts or rejects only the selected section", () => {
    const summary = generateWorldSummary(defaultPlanetConfig, "workspace-state");
    const onSummaryChange = vi.fn();
    render(<Workspace initialSummary={summary} onSummaryChange={onSummaryChange} />);

    fireEvent.click(screen.getByRole("button", { name: "Preview regeneration" }));
    expect(screen.getByRole("heading", { name: /Proposed Geography variant/ })).toBeInTheDocument();

    selectTab("Climate");
    fireEvent.click(screen.getByRole("button", { name: "Preview regeneration" }));
    expect(screen.getByRole("heading", { name: /Proposed Climate variant/ })).toBeInTheDocument();

    selectTab("Geography");
    expect(screen.getByRole("heading", { name: /Proposed Geography variant/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Accept preview" }));
    expect(onSummaryChange).toHaveBeenCalledTimes(1);

    selectTab("Climate");
    expect(screen.getByRole("heading", { name: /Proposed Climate variant/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reject preview" }));
    expect(onSummaryChange).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByRole("heading", { name: /Proposed Climate variant/ })
    ).not.toBeInTheDocument();

    const accepted = onSummaryChange.mock.calls[0]?.[0] as WorldSummary;
    expect(accepted.geography.revision).toBe(1);
    expect(accepted.climate).toEqual(summary.climate);
  });

  it("reports exact progress and tab state through two edits and one undo", () => {
    const summary = generateWorldSummary(defaultPlanetConfig, "workspace-state");
    render(<Workspace initialSummary={summary} />);

    expectProgress("Generated", 6);
    expectProgress("Edited", 0);
    expectProgress("Imported", 0);
    expectProgress("Undo available", 0);
    expect(
      screen.getByRole("tab", { name: "Geography, generated variant 0, revision 0" })
    ).toBeInTheDocument();

    selectTab("Climate");
    fireEvent.change(screen.getByRole("textbox", { name: "Climate content" }), {
      target: { value: "Edited climate." }
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply edit" }));
    expectProgress("Generated", 5);
    expectProgress("Edited", 1);
    expectProgress("Undo available", 1);
    expect(screen.getByRole("tab", { name: "Climate, edited, revision 1" })).toBeInTheDocument();

    selectTab("Cultures");
    fireEvent.change(screen.getByRole("textbox", { name: "Cultures content" }), {
      target: { value: "Edited cultures." }
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply edit" }));
    expectProgress("Generated", 4);
    expectProgress("Edited", 2);
    expectProgress("Undo available", 2);

    selectTab("Climate");
    fireEvent.click(screen.getByRole("button", { name: "Undo accepted change" }));
    expectProgress("Generated", 5);
    expectProgress("Edited", 1);
    expectProgress("Undo available", 1);
    expect(
      screen.getByRole("tab", { name: "Climate, generated variant 0, revision 0" })
    ).toBeInTheDocument();
  });

  it("mounts six uniquely identified editors while exposing only the active panel", () => {
    const summary = generateWorldSummary(defaultPlanetConfig, "workspace-state");
    const { container } = render(<Workspace initialSummary={summary} />);

    expect(screen.getAllByRole("tabpanel", { hidden: true })).toHaveLength(6);
    expect(screen.getAllByRole("tabpanel")).toHaveLength(1);
    expect(screen.getAllByRole("textbox")).toHaveLength(1);

    const ids = Array.from(container.querySelectorAll("[id]"), (element) => element.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(container.querySelectorAll("textarea")).toHaveLength(6);
    expect(container.querySelectorAll('[role="tabpanel"][hidden]')).toHaveLength(5);
  });

  it("clears all drafts, previews, and announcements when project identity remounts", () => {
    const firstSummary = generateWorldSummary(defaultPlanetConfig, "first-project");
    const secondSummary = generateWorldSummary(defaultPlanetConfig, "second-project");
    const { rerender } = render(
      <WorldSummaryView
        key="first-project"
        summary={firstSummary}
        config={defaultPlanetConfig}
        seed="first-project"
        onSummaryChange={vi.fn()}
      />
    );

    fireEvent.change(screen.getByRole("textbox", { name: "Geography content" }), {
      target: { value: "Stale Geography draft" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Preview regeneration" }));
    selectTab("Climate");
    fireEvent.change(screen.getByRole("textbox", { name: "Climate content" }), {
      target: { value: "Stale Climate draft" }
    });

    rerender(
      <WorldSummaryView
        key="second-project"
        summary={secondSummary}
        config={defaultPlanetConfig}
        seed="second-project"
        onSummaryChange={vi.fn()}
      />
    );

    expect(screen.getByRole("textbox", { name: "Geography content" })).toHaveValue(
      secondSummary.geography.text
    );
    expect(
      screen.queryByRole("heading", { name: /Proposed Geography variant/ })
    ).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Accepted Geography is generated variant 0."
    );
  });
});
