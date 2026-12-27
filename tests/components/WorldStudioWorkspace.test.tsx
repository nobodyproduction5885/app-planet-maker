import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { WorldStudioStartScreen } from "@/components/WorldStudioStartScreen";
import {
  WorldStudioWorkspace,
  type WorldStudioWorkspaceProps
} from "@/components/WorldStudioWorkspace";
import { defaultPlanetConfig, generateWorldSummary } from "@/lib/worldgen/presets";
import {
  createEmptyWorldSpatial,
  WORLD_SCHEMA_VERSION,
  type WorldProjectSnapshot
} from "@/lib/worldgen/schema";
import { createOpenQuestion } from "@/lib/worldstudio/questions";
import { createInitialStudioState } from "@/lib/worldstudio/snapshots";

const downloadMocks = vi.hoisted(() => ({ bytes: vi.fn() }));

vi.mock("@/lib/export/download", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/export/download")>();
  return { ...actual, downloadBytes: downloadMocks.bytes };
});

function projectSnapshot(overrides: Partial<WorldProjectSnapshot> = {}): WorldProjectSnapshot {
  const config = { ...defaultPlanetConfig, name: "Studio Test", techLevel: 9, magicLevel: 9 };
  const accepted = {
    projectName: config.name,
    config,
    generation: { seed: "workspace-test", schemaVersion: WORLD_SCHEMA_VERSION },
    summary: generateWorldSummary(config, "workspace-test"),
    spatial: createEmptyWorldSpatial(),
    assetBindings: []
  };
  return {
    ...accepted,
    worldStudio: createInitialStudioState(accepted, "2026-08-02T12:00:00.000Z"),
    ...overrides
  };
}

function renderWorkspace(
  snapshot = projectSnapshot(),
  callbacks: Pick<
    WorldStudioWorkspaceProps,
    | "onJumpTo"
    | "onPortableExport"
    | "onPortableImport"
    | "initialSpark"
    | "lastSavedAt"
    | "lastBackupAt"
    | "lastPortableExportAt"
  > = {}
) {
  const onChange = vi.fn();
  const onSave = vi.fn();
  const onDuplicateAcceptedState = vi.fn();
  render(
    <WorldStudioWorkspace
      snapshot={snapshot}
      saved={false}
      onChange={onChange}
      onSave={onSave}
      onDuplicateAcceptedState={onDuplicateAcceptedState}
      {...callbacks}
    />
  );
  return { onChange, onSave, onDuplicateAcceptedState };
}

function renderStatefulWorkspace(
  initialSnapshot = projectSnapshot(),
  callbacks: Pick<
    WorldStudioWorkspaceProps,
    | "onJumpTo"
    | "onPortableExport"
    | "onPortableImport"
    | "initialSpark"
    | "lastSavedAt"
    | "lastBackupAt"
    | "lastPortableExportAt"
  > = {}
) {
  const onChange = vi.fn();
  const onSave = vi.fn();
  const onDuplicateAcceptedState = vi.fn();

  function Harness() {
    const [snapshot, setSnapshot] = useState(initialSnapshot);
    return (
      <WorldStudioWorkspace
        snapshot={snapshot}
        saved={false}
        onChange={(next, message) => {
          onChange(next, message);
          setSnapshot(next);
        }}
        onSave={onSave}
        onDuplicateAcceptedState={onDuplicateAcceptedState}
        {...callbacks}
      />
    );
  }

  render(<Harness />);
  return { onChange, onSave, onDuplicateAcceptedState };
}

