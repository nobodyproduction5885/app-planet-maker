import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { createMapPreviewModel } from "@/lib/worldgen/mapModel";
import {
  PMWORLD_ARCHIVE_LIMITS,
  createPmWorldArchive,
  readPmWorldArchive,
  readPmWorldJson
} from "@/lib/export/archive";
import { sha256Hex } from "@/lib/export/packageEntries";
import { defaultPlanetConfig, generateWorldSummary } from "@/lib/worldgen/presets";
import { WORLD_SCHEMA_VERSION, type WorldProjectSnapshot } from "@/lib/worldgen/schema";
import { generateSpatialScaffold } from "@/lib/worldgen/spatial";
import { createInitialWorldStudioState } from "@/lib/worldstudio/validation";
import type { WorldAcceptedState } from "@/lib/worldstudio/types";

const FIXED_EXPORT = "2026-07-30T10:00:00.000Z";
const FIXED_ZIP_DATE = new Date(1980, 0, 1, 0, 0, 0);

function snapshot(seed = "archive-security"): WorldProjectSnapshot {
  const config = { ...defaultPlanetConfig, name: "Archive Δ World" };
  const map = createMapPreviewModel(config, seed);
  const accepted: WorldAcceptedState = {
    projectName: config.name,
    config,
    generation: { seed, schemaVersion: WORLD_SCHEMA_VERSION },
    summary: generateWorldSummary(config, seed),
    spatial: generateSpatialScaffold(map, 8, 8),
    assetBindings: [{ semanticKey: "terrain.land", displayName: "Land" }]
  };
  return {
    ...accepted,
    worldStudio: createInitialWorldStudioState(accepted, "2026-07-30T09:00:00.000Z")
  };
}

async function validArchive(): Promise<Uint8Array> {
  const world = snapshot();
  return createPmWorldArchive(
    world,
    createMapPreviewModel(world.config, world.generation.seed),
    {
      exportedAt: FIXED_EXPORT,
      generatorVersion: "0.1.0",
      projectId: "archive-project"
    },
    FIXED_ZIP_DATE
  );
}

function zipText(files: Record<string, string>): Uint8Array {
  return zipSync(
    Object.fromEntries(
      Object.entries(files).map(([path, contents]) => [
        path,
        [strToU8(contents), { level: 6 as const, mtime: FIXED_ZIP_DATE }]
      ])
    )
  );
}

function centralHeaderOffsets(bytes: Uint8Array): number[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const offsets: number[] = [];
  for (let offset = 0; offset <= bytes.byteLength - 46; offset += 1) {
    if (view.getUint32(offset, true) === 0x02014b50) offsets.push(offset);
  }
  return offsets;
}

async function replaceWorld(
  archive: Uint8Array,
  mutate: (world: Record<string, unknown>) => unknown
): Promise<Uint8Array> {
  const files = unzipSync(archive);
  const manifest = JSON.parse(strFromU8(files["manifest.json"]!)) as {
    entries: Array<{ path: string; byteLength: number; sha256: string }>;
  };
  const world = JSON.parse(strFromU8(files["world.json"]!)) as Record<string, unknown>;
  const nextValue = mutate(world);
  const worldBytes = strToU8(JSON.stringify(nextValue));
  files["world.json"] = worldBytes;
  const entry = manifest.entries.find((candidate) => candidate.path === "world.json")!;
  entry.byteLength = worldBytes.byteLength;
  entry.sha256 = await sha256Hex(worldBytes);
  files["manifest.json"] = strToU8(JSON.stringify(manifest));
  return zipSync(
    Object.fromEntries(
      Object.entries(files).map(([path, contents]) => [
        path,
        [contents, { level: 6 as const, mtime: FIXED_ZIP_DATE }]
      ])
    )
  );
}

