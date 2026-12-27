import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readPmWorldArchive } from "@/lib/export/archive";
import { sha256Hex } from "@/lib/export/packageEntries";

describe("shared top-down adapter fixture", () => {
  it("matches its checksum, unpacked canonical members, and gameplay counts", async () => {
    const root = process.cwd();
    const archiveBytes = new Uint8Array(
      await readFile(path.join(root, "fixtures", "pmworld", "top-down-demo.pmworld"))
    );
    const checksum = await readFile(
      path.join(root, "fixtures", "pmworld", "top-down-demo.sha256"),
      "utf8"
    );
    const comparison = JSON.parse(
      await readFile(
        path.join(root, "fixtures", "pmworld", "top-down-demo.adapter-comparison.json"),
        "utf8"
      )
    ) as {
      fixtureSha256: string;
      expected: {
        worldStudio: {
          snapshotIds: string[];
          branchIds: string[];
          openQuestionIds: string[];
        };
      };
      verification: { scope: string; note: string };
    };
    const imported = await readPmWorldArchive(archiveBytes);

    expect(checksum.trim().split(/\s+/)[0]).toBe(await sha256Hex(archiveBytes));
    expect(comparison.fixtureSha256).toBe(await sha256Hex(archiveBytes));
    expect(comparison.expected.worldStudio).toMatchObject({
      snapshotIds: ["snapshot-initial", "snapshot-main-harbor", "snapshot-alternate-storm"],
      branchIds: ["branch-main", "branch-seventh-storm"],
      openQuestionIds: ["question-tide-lantern", "question-resolved-aster"]
    });
    expect(comparison.verification).toMatchObject({ scope: "fixture-contract-only" });
    expect(comparison.verification.note).toContain("no Unity or Unreal test verdict");
    expect(comparison).not.toHaveProperty("unity");
    expect(comparison).not.toHaveProperty("unreal");
    for (const [memberPath, contents] of imported.entries) {
      const unpacked = new Uint8Array(
        await readFile(
          path.join(root, "fixtures", "pmworld", "top-down-demo", ...memberPath.split("/"))
        )
      );
      expect(unpacked).toEqual(contents);
    }
    expect(imported.document.spatial.regions.length).toBeGreaterThanOrEqual(2);
    expect(imported.document.spatial.settlements.length).toBeGreaterThanOrEqual(3);
    expect(imported.document.spatial.routes.length).toBeGreaterThanOrEqual(2);
    expect(imported.document.spatial.pointsOfInterest.length).toBeGreaterThan(3);
    expect(
      imported.document.spatial.pointsOfInterest.filter((entity) => entity.kind === "spawn")
    ).toHaveLength(1);
    expect(imported.document.spatial.grid.cells.some((cell) => cell.walkable)).toBe(true);
    expect(imported.document.spatial.grid.cells.some((cell) => !cell.walkable)).toBe(true);
    expect(imported.document.project.sections.geography.revision).toBe(1);
    expect(imported.document.project.sections.cultures.revision).toBe(1);
    expect(imported.document.project.sections.geography.text).toContain("港湾");
    expect(imported.document.project.worldSchemaVersion).toBe(4);
    expect(imported.document.project.storageSchemaVersion).toBe(4);
    expect(imported.document.project.worldStudio.branches).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "branch-main", name: "Main", isMain: true }),
        expect.objectContaining({ id: "branch-seventh-storm", isMain: false })
      ])
    );
    expect(imported.document.project.worldStudio.snapshots).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "snapshot-main-harbor" }),
        expect.objectContaining({ id: "snapshot-alternate-storm" })
      ])
    );
    expect(imported.document.project.worldStudio.openQuestions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "question-tide-lantern", status: "open" }),
        expect.objectContaining({ id: "question-resolved-aster", status: "resolved" })
      ])
    );
    expect(imported.document.project.worldStudio.discoveryDecisions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          cardId: "discovery-hidden-cost-fixture",
          status: "accepted"
        })
      ])
    );
    expect(imported.document.project.worldStudio.coherenceDecisions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          challengeId: "coherence-climate-geography-fixture",
          status: "intentionally-ignored"
        })
      ])
    );
    expect(imported.document.project.worldStudio.sparkHistory[0]?.items[1]).toMatchObject({
      text: expect.stringContaining("港町"),
      rerollHistory: ["港町 keeps its tide-lanterns lit for ships that have not yet been born."]
    });
  }, 60_000);
});
