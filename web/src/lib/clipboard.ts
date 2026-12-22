import type { T } from "./errors.ts";
import { notify } from "./notices.ts";

/** Copies a text; false when the browser refuses (the text is then selected by hand). */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Copies the address of a page of the application, and says whether it is done. */
export async function copyLink(t: T, path: string): Promise<void> {
  notify(
    (await copyText(window.location.origin + path))
      ? { tone: "done", text: t("copy.link") }
      : { tone: "problem", text: t("copy.refused") },
  );
}

/** Saves a text as a file, without any request. */
export function saveText(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