describe("secure .pmworld ZIP archive", () => {
  it("produces deterministic bytes and validates a complete round trip", async () => {
    const first = await validArchive();
    const second = await validArchive();
    const imported = await readPmWorldArchive(first);

    expect(second).toEqual(first);
    expect(imported.document.project.projectName).toBe("Archive Δ World");
    expect(imported.document.spatial.grid).toMatchObject({ width: 8, height: 8 });
    expect(imported.manifest.entries.every((entry) => /^[a-f0-9]{64}$/.test(entry.sha256))).toBe(
      true
    );
    expect(imported.entries.has("schemas/pmworld.schema.json")).toBe(true);
  });

  it.each([
    ["missing manifest", { "world.json": "{}" }, "missing required member manifest.json"],
    ["missing world JSON", { "manifest.json": "{}" }, "missing required member world.json"],
    ["path traversal", { "../outside.txt": "x" }, "Unsafe"],
    ["absolute path", { "/outside.txt": "x" }, "Unsafe"],
    ["drive path", { "C:/outside.txt": "x" }, "Unsafe"],
    ["backslash path", { "map\\outside.txt": "x" }, "Unsafe"],
    ["empty path segment", { "map//outside.txt": "x" }, "Unsafe"],
    ["excessive nesting", { "a/b/c/d/e.txt": "x" }, "Unsafe"]
  ])("rejects %s before decompression", async (_name, files, message) => {
    await expect(readPmWorldArchive(zipText(files))).rejects.toThrow(message);
  });

  it("rejects duplicate required entries", async () => {
    const archive = zipText({ "world.json": "{}", "worlD.json": "{}" });
    const duplicate = Uint8Array.from(archive);
    const view = new DataView(duplicate.buffer, duplicate.byteOffset, duplicate.byteLength);
    const target = centralHeaderOffsets(duplicate).find((offset) => {
      const nameLength = view.getUint16(offset + 28, true);
      return strFromU8(duplicate.subarray(offset + 46, offset + 46 + nameLength)) === "worlD.json";
    })!;
    const localOffset = view.getUint32(target + 42, true);
    duplicate.set(strToU8("world.json"), target + 46);
    duplicate.set(strToU8("world.json"), localOffset + 30);
    await expect(readPmWorldArchive(duplicate)).rejects.toThrow("Duplicate archive member");
  });

  it("rejects duplicate manifest declarations even when member sizes and hashes match", async () => {
    const files = unzipSync(await validArchive());
    const manifest = JSON.parse(strFromU8(files["manifest.json"]!)) as {
      entries: Array<{ path: string; byteLength: number; sha256: string }>;
    };
    const worldEntry = manifest.entries.find((entry) => entry.path === "world.json")!;
    manifest.entries.push({ ...worldEntry });
    files["manifest.json"] = strToU8(JSON.stringify(manifest));

    await expect(readPmWorldArchive(zipSync(files)).then(() => "accepted")).rejects.toThrow(
      "manifest.json declares duplicate member world.json."
    );
  });

  it("rejects excessive member count and compressed archive size", async () => {
    const files = Object.fromEntries(
      Array.from({ length: PMWORLD_ARCHIVE_LIMITS.maxMembers + 1 }, (_, index) => [
        "entry-" + index + ".txt",
        "x"
      ])
    );
    await expect(readPmWorldArchive(zipText(files))).rejects.toThrow("too many members");
    await expect(
      readPmWorldArchive(new Uint8Array(PMWORLD_ARCHIVE_LIMITS.maxCompressedBytes + 1))
    ).rejects.toThrow("compressed-size limit");
  });

  it("rejects oversized members, excessive totals, and suspicious ratios from directory metadata", async () => {
    const single = zipText({ "member.txt": "x" });
    const oversized = Uint8Array.from(single);
    const oversizedView = new DataView(
      oversized.buffer,
      oversized.byteOffset,
      oversized.byteLength
    );
    const singleCentral = centralHeaderOffsets(oversized)[0]!;
    oversizedView.setUint32(singleCentral + 24, PMWORLD_ARCHIVE_LIMITS.maxMemberBytes + 1, true);
    await expect(readPmWorldArchive(oversized)).rejects.toThrow("10 MiB limit");

    const ratio = Uint8Array.from(single);
    const ratioView = new DataView(ratio.buffer, ratio.byteOffset, ratio.byteLength);
    const ratioCentral = centralHeaderOffsets(ratio)[0]!;
    ratioView.setUint32(ratioCentral + 20, 1, true);
    ratioView.setUint32(ratioCentral + 24, 1001, true);
    await expect(readPmWorldArchive(ratio)).rejects.toThrow("compression ratio");

    const total = zipText(
      Object.fromEntries(Array.from({ length: 11 }, (_, index) => ["m" + index, "x"]))
    );
    const totalView = new DataView(total.buffer, total.byteOffset, total.byteLength);
    centralHeaderOffsets(total).forEach((offset) => {
      totalView.setUint32(offset + 20, 10 * 1024 * 1024, true);
      totalView.setUint32(offset + 24, 10 * 1024 * 1024, true);
    });
    await expect(readPmWorldArchive(total)).rejects.toThrow("100 MiB");
  });

  it("rejects encrypted, symlink-like, and malformed UTF-8 members", async () => {
    const encrypted = zipText({ "world.json": "{}" });
    const encryptedView = new DataView(
      encrypted.buffer,
      encrypted.byteOffset,
      encrypted.byteLength
    );
    encryptedView.setUint16(6, encryptedView.getUint16(6, true) | 1, true);
    const encryptedCentral = centralHeaderOffsets(encrypted)[0]!;
    encryptedView.setUint16(
      encryptedCentral + 8,
      encryptedView.getUint16(encryptedCentral + 8, true) | 1,
      true
    );
    await expect(readPmWorldArchive(encrypted)).rejects.toThrow("Encrypted");

    const symlink = zipText({ "world.json": "{}" });
    const symlinkView = new DataView(symlink.buffer, symlink.byteOffset, symlink.byteLength);
    const symlinkCentral = centralHeaderOffsets(symlink)[0]!;
    symlinkView.setUint16(symlinkCentral + 4, 0x0314, true);
    symlinkView.setUint32(symlinkCentral + 38, 0xa1ff0000, true);
    await expect(readPmWorldArchive(symlink)).rejects.toThrow("Symbolic-link");

    const malformed = zipText({ "world.json": "{}" });
    malformed[centralHeaderOffsets(malformed)[0]! + 46] = 0xff;
    await expect(readPmWorldArchive(malformed)).rejects.toThrow("UTF-8");
  });

  it("rejects wrong hashes and malformed JSON without mutating a source object", async () => {
    const archive = await validArchive();
    const changedFiles = unzipSync(archive);
    const changedWorld = Uint8Array.from(changedFiles["world.json"]!);
    changedWorld[0] = changedWorld[0] === 0x7b ? 0x5b : 0x7b;
    changedFiles["world.json"] = changedWorld;
    const wrongHashArchive = zipSync(changedFiles);
    await expect(readPmWorldArchive(wrongHashArchive)).rejects.toThrow("SHA-256");

    const malformedJsonArchive = await replaceWorld(archive, () => "{");
    const files = unzipSync(malformedJsonArchive);
    files["world.json"] = strToU8("{");
    const manifest = JSON.parse(strFromU8(files["manifest.json"]!)) as {
      entries: Array<{ path: string; byteLength: number; sha256: string }>;
    };
    const entry = manifest.entries.find((candidate) => candidate.path === "world.json")!;
    entry.byteLength = 1;
    entry.sha256 = await sha256Hex("{");
    files["manifest.json"] = strToU8(JSON.stringify(manifest));
    await expect(readPmWorldArchive(zipSync(files))).rejects.toThrow("not valid JSON");
  });

  it("rejects unsupported versions and internal spatial integrity failures", async () => {
    const archive = await validArchive();
    const unsupported = await replaceWorld(archive, (world) => ({ ...world, formatVersion: 2 }));
    await expect(readPmWorldArchive(unsupported)).rejects.toThrow("failed validation");

    const duplicate = await replaceWorld(archive, (world) => {
      const copy = structuredClone(world) as {
        spatial: { regions: Array<{ id: string }>; settlements: Array<{ id: string }> };
      };
      copy.spatial.settlements[0]!.id = copy.spatial.regions[0]!.id;
      return copy;
    });
    await expect(readPmWorldArchive(duplicate)).rejects.toThrow("Duplicate spatial entity id");

    const brokenReference = await replaceWorld(archive, (world) => {
      const copy = structuredClone(world) as {
        spatial: { settlements: Array<{ regionId: string }> };
      };
      copy.spatial.settlements[0]!.regionId = "missing-region";
      return copy;
    });
    await expect(readPmWorldArchive(brokenReference)).rejects.toThrow("references missing region");

    const outOfBounds = await replaceWorld(archive, (world) => {
      const copy = structuredClone(world) as {
        spatial: { grid: { width: number; cells: Array<{ x: number }> } };
      };
      copy.spatial.grid.cells[0]!.x = copy.spatial.grid.width;
      return copy;
    });
    await expect(readPmWorldArchive(outOfBounds)).rejects.toThrow("failed validation");
  });

  it("strictly validates plain JSON and its semantic keys", async () => {
    const imported = await readPmWorldArchive(await validArchive());
    const invalid = structuredClone(imported.document);
    invalid.assetBindings[0]!.semanticKey = "Invalid Key";

    expect(() => readPmWorldJson(strToU8(JSON.stringify(invalid)))).toThrow("failed validation");
    expect(() => readPmWorldJson(strToU8("{"))).toThrow("not valid JSON");
  });
});
