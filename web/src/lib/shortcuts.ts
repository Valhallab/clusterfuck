/** Keyboard shortcuts. Single letters can be switched off in the settings (WCAG 2.1.4). */
import { useEffect, useRef } from "react";
import { createStore } from "./store.ts";

const STORED = "clusterfuck.single-keys";
function storedChoice(): boolean {
  try {
    return localStorage.getItem(STORED) !== "off";
  } catch {
    return true;
  }
}
const singleKeys = createStore(storedChoice());
export const useSingleKeys = singleKeys.use;
export function setSingleKeys(on: boolean): void {
  singleKeys.set(on);
  try {
    localStorage.setItem(STORED, on ? "on" : "off");
  } catch {
    // Storage refused: the choice holds until the page is closed.
  }
}

const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform);
/** The search shortcut as it is written on this computer's keys. */
export const searchKeys = () => (isMac() ? "⌘ K" : "Ctrl K");

/**
 * Runs an action on its key: `"mod+k"` for Ctrl K or ⌘ K, else a key alone. A key alone does
 * nothing in a field, in a menu, behind an open window, or when single keys are switched off.
 */
export function useShortcuts(actions: Readonly<Record<string, (event: KeyboardEvent) => void>>) {
  const current = useRef(actions);
  current.current = actions;
  useEffect(() => {
    const listen = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.isComposing) return;
      const mod = event.ctrlKey || event.metaKey;
      if (mod || event.altKey) {
        if (event.altKey || event.shiftKey) return;
        const action = current.current[`mod+${event.key.toLowerCase()}`];
        if (!action || document.querySelector("dialog[open]")) return;
        event.preventDefault();
        action(event);
        return;
      }
      const action = current.current[event.key.length === 1 ? event.key.toLowerCase() : event.key];
      if (!action || typing(event.target)) return;
      if (event.key.length === 1 && !singleKeys.get()) return;
      if (document.querySelector("dialog[open], [role=menu]")) return;
      // Else the letter would be typed in the field the action gives the focus to.
      if (event.key.length === 1) event.preventDefault();
      action(event);
    };
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);
}
