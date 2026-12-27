import packageInfo from "../../../package.json";
export function localDiagnostics(
  backend: "browser" | "desktop",
  projectCount: number,
  lastSavedAt: string | null
) {
  return JSON.stringify(
    {
      appVersion: packageInfo.version,
      worldSchema: 4,
      storageSchema: 4,
      portableFormat: 1,
      backend,
      platform: backend === "desktop" ? "Windows" : "web",
      projectCount: Number.isSafeInteger(projectCount)
        ? Math.max(0, Math.min(100, projectCount))
        : 0,
      lastSavedAt:
        lastSavedAt && Number.isFinite(Date.parse(lastSavedAt))
          ? new Date(lastSavedAt).toISOString()
          : null
    },
    null,
    2
  );
}
export async function copyLocalDiagnostics(text: string) {
  await navigator.clipboard.writeText(text);
}
