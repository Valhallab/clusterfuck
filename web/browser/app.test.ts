import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { chromium } from "playwright-core";
import {
  type App,
  chromiumPath,
  createOwner,
  drawsGlass,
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

  test("the tab icon is the mark: a drawing, and an .ico where a browser asks for one", async () => {
    const { page, problems, close } = await open(app, "/");
    // A missing file is answered with the page itself: what comes back must be a picture.
    const icons = await page.evaluate(() => {
      const links = document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]');
      const paths = new Set([
        "/favicon.ico",
        ...[...links].map((link) => new URL(link.href).pathname),
      ]);
      return Promise.all(
        [...paths].map(async (path) => {
          const response = await fetch(path);
          const start = new Uint8Array(await response.arrayBuffer()).slice(0, 4);
          const type = response.headers.get("content-type")?.split(";")[0];
          return { path, type, start: [...start] };
        }),
      );
    });
    assert.deepEqual(icons, [
      { path: "/favicon.ico", type: "image/x-icon", start: [0, 0, 1, 0] },
      {
        path: "/favicon.svg",
        type: "image/svg+xml",
        start: [..."<svg"].map((c) => c.charCodeAt(0)),
      },
    ]);
    assert.deepEqual(await problems(), []);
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

  test("a bar of dots: whole columns lit up to its value, the accent growing to its full colour", async () => {
    const { page, problems, close } = await open(app, "/demo", {
      colorScheme: "dark",
      deviceScaleFactor: 2,
    });
    const lit = {
      "No progress": 0,
      "Barely started": 1,
      "Half done": 15,
      "Nearly done": 29,
      Complete: 30,
    };
    for (const [name, expected] of Object.entries(lit)) {
      const bar = page.getByRole("progressbar", { name });
      const picture = (await bar.screenshot()).toString("base64");
      // Read on a picture: the share of accent in each dot, 0 unlit, 1 the full colour.
      const { rows, stray, filled } = await bar.evaluate(async (element, picture) => {
        const bytes = Uint8Array.from(atob(picture), (character) => character.charCodeAt(0));
        const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const context = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D;
        context.drawImage(bitmap, 0, 0);
        const style = getComputedStyle(element);
        const size = (property: string) => Number.parseFloat(style.getPropertyValue(property));
        const colour = (token: string) => {
          const probe = element.appendChild(document.createElement("i"));
          probe.style.color = `var(${token})`;
          // Painted, then read: the browser writes a colour in the notation it was given.
          const paint = new OffscreenCanvas(1, 1).getContext(
            "2d",
          ) as OffscreenCanvasRenderingContext2D;
          paint.fillStyle = getComputedStyle(probe).color;
          paint.fillRect(0, 0, 1, 1);
          probe.remove();
          return [...paint.getImageData(0, 0, 1, 1).data].slice(0, 3);
        };
        const minus = (one: number[], other: number[]) =>
          one.map((part, index) => part - (other[index] ?? 0));
        const dot3 = (one: number[], other: number[]) =>
          one.reduce((total, part, index) => total + part * (other[index] ?? 0), 0);
        const off = colour("--dot-off");
        const range = minus(colour("--dot-accent"), off);
        const [pitch, dot] = [size("--pitch"), size("--dot")];
        const width = element.getBoundingClientRect().width;
        const scale = bitmap.width / width;
        const columns = Math.round((width + pitch - dot) / pitch);
        const at = (index: number) => Math.floor((index * pitch + dot / 2) * scale);
        const pixel = (x: number, y: number) =>
          [...context.getImageData(x, y, 1, 1).data].slice(0, 3);
        let stray = 0;
        const rows = Array.from({ length: 4 }, (_, row) =>
          Array.from({ length: columns }, (_, column) => {
            const seen = minus(pixel(at(column), at(row)), off);
            const share = dot3(seen, range) / dot3(range, range);
            // Any other colour, such as a bright tip or the panel behind, is off the line.
            const beside = minus(
              seen,
              range.map((part) => part * share),
            );
            stray = Math.max(stray, Math.hypot(...beside));
            return Math.round(share * 100) / 100;
          }),
        );
        // Between two dots, the panel shows: the same as in the corner between four of them.
        const hole = Math.floor((pitch - (pitch - dot) / 2) * scale);
        const filled = Array.from({ length: columns - 1 }, (_, column) => column).filter(
          (column) =>
            Math.hypot(
              ...minus(pixel(Math.floor(column * pitch * scale) + hole, at(0)), pixel(hole, hole)),
            ) >= 16,
        );
        return { rows, stray, filled };
      }, picture);
      const shares = rows[0] ?? [];
      const seen = `${name}: ${shares.join(" ")}`;
      for (const row of rows) assert.deepEqual(row, shares, `${name}: a column is one colour`);
      assert.deepEqual(filled, [], `${name}: the colours show between the dots`);
      assert.ok(stray < 16, `${name}: a colour that is not the accent (${stray})`);
      assert.equal(shares.length, 30, seen);
      assert.equal(shares.filter((share) => share > 0.1).length, expected, seen);
      assert.ok(
        shares.slice(expected).every((share) => share < 0.02),
        seen,
      );
      if (expected > 0) assert.ok((shares[expected - 1] ?? 0) > 0.98, seen);
      if (expected > 1) {
        assert.ok((shares[0] ?? 1) < 0.4, seen);
        for (let i = 1; i < expected; i++)
          assert.ok((shares[i] ?? 0) >= (shares[i - 1] ?? 0), seen);
      }
    }
    assert.deepEqual(await problems(), []);
    await close();
  });

  test("nothing spills out of its panel, from phone to wide screen", async () => {
    const { page, close } = await open(app, "/demo");
    for (const width of [390, 768, 900, 1024, 1180, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const spilled = await page.evaluate(() =>
        [...document.querySelectorAll("main .raised")].flatMap((panel) => {
          const edge = panel.getBoundingClientRect().right;
          return [...panel.querySelectorAll(".dot, [role=progressbar], button, input")]
            .filter((element) => element.getBoundingClientRect().right > edge)
            .map((element) => element.className);
        }),
      );
      assert.deepEqual(spilled, [], `${width} px`);
    }
    await close();
  });

  test("dots of the charts, their legend and the mark are one same square at a fractional scale", async () => {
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
        [...document.querySelectorAll(".dot-matrix > .dot, .legend > * > .dot")].map((dot) => {
          const box = dot.getBoundingClientRect();
          return [box.width, box.height].map((side) => (side * devicePixelRatio).toFixed(2));
        }),
      );
      // 8 px is 10.4 screen pixels there: left as it is, a dot is drawn 10 or 11 pixels wide.
      assert.deepEqual([...new Set(sizes.map(String))], ["10.00,10.00"]);
      // The mark, on the sign-in screen: nine dots of one size, and one gap between them.
      await page.goto(app.origin);
      await page.locator(".mark").first().waitFor();
      const mark = await page
        .locator(".mark")
        .first()
        .evaluate((tile) => {
          const dots = [...tile.querySelectorAll("b")].map((dot) => dot.getBoundingClientRect());
          const [first = new DOMRect()] = dots;
          return dots.map((dot) =>
            [dot.width, dot.height, dot.left - first.left, dot.top - first.top].map(
              (length) => Math.round(length * devicePixelRatio * 100) / 100,
            ),
          );
        });
      assert.deepEqual(
        mark,
        Array.from({ length: 9 }, (_, i) => [5, 5, (i % 3) * 8, Math.floor(i / 3) * 8]),
      );
    } finally {
      await browser.close();
    }
  });

  test("a lit dot never fades into the unlit ones, whatever the accent", async () => {
    const { page, close } = await open(app, "/demo");
    const lightness = (theme: string, accent: string) =>
      page.evaluate(
        ([theme = "", accent = ""]) => {
          document.documentElement.dataset.theme = theme;
          document.documentElement.style.setProperty("--accent", accent);
          const dot = document.querySelector(".dot-matrix > .dot-solid");
          const color = dot ? getComputedStyle(dot).backgroundColor : "";
          return Number(/^oklch\(([\d.]+)/.exec(color)?.[1]);
        },
        [theme, accent],
      );
    // Unlit dots: 0.31 on the dark theme, 0.85 on the light one.
    assert.ok((await lightness("dark", "#111111")) >= 0.59);
    assert.ok((await lightness("light", "#FFFFFF")) <= 0.65);
    await close();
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
      const name = await page.evaluate(async () => {
        const element = document.activeElement;
        if (!element || element === document.body) return "end";
        // What the focus brings out (the box and the key of a row) fades in first.
        await Promise.all(
          document
            .getAnimations()
            .filter((animation) => animation instanceof CSSTransition)
            .map((animation) => animation.finished.catch(() => undefined)),
        );
        const ring = (candidate: Element | null) => {
          const style = candidate && getComputedStyle(candidate);
          return !!style && style.outlineStyle !== "none" && style.opacity !== "0";
        };
        // A box around an input, a tick box or a row shows the ring of what is inside it.
        const boxes = [".field-box", ".check-box", ".row-edit"];
        return ring(element) || boxes.some((box) => ring(element.closest(box)))
          ? ""
          : element.outerHTML;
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
    const key = page.getByRole("button", { name: "Create the ticket" });
    if (await drawsGlass(page)) {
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
