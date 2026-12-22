/**
 * npm run hero: draws docs/hero.png, the picture of the README. One screen, the overview filled
 * with the demonstration, cut along a diagonal: the dark theme on one side, the light one on the
 * other. Needs a Chromium on the machine, like the browser tests.
 *
 * It works on a database of its own, in a temporary folder: it never opens the one of the server.
 */
import { join } from "node:path";
import { openDb } from "../../server/src/db/db.ts";
import { seedDemo } from "../../server/src/demo/seed.ts";
import { PEOPLE } from "../../server/src/demo/world.ts";
import { DEFAULT_ACCENT } from "../src/styles/accent.ts";
import { type App, createOwner, type Owner, open, ROOT, skip, startApp } from "./support.ts";

/** The screen, in CSS pixels: as tall as its content, small enough to be read in a README. */
const SCREEN = { width: 1100, height: 824 };
/**
 * A README shows the picture some 840 px wide. Of the scales tried, this is the one browsers shrink
 * best on every screen: at 2 or 3, the dots of the progress bars run into each other on some.
 */
const SCALE = 2.6;
/** Where the cut meets the top and the bottom: through the middle of the screen, beside its texts. */
const CUT = { top: 425, bottom: 675 };
/** Transparent edge that leaves room for the shadow. */
const EDGE = 24;

const TARGET = join(ROOT, "docs/hero.png");

async function capture(app: App, owner: Owner, colorScheme: "dark" | "light"): Promise<string> {
  const { page, problems, close } = await open(app, "/", {
    ...owner.signedIn,
    viewport: SCREEN,
    deviceScaleFactor: SCALE,
    colorScheme,
  });
  await page.getByText(PEOPLE.playtest.name).first().waitFor();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const png = await page.screenshot({ animations: "disabled" });
  const seen = await problems();
  if (seen.length) throw new Error(seen.join("\n"));
  await close();
  return `data:image/png;base64,${png.toString("base64")}`;
}

/** Both captures on top of each other, the light one clipped along the cut. */
const composition = (dark: string, light: string) => {
  const { width, height } = SCREEN;
  const { top, bottom } = CUT;
  return `<!doctype html>
<style>
  body { margin: 0; padding: ${EDGE}px; width: ${width}px; }
  .screen { position: relative; height: ${height}px; border-radius: 16px; overflow: hidden;
    box-shadow: 0 0 0 1px #8a8d9666, 0 6px 18px #0000003d; }
  img, svg { position: absolute; inset: 0; width: 100%; height: 100%; }
  .light { clip-path: polygon(${top}px 0, 100% 0, 100% 100%, ${bottom}px 100%); }
</style>
<div class="screen">
  <img src="${dark}"><img class="light" src="${light}">
  <svg viewBox="0 0 ${width} ${height}"><path d="M${top} 0L${bottom} ${height}" stroke="${DEFAULT_ACCENT}" stroke-width="2"/></svg>
</div>`;
};

if (skip) {
  console.error(`The picture cannot be drawn: ${skip}.`);
  process.exit(1);
}
const app = await startApp((path) => {
  const db = openDb(path);
  seedDemo(db);
  db.close();
});
try {
  const owner = await createOwner(app, PEOPLE.camille.name);
  const dark = await capture(app, owner, "dark");
  const light = await capture(app, owner, "light");
  const page = await app.browser.newPage({
    viewport: { width: SCREEN.width + 2 * EDGE, height: SCREEN.height + 2 * EDGE },
    deviceScaleFactor: SCALE,
  });
  await page.setContent(composition(dark, light), { waitUntil: "load" });
  const png = await page.screenshot({ path: TARGET, omitBackground: true });
  console.log(`${TARGET}: ${Math.round(png.length / 1000)} kB`);
} finally {
  await app.stop();
}
