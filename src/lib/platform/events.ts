import { isDesktop, nativeInvoke } from "./storage";
export async function onNativeClose(handler: () => void): Promise<() => void> {
  if (!isDesktop()) return () => {};
  const { listen } = await import("@tauri-apps/api/event");
  return listen("planet-maker-close", handler);
}
export async function closeApplication(): Promise<void> {
  if (isDesktop()) await nativeInvoke("finish_close");
}
