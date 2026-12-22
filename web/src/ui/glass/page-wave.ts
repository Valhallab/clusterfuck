// The wave that turns the page. Loaded on demand, with its style sheet, only by browsers that can
// draw it: see `../page-turn.ts`.
import "./page-wave.css";
import { flushSync } from "react-dom";
import { type SweepWave, sweepFrom, sweepPage, warmSweep } from "./vendor/glass-sweep.ts";

// Where the wave bends the page it shows a picture of it, drawn by the library: flat, without
// shadows, icons or what is typed in a field. So it is kept to the ring itself.
/** The page is not drawn in towards the key first: the whole screen would be that picture. */
const RING: SweepWave = { pull: 0 };
/** Out of a window the ring leaves at once: gathering, it would show the page around the key without the window's scrim. */
const AT_ONCE: SweepWave = { ...RING, anticipation: 0, inhale: 0, gatherGlow: 0, gatherDots: 0 };

/**
 * Plays the wave out of `from`, with `change` behind it. `false` when no wave can play here
 * (no view transitions, a hidden page, a wave already on the screen): `change` is not called then.
 */
export function play(from: Element, change: () => void): boolean {
  return sweepPage({
    ...sweepFrom(from, "center"),
    tune: { wave: from.closest("dialog") ? AT_ONCE : RING },
    work: Promise.resolve(),
    change() {
      flushSync(change);
      heldUntil = performance.now() + HELD;
      return settled();
    },
  });
}

/**
 * The new page is there: nothing has been added to it or taken from it for `QUIET` ms. The wave
 * pictures the page then, and the browser shows nothing new meanwhile, so the wait has an end
 * (`MOST`, under the 200 ms after which the wave gives up on turning the page itself).
 */
const QUIET = 40;
const MOST = 140;
function settled(): Promise<void> {
  return new Promise((done) => {
    const end = () => {
      watcher.disconnect();
      clearTimeout(quiet);
      clearTimeout(most);
      done();
    };
    let quiet = setTimeout(end, QUIET);
    const most = setTimeout(end, MOST);
    const watcher = new MutationObserver(() => {
      clearTimeout(quiet);
      quiet = setTimeout(end, QUIET);
    });
    watcher.observe(document.body, { childList: true, subtree: true });
  });
}

// While the page turns, the screen is not the page. First the browser holds the last frame of the
// old page while the wave's pictures are made (`HELD`), then it shows those pictures, and gives a
// press on them to the root element. Either way the press was meant for the old page, where the
// new one has something else. The wave ends at it (the library's doing) and the press goes no
// further: the library would hand its click on to the new page.
/** How long the old page's last frame may stay up once the page has changed (ms): `MOST`, and the frames the pictures take to come up. */
const HELD = 300;
let heldUntil = 0;
/** The press under way fell on a page that was turning. */
let onPicture = false;
addEventListener(
  "pointerdown",
  ({ isPrimary, target }) => {
    if (!isPrimary) return;
    const root = document.documentElement;
    onPicture =
      root.hasAttribute("data-sweep") && (target === root || performance.now() < heldUntil);
  },
  true,
);
addEventListener(
  "click",
  (event) => {
    // (`detail` 0: a click from the keyboard or from a script, not the one of that press.)
    if (!onPicture || event.detail === 0) return;
    onPicture = false;
    event.stopImmediatePropagation();
    event.preventDefault();
  },
  true,
);

/** Builds what the first wave needs while the page is idle. Returns what stops it. */
export const warm = (): (() => void) => warmSweep(undefined, "center");
