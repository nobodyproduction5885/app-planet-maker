import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Page from "@/app/page";
import { PROJECT_STORAGE_KEY } from "@/lib/projects/localProjectStore";
import { defaultPlanetConfig } from "@/lib/worldgen/presets";

function legacyProject() {
  return {
    id: "legacy-page-project",
    projectName: "Legacy Page World",
    config: defaultPlanetConfig,
    generation: { seed: "legacy-page-seed", schemaVersion: 1 },
    summary: {
      geography: "Legacy page Geography",
      climate: "Legacy page Climate",
      cultures: "Legacy page Cultures",
      languages: "Legacy page Languages",
      mythology: "Legacy page History",
      ecosystems: "Legacy page Ecosystems"
    },
    storageVersion: 1,
    createdAt: "2026-07-25T10:00:00.000Z",
    updatedAt: "2026-07-26T10:00:00.000Z"
  };
}

function jsonFile(contents: string, filename: string): File {
  const bytes = new TextEncoder().encode(contents);
  const file = new File([bytes], filename, { type: "application/json" });
  Object.defineProperty(file, "arrayBuffer", {
    value: async () => Uint8Array.from(bytes).buffer
  });
  return file;
}

async function startNewProject() {
  fireEvent.click(screen.getByRole("button", { name: "New project" }));
  const discard = screen.queryByRole("button", { name: "Discard working changes and continue" });
  if (discard)
    await act(async () => {
      fireEvent.click(discard);
    });
  await screen.findByRole("heading", { name: "Begin a world in World Studio" });
}