describe("World Studio start screen", () => {
  it("submits Quick, Guided, Blank, and recent-start requests without hidden state", () => {
    const onStart = vi.fn();
    render(
      <WorldStudioStartScreen
        recentProjects={[
          { id: "recent-1", name: "Recent World", updatedAt: "2026-08-02T12:00:00.000Z" }
        ]}
        onStart={onStart}
      />
    );

    const formattedRecent = new Intl.DateTimeFormat("en-US", {
      dateStyle: "medium",
      timeStyle: "short"
    }).format(new Date("2026-08-02T12:00:00.000Z"));
    expect(screen.getByText(`Last changed ${formattedRecent}`)).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("2026-08-02T12:00:00.000Z");

    fireEvent.click(screen.getByRole("radio", { name: /Guided World Spark/i }));
    fireEvent.change(screen.getByLabelText("Required truths"), {
      target: { value: "Rivers remember" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Generate guided Spark" }));
    expect(onStart).toHaveBeenLastCalledWith(
      expect.objectContaining({
        mode: "guided",
        answers: expect.objectContaining({ requiredTruths: "Rivers remember" })
      })
    );

    fireEvent.click(screen.getByRole("radio", { name: /Blank World/i }));
    fireEvent.click(screen.getByRole("button", { name: "Open blank world" }));
    expect(onStart).toHaveBeenLastCalledWith(expect.objectContaining({ mode: "blank" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue Recent World" }));
    expect(onStart).toHaveBeenLastCalledWith(
      expect.objectContaining({ mode: "continue", recentProjectId: "recent-1" })
    );
  });
});

describe("World Studio workspace core", () => {
  it("keeps portable open visible in the workspace header and formats recorded timestamps", () => {
    const onPortableImport = vi.fn();
    renderWorkspace(projectSnapshot(), {
      onPortableImport,
      lastSavedAt: "2026-08-02T12:00:00.000Z",
      lastBackupAt: "2026-08-02T12:05:00.000Z",
      lastPortableExportAt: "2026-08-02T12:10:00.000Z"
    });

    const heading = screen.getByRole("heading", { name: "World Studio" });
    expect(heading).toHaveAttribute("tabindex", "-1");
    fireEvent.click(screen.getByRole("button", { name: "Open portable world" }));
    expect(onPortableImport).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).not.toContain("2026-08-02T12:00:00.000Z");
    expect(document.body.textContent).not.toContain("2026-08-02T12:05:00.000Z");
    expect(document.body.textContent).not.toContain("2026-08-02T12:10:00.000Z");
    expect(document.body).toHaveTextContent("Aug 2, 2026");
  });

  it("preserves history drafts across navigation and uses the same snapshot name in Commands", () => {
    const { onChange } = renderWorkspace();

    fireEvent.click(screen.getByRole("button", { name: "Snapshots & branches" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Snapshot name" }), {
      target: { value: "Reviewed checkpoint" }
    });
    fireEvent.change(screen.getByRole("textbox", { name: "Branch name" }), {
      target: { value: "Reviewed alternate timeline" }
    });
    fireEvent.change(screen.getByRole("textbox", { name: "Branch description" }), {
      target: { value: "An unpublished branch proposal" }
    });

    fireEvent.click(screen.getByRole("button", { name: "Accepted world" }));
    fireEvent.click(screen.getByRole("button", { name: "Snapshots & branches" }));

    expect(screen.getByRole("textbox", { name: "Snapshot name" })).toHaveValue(
      "Reviewed checkpoint"
    );
    expect(screen.getByRole("textbox", { name: "Branch name" })).toHaveValue(
      "Reviewed alternate timeline"
    );
    expect(screen.getByRole("textbox", { name: "Branch description" })).toHaveValue(
      "An unpublished branch proposal"
    );

    fireEvent.click(screen.getByRole("button", { name: /Commands/i }));
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Create snapshot" })
    );

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        worldStudio: expect.objectContaining({
          snapshots: expect.arrayContaining([
            expect.objectContaining({ name: "Reviewed checkpoint" })
          ])
        })
      }),
      "Created snapshot Reviewed checkpoint."
    );
  });

  it("formats changed accepted sections and configuration in a cancel-safe restore preview", () => {
    const initial = projectSnapshot();
    const edited: WorldProjectSnapshot = {
      ...initial,
      config: { ...initial.config, techLevel: initial.config.techLevel - 1 },
      summary: {
        ...initial.summary,
        geography: {
          ...initial.summary.geography,
          text: "The coastline has moved."
        }
      }
    };

    const { onChange } = renderWorkspace(edited);
    fireEvent.click(screen.getByRole("button", { name: "Snapshots & branches" }));
    fireEvent.click(screen.getByRole("button", { name: "Review restore" }));

    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Geography")).toBeInTheDocument();
    expect(within(dialog).getByText("TechLevel")).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("creates an inactive branch using the retained history draft", () => {
    const initial = projectSnapshot();
    const { onChange } = renderWorkspace(initial);

    fireEvent.click(screen.getByRole("button", { name: "Snapshots & branches" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Branch name" }), {
      target: { value: "Unpublished route" }
    });
    fireEvent.change(screen.getByRole("textbox", { name: "Branch description" }), {
      target: { value: "Optional plotline" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Accepted world" }));
    fireEvent.click(screen.getByRole("button", { name: "Snapshots & branches" }));
    fireEvent.click(screen.getByRole("button", { name: "Create inactive branch" }));

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        worldStudio: expect.objectContaining({
          activeBranchId: initial.worldStudio.activeBranchId,
          branches: expect.arrayContaining([
            expect.objectContaining({
              name: "Unpublished route",
              description: "Optional plotline",
              isMain: false
            })
          ])
        })
      }),
      "Created inactive branch Unpublished route."
    );
  });

  it("opens the command palette with Ctrl+F2 without capturing browser shortcuts", () => {
    renderWorkspace();
    const invoker = screen.getByRole("button", { name: /Commands/i });
    expect(invoker).toHaveAttribute("aria-keyshortcuts", "Control+F2");
    invoker.focus();

    const edgeDuplicateShortcut = new KeyboardEvent("keydown", {
      key: "K",
      ctrlKey: true,
      shiftKey: true,
      cancelable: true,
      bubbles: true
    });
    fireEvent(invoker, edgeDuplicateShortcut);
    expect(edgeDuplicateShortcut.defaultPrevented).toBe(false);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    const edgeSearchShortcut = new KeyboardEvent("keydown", {
      key: "k",
      ctrlKey: true,
      cancelable: true,
      bubbles: true
    });
    fireEvent(invoker, edgeSearchShortcut);
    expect(edgeSearchShortcut.defaultPrevented).toBe(false);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    const renameShortcut = new KeyboardEvent("keydown", {
      key: "F2",
      cancelable: true,
      bubbles: true
    });
    fireEvent(invoker, renameShortcut);
    expect(renameShortcut.defaultPrevented).toBe(false);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Snapshots & branches" }));
    const editable = screen.getByRole("textbox", { name: "Snapshot name" });
    const editableCommandShortcut = new KeyboardEvent("keydown", {
      key: "F2",
      ctrlKey: true,
      cancelable: true,
      bubbles: true
    });
    fireEvent(editable, editableCommandShortcut);
    expect(editableCommandShortcut.defaultPrevented).toBe(false);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    const commandShortcut = new KeyboardEvent("keydown", {
      key: "F2",
      ctrlKey: true,
      cancelable: true,
      bubbles: true
    });
    invoker.focus();
    fireEvent(invoker, commandShortcut);
    expect(commandShortcut.defaultPrevented).toBe(true);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(
      screen.getByRole("combobox", { name: "Search commands and world content" })
    ).toHaveAttribute("aria-autocomplete", "list");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(invoker).toHaveFocus();
  });

  it("cancels Spark without mutation, preserves locks, and accepts through a project snapshot", () => {
    const { onChange } = renderWorkspace();
    fireEvent.click(screen.getByRole("button", { name: "World Spark" }));
    fireEvent.click(screen.getByRole("button", { name: "Generate Spark" }));
    const locks = screen.getAllByRole("checkbox", { name: "Lock" });
    fireEvent.click(locks[0]!);
    expect(screen.getAllByRole("button", { name: "Reroll this idea" })[0]).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("Canceled World Spark");

    fireEvent.click(screen.getByRole("button", { name: "Generate Spark" }));
    fireEvent.click(screen.getByRole("button", { name: "Accept World Spark" }));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ worldStudio: expect.any(Object) }),
      expect.stringContaining("Accepted World Spark")
    );
  });

  it("opens a Guided Spark proposal immediately", () => {
    renderWorkspace(projectSnapshot(), {
      initialSpark: {
        mode: "guided",
        answers: {
          medium: "novel",
          emotionalTone: "patient wonder",
          strangeness: 4,
          requiredTruths: "Rivers remember names.",
          excludedConcepts: "chosen one"
        }
      }
    });

    expect(screen.getByRole("heading", { name: "World Spark proposal" })).toBeInTheDocument();
  });

  it("draws a different transient Discovery card without changing the accepted world", () => {
    const { onChange } = renderWorkspace();
    fireEvent.click(screen.getByRole("button", { name: "Discovery deck" }));
    const prompt = screen.getByLabelText("Editable prompt draft") as HTMLTextAreaElement;
    const firstPrompt = prompt.value;

    fireEvent.click(screen.getByRole("button", { name: "Draw a card" }));

    expect(prompt).not.toHaveValue(firstPrompt);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("retains an unaccepted Discovery draft and destination across panel navigation", () => {
    const { onChange } = renderWorkspace();

    fireEvent.click(screen.getByRole("button", { name: "Discovery deck" }));
    fireEvent.change(screen.getByLabelText("Editable prompt draft"), {
      target: { value: "The river guild records every crossing." }
    });
    fireEvent.change(screen.getByLabelText("Add to section"), {
      target: { value: "geography" }
    });

    fireEvent.click(screen.getByRole("button", { name: "Accepted world" }));
    expect(screen.queryByLabelText("Editable prompt draft")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Discovery deck" }));

    expect(screen.getByLabelText("Editable prompt draft")).toHaveValue(
      "The river guild records every crossing."
    );
    expect(screen.getByLabelText("Add to section")).toHaveValue("geography");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("invalidates only the transient Discovery card when the category changes", () => {
    const { onChange } = renderWorkspace();

    fireEvent.click(screen.getByRole("button", { name: "Discovery deck" }));
    expect(screen.getByLabelText("Editable prompt draft")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Category"), {
      target: { value: "local-custom" }
    });
    expect(screen.getByText("Draw a category prompt to begin a review.")).toBeInTheDocument();
    expect(screen.queryByLabelText("Editable prompt draft")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Draw a card" }));
    expect(screen.getByLabelText("Editable prompt draft")).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("accepts only the reviewed Discovery draft into its selected section", () => {
    const initial = projectSnapshot();
    const { onChange } = renderWorkspace(initial);

    fireEvent.click(screen.getByRole("button", { name: "Discovery deck" }));
    fireEvent.change(screen.getByLabelText("Editable prompt draft"), {
      target: { value: "The ferries are maintained by the river guild." }
    });
    fireEvent.change(screen.getByLabelText("Add to section"), {
      target: { value: "geography" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Add to accepted world" }));

    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        summary: expect.objectContaining({
          geography: expect.objectContaining({
            text: expect.stringContaining("The ferries are maintained by the river guild.")
          })
        }),
        worldStudio: expect.objectContaining({
          discoveryDecisions: expect.arrayContaining([
            expect.objectContaining({
              status: "accepted",
              acceptedText: "The ferries are maintained by the river guild.",
              targetSection: "geography"
            })
          ])
        })
      }),
      "Added Discovery prompt to Geography."
    );
    expect(screen.getByText("Draw a category prompt to begin a review.")).toBeInTheDocument();
    expect(initial.summary.geography.text).not.toContain("ferries are maintained");
  });

  it("converts an edited Discovery card into a question without rewriting accepted prose", () => {
    const initial = projectSnapshot();
    const { onChange } = renderWorkspace(initial);

    fireEvent.click(screen.getByRole("button", { name: "Discovery deck" }));
    fireEvent.change(screen.getByLabelText("Editable prompt draft"), {
      target: { value: "Who maintains the ancient trade road?" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Create question" }));

    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        summary: initial.summary,
        worldStudio: expect.objectContaining({
          openQuestions: expect.arrayContaining([
            expect.objectContaining({
              source: "discovery",
              question: "Who maintains the ancient trade road?"
            })
          ])
        })
      }),
      "Saved Discovery prompt as an open question."
    );
  });

  it("keeps an edited Discovery card when reset confirmation is canceled", () => {
    const { onChange } = renderWorkspace();
    fireEvent.click(screen.getByRole("button", { name: "Discovery deck" }));
    fireEvent.change(screen.getByLabelText("Editable prompt draft"), {
      target: { value: "The harbor has a secret maintenance guild." }
    });

    fireEvent.click(screen.getByRole("button", { name: "Reset deck" }));
    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).getByRole("heading", { name: "Reset Discovery deck" })
    ).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Editable prompt draft")).toHaveValue(
      "The harbor has a secret maintenance guild."
    );
    expect(onChange).not.toHaveBeenCalled();
  });

  it("records Discovery dismissal without changing accepted world sections", () => {
    const initial = projectSnapshot();
    const { onChange } = renderWorkspace(initial);
    fireEvent.click(screen.getByRole("button", { name: "Discovery deck" }));
    const prompt = (screen.getByLabelText("Editable prompt draft") as HTMLTextAreaElement).value;
    expect(prompt.length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        summary: initial.summary,
        worldStudio: expect.objectContaining({
          discoveryDecisions: expect.arrayContaining([
            expect.objectContaining({ status: "dismissed" })
          ]),
          dismissedDiscoveryCardIds: expect.arrayContaining([expect.any(String)])
        })
      }),
      "Dismissed Discovery card."
    );
    expect(screen.getByText("Draw a category prompt to begin a review.")).toBeInTheDocument();
    expect(initial.worldStudio.discoveryDecisions).toHaveLength(0);
  });

  it("keeps restore canceled until explicit confirmation and creates question/coherence actions", () => {
    const { onChange } = renderWorkspace();
    fireEvent.click(screen.getByRole("button", { name: "Snapshots & branches" }));
    fireEvent.click(screen.getByRole("button", { name: "Review restore" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/replace the active accepted world/i)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Review restore" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm restore" }));
    expect(onChange).toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Open questions" }));
    fireEvent.change(screen.getByLabelText("Question title"), {
      target: { value: "Who tends the roads?" }
    });
    fireEvent.change(screen.getByLabelText("Question"), {
      target: { value: "Who maintains the roads after storms?" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Create question" }));
    expect(onChange).toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Coherence review" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Create open question" })[0]!);
    expect(onChange).toHaveBeenCalled();
  });

  it("retains question drafts and filters across panel changes without accepting state", () => {
    const { onChange } = renderWorkspace();

    fireEvent.click(screen.getByRole("button", { name: "Open questions" }));
    fireEvent.change(screen.getByLabelText("Question title"), {
      target: { value: "Where are the lighthouse stores?" }
    });
    fireEvent.change(screen.getByLabelText("Question"), {
      target: { value: "Which keeper maintains the harbor supplies?" }
    });
    fireEvent.change(screen.getByLabelText("Filter by status"), {
      target: { value: "deferred" }
    });
    fireEvent.change(screen.getByLabelText("Search questions"), {
      target: { value: "harbor" }
    });

    fireEvent.click(screen.getByRole("button", { name: "Accepted world" }));
    expect(screen.queryByRole("heading", { name: "Open questions" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open questions" }));

    expect(screen.getByLabelText("Question title")).toHaveValue("Where are the lighthouse stores?");
    expect(screen.getByLabelText("Question")).toHaveValue(
      "Which keeper maintains the harbor supplies?"
    );
    expect(screen.getByLabelText("Filter by status")).toHaveValue("deferred");
    expect(screen.getByLabelText("Search questions")).toHaveValue("harbor");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("preserves question resolve, reopen, defer, priority, and delete semantics", () => {
    const initial = projectSnapshot();
    const created = createOpenQuestion(initial.worldStudio, {
      title: "Who maintains the lighthouse?",
      question: "Who keeps the lighthouse lantern lit?",
      createdAt: "2026-08-02T12:00:00.000Z"
    });
    const { onChange } = renderStatefulWorkspace({
      ...initial,
      worldStudio: created.studio
    });

    fireEvent.click(screen.getByRole("button", { name: "Open questions" }));
    fireEvent.click(screen.getByRole("button", { name: "Resolve" }));
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        worldStudio: expect.objectContaining({
          openQuestions: [expect.objectContaining({ id: created.question.id, status: "resolved" })]
        })
      }),
      "Resolved question."
    );

    fireEvent.click(screen.getByRole("button", { name: "Reopen" }));
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        worldStudio: expect.objectContaining({
          openQuestions: [expect.objectContaining({ id: created.question.id, status: "open" })]
        })
      }),
      "Reopened question."
    );

    fireEvent.click(screen.getByRole("button", { name: "Defer" }));
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        worldStudio: expect.objectContaining({
          openQuestions: [expect.objectContaining({ id: created.question.id, status: "deferred" })]
        })
      }),
      "Deferred question."
    );

    fireEvent.click(screen.getByRole("button", { name: "Priority: medium" }));
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        worldStudio: expect.objectContaining({
          openQuestions: [
            expect.objectContaining({ id: created.question.id, priority: "critical" })
          ]
        })
      }),
      "Updated question priority."
    );

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        worldStudio: expect.objectContaining({ openQuestions: [] })
      }),
      "Deleted question."
    );
    expect(screen.queryByText("Who maintains the lighthouse?")).not.toBeInTheDocument();
  });

  it("edits a question's wording, links, and resolution notes through the dialog", () => {
    const initial = projectSnapshot();
    const withQuestion = createOpenQuestion(initial.worldStudio, {
      title: "Who maintains the roads?",
      question: "Who repairs storm-damaged roads?",
      linkedSections: [],
      createdAt: "2026-08-02T12:00:00.000Z"
    });
    const { onChange } = renderWorkspace({ ...initial, worldStudio: withQuestion.studio });

    fireEvent.click(screen.getByRole("button", { name: "Open questions" }));
    const editButton = screen.getByRole("button", { name: "Edit" });
    fireEvent.click(editButton);
    const dialog = screen.getByRole("dialog");
    const questionField = within(dialog).getByLabelText("Question");
    questionField.focus();
    fireEvent.change(questionField, {
      target: { value: "Who repairs roads after storms?" }
    });
    expect(questionField).toHaveFocus();
    const workspaceHeader = document.querySelector<HTMLElement>(".world-studio-workspace__header");
    if (!workspaceHeader) {
      throw new Error("Expected the World Studio workspace header");
    }
    expect(workspaceHeader).toHaveAttribute("aria-hidden", "true");
    expect(workspaceHeader).toHaveProperty("inert", true);
    const cancelButton = within(dialog).getByRole("button", { name: "Cancel" });
    cancelButton.focus();
    fireEvent.keyDown(cancelButton, { key: "Tab" });
    expect(within(dialog).getByLabelText("Question title")).toHaveFocus();
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Geography" }));
    fireEvent.change(within(dialog).getByLabelText("Resolution notes"), {
      target: { value: "Ask the next regional council." }
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save question" }));

    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        worldStudio: expect.objectContaining({
          openQuestions: expect.arrayContaining([
            expect.objectContaining({
              question: "Who repairs roads after storms?",
              linkedSections: ["geography"],
              resolutionNotes: "Ask the next regional council."
            })
          ])
        })
      }),
      "Updated open question."
    );
  });

  it("renames a selected snapshot through an explicit cancel-safe dialog", () => {
    const { onChange } = renderStatefulWorkspace();
    fireEvent.click(screen.getByRole("button", { name: "Snapshots & branches" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Rename" })[0]!);
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByDisplayValue("Initial accepted world")).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText("Name"), {
      target: { value: "Renamed checkpoint" }
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save rename" }));

    expect(screen.getByText("Renamed checkpoint")).toBeInTheDocument();
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        worldStudio: expect.objectContaining({
          snapshots: [expect.objectContaining({ name: "Renamed checkpoint" })]
        })
      }),
      expect.stringContaining("Renamed snapshot")
    );
  });

  it("does not duplicate a Discovery question when a reset card is revisited", () => {
    const { onChange } = renderStatefulWorkspace();
    fireEvent.click(screen.getByRole("button", { name: "Discovery deck" }));
    const firstPrompt = (screen.getByLabelText("Editable prompt draft") as HTMLTextAreaElement)
      .value;
    fireEvent.click(screen.getByRole("button", { name: "Create question" }));
    fireEvent.click(screen.getByRole("button", { name: "Reset deck" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Reset deck" }));
    fireEvent.click(screen.getByRole("button", { name: "Draw a card" }));
    expect(screen.getByLabelText("Editable prompt draft")).toHaveValue(firstPrompt);
    fireEvent.click(screen.getByRole("button", { name: "Create question" }));

    const lastSnapshot = onChange.mock.calls[
      onChange.mock.calls.length - 1
    ]?.[0] as WorldProjectSnapshot;
    expect(lastSnapshot.worldStudio.openQuestions).toHaveLength(1);
    expect(lastSnapshot.worldStudio.openQuestions[0]?.source).toBe("discovery");
    expect(screen.getByRole("status")).toHaveTextContent("already tracked");
  });

  it("invalidates a transient Spark when its accepted snapshot is replaced", () => {
    function ReplacementHarness() {
      const [snapshot, setSnapshot] = useState(projectSnapshot());
      return (
        <>
          <button
            type="button"
            onClick={() =>
              setSnapshot((current) => ({
                ...current,
                projectName: "Imported replacement",
                summary: structuredClone(current.summary)
              }))
            }
          >
            Replace accepted state
          </button>
          <WorldStudioWorkspace
            snapshot={snapshot}
            saved={false}
            onChange={(next) => setSnapshot(next)}
            onSave={vi.fn()}
            onDuplicateAcceptedState={vi.fn()}
          />
        </>
      );
    }

    render(<ReplacementHarness />);
    fireEvent.click(screen.getByRole("button", { name: "World Spark" }));
    fireEvent.click(screen.getByRole("button", { name: "Generate Spark" }));
    expect(screen.getByRole("button", { name: "Accept World Spark" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Replace accepted state" }));
    expect(screen.queryByRole("button", { name: "Accept World Spark" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Generate Spark" })).toBeInTheDocument();
  });

  it("retains a rejected alternative and selected section across navigation without mutation", () => {
    const { onChange } = renderWorkspace();
    fireEvent.click(screen.getByRole("button", { name: "Alternatives & What-if" }));
    fireEvent.change(screen.getByRole("combobox", { name: "Target section" }), {
      target: { value: "geography" }
    });
    const count = screen.getAllByRole("button", { name: "Accept alternative" }).length;
    expect(count).toBeGreaterThan(0);
    const proposal = screen
      .getAllByRole("button", { name: "Accept alternative" })[0]!
      .closest("article");
    expect(proposal).not.toBeNull();
    fireEvent.click(within(proposal!).getByRole("button", { name: "Reject" }));
    expect(screen.getAllByRole("button", { name: "Accept alternative" })).toHaveLength(count - 1);
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Accepted world" }));
    fireEvent.click(screen.getByRole("button", { name: "Alternatives & What-if" }));
    expect(screen.getByRole("combobox", { name: "Target section" })).toHaveValue("geography");
    expect(screen.getAllByRole("button", { name: "Accept alternative" })).toHaveLength(count - 1);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("accepts an alternative only through the explicit accepted-world transformation", () => {
    const original = projectSnapshot();
    const { onChange } = renderWorkspace(original);
    fireEvent.click(screen.getByRole("button", { name: "Alternatives & What-if" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Accept alternative" })[0]!);
    expect(onChange).toHaveBeenCalledTimes(1);
    const changed = onChange.mock.calls[0]![0] as WorldProjectSnapshot;
    expect(changed.summary.cultures.text).not.toBe(original.summary.cultures.text);
    expect(changed.worldStudio.snapshots.length).toBeGreaterThan(
      original.worldStudio.snapshots.length
    );
    expect(onChange).toHaveBeenLastCalledWith(changed, expect.stringContaining("Accepted "));
  });

  it("rejects What-if without mutation then accepts a separate preview on a new branch", () => {
    const original = projectSnapshot();
    const { onChange } = renderWorkspace(original);
    fireEvent.click(screen.getByRole("button", { name: "Alternatives & What-if" }));
    const count = screen.getAllByRole("button", { name: "Accept on new branch" }).length;
    expect(count).toBeGreaterThan(1);
    const proposal = screen
      .getAllByRole("button", { name: "Accept on new branch" })[0]!
      .closest("li");
    expect(proposal).not.toBeNull();
    fireEvent.click(within(proposal!).getByRole("button", { name: "Reject" }));
    expect(screen.getAllByRole("button", { name: "Accept on new branch" })).toHaveLength(count - 1);
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole("button", { name: "Accept on new branch" })[0]!);
    expect(onChange).toHaveBeenCalledTimes(1);
    const changed = onChange.mock.calls[0]![0] as WorldProjectSnapshot;
    expect(changed.worldStudio.branches).toHaveLength(original.worldStudio.branches.length + 1);
    expect(changed.worldStudio.activeBranchId).not.toBe(original.worldStudio.activeBranchId);
    expect(changed.worldStudio.snapshots.length).toBeGreaterThan(
      original.worldStudio.snapshots.length
    );
    expect(onChange).toHaveBeenLastCalledWith(
      changed,
      expect.stringContaining("Accepted What-if on branch ")
    );
  });

  it("keeps Markdown profile downloads separate from portable archive export", () => {
    const onPortableExport = vi.fn();
    downloadMocks.bytes.mockClear();
    renderWorkspace(projectSnapshot(), { onPortableExport });

    fireEvent.click(screen.getByRole("button", { name: "Outputs" }));
    fireEvent.click(screen.getByRole("button", { name: "Writer Bible" }));
    expect(downloadMocks.bytes).toHaveBeenCalledTimes(1);
    expect(onPortableExport).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Export portable world" }));
    expect(onPortableExport).toHaveBeenCalledTimes(1);
  });

  it("configures GM-hidden accepted sections in canonical order without losing settings", () => {
    const snapshot = projectSnapshot();
    const mainBranch = snapshot.worldStudio.branches[0]!;
    snapshot.worldStudio.outputProfileSettings = {
      ...snapshot.worldStudio.outputProfileSettings,
      defaultProfile: "gm-packet",
      includeResolvedQuestions: true,
      playerSafe: false
    };
    snapshot.worldStudio.redoStack = [
      {
        id: "redo-output-settings",
        action: "world-transform",
        createdAt: "2026-08-02T12:01:00.000Z",
        fromBranchId: mainBranch.id,
        toBranchId: mainBranch.id,
        fromSnapshotId: mainBranch.headSnapshotId,
        toSnapshotId: mainBranch.headSnapshotId
      }
    ];
    const { onChange } = renderStatefulWorkspace(snapshot);

    fireEvent.click(screen.getByRole("button", { name: "Outputs" }));
    const hiddenSections = screen.getByRole("group", {
      name: "GM-hidden accepted sections"
    });
    const labels = [
      "Geography",
      "Climate",
      "Cultures and settlements",
      "Languages and naming",
      "History and belief",
      "Ecosystems"
    ];
    const checkboxes = labels.map((label) =>
      within(hiddenSections).getByRole("checkbox", { name: label })
    );
    expect(checkboxes).toHaveLength(6);
    checkboxes.forEach((checkbox) => {
      expect(checkbox).toBeEnabled();
      expect(checkbox).not.toBeChecked();
    });

    const cultures = within(hiddenSections).getByRole("checkbox", {
      name: "Cultures and settlements"
    });
    const geography = within(hiddenSections).getByRole("checkbox", { name: "Geography" });
    fireEvent.click(cultures);
    expect(cultures).toBeChecked();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Marked Cultures and settlements as GM-hidden."
    );

    fireEvent.click(geography);
    expect(geography).toBeChecked();
    expect(cultures).toBeChecked();
    fireEvent.change(cultures, { target: { checked: true } });

    let nextSnapshot = onChange.mock.calls.at(-1)![0];
    expect(nextSnapshot.worldStudio.outputProfileSettings).toMatchObject({
      defaultProfile: "gm-packet",
      includeResolvedQuestions: true,
      playerSafe: false,
      gmHiddenSectionKeys: ["geography", "cultures"]
    });
    expect(nextSnapshot.worldStudio.redoStack).toEqual([]);

    fireEvent.click(geography);
    expect(geography).not.toBeChecked();
    expect(cultures).toBeChecked();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Included Geography in player-facing outputs."
    );
    nextSnapshot = onChange.mock.calls.at(-1)![0];
    expect(nextSnapshot.worldStudio.outputProfileSettings.gmHiddenSectionKeys).toEqual([
      "cultures"
    ]);
  });

  it("routes every search kind and jumps to canonical section, spatial, and history targets", () => {
    const onJumpTo = vi.fn();
    const snapshot = projectSnapshot();
    const historySnapshot = snapshot.worldStudio.snapshots[0]!;
    const mainBranch = snapshot.worldStudio.branches[0]!;
    snapshot.spatial.settlements.push({
      id: "settlement-lighthouse",
      name: "Lighthouse Haven",
      position: { x: 1, y: 2 },
      scale: "town",
      tags: ["harbor"],
      semanticKey: "lighthouse-haven"
    });
    renderWorkspace(snapshot, { onJumpTo });

    fireEvent.click(screen.getByRole("button", { name: /Commands/i }));
    const commandInput = screen.getByLabelText("Search commands and world content");
    fireEvent.change(commandInput, { target: { value: "geography" } });
    fireEvent.keyDown(commandInput, { key: "Enter" });
    expect(onJumpTo).toHaveBeenLastCalledWith("geography", "section");

    fireEvent.click(screen.getByRole("button", { name: /Commands/i }));
    fireEvent.change(screen.getByLabelText("Search commands and world content"), {
      target: { value: "Lighthouse Haven" }
    });
    fireEvent.click(screen.getByRole("option", { name: /Lighthouse Haven settlement/i }));
    expect(onJumpTo).toHaveBeenLastCalledWith("settlement-lighthouse", "settlement");

    fireEvent.click(screen.getByRole("button", { name: /Commands/i }));
    const snapshotSearch = screen.getByLabelText("Search commands and world content");
    fireEvent.change(snapshotSearch, { target: { value: historySnapshot.name } });
    const listbox = screen.getByRole("listbox", { name: "Search results" });
    const activeResultId = snapshotSearch.getAttribute("aria-activedescendant");
    expect(activeResultId).toBeTruthy();
    expect(document.getElementById(activeResultId ?? "")).toHaveAttribute("aria-selected", "true");
    expect(within(listbox).getAllByRole("option")).not.toHaveLength(0);
    fireEvent.keyDown(snapshotSearch, { key: "Enter" });
    expect(onJumpTo).toHaveBeenLastCalledWith(historySnapshot.id, "snapshot");
    expect(screen.getByRole("heading", { name: "Snapshots & branches" })).toBeInTheDocument();
    expect(
      document.getElementById(`world-studio-search-target-snapshot-${historySnapshot.id}`)
    ).toHaveFocus();

    fireEvent.click(screen.getByRole("button", { name: /Commands/i }));
    const branchSearch = screen.getByLabelText("Search commands and world content");
    fireEvent.change(branchSearch, { target: { value: mainBranch.name } });
    fireEvent.keyDown(branchSearch, { key: "Enter" });
    expect(onJumpTo).toHaveBeenLastCalledWith(mainBranch.id, "branch");
    expect(screen.getByRole("heading", { name: "Snapshots & branches" })).toBeInTheDocument();
    expect(
      document.getElementById(`world-studio-search-target-branch-${mainBranch.id}`)
    ).toHaveFocus();
  });

  it("duplicates the current, snapshot, and branch accepted state through the target callback", () => {
    const snapshot = projectSnapshot();
    const initialSnapshotId = snapshot.worldStudio.snapshots[0]!.id;
    const branchHeadId = snapshot.worldStudio.branches[0]!.headSnapshotId;
    const { onDuplicateAcceptedState } = renderWorkspace(snapshot);

    fireEvent.click(screen.getByRole("button", { name: "Snapshots & branches" }));
    fireEvent.click(screen.getByRole("button", { name: "Duplicate accepted state" }));
    expect(onDuplicateAcceptedState).toHaveBeenLastCalledWith();

    const duplicateButtons = screen.getAllByRole("button", { name: "Duplicate as project" });
    expect(duplicateButtons).toHaveLength(2);
    fireEvent.click(duplicateButtons[0]!);
    expect(onDuplicateAcceptedState).toHaveBeenLastCalledWith(initialSnapshotId);
    fireEvent.click(duplicateButtons[1]!);
    expect(onDuplicateAcceptedState).toHaveBeenLastCalledWith(branchHeadId);
  });

  it("keeps closed panels unmounted and exposes output controls", () => {
    renderWorkspace();
    expect(screen.queryByRole("heading", { name: "Outputs" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Outputs" }));
    expect(screen.getByRole("heading", { name: "Outputs" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Writer Bible" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Accepted world" }));
    expect(screen.queryByRole("heading", { name: "Outputs" })).not.toBeInTheDocument();
  });
});
