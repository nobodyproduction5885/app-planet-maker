import { unzipSync, zipSync } from "fflate";
import {
  REQUIRED_ENTRY_PATHS,
  PMWORLD_MAX_WORLD_JSON_BYTES,
  assertSafePackagePath,
  createPmWorldPackageMembers,
  sha256Hex,
  utf8Bytes,
  type PmWorldManifest
} from "./packageEntries";
import {
  importPlainProjectJson,
  importPmWorldDocument,
  type PmWorldDocument,
  type PmWorldExportOptions,
  type PmWorldImportMetadata,
  type PmWorldMapSource,
  type PlainProjectImportResult
} from "./pmworld";
import type { WorldProjectSnapshot } from "../worldgen/schema";

export const PMWORLD_ARCHIVE_LIMITS = {
  maxCompressedBytes: 25 * 1024 * 1024,
  maxTotalUncompressedBytes: 100 * 1024 * 1024,
  maxMemberBytes: PMWORLD_MAX_WORLD_JSON_BYTES,
  maxMembers: 128,
  maxPathDepth: 4,
  maxCompressionRatio: 1000
} as const;

export const PMWORLD_MEDIA_TYPE = "application/vnd.planet-maker.world+zip";

type CentralDirectoryMember = {
  path: string;
  compressedSize: number;
  uncompressedSize: number;
};

export type PmWorldArchiveReadResult = {
  document: PmWorldDocument;
  manifest: PmWorldManifest;
  entries: ReadonlyMap<string, Uint8Array>;
  warnings: string[];
  migration: PmWorldImportMetadata;
};

export type PmWorldJsonReadResult = {
  document: PmWorldDocument;
  warnings: string[];
  migration: PmWorldImportMetadata;
};

export type PlainProjectJsonReadResult = Extract<PlainProjectImportResult, { ok: true }>;

function readUint16(view: DataView, offset: number): number {
  if (offset < 0 || offset + 2 > view.byteLength) {
    throw new Error("The .pmworld ZIP directory is truncated.");
  }
  return view.getUint16(offset, true);
}

function readUint32(view: DataView, offset: number): number {
  if (offset < 0 || offset + 4 > view.byteLength) {
    throw new Error("The .pmworld ZIP directory is truncated.");
  }
  return view.getUint32(offset, true);
}

function findEndOfCentralDirectory(view: DataView): number {
  const minimumOffset = Math.max(0, view.byteLength - 65_557);
  for (let offset = view.byteLength - 22; offset >= minimumOffset; offset -= 1) {
    if (readUint32(view, offset) === 0x06054b50) {
      const commentLength = readUint16(view, offset + 20);
      if (offset + 22 + commentLength === view.byteLength) {
        return offset;
      }
    }
  }
  throw new Error("The selected file is not a complete ZIP archive.");
}

function decodeUtf8(bytes: Uint8Array, context: string): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error(`${context} is not valid UTF-8.`);
  }
}

