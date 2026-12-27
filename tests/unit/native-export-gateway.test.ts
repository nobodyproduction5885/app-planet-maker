import { afterEach, describe, expect, it, vi } from "vitest";
import { Blob as NodeBlob } from "node:buffer";
import { downloadBytes, safeExportFilename } from "@/lib/export/download";
import { localDiagnostics } from "@/lib/platform/diagnostics";
const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
afterEach(() => {
  vi.unstubAllGlobals();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  invoke.mockReset();
});
describe("native export gateway", () => {
  it("gives Windows device names portable, usable export basenames", () => {
    for (const name of ["CON", "prn", "Aux", "NUL", "COM1", "LPT9"])
      expect(safeExportFilename(name)).toBe("world-" + name.toLowerCase());
    expect(safeExportFilename("The Lantern Coast")).toBe("the-lantern-coast");
  });
  it.each([
    "world.pmworld",
    "world.json",
    "world.svg",
    "world.md",
    "writer-bible.md",
    "tabletop-gm-packet.md",
    "game-design-brief.md",
    "one-page-pitch.md"
  ])("routes %s through complete authorized native I/O without paths", async (filename) => {
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    vi.stubGlobal("Blob", NodeBlob);
    invoke.mockResolvedValue(true);
    expect(await downloadBytes(filename, "accepted Ω", "application/octet-stream")).toBe(true);
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith("file_export", {
      filename,
      bytes: Array.from(new TextEncoder().encode("accepted Ω"))
    });
  });
  it("propagates native cancellation and failed I/O without announcing success", async () => {
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    vi.stubGlobal("Blob", NodeBlob);
    invoke.mockResolvedValueOnce(false).mockRejectedValueOnce(Error("ACCESS_DENIED"));
    expect(await downloadBytes("world.md", "accepted", "text/markdown")).toBe(false);
    await expect(downloadBytes("world.md", "accepted", "text/markdown")).rejects.toThrow(
      "ACCESS_DENIED"
    );
  });
  it("limits diagnostic output to explicit local operational fields", () => {
    const result = JSON.parse(localDiagnostics("desktop", 3, "2026-09-07T00:00:00.000Z"));
    expect(JSON.stringify(result)).not.toMatch(/C:|Users|seed|name|prose|process.env|path/);
    expect(result.backend).toBe("desktop");
    expect(result.projectCount).toBe(3);
  });
});
