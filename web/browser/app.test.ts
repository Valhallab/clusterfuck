import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { chromium } from "playwright-core";
import {
  type App,
  chromiumPath,
  createOwner,
  type Owner,
  open,
  PHONE,
  skip,
  smallTargets,
  spill,
  startApp,
} from "./support.ts";

describe("the application in a browser", { skip }, () => {
  let app: App;
  let owner: Owner;
  before(async () => {
    app = await startApp();
    owner = await createOwner(app);
  });
  after(() => app?.stop());

  test("first display: nothing from another origin, no error, the demonstration not loaded", async () => {
    const { page, requests, problems, close } = await open(app, "/");
    await page.getByRole("heading", { name: "Sign in" }).waitFor();
    assert.deepEqual(await problems(), []);
    assert.ok(requests.length > 0);
    for (const url of requests) assert.ok(url.startsWith(app.origin), url);
    assert.deepEqual(
      requests.filter((url) => /demo|glass-key.*vendor|markdown|settings/.test(url)),
      [],
    );
    assert.equal(await page.locator("html").getAttribute("lang"), "en");
    await close();
  });

  test("every overlay opens within the content security policy", async () => {
    const { page, requests, problems, close } = await open(app, "/demo");
    for (const url of requests) assert.ok(url.startsWith(app.origin), url);

    await page.getByRole("button", { name: "Actions" }).click();
    const menu = page.getByRole("menu");
    await menu.waitFor();
    assert.ok((await menu.getByRole("menuitem").count()) >= 3);
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "detached" });

    await page.locator("#menus").getByRole("button", { name: "Priority" }).click();
    await page.getByRole("menuitemradio", { name: "Urgent" }).waitFor();
    await page.keyboard.press("Escape");

    await page.getByRole("button", { name: "Edit" }).hover();
    await page.getByRole("tooltip").waitFor();

    const opener = page.getByRole("button", { name: "Open the window" });
    await opener.click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    assert.ok(await dialog.evaluate((element) => element.contains(document.activeElement)));
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.ok(await opener.evaluate((element) => element === document.activeElement));

    assert.deepEqual(await problems(), []);
    await close();
  });

  test("theme, accent and language change at once and survive a reload", async () => {
    const { page, problems, close } = await open(app, "/demo", { colorScheme: "light" });
    const root = page.locator("html");
    const desk = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    assert.equal(await root.getAttribute("data-theme"), "light");
    const light = await desk();

    await page.getByRole("radio", { name: "Dark" }).click();
    assert.equal(await root.getAttribute("data-theme"), "dark");
    assert.notEqual(await desk(), light);

    await page.getByRole("radio", { name: "Violet" }).click();
    const accent = () =>
      page.evaluate(() => document.documentElement.style.getPropertyValue("--accent"));
    assert.equal((await accent()).toUpperCase(), "#8E7CFF");

    await page.getByRole("radio", { name: "Français" }).click();
    assert.equal(await root.getAttribute("lang"), "fr");
    await page.getByRole("heading", { name: "Démonstration" }).waitFor();

    // The saved choices are applied by the boot script, before the application starts.
    await page.route("**/assets/*.js", (route) => route.abort());
    await page.reload({ waitUntil: "domcontentloaded" });
    assert.equal(await root.getAttribute("data-theme"), "dark");
    assert.equal(await root.getAttribute("lang"), "fr");
    assert.equal((await accent()).toUpperCase(), "#8E7CFF");
    await page.unroute("**/assets/*.js");

    assert.deepEqual(
      (await problems()).filter((problem) => !/ERR_FAILED/.test(problem)),
      [],
    );
    await close();
  });

  test("nothing spills out of its panel, from phone to wide screen", async () => {
    const { page, close } = await open(app, "/demo");
    for (const width of [390, 768, 900, 1024, 1180, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const spilled = await page.evaluate(() =>
        [...document.querySelectorAll("main .raised")].flatMap((panel) => {
          const edge = panel.getBoundingClientRect().right;
          return [...panel.querySelectorAll(".dot, [role=progressbar] > i, button, input")]
            .filter((element) => element.getBoundingClientRect().right > edge)
            .map((element) => element.className);
        }),
      );
      assert.deepEqual(spilled, [], `${width} px`);
    }
    await close();
  });

  test("chart dots are one same square on a screen at a fractional scale", async () => {
    // The scale of a real screen, where the page is laid out in screen pixels: an emulated one
    // only stretches the picture.
    const browser = await chromium.launch({
      executablePath: chromiumPath,
      args: ["--force-device-scale-factor=1.3", "--window-size=1280,800"],
    });
    try {
      const page = await (await browser.newContext({ viewport: null })).newPage();
      await page.goto(`${app.origin}/demo`);
      await page.locator(".dot-matrix > .dot").first().waitFor();
      const sizes = await page.evaluate(() =>
        [...document.querySelectorAll(".dot-matrix > .dot")].map((dot) => {
          const box = dot.getBoundingClientRect();
          return [box.width, box.height].map((side) => (side * devicePixelRatio).toFixed(2));
        }),
      );
      // 8 px is 10.4 screen pixels there: left as it is, a dot is drawn 10 or 11 pixels wide.
      assert.deepEqual([...new Set(sizes.map(String))], ["10.00,10.00"]);
    } finally {
      await browser.close();
    }
  });

  test("a pressed key looks pressed", async () => {
    const { page, close } = await open(app, "/demo");
    for (const name of ["Open", "New ticket"]) {
      const key = page.locator("#keys").getByRole("button", { name }).first();
      const shadow = () => key.evaluate((element) => getComputedStyle(element).boxShadow);
      const rest = await shadow();
      await key.hover();
      await page.mouse.down();
      await page.waitForTimeout(200);
      assert.notEqual(await shadow(), rest, name);
      await page.mouse.up();
    }
    await close();
  });

  test("the system theme is followed until a choice is made", async () => {
    const { page, close } = await open(app, "/demo", { colorScheme: "dark" });
    assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
    await page.emulateMedia({ colorScheme: "light" });
    await page.waitForFunction(() => document.documentElement.dataset.theme === "light");
    await close();
  });

  test("keyboard: skip link, a visible focus on every control, the focus follows the screen", async () => {
    const { page, close } = await open(app, "/demo");
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to content" });
    assert.ok(((await skip.boundingBox())?.y ?? -1) >= 0);
    const unseen: string[] = [];
    for (let stop = 0; stop < 200; stop++) {
      const name = await page.evaluate(() => {
        const element = document.activeElement;
        if (!element || element === document.body) return "end";
        const ring = (candidate: Element | null) =>
          !!candidate && getComputedStyle(candidate).outlineStyle !== "none";
        return ring(element) || ring(element.closest(".field-box")) ? "" : element.outerHTML;
      });
      if (name === "end") break;
      if (name) unseen.push(name.slice(0, 120));
      await page.keyboard.press("Tab");
    }
    assert.deepEqual(unseen, []);
    await close();

    const signedIn = await open(app, "/", owner.signedIn);
    await signedIn.page.getByRole("link", { name: "Tickets" }).first().click();
    await signedIn.page.waitForFunction(() => document.activeElement?.id === "main");
    await signedIn.close();
  });

  test("main action key: glass on demand, the plain key with reduced motion", async () => {
    const calm = await open(app, "/demo", { reducedMotion: "reduce" });
    const plain = calm.page.getByRole("button", { name: "Create the ticket" });
    await plain.waitFor();
    assert.equal(await plain.locator("canvas").count(), 0);
    assert.deepEqual(
      calm.requests.filter((url) => /glass/.test(url)),
      [],
    );
    await plain.click();
    await calm.page.getByRole("status").filter({ hasText: "Ticket created" }).waitFor();
    assert.deepEqual(await calm.problems(), []);
    await calm.close();

    const { page, requests, problems, close } = await open(app, "/demo");
    const drawsGlass = await page.evaluate(
      () => document.createElement("canvas").getContext("webgl2") !== null,
    );
    const key = page.getByRole("button", { name: "Create the ticket" });
    if (drawsGlass) {
      await key.locator("canvas").first().waitFor({ state: "attached" });
      assert.ok(requests.some((url) => /glass-key.*\.js$/.test(url)));
      assert.ok(requests.some((url) => /glass-key.*\.css$/.test(url)));
    }
    await key.focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.querySelector('button[aria-busy="true"]') !== null);
    await page.getByRole("status").filter({ hasText: "Ticket created" }).waitFor();
    assert.deepEqual(await problems(), []);
    await close();
  });

  test("phone: tab bar instead of the sidebar, no sideways scroll, 44 px touch targets", async () => {
    const { page, problems, close } = await open(app, "/demo", PHONE);
    const tabs = page.getByRole("navigation").last().getByRole("link");
    assert.equal(await tabs.count(), 5);
    assert.ok(await tabs.first().isVisible());
    assert.equal(await page.locator("aside").isVisible(), false);
    assert.equal(await spill(page), 0);
    assert.deepEqual(await smallTargets(page), []);

    // The finger reaches the control itself, not the enlarged area of something around it.
    const covered = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("main button:not(:disabled)")]
        .filter((button) => {
          button.scrollIntoView({ block: "center" });
          const { x, y, width, height } = button.getBoundingClientRect();
          if (width === 0) return false;
          return !button.contains(document.elementFromPoint(x + width / 2, y + height / 2));
        })
        .map((button) => button.textContent),
    );
    assert.deepEqual(covered, []);
    assert.deepEqual(await problems(), []);
    await close();
  });
});
