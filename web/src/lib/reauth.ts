/**
 * Sensitive actions: when the server asks who is there again, a window opens
 * (`screens/confirm-identity.tsx`), then the request is sent again by itself.
 */
import { onIdentityAsked } from "./api.ts";
import { Canceled } from "./errors.ts";
import { createStore } from "./store.ts";

const asked = createStore<{ done: () => void; cancel: () => void } | null>(null);

let leftAt = 0;

onIdentityAsked(
  (sentAt) =>
    new Promise<void>((resolve, reject) => {
      // Its screen was left before the server answered.
      if (sentAt < leftAt) return reject(new Canceled());
      asked.get()?.cancel();
      asked.set({
        done: () => {
          asked.set(null);
          resolve();
        },
        cancel: () => {
          asked.set(null);
          reject(new Canceled());
        },
      });
    }),
);

/** Gives up the actions that wait or may ask, when what started them leaves the screen. */
export function cancelIdentityRequest(): void {
  leftAt = performance.now();
  asked.get()?.cancel();
}

/** The confirmation being asked, for the window that shows it. */
export const useIdentityRequest = asked.use;
