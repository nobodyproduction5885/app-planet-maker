import { isDesktop, nativeInvoke } from "./storage";
type NativeFile = { name: string; bytes: number[] };
function checkedFile(value: NativeFile | null): File | undefined {
  if (value === null) return undefined;
  if (
    !value ||
    typeof value.name !== "string" ||
    value.name.length > 255 ||
    !Array.isArray(value.bytes) ||
    value.bytes.length > 25 * 1024 * 1024 ||
    !value.bytes.every((b) => Number.isInteger(b) && b >= 0 && b <= 255)
  )
    throw new Error("Native file data could not be validated.");
  return new File([Uint8Array.from(value.bytes)], value.name);
}
export async function openNativeWorld(recentId?: string): Promise<File | undefined> {
  return checkedFile(
    await nativeInvoke<NativeFile | null>("file_open", { recentId: recentId ?? null })
  );
}
export async function nativeRecentFiles(): Promise<Array<{ id: string; name: string }>> {
  if (!isDesktop()) return [];
  const value = await nativeInvoke<Array<{ id: string; name: string }>>("recent_files");
  if (
    !Array.isArray(value) ||
    value.length > 10 ||
    value.some(
      (v) =>
        !v ||
        typeof v.id !== "string" ||
        !/^[a-f0-9]{64}$/.test(v.id) ||
        typeof v.name !== "string" ||
        v.name.length > 255
    )
  )
    throw Error("Recent-file data could not be validated.");
  return value;
}
export async function onNativeFile(
  handler: (file: File) => void,
  onError: () => void = () => {}
): Promise<() => void> {
  if (!isDesktop()) return () => {};
  const { listen } = await import("@tauri-apps/api/event");
  const take = () => {
    void nativeInvoke<NativeFile | null>("take_drop")
      .then((value) => {
        const file = checkedFile(value);
        if (file) handler(file);
      })
      .catch(onError);
  };
  const remove = await listen("planet-maker-file", take);
  const removeError = await listen("planet-maker-file-error", onError);
  take();
  return () => {
    remove();
    removeError();
  };
}