describe("Planet Maker page", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("keeps the map aligned with the last generated snapshot", async () => {
    render(<Page />);
    await screen.findByText("No local projects saved yet.");

    const seedInput = screen.getByLabelText("Generation seed");
    fireEvent.change(seedInput, { target: { value: "snapshot-seed" } });
    fireEvent.click(screen.getByRole("button", { name: "Generate planet" }));

    const mapRegion = screen.getByRole("region", {
      name: "Generated snapshot map preview"
    });

    expect(
      within(mapRegion).getByRole("img", { name: "Aetheryn map preview" })
    ).toBeInTheDocument();
    expect(within(mapRegion).getByText(/snapshot-seed/)).toBeInTheDocument();
    expect(screen.getByText("Aetheryn · seed snapshot-seed")).toBeInTheDocument();

    fireEvent.change(seedInput, { target: { value: "draft-seed" } });
    fireEvent.change(screen.getByLabelText("Planet name"), {
      target: { value: "Uncommitted Draft Name" }
    });

    expect(
      within(mapRegion).getByRole("img", { name: "Aetheryn map preview" })
    ).toBeInTheDocument();
    expect(within(mapRegion).getByText(/snapshot-seed/)).toBeInTheDocument();
    expect(within(mapRegion).queryByText(/draft-seed/)).not.toBeInTheDocument();
    expect(screen.getByText("Aetheryn · seed snapshot-seed")).toBeInTheDocument();
  });

  it("saves a generated project and reopens it after remount", async () => {
    const firstRender = render(<Page />);
    await screen.findByText("No local projects saved yet.");

    fireEvent.change(screen.getByLabelText("Generation seed"), {
      target: { value: "persistent-seed" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Generate planet" }));
    fireEvent.click(screen.getByRole("button", { name: "Save project" }));

    const projectLibrary = screen.getByRole("region", { name: "Local projects" });
    expect(within(projectLibrary).getByRole("status")).toHaveAttribute("aria-live", "polite");
    await screen.findByText("Aetheryn was saved in this browser.");
    expect(window.localStorage.getItem(PROJECT_STORAGE_KEY)).toContain("persistent-seed");

    firstRender.unmount();
    render(<Page />);

    await screen.findByText("Loaded 1 local project.");
    fireEvent.click(screen.getByRole("button", { name: "Open Aetheryn" }));

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "World Studio" })).toHaveFocus();
    });
    expect(screen.getByText("Aetheryn · seed persistent-seed")).toBeInTheDocument();
    expect(
      within(screen.getByRole("region", { name: "Generated snapshot map preview" })).getByRole(
        "img",
        { name: "Aetheryn map preview" }
      )
    ).toBeInTheDocument();
  });

  it("renames, duplicates, and deletes project labels without rewriting world content", async () => {
    render(<Page />);
    await screen.findByText("No local projects saved yet.");

    fireEvent.click(screen.getByRole("button", { name: "Generate planet" }));
    fireEvent.click(screen.getByRole("button", { name: "Save project" }));
    await screen.findByText("Aetheryn was saved in this browser.");

    const renameInput = screen.getByRole("textbox", { name: /^Project name for Aetheryn$/ });
    fireEvent.change(renameInput, { target: { value: "Viridian Reach" } });
    fireEvent.click(screen.getByRole("button", { name: "Rename Aetheryn" }));
    await screen.findByText("Renamed the local project to Viridian Reach.");
    expect(screen.getByText("Viridian Reach")).toBeInTheDocument();
    expect(screen.getByLabelText("Planet name")).toHaveValue("Aetheryn");
    expect(screen.getByText("Aetheryn · seed aetheryn-001")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Duplicate Viridian Reach" }));
    await screen.findByText("Created Viridian Reach Copy as a separate local project.");
    expect(screen.getByText("Viridian Reach Copy")).toBeInTheDocument();
    expect(screen.getByLabelText("Planet name")).toHaveValue("Aetheryn");

    fireEvent.click(screen.getByRole("button", { name: "Delete Viridian Reach Copy" }));
    await screen.findByText("Deleted Viridian Reach Copy from local storage.");
    expect(screen.queryByText("Viridian Reach Copy")).not.toBeInTheDocument();
  });

  it("migrates a legacy project in memory without rewriting until explicit save", async () => {
    const rawLegacy = JSON.stringify([legacyProject()]);
    window.localStorage.setItem(PROJECT_STORAGE_KEY, rawLegacy);

    render(<Page />);

    await screen.findByText("Loaded 1 local project.");
    expect(window.localStorage.getItem(PROJECT_STORAGE_KEY)).toBe(rawLegacy);

    fireEvent.click(screen.getByRole("button", { name: "Open Legacy Page World" }));
    expect(screen.getByRole("textbox", { name: "Geography content" })).toHaveValue(
      "Legacy page Geography"
    );
    expect(
      within(screen.getByRole("tabpanel")).getByText(
        /Origin: generated\. Revision 0\. Generation variant 0\./
      )
    ).toBeInTheDocument();
    expect(window.localStorage.getItem(PROJECT_STORAGE_KEY)).toBe(rawLegacy);

    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await screen.findByText("Legacy Page World was saved in this browser.");

    const rewritten = window.localStorage.getItem(PROJECT_STORAGE_KEY);
    expect(rewritten).not.toBe(rawLegacy);
    expect(rewritten).toContain('"storageVersion":4');
    expect(rewritten).toContain('"schemaVersion":4');
    expect(rewritten).toContain('"text":"Legacy page Geography"');
  });

  it("saves and reopens edited Geography with its undo history", async () => {
    const firstRender = render(<Page />);
    await screen.findByText("No local projects saved yet.");

    fireEvent.change(screen.getByLabelText("Generation seed"), {
      target: { value: "edited-reopen-seed" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Generate planet" }));
    const originalText = String(
      (screen.getByRole("textbox", { name: "Geography content" }) as HTMLTextAreaElement).value
    );
    fireEvent.change(screen.getByRole("textbox", { name: "Geography content" }), {
      target: { value: "Saved multiline Geography.\nPunctuation: coast—ridge; Δ." }
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply edit" }));
    fireEvent.click(screen.getByRole("button", { name: "Save project" }));
    await screen.findByText("Aetheryn was saved in this browser.");

    firstRender.unmount();
    render(<Page />);
    await screen.findByText("Loaded 1 local project.");
    fireEvent.click(screen.getByRole("button", { name: "Open Aetheryn" }));

    expect(screen.getByRole("textbox", { name: "Geography content" })).toHaveValue(
      "Saved multiline Geography.\nPunctuation: coast—ridge; Δ."
    );
    expect(
      screen.getByText(/Origin: edited\. Revision 1\. Generation variant 0\./)
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Undo accepted change" }));
    expect(screen.getByRole("textbox", { name: "Geography content" })).toHaveValue(originalText);
    expect(screen.getByRole("button", { name: "Undo accepted change" })).toBeDisabled();
  });

  it("keeps the current draft open when local storage rejects a save", async () => {
    render(<Page />);
    await screen.findByText("No local projects saved yet.");

    fireEvent.change(screen.getByLabelText("Generation seed"), {
      target: { value: "unsaved-seed" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Generate planet" }));

    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota exceeded");
    });
    fireEvent.click(screen.getByRole("button", { name: "Save project" }));

    await screen.findByRole("alert");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Planet Maker could not save local projects"
    );
    expect(screen.getByText("Aetheryn · seed unsaved-seed")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save project" })).toBeEnabled();
  });

  it("reports malformed stored JSON without destroying the generated draft", async () => {
    render(<Page />);
    await screen.findByText("No local projects saved yet.");

    fireEvent.change(screen.getByLabelText("Generation seed"), {
      target: { value: "malformed-storage-seed" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Generate planet" }));
    window.localStorage.setItem(PROJECT_STORAGE_KEY, "{not-json");
    fireEvent.click(screen.getByRole("button", { name: "Save project" }));

    await screen.findByRole("alert");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Saved project data is not valid JSON. The current draft was left unchanged."
    );
    expect(screen.getByText("Aetheryn · seed malformed-storage-seed")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save project" })).toBeEnabled();
  });

  it("reports unavailable browser storage while keeping the draft controls usable", async () => {
    vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
      throw new Error("storage unavailable");
    });

    render(<Page />);

    await screen.findByRole("alert");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Planet Maker cannot access local project storage in this browser."
    );
    expect(screen.getByLabelText("Generation seed")).toHaveValue("aetheryn-001");
    expect(screen.getByRole("button", { name: "Generate planet" })).toBeEnabled();
  });

  it("wires Quick Start, Blank World, Guided Spark, and recent-project continuation", async () => {
    render(<Page />);
    await screen.findByText("No local projects saved yet.");

    fireEvent.click(screen.getByRole("button", { name: "Quick start" }));
    expect(screen.getByRole("region", { name: "World Studio workspace" })).toBeInTheDocument();
    expect(
      screen.getByText(/Quick Start created a deterministic accepted world/)
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Save project" }));
    await screen.findByText("Untitled World was saved in this browser.");
    await startNewProject();
    fireEvent.click(screen.getByRole("radio", { name: /Blank World/ }));
    fireEvent.click(screen.getByRole("button", { name: "Open blank world" }));
    expect(screen.getByRole("textbox", { name: "Geography content" })).toHaveValue("");

    await startNewProject();
    fireEvent.click(screen.getByRole("radio", { name: /Guided World Spark/ }));
    fireEvent.change(screen.getByLabelText("Emotional tone"), {
      target: { value: "Earnest uncertainty" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Generate guided Spark" }));
    fireEvent.click(screen.getByRole("button", { name: "World Spark" }));
    expect(screen.getByRole("heading", { name: "World Spark proposal" })).toBeInTheDocument();

    await startNewProject();
    fireEvent.click(screen.getByRole("button", { name: "Continue Untitled World" }));
    expect(screen.getByRole("region", { name: "World Studio workspace" })).toBeInTheDocument();
    expect(screen.getByText("Untitled World was opened from local storage.")).toBeInTheDocument();
  });

  it("does not reopen a canceled Guided Spark proposal when its new project is saved", async () => {
    render(<Page />);
    await screen.findByText("No local projects saved yet.");

    fireEvent.click(screen.getByRole("radio", { name: /Guided World Spark/ }));
    fireEvent.change(screen.getByLabelText("Emotional tone"), {
      target: { value: "Deliberate cancellation" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Generate guided Spark" }));
    await screen.findByRole("heading", { name: "World Spark proposal" });

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("heading", { name: "World Spark proposal" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Save locally" }));
    await screen.findByText("Untitled World was saved in this browser.");

    expect(screen.queryByRole("heading", { name: "World Spark proposal" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "World Spark" })).toBeInTheDocument();
    const [saved] = JSON.parse(window.localStorage.getItem(PROJECT_STORAGE_KEY) ?? "[]") as Array<{
      worldStudio: { sparkHistory: unknown[] };
    }>;
    expect(saved?.worldStudio.sparkHistory).toHaveLength(0);
  });

  it("persists an accepted Spark on the first local save", async () => {
    render(<Page />);
    await screen.findByText("No local projects saved yet.");

    fireEvent.click(screen.getByRole("button", { name: "Quick start" }));
    fireEvent.click(screen.getByRole("button", { name: "World Spark" }));
    fireEvent.click(screen.getByRole("button", { name: "Generate Spark" }));
    await screen.findByRole("heading", { name: "World Spark proposal" });
    fireEvent.click(screen.getByRole("button", { name: "Accept World Spark" }));
    await waitFor(() => {
      expect(
        screen.getAllByText("Accepted World Spark with a reversible project snapshot.")
      ).not.toHaveLength(0);
    });

    fireEvent.click(screen.getByRole("button", { name: "Save locally" }));
    await screen.findByText("Untitled World was saved in this browser.");

    const [saved] = JSON.parse(window.localStorage.getItem(PROJECT_STORAGE_KEY) ?? "[]") as Array<{
      worldStudio: { sparkHistory: unknown[] };
    }>;
    expect(saved?.worldStudio.sparkHistory).toHaveLength(1);
  });

  it("clears an in-progress Spark preview after a matching-ID import replacement", async () => {
    render(<Page />);
    await screen.findByText("No local projects saved yet.");
    fireEvent.click(screen.getByRole("button", { name: "Generate planet" }));
    fireEvent.click(screen.getByRole("button", { name: "Save project" }));
    await screen.findByText("Aetheryn was saved in this browser.");

    fireEvent.click(screen.getByRole("button", { name: "World Spark" }));
    fireEvent.click(screen.getByRole("button", { name: "Generate Spark" }));
    await screen.findByRole("heading", { name: "World Spark proposal" });

    const [existing] = JSON.parse(
      window.localStorage.getItem(PROJECT_STORAGE_KEY) ?? "[]"
    ) as Array<{
      projectName: string;
    }>;
    const replacement = { ...existing, projectName: "Imported replacement" };
    fireEvent.change(screen.getByLabelText("Open portable world file"), {
      target: { files: [jsonFile(JSON.stringify(replacement), "replacement.json")] }
    });
    await screen.findByRole("heading", { name: "Import preview" });
    fireEvent.click(screen.getByRole("button", { name: "Replace matching project" }));
    fireEvent.click(await screen.findByRole("button", { name: "Replace project" }));
    await screen.findByText("Replaced the matching local project with Imported replacement.");
    fireEvent.click(screen.getByRole("button", { name: "World Spark" }));

    await waitFor(() => {
      expect(
        screen.queryByRole("heading", { name: "World Spark proposal" })
      ).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Generate Spark" })).toBeInTheDocument();
    });
  });

  it("cancels regeneration without changing accepted data", async () => {
    render(<Page />);
    await screen.findByText("No local projects saved yet.");
    fireEvent.change(screen.getByLabelText("Generation seed"), {
      target: { value: "accepted-before-cancel" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Generate planet" }));
    const geography = screen.getByRole("textbox", { name: "Geography content" });
    const acceptedText = (geography as HTMLTextAreaElement).value;

    fireEvent.change(screen.getByLabelText("Generation seed"), {
      target: { value: "rejected-regeneration" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Generate planet" }));
    fireEvent.click(screen.getByRole("button", { name: "Keep accepted world" }));

    expect(screen.getByRole("textbox", { name: "Geography content" })).toHaveValue(acceptedText);
    expect(
      within(screen.getByRole("region", { name: "Generated snapshot map preview" })).getByText(
        /accepted-before-cancel/
      )
    ).toBeInTheDocument();
  });

  it("requires confirmation before accepting a spatial scaffold reset", async () => {
    render(<Page />);
    await screen.findByText("No local projects saved yet.");
    fireEvent.click(screen.getByRole("button", { name: "Generate planet" }));

    fireEvent.click(screen.getByRole("button", { name: "Create deterministic scaffold" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm scaffold draft" }));
    fireEvent.click(screen.getByRole("button", { name: "Save spatial changes" }));
    expect(screen.getByRole("heading", { name: "Accept the spatial reset?" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Keep accepted spatial world" }));

    fireEvent.click(screen.getByRole("button", { name: "Save spatial changes" }));
    fireEvent.click(screen.getByRole("button", { name: "Create snapshot and accept reset" }));
    expect(
      screen.getByText("Accepted the spatial reset with a reversible pre-reset snapshot.")
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Snapshots & branches" }));
    expect(screen.getByText("Before spatial reset")).toBeInTheDocument();
  });

  it("requires regeneration before saving edited inputs", async () => {
    render(<Page />);
    await screen.findByText("No local projects saved yet.");

    fireEvent.click(screen.getByRole("button", { name: "Generate planet" }));
    fireEvent.click(screen.getByRole("button", { name: "Save project" }));
    await screen.findByText("Aetheryn was saved in this browser.");

    fireEvent.change(screen.getByLabelText("Tone"), {
      target: { value: "Quiet and reflective" }
    });

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Inputs changed. Generate again before saving this version."
      );
    });
    expect(screen.getByRole("alert")).toHaveAttribute("aria-live", "assertive");
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Generate planet" }));
    expect(
      screen.getByRole("heading", { name: "Regenerate the accepted world?" })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Create snapshot and regenerate" }));
    expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled();
  });
});