function inspectCentralDirectory(bytes: Uint8Array): CentralDirectoryMember[] {
  if (bytes.byteLength > PMWORLD_ARCHIVE_LIMITS.maxCompressedBytes) {
    throw new Error("The .pmworld archive exceeds the 25 MiB compressed-size limit.");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const endOffset = findEndOfCentralDirectory(view);
  const diskNumber = readUint16(view, endOffset + 4);
  const centralDisk = readUint16(view, endOffset + 6);
  const diskEntries = readUint16(view, endOffset + 8);
  const totalEntries = readUint16(view, endOffset + 10);
  const centralSize = readUint32(view, endOffset + 12);
  const centralOffset = readUint32(view, endOffset + 16);
  if (diskNumber !== 0 || centralDisk !== 0 || diskEntries !== totalEntries) {
    throw new Error("Multi-disk ZIP archives are not supported.");
  }
  if (totalEntries === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) {
    throw new Error("ZIP64 archives are not supported by the bounded .pmworld format.");
  }
  if (totalEntries > PMWORLD_ARCHIVE_LIMITS.maxMembers) {
    throw new Error("The .pmworld archive contains too many members.");
  }
  if (centralOffset + centralSize > endOffset) {
    throw new Error("The .pmworld ZIP central directory is malformed.");
  }

  const decoder = new TextDecoder("utf-8", { fatal: true });
  const seen = new Set<string>();
  const members: CentralDirectoryMember[] = [];
  let totalUncompressed = 0;
  let cursor = centralOffset;

  for (let index = 0; index < totalEntries; index += 1) {
    if (readUint32(view, cursor) !== 0x02014b50) {
      throw new Error("The .pmworld ZIP central directory contains an invalid member header.");
    }
    const versionMadeBy = readUint16(view, cursor + 4);
    const flags = readUint16(view, cursor + 8);
    const compressionMethod = readUint16(view, cursor + 10);
    const compressedSize = readUint32(view, cursor + 20);
    const uncompressedSize = readUint32(view, cursor + 24);
    const filenameLength = readUint16(view, cursor + 28);
    const extraLength = readUint16(view, cursor + 30);
    const commentLength = readUint16(view, cursor + 32);
    const externalAttributes = readUint32(view, cursor + 38);
    const localHeaderOffset = readUint32(view, cursor + 42);
    const headerLength = 46 + filenameLength + extraLength + commentLength;
    if (cursor + headerLength > centralOffset + centralSize) {
      throw new Error("The .pmworld ZIP central directory is truncated.");
    }
    if ((flags & 0x0001) !== 0 || (flags & 0x0040) !== 0) {
      throw new Error("Encrypted .pmworld archive members are not supported.");
    }
    if (compressionMethod !== 0 && compressionMethod !== 8) {
      throw new Error(`Unsupported ZIP compression method ${compressionMethod}.`);
    }

    let path: string;
    try {
      path = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + filenameLength));
    } catch {
      throw new Error("A .pmworld ZIP member path is not valid UTF-8.");
    }
    assertSafePackagePath(path);
    if (seen.has(path)) {
      throw new Error(`Duplicate archive member: ${path}`);
    }
    seen.add(path);
    const hostSystem = versionMadeBy >>> 8;
    const unixMode = (externalAttributes >>> 16) & 0xffff;
    if (hostSystem === 3 && (unixMode & 0xf000) === 0xa000) {
      throw new Error(`Symbolic-link archive members are not supported: ${path}`);
    }
    if (uncompressedSize > PMWORLD_ARCHIVE_LIMITS.maxMemberBytes) {
      throw new Error(`Archive member exceeds the 10 MiB limit: ${path}`);
    }
    totalUncompressed += uncompressedSize;
    if (totalUncompressed > PMWORLD_ARCHIVE_LIMITS.maxTotalUncompressedBytes) {
      throw new Error("The .pmworld archive exceeds the 100 MiB uncompressed-size limit.");
    }
    if (uncompressedSize > 0 && compressedSize === 0) {
      throw new Error(`Archive member has an invalid compressed length: ${path}`);
    }
    if (
      compressedSize > 0 &&
      uncompressedSize / compressedSize > PMWORLD_ARCHIVE_LIMITS.maxCompressionRatio
    ) {
      throw new Error(`Archive member has a suspicious compression ratio: ${path}`);
    }

    if (
      localHeaderOffset + 30 > centralOffset ||
      readUint32(view, localHeaderOffset) !== 0x04034b50
    ) {
      throw new Error(`Archive member has an invalid local header: ${path}`);
    }
    const localFlags = readUint16(view, localHeaderOffset + 6);
    const localMethod = readUint16(view, localHeaderOffset + 8);
    const localNameLength = readUint16(view, localHeaderOffset + 26);
    const localExtraLength = readUint16(view, localHeaderOffset + 28);
    const localNameEnd = localHeaderOffset + 30 + localNameLength;
    if (localNameEnd + localExtraLength > centralOffset) {
      throw new Error(`Archive member has a truncated local header: ${path}`);
    }
    const localPath = decodeUtf8(
      bytes.subarray(localHeaderOffset + 30, localNameEnd),
      "A local ZIP path"
    );
    if (localPath !== path || localMethod !== compressionMethod || (localFlags & 0x0041) !== 0) {
      throw new Error(`Archive member local metadata does not match its directory entry: ${path}`);
    }

    members.push({ path, compressedSize, uncompressedSize });
    cursor += headerLength;
  }

  if (cursor !== centralOffset + centralSize) {
    throw new Error("The .pmworld ZIP central-directory size is inconsistent.");
  }
  return members;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseManifest(value: unknown): PmWorldManifest {
  if (
    !isRecord(value) ||
    value.format !== "planet-maker-world-archive" ||
    value.formatVersion !== 1 ||
    value.worldFormatVersion !== 1 ||
    typeof value.exportedAt !== "string" ||
    typeof value.generatorVersion !== "string" ||
    !(typeof value.projectId === "string" || value.projectId === null) ||
    typeof value.projectName !== "string" ||
    !Array.isArray(value.requiredEntries) ||
    !Array.isArray(value.entries)
  ) {
    throw new Error("manifest.json is not a supported Planet Maker archive manifest.");
  }
  const entriesValid = value.entries.every(
    (entry) =>
      isRecord(entry) &&
      typeof entry.path === "string" &&
      typeof entry.mediaType === "string" &&
      Number.isInteger(entry.byteLength) &&
      Number(entry.byteLength) >= 0 &&
      typeof entry.sha256 === "string" &&
      /^[a-f0-9]{64}$/.test(entry.sha256) &&
      typeof entry.required === "boolean"
  );
  if (!entriesValid || !value.requiredEntries.every((path) => typeof path === "string")) {
    throw new Error("manifest.json contains invalid member metadata.");
  }
  return value as unknown as PmWorldManifest;
}

function parseJson(bytes: Uint8Array, context: string): unknown {
  const text = decodeUtf8(bytes, context);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error(`${context} is not valid JSON.`);
  }
}

