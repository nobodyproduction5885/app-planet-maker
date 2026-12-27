import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Page from "@/app/page";
import { PROJECT_STORAGE_KEY } from "@/lib/projects/localProjectStore";
import type { PersistedWorldProject } from "@/lib/worldgen/schema";

// Observe Page's actual saved-state contract without depending on dashboard wording.
vi.mock("@/components/WorldStudioWorkspace", () => ({
  WorldStudioWorkspace: ({
    saved,
    onDuplicateAcceptedState
  }: {
    saved: boolean;
    onDuplicateAcceptedState: () => void;
  }) => (
    <section aria-label="Observed World Studio state">
      <output data-testid="active-project-saved">{saved ? "saved" : "unsaved"}</output>
      <button type="button" onClick={() => onDuplicateAcceptedState()}>
        Duplicate working project
      </button>
    </section>
  )
}));

function storedProjects(): PersistedWorldProject[] {
  return JSON.parse(window.localStorage.getItem(PROJECT_STORAGE_KEY) ?? "[]");
}

async function startSavedProject() {
  render(<Page />);
  await screen.findByText("No local projects saved yet.");
  fireEvent.click(screen.getByRole("button", { name: "Generate planet" }));
  fireEvent.click(screen.getByRole("button", { name: "Save project" }));
  await screen.findByText("Aetheryn was saved in this browser.");
  expect(screen.getByTestId("active-project-saved")).toHaveTextContent(/^saved$/);
}

function editGeography(text: string, apply = true) {
  fireEvent.change(screen.getByRole("textbox", { name: "Geography content" }), {
    target: { value: text }
  });
  if (apply) fireEvent.click(screen.getByRole("button", { name: "Apply edit" }));
}

function renameProject() {
  fireEvent.change(screen.getByRole("textbox", { name: "Project name for Aetheryn" }), {
    target: { value: "Renamed world" }
  });
  fireEvent.click(screen.getByRole("button", { name: "Rename Aetheryn" }));
}

describe("active project save-state regressions", () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it("renames only the label without losing or saving working edits", async () => {
    await startSavedProject();
    const original = storedProjects()[0]!;
    editGeography("Accepted but not yet saved.");
    renameProject();
    await screen.findByText("Renamed the local project to Renamed world.");

    expect(screen.getByRole("textbox", { name: "Geography content" })).toHaveValue(
      "Accepted but not yet saved."
    );
    expect(screen.getByTestId("active-project-saved")).toHaveTextContent(/^unsaved$/);
    expect(storedProjects()[0]!.summary).toEqual(original.summary);
    expect(storedProjects()[0]!.worldStudio).toEqual(original.worldStudio);
    expect(storedProjects()[0]!.projectName).toBe("Renamed world");

    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await screen.findByText("Renamed world was saved in this browser.");
    expect(storedProjects()[0]!.summary.geography.text).toBe("Accepted but not yet saved.");
    expect(storedProjects()[0]!.summary.geography.history.length).toBeGreaterThan(0);
    expect(screen.getByTestId("active-project-saved")).toHaveTextContent(/^saved$/);
  });

  it("keeps unapplied editor text during active-library rename", async () => {
    await startSavedProject();
    const original = storedProjects()[0]!.summary;
    editGeography("Unapplied writing must remain in the editor.", false);
    renameProject();
    await screen.findByText("Renamed the local project to Renamed world.");
    expect(screen.getByRole("textbox", { name: "Geography content" })).toHaveValue(
      "Unapplied writing must remain in the editor."
    );
    expect(storedProjects()[0]!.summary).toEqual(original);
  });

  it("keeps the original dirty after library duplicate and delete", async () => {
    await startSavedProject();
    const originalId = storedProjects()[0]!.id;
    editGeography("Unsaved active content.");
    fireEvent.click(screen.getByRole("button", { name: "Duplicate Aetheryn" }));
    await screen.findByText("Created Aetheryn Copy as a separate local project.");
    expect(screen.getByTestId("active-project-saved")).toHaveTextContent(/^unsaved$/);
    const original = storedProjects().find((project) => project.id === originalId);
    expect(original?.summary.geography.text).not.toBe("Unsaved active content.");

    fireEvent.click(screen.getByRole("button", { name: "Delete Aetheryn Copy" }));
    await screen.findByText("Deleted Aetheryn Copy from local storage.");
    expect(screen.getByTestId("active-project-saved")).toHaveTextContent(/^unsaved$/);
  });

  it("saving a working-state duplicate does not save the original", async () => {
    await startSavedProject();
    const originalId = storedProjects()[0]!.id;
    editGeography("Working-copy-only content.");
    fireEvent.click(screen.getByRole("button", { name: "Duplicate working project" }));
    await screen.findByText("Created Aetheryn Copy as an independent local project.");
    expect(screen.getByTestId("active-project-saved")).toHaveTextContent(/^unsaved$/);
    const library = storedProjects();
    const original = library.find((project) => project.id === originalId);
    const duplicate = library.find((project) => project.id !== originalId);
    expect(original?.summary.geography.text).not.toBe("Working-copy-only content.");
    expect(duplicate?.summary.geography.text).toBe("Working-copy-only content.");
  });

  it("preserves stored and working data when rename fails", async () => {
    await startSavedProject();
    editGeography("Retain this edit after storage failure.");
    const before = window.localStorage.getItem(PROJECT_STORAGE_KEY);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("injected quota failure");
    });
    renameProject();
    await screen.findByRole("alert");
    expect(window.localStorage.getItem(PROJECT_STORAGE_KEY)).toBe(before);
    expect(screen.getByRole("textbox", { name: "Geography content" })).toHaveValue(
      "Retain this edit after storage failure."
    );
    expect(screen.getByTestId("active-project-saved")).toHaveTextContent(/^unsaved$/);
  });
});
