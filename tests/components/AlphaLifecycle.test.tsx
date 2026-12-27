import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Page from "@/app/page";
import * as platform from "@/lib/platform/storage";
import { PROJECT_STORAGE_KEY } from "@/lib/projects/localProjectStore";

vi.mock("@/components/WorldStudioWorkspace", () => ({
  WorldStudioWorkspace: ({ saved }: { saved: boolean }) => (
    <output data-testid="alpha-saved">{saved ? "saved" : "unsaved"}</output>
  )
}));
beforeEach(() => window.localStorage.clear());
afterEach(() => vi.restoreAllMocks());
async function create() {
  render(<Page />);
  await screen.findByText("No local projects saved yet.");
  fireEvent.click(screen.getByRole("button", { name: "Generate planet" }));
}
const field = () => screen.getByRole("textbox", { name: "Geography content" });
describe("alpha working session", () => {
  it("preserves unapplied spatial content through first Save and protects replacement", async () => {
    await create();
    fireEvent.click(screen.getByRole("button", { name: "Add settlement" }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Spatial draft Ω" } });
    fireEvent.click(screen.getByRole("button", { name: "Save project" }));
    await screen.findByText("Aetheryn was saved in this browser.");
    expect(screen.getByLabelText("Name")).toHaveValue("Spatial draft Ω");
    const stored = JSON.parse(window.localStorage.getItem(PROJECT_STORAGE_KEY)!);
    expect(stored[0].spatial.settlements).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "New project" }));
    expect(screen.getByRole("button", { name: "Save accepted work and continue" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(screen.getByLabelText("Name")).toHaveValue("Spatial draft Ω");
  });

  it("preserves unapplied text through first Save and stable identity", async () => {
    await create();
    fireEvent.change(field(), { target: { value: "not accepted" } });
    fireEvent.click(screen.getByRole("button", { name: "Save project" }));
    await screen.findByText("Aetheryn was saved in this browser.");
    expect(field()).toHaveValue("not accepted");
    const stored = JSON.parse(window.localStorage.getItem(PROJECT_STORAGE_KEY)!);
    expect(stored).toHaveLength(1);
    expect(stored[0].summary.geography.text).not.toBe("not accepted");
  });
  it("guards a never-saved world and keeps its empty draft", async () => {
    await create();
    fireEvent.change(field(), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "New project" }));
    expect(screen.getByRole("dialog", { name: "Start a new project?" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save accepted work and continue" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(field()).toHaveValue("");
  });
  it("cancels unsaved navigation on Escape without replacing an unapplied draft", async () => {
    await create();
    fireEvent.change(field(), { target: { value: "Unapplied memory" } });
    fireEvent.click(screen.getByRole("button", { name: "New project" }));
    expect(screen.getByRole("dialog", { name: "Start a new project?" })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Start a new project?" })).not.toBeInTheDocument();
    expect(field()).toHaveValue("Unapplied memory");
  });

  it("explicit unsaved discard changes the working session but not the saved library", async () => {
    await create();
    fireEvent.click(screen.getByRole("button", { name: "Save project" }));
    await screen.findByText("Aetheryn was saved in this browser.");
    const savedLibrary = window.localStorage.getItem(PROJECT_STORAGE_KEY);
    expect(savedLibrary).not.toBeNull();

    fireEvent.change(field(), { target: { value: "Unaccepted local-only change" } });
    fireEvent.click(screen.getByRole("button", { name: "New project" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Discard working changes and continue" }));
    });
    await screen.findByRole("button", { name: "Quick start" });
    expect(window.localStorage.getItem(PROJECT_STORAGE_KEY)).toBe(savedLibrary);
    expect(screen.queryByRole("dialog", { name: "Start a new project?" })).not.toBeInTheDocument();
  });

  it("retains typing made while an accepted Save is pending", async () => {
    const port = platform.browserStoragePort();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.spyOn(platform, "platformStoragePort").mockReturnValue({
      ...port,
      write: async (slot, raw, expected) => {
        if (slot === "library") await gate;
        return port.write(slot, raw, expected);
      }
    });
    await create();
    fireEvent.click(screen.getByRole("button", { name: "Save project" }));
    fireEvent.change(field(), { target: { value: "new typing" } });
    await act(async () => {
      release();
    });
    await screen.findByText("Aetheryn was saved in this browser.");
    expect(field()).toHaveValue("new typing");
    expect(JSON.parse(window.localStorage.getItem(PROJECT_STORAGE_KEY)!)).toHaveLength(1);
  });
  it("does not reopen the captured workspace after switching during Save", async () => {
    const port = platform.browserStoragePort();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.spyOn(platform, "platformStoragePort").mockReturnValue({
      ...port,
      write: async (slot, raw, expected) => {
        if (slot === "library") await gate;
        return port.write(slot, raw, expected);
      }
    });
    await create();
    fireEvent.click(screen.getByRole("button", { name: "Save project" }));
    fireEvent.click(screen.getByRole("button", { name: "New project" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Discard working changes and continue" }));
    });
    await screen.findByRole("button", { name: "Quick start" });
    await act(async () => {
      release();
    });
    await waitFor(() =>
      expect(JSON.parse(window.localStorage.getItem(PROJECT_STORAGE_KEY)!)).toHaveLength(1)
    );
    expect(screen.queryByTestId("alpha-saved")).not.toBeInTheDocument();
  });
  it("offers never-saved recovery and restores inactive empty drafts without acceptance", async () => {
    const first = render(<Page />);
    await screen.findByText("No local projects saved yet.");
    fireEvent.click(screen.getByRole("button", { name: "Generate planet" }));
    fireEvent.click(screen.getByRole("tab", { name: /Climate,/ }));
    fireEvent.change(screen.getByRole("textbox", { name: "Climate content" }), {
      target: { value: "" }
    });
    await waitFor(
      () => expect(window.localStorage.getItem("planet-maker.recovery.v1")).toContain('"text":""'),
      { timeout: 2500 }
    );
    first.unmount();
    render(<Page />);
    await screen.findByRole("dialog", { name: "Review local working recovery" });
    fireEvent.keyDown(document, { key: "Escape" });
    expect(
      screen.getByRole("dialog", { name: "Review local working recovery" })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Restore to working state" }));
    fireEvent.click(await screen.findByRole("tab", { name: /Climate,/ }));
    expect(screen.getByRole("textbox", { name: "Climate content" })).toHaveValue("");
    expect(window.localStorage.getItem(PROJECT_STORAGE_KEY)).toBeNull();
  });
});
