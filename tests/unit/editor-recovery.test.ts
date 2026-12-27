import { describe, expect, it } from "vitest";
import {
  updateSectionDraft,
  draftConflicts,
  validateEditorDrafts
} from "@/lib/projects/editorDrafts";
import { defaultPlanetConfig, generateWorldSummary } from "@/lib/worldgen/presets";
import { RecoveryQueue, parseRecovery, type RecoveryEnvelope } from "@/lib/projects/recovery";
import { createEmptyWorldSpatial } from "@/lib/worldgen/schema";
import { createInitialWorldStudioState } from "@/lib/worldstudio/validation";

const accepted = {
  projectName: "Recovery",
  config: defaultPlanetConfig,
  generation: { seed: "recovery", schemaVersion: 4 as const },
  summary: generateWorldSummary(defaultPlanetConfig, "recovery"),
  spatial: createEmptyWorldSpatial(),
  assetBindings: []
};
const envelope = (revision: number): RecoveryEnvelope => ({
  version: 1,
  workspaceId: "never-saved",
  projectId: null,
  baseRevision: null,
  captureRevision: revision,
  capturedAt: "2026-09-07T00:00:00.000Z",
  snapshot: {
    ...accepted,
    worldStudio: createInitialWorldStudioState(accepted, "2026-09-07T00:00:00.000Z")
  },
  drafts: updateSectionDraft({}, "climate", "", accepted.summary)
});

describe("explicit draft and revision-safe recovery", () => {
  it("preserves empty text in inactive sections without accepting it", () => {
    const value = envelope(1);
    const before = structuredClone(value.snapshot);
    expect(parseRecovery(JSON.stringify(value))?.drafts.climate?.text).toBe("");
    expect(value.snapshot).toEqual(before);
    expect(validateEditorDrafts({ geography: { text: "x", baseRevision: -1, baseText: "" } })).toBe(
      false
    );
  });
  it("detects a draft based on a replaced section", () => {
    const draft = updateSectionDraft({}, "geography", "unapplied", accepted.summary).geography!;
    expect(draftConflicts(draft, accepted.summary.geography)).toBe(false);
    expect(draftConflicts(draft, { ...accepted.summary.geography, text: "new accepted" })).toBe(
      true
    );
  });
  it("rejects corrupt recovery and leaves source unchanged", () => {
    for (const raw of [
      "{}",
      "[]",
      "{broken",
      JSON.stringify({ ...envelope(1), snapshot: {} }),
      JSON.stringify({ ...envelope(1), drafts: { bad: { text: "x" } } })
    ]) {
      expect(() => parseRecovery(raw)).toThrow();
    }
  });
  it("serializes captures and does not clear newer typing", async () => {
    const writes: string[] = [];
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    const queue = new RecoveryQueue(async (raw) => {
      if (writes.length === 0) await pending;
      writes.push(raw);
    });
    const first = queue.capture(envelope(1));
    await Promise.resolve();
    const clear = queue.clear("never-saved", 1);
    const newer = queue.capture(envelope(2));
    release();
    await Promise.all([first, clear, newer]);
    expect(writes).not.toContain("null");
    expect(parseRecovery(writes.at(-1)!)?.captureRevision).toBe(2);
  });
  it("keeps failed captures retryable and clears only their matching revision", async () => {
    let fail = true;
    const writes: string[] = [];
    const queue = new RecoveryQueue(async (raw) => {
      if (fail) throw Error("denied");
      writes.push(raw);
    });
    await expect(queue.capture(envelope(1))).rejects.toThrow("denied");
    fail = false;
    await queue.capture(envelope(2));
    await queue.clear("another-world", 2);
    expect(writes).toHaveLength(1);
    await queue.clear("never-saved", 2);
    expect(writes.at(-1)).toBe("null");
  });
});
