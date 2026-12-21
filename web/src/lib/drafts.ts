/**
 * Texts being written, kept while the page is open: leaving a ticket, closing a window by mistake
 * or signing in again does not lose them. Memory only: nothing is written on the device.
 */
import { useCallback, useState } from "react";

const drafts = new Map<string, unknown>();

/** Like `useState`, remembered under `key` until `clear()`. */
export function useDraft<T>(key: string, initial: T) {
  const [state, setState] = useState<{ key: string; value: T }>(() => ({
    key,
    value: (drafts.get(key) as T | undefined) ?? initial,
  }));
  // Another key (another ticket): its own draft, from the same render.
  const value = state.key === key ? state.value : ((drafts.get(key) as T | undefined) ?? initial);
  const set = useCallback(
    (next: T) => {
      drafts.set(key, next);
      setState({ key, value: next });
    },
    [key],
  );
  const clear = useCallback(() => {
    drafts.delete(key);
    setState({ key, value: initial });
  }, [key, initial]);
  return [value, set, clear] as const;
}

export const forgetDrafts = () => drafts.clear();
