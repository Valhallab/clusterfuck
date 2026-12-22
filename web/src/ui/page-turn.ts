import { useEffect } from "react";
import { drawsGlass } from "./draws-glass.ts";

type Wave = typeof import("./glass/page-wave.ts");
let wave: Wave | undefined;

/** How long a wave may take to turn the page before the page is turned without it (ms). */
const PATIENCE = 1500;
/** How long what the new page shows may take to arrive before the page turns without it (ms). */
const AHEAD = 1000;

/**
 * Turns the page behind a wave of light: a ring opens out of `from` (the key that was pressed)
 * and the new page shows inside it. `change` is what turns the page: a state update, a
 * navigation. It runs once, whatever happens: behind the wave where one can play, at once
 * everywhere else.
 *
 * `ahead` reads what the new page shows (its code, its data), so that the ring opens on a whole
 * page and not on an empty one. It is waited for, a second at most, only where a wave plays.
 *
 * Settles once the page has turned. Return the promise from the action: the key stays busy until
 * then, so nothing is sent twice while the wave gathers.
 */
async function turnPage(
  from: Element,
  change: () => void,
  ahead?: () => Promise<unknown>,
): Promise<void> {
  if (ahead && wave && "startViewTransition" in document)
    await Promise.race([
      // (Whatever it does, failing at once included, the page turns.)
      Promise.resolve()
        .then(ahead)
        .catch(() => {}),
      new Promise((late) => setTimeout(late, AHEAD)),
    ]);
  await new Promise<void>((turned, failed) => {
    let done = false;
    const turn = () => {
      if (done) return;
      done = true;
      try {
        change();
        turned();
      } catch (error) {
        failed(error);
      }
    };
    try {
      // (A key that has left the page, its window closed meanwhile, has no place to start from.)
      if (from.isConnected && wave?.play(from, turn)) {
        setTimeout(turn, PATIENCE);
        return;
      }
    } catch {
      // The wave is an ornament: the page turns without it.
    }
    turn();
  });
}

/**
 * For the screen whose main action leaves it for another page (sign in, create): returns
 * `turnPage`, to call from the action once it has succeeded, with the key that was pressed
 * (`onAction` receives it).
 *
 * The wave needs WebGL2 and view transitions, and is skipped when the person asks for reduced
 * motion; its code loads on demand while the screen is shown. Without it the page just turns.
 * Keep it for the few actions that change the whole page.
 */
export function usePageTurn(): typeof turnPage {
  useEffect(() => {
    if (!drawsGlass()) return;
    let stop = () => {};
    let left = false;
    import("./glass/page-wave.ts").then(
      (module) => {
        wave = module;
        if (!left) stop = module.warm();
      },
      () => {}, // Not downloaded: the page turns without the wave.
    );
    return () => {
      left = true;
      stop();
    };
  }, []);
  return turnPage;
}