export async function createPmWorldArchive(
  snapshot: WorldProjectSnapshot,
  mapSource: PmWorldMapSource,
  options: PmWorldExportOptions,
  entryDate = new Date(1980, 0, 1, 0, 0, 0)
): Promise<Uint8Array> {
  const members = await createPmWorldPackageMembers(snapshot, mapSource, options);
  if (members.entries.length > PMWORLD_ARCHIVE_LIMITS.maxMembers) {
    throw new Error("The generated .pmworld archive contains too many members.");
  }
  let total = 0;
  const files: Record<string, [Uint8Array, { level: 6; mtime: Date }]> = {};
  for (const entry of members.entries) {
    assertSafePackagePath(entry.path);
    const data = utf8Bytes(entry.contents);
    if (data.byteLength > PMWORLD_ARCHIVE_LIMITS.maxMemberBytes) {
      throw new Error(`Generated archive member exceeds the 10 MiB limit: ${entry.path}`);
    }
    total += data.byteLength;
    if (total > PMWORLD_ARCHIVE_LIMITS.maxTotalUncompressedBytes) {
      throw new Error("The generated archive exceeds the 100 MiB uncompressed-size limit.");
    }
    files[entry.path] = [data, { level: 6, mtime: entryDate }];
  }
  const archive = zipSync(files, { level: 6 });
  inspectCentralDirectory(archive);
  return archive;
}

export async function readPmWorldArchive(bytes: Uint8Array): Promise<PmWorldArchiveReadResult> {
  const members = inspectCentralDirectory(bytes);
  const memberPaths = new Set(members.map((member) => member.path));
  for (const required of REQUIRED_ENTRY_PATHS) {
    if (!memberPaths.has(required)) {
      throw new Error(`The .pmworld archive is missing required member ${required}.`);
    }
  }

  let unzipped: Record<string, Uint8Array>;
  try {
    unzipped = unzipSync(bytes);
  } catch {
    throw new Error("The .pmworld archive could not be decompressed safely.");
  }
  const entries = new Map(Object.entries(unzipped));
  const manifestBytes = entries.get("manifest.json");
  const worldBytes = entries.get("world.json");
  if (!manifestBytes || !worldBytes) {
    throw new Error("The .pmworld archive is missing manifest.json or world.json.");
  }
  const manifest = parseManifest(parseJson(manifestBytes, "manifest.json"));
  const declaredPaths = new Set<string>();
  for (const entry of manifest.entries) {
    assertSafePackagePath(entry.path);
    if (declaredPaths.has(entry.path)) {
      throw new Error(`manifest.json declares duplicate member ${entry.path}.`);
    }
    declaredPaths.add(entry.path);
    const contents = entries.get(entry.path);
    if (!contents) {
      throw new Error(`manifest.json references missing member ${entry.path}.`);
    }
    if (contents.byteLength !== entry.byteLength) {
      throw new Error(`Member size does not match manifest.json: ${entry.path}.`);
    }
    if ((await sha256Hex(contents)) !== entry.sha256) {
      throw new Error(`Member SHA-256 does not match manifest.json: ${entry.path}.`);
    }
  }
  const undeclared = [...entries.keys()].filter(
    (path) => path !== "manifest.json" && !declaredPaths.has(path)
  );
  if (undeclared.length > 0) {
    throw new Error(
      `Archive contains members not declared in manifest.json: ${undeclared.join(", ")}.`
    );
  }
  for (const required of REQUIRED_ENTRY_PATHS) {
    if (!manifest.requiredEntries.includes(required)) {
      throw new Error(`manifest.json does not mark ${required} as required.`);
    }
  }

  const documentValue = parseJson(worldBytes, "world.json");
  if (!isRecord(documentValue) || documentValue.exportedAt !== manifest.exportedAt) {
    throw new Error("manifest.json and world.json export timestamps do not match.");
  }
  const imported = importPmWorldDocument(documentValue);
  if (!imported.ok) {
    throw new Error("world.json failed validation: " + imported.errors.join(" "));
  }

  return {
    document: imported.document,
    manifest,
    entries,
    warnings: imported.warnings,
    migration: imported.metadata
  };
}

export function readPmWorldJsonWithMetadata(bytes: Uint8Array): PmWorldJsonReadResult {
  if (bytes.byteLength > PMWORLD_ARCHIVE_LIMITS.maxMemberBytes) {
    throw new Error("The selected world JSON exceeds the 10 MiB limit.");
  }
  const value = parseJson(bytes, "world.json");
  const imported = importPmWorldDocument(value);
  if (!imported.ok) {
    throw new Error("world.json failed validation: " + imported.errors.join(" "));
  }
  return {
    document: imported.document,
    warnings: imported.warnings,
    migration: imported.metadata
  };
}

export function readPmWorldJson(bytes: Uint8Array): PmWorldDocument {
  return readPmWorldJsonWithMetadata(bytes).document;
}

export function readPlainProjectJson(bytes: Uint8Array): PlainProjectJsonReadResult {
  if (bytes.byteLength > PMWORLD_ARCHIVE_LIMITS.maxMemberBytes) {
    throw new Error("The selected project JSON exceeds the 10 MiB limit.");
  }
  const value = parseJson(bytes, "project.json");
  const imported = importPlainProjectJson(value);
  if (!imported.ok) {
    throw new Error("project.json failed validation: " + imported.errors.join(" "));
  }
  return imported;
}
