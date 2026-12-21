/** Short messages at the edge of the screen: what was done, or what the server refused. */
import { createStore } from "./store.ts";

export type Notice = {
  id: number;
  tone: "done" | "problem";
  text: string;
  /** A link at the end ("Open"). */
  link?: { to: string; label: string };
};

const notices = createStore<readonly Notice[]>([]);
let last = 0;

export const dismiss = (id: number) =>
  notices.set(notices.get().filter((notice) => notice.id !== id));

/** Shows a message. A refusal stays until it is closed; the rest leaves after a few seconds. */
export function notify(notice: Omit<Notice, "id">): void {
  const id = ++last;
  // The same refusal twice (a second try) replaces the first.
  const others = notices.get().filter((other) => other.text !== notice.text);
  notices.set([...others.slice(-2), { id, ...notice }]);
  if (notice.tone === "done") setTimeout(() => dismiss(id), 6_000);
}

export const useNotices = notices.use;
