export function safeExportFilename(value: string): string {
  const normalized = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);

  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(normalized)) return "world-" + normalized;
  return normalized || "world";
}

export async function downloadBytes(
  filename: string,
  contents: BlobPart,
  mediaType: string
): Promise<boolean> {
  if (isDesktop()) {
    const bytes = Array.from(
      new Uint8Array(await new Blob([contents], { type: mediaType }).arrayBuffer())
    );
    return nativeInvoke<boolean>("file_export", { filename, bytes });
  }
  const blob = new Blob([contents], { type: mediaType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
  return true;
}

export async function downloadPmWorldArchive(
  snapshot: WorldProjectSnapshot,
  mapSource: PmWorldMapSource,
  options: PmWorldExportOptions
): Promise<string | null> {
  const filename = `${safeExportFilename(snapshot.projectName)}.pmworld`;
  const archive = await createPmWorldArchive(snapshot, mapSource, options);
  if (!(await downloadBytes(filename, Uint8Array.from(archive).buffer, PMWORLD_MEDIA_TYPE)))
    return null;
  return filename;
}
import { createPmWorldArchive, PMWORLD_MEDIA_TYPE } from "./archive";
import type { PmWorldExportOptions, PmWorldMapSource } from "./pmworld";
import type { WorldProjectSnapshot } from "../worldgen/schema";

import { isDesktop, nativeInvoke } from "../platform/storage";
