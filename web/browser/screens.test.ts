import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type { Request } from "playwright-core";
import type { ProjectDetail } from "#shared/projects.ts";
import { seed } from "./seed.ts";
import {
  type App,
  createOwner,
  drawsGlass,
  type Owner,
  open,
  PHONE,
  patched,
  skip,
  smallTargets,
  spill,
  startApp,
  watchWave,
  waveSeen,
} from "./support.ts";

describe("the screens of a signed-in person", { skip }, () => {
  let app: App;
  let owner: Owner;
  let data: Awaited<ReturnType<typeof seed>>;
  before(async () => {
    app = await startApp();
    owner = await createOwner(app);
    data = await seed(app, owner);
  });
  after(() => app?.stop());

  test("overview: one read, a question answered in one press", async () => {
    const { page, requests, problems, close } = await open(app, "/", owner.signedIn);
    await page.getByRole("heading", { name: "Overview" }).waitFor();
    assert.equal(requests.filter((url) => url.includes("/api/v1/overview")).length, 1);
    await page.getByRole("img", { name: /Last 30 days: 1 tickets closed, 4 opened/ }).waitFor();
    await page.getByRole("radio", { name: "90 days" }).click();
    await page.getByRole("img", { name: /Last 90 days/ }).waitFor();
    assert.match(page.url(), /\?days=90$/);
    assert.equal(requests.filter((url) => url.includes("/api/v1/overview")).length, 1);

    // The agent, in the sidebar and in the panel, under the name of its session.
    await page.getByText("Menu fix").first().waitFor();
    await page.getByRole("button", { name: "Yes, today" }).click();
    await page.getByText("Answer sent on NV-1").waitFor();
    await page.getByRole("button", { name: "Yes, today" }).waitFor({ state: "detached" });
    assert.match(page.url(), /\/\?days=90$/);
    const answered = await owner.call<{ items: { answer: { choice: string } }[] }>(
      "GET",
      "/api/v1/requests?state=answered",
    );
    assert.equal(answered.items[0]?.answer.choice, "Yes, today");
    assert.deepEqual(await problems(), []);
    await close();
  });

  test("for you: a free answer, then the list of what was answered", async () => {
    const { page, problems, close } = await open(app, "/inbox", owner.signedIn);
    await page.getByRole("button", { name: "Answer" }).click();
    await page.keyboard.type("French, then English.");
    await page.keyboard.press("Control+Enter");
    await page.getByText("Nothing is waiting for you").waitFor();
    await page.getByText("French, then English.").waitFor();
    await page.getByText("Yes, today").waitFor();
    assert.deepEqual(await problems(), []);
    await close();
  });

  test("tickets: filters live in the address, the keyboard moves and opens", async () => {
    const { page, problems, close } = await open(app, "/tickets", owner.signedIn);
    const rows = page.locator("a[data-ticket]");
    await rows.first().waitFor();
    assert.equal(await rows.count(), 3);

    await page.keyboard.press("/");
    await page.keyboard.type("menu");
    await page.waitForURL(/\?text=menu$/);
    await page.waitForFunction(() => document.querySelectorAll("a[data-ticket]").length === 1);
    await page.getByRole("button", { name: "Clear the filters" }).click();
    await page.waitForFunction(() => document.querySelectorAll("a[data-ticket]").length === 3);
    assert.equal(new URL(page.url()).search, "");

    await page.getByRole("button", { name: "Status" }).click();
    await page.getByRole("menuitem", { name: "All statuses" }).click();
    await page.waitForURL(/\?state=all$/);
    await page.waitForFunction(() => document.querySelectorAll("a[data-ticket]").length === 4);
    await page.getByRole("button", { name: "Label" }).click();
    await page.getByRole("menuitemcheckbox", { name: "Bug" }).click();
    await page.keyboard.press("Escape");
    await page.waitForURL(/\?state=all&label=Bug$/);
    await page.reload();
    await rows.first().waitFor();
    assert.equal(await rows.count(), 1);

    await page.getByRole("link", { name: "Nova Lab" }).click();
    await page.getByRole("heading", { name: "Nova Lab" }).waitFor();
    assert.equal(
      await page.getByRole("link", { name: "Nova Lab" }).getAttribute("aria-current"),
      "page",
    );
    assert.equal(
      await page.locator('a[href="/tickets?space=NV"]').getAttribute("aria-current"),
      null,
    );

    await page.goto(`${app.origin}/tickets`);
    await rows.first().waitFor();
    await page.keyboard.press("j");
    await page.keyboard.press("j");
    assert.ok(await rows.nth(1).evaluate((row) => row === document.activeElement));
    const title = "Translate the sign-in page";
    await page.keyboard.press("Enter");
    await page.getByRole("heading", { name: title }).waitFor();
    // Back: the same list, on the same row.
    await page.goBack();
    await rows.first().waitFor();
    await page.waitForFunction(() => document.activeElement?.matches('a[href="/tickets/NV-2"]'));
    assert.deepEqual(await problems(), []);
    await close();
  });

  test("a ticket created from the keyboard, then found by the search", async (t) => {
    const { page, problems, close } = await open(app, "/tickets?space=LAB", owner.signedIn);
    await page.locator("a[data-ticket]").first().waitFor();
    await page.keyboard.press("c");
    const dialog = page.getByRole("dialog", { name: "New ticket" });
    await dialog.waitFor();
    await page.keyboard.press("Enter");
    await dialog.getByText("Enter a title.").waitFor();
    await page.keyboard.type("Draw the icon");
    // Closed by mistake: the text is still there.
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    await page.keyboard.press("c");
    assert.equal(await dialog.getByLabel("Title").inputValue(), "Draw the icon");
    // A menu inside the window works with the mouse and the keyboard.
    await dialog.getByRole("button", { name: "Status" }).click();
    await page.getByRole("menuitemradio", { name: "To do" }).click();
    await watchWave(page);
    const glass = await drawsGlass(page);
    // Where a ticket of the list is, behind the window.
    const row = await page.locator("a[data-ticket]").first().boundingBox();
    assert.ok(row);
    const at = { x: row.x + row.width / 2, y: row.y + row.height / 2 };
    // Looked for from here on: on a slow machine without a graphics card, the message has come and
    // gone (it stays six seconds) by the time the wave and the press below are over.
    const created = page.getByText("LAB-2 created").waitFor();
    created.catch(() => {}); // (Awaited below: a failure before that is the one to report.)
    await dialog.getByRole("button", { name: "Create the ticket" }).click();
    if (glass) {
      // A press while the page turns falls on a picture of the old page (the root element takes
      // it). It is not meant for what the new page has there: it goes nowhere, and the page is
      // not left for the ticket under the pointer.
      await page.waitForFunction(
        ({ x, y }) => document.elementFromPoint(x, y) === document.documentElement,
        at,
        { polling: 20 },
      );
      const onPicture = page.evaluate(
        () =>
          new Promise<boolean>((pressed) => {
            addEventListener(
              "pointerdown",
              ({ target }) => pressed(target === document.documentElement),
              { capture: true, once: true },
            );
          }),
      );
      // (Held as a finger holds it: the wave has ended by the time the press does.)
      await page.mouse.move(at.x, at.y);
      await page.mouse.down();
      await page.waitForTimeout(120);
      await page.mouse.up();
      await page.waitForTimeout(300);
      if (await onPicture) assert.match(page.url(), /\/tickets\?space=LAB$/);
      else {
        t.diagnostic("the wave was over before the press: too slow a machine to check it");
        // The press then did what a press does: it opened the ticket under it.
        if (!page.url().endsWith("/tickets?space=LAB")) await page.goBack();
      }
    }
    await created;
    await page.getByRole("link", { name: "Draw the icon" }).waitFor();
    // A wave turned the page, and the next key is not kept waiting for it to end.
    assert.equal(await waveSeen(page), glass);

    await page.keyboard.press("Control+k");
    const search = page.getByRole("dialog", { name: "Search" });
    await search.waitFor();
    // More results than a low window shows: the results scroll, and nothing else. The window
    // itself does not, and the field stays in sight when the keyboard goes to the last result.
    await page.setViewportSize({ width: 1280, height: 320 });
    await page.keyboard.type("t");
    await page.getByRole("option").nth(3).waitFor();
    await page.keyboard.press("ArrowUp");
    const seen = await search.evaluate((dialog) => {
      const field = dialog.querySelector("input")?.getBoundingClientRect();
      const chosen = dialog.querySelector('[aria-selected="true"]');
      const box = chosen?.getBoundingClientRect();
      return {
        window: dialog.scrollHeight - dialog.clientHeight,
        scrolled: [...dialog.querySelectorAll("*")].filter((part) => part.scrollTop > 0).length,
        field: field ? field.top >= 0 && field.bottom <= innerHeight : false,
        chosen: field && box ? box.top >= field.bottom && box.bottom <= innerHeight : false,
        // The chosen result is the last one, and it shows: a background of its own.
        last: chosen?.nextElementSibling === null,
        shown: chosen ? getComputedStyle(chosen).backgroundColor : "",
      };
    });
    assert.deepEqual(
      { ...seen, shown: seen.shown !== "rgba(0, 0, 0, 0)" },
      { window: 0, scrolled: 1, field: true, chosen: true, last: true, shown: true },
    );
    // The letter typed is marked in each title.
    assert.equal((await search.locator("mark").first().textContent())?.toLowerCase(), "t");
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.keyboard.press("Control+a");
    await page.keyboard.type("draw icon");
    // (Enter waits for the results of what is typed: the ones of "t" are still there for a moment.)
    await page.waitForFunction(() => document.querySelectorAll('[role="option"]').length === 1);
    await page.getByRole("option", { name: /LAB-2/ }).waitFor();
    await page.keyboard.press("Enter");
    await page.getByRole("heading", { name: "Draw the icon" }).waitFor();
    assert.match(page.url(), /\/tickets\/LAB-2$/);
    assert.deepEqual(await problems(), []);
    await close();
  });

  test("a ticket: texts, properties, links, attachments and comments change in place", async () => {
    const { page, problems, close } = await open(app, "/tickets/NV-1", owner.signedIn);
    const read = () =>
      owner.call<{
        title: string;
        description: string;
        agentNotes: string;
        state: string;
        labels: string[];
        attachments: { url: string; title: string }[];
        links: unknown[];
        comments: { body: string }[];
      }>("GET", "/api/v1/tickets/NV-1");
    await page.getByRole("heading", { name: "The menu closes by itself" }).waitFor();
    // Written HTML stays text; a ticket's key is a link.
    await page.getByText("<img src=x onerror=alert(1)>").waitFor();
    assert.equal(await page.locator("main .prose img").count(), 0);
    assert.equal(
      await page.locator("main .prose").first().getByRole("link").getAttribute("href"),
      "/tickets/NV-2",
    );

    await page.getByRole("button", { name: "Edit", exact: true }).first().click();
    await page.getByLabel("Title").fill("The menu closes too early");
    // An agent rewrites the description meanwhile: the first save warns, the second replaces.
    await data.agent("PATCH", "/api/v1/tickets/NV-1", { description: "From the agent" });
    await page.getByLabel("Description").fill("From the owner, see LAB-1");
    await page.keyboard.press("Control+Enter");
    await page.getByText(/This text changed while you were writing/).waitFor();
    assert.equal((await read()).description, "From the agent");
    await page.getByRole("button", { name: "Replace it anyway" }).click();
    await page.getByRole("heading", { name: "The menu closes too early" }).waitFor();
    assert.equal((await read()).description, "From the owner, see LAB-1");

    // Two texts open at once: the keyboard saves the one being written.
    const notes = page.locator("details", { hasText: "Notes for agents" });
    await page.getByRole("button", { name: "Edit", exact: true }).first().click();
    await notes.locator("summary").click();
    await notes.getByRole("button", { name: "Edit" }).click();
    await notes.getByRole("textbox").fill("Read the menu first.");
    await page.keyboard.press("Control+Enter");
    await notes.getByRole("textbox").waitFor({ state: "detached" });
    assert.equal((await read()).agentNotes, "Read the menu first.");
    assert.equal(await page.getByLabel("Description").count(), 1);
    await page.getByRole("button", { name: "Cancel" }).click();

    const side = page.getByRole("complementary", { name: "Properties" });
    await side.getByRole("button", { name: "Status" }).click();
    await page.getByRole("menuitemradio", { name: "In review" }).click();
    await side.getByRole("button", { name: "Status: In review" }).waitFor();
    await side.getByRole("button", { name: "Labels" }).click();
    await page.getByRole("menuitemcheckbox", { name: "To decide" }).click();
    await page.keyboard.press("Escape");
    await page.getByText(/label To decide added/).waitFor();
    const changed = await read();
    assert.equal(changed.state, "in_review");
    assert.deepEqual(changed.labels.toSorted(), ["Bug", "To decide"]);

    // A refused change is taken back and explained in the person's language.
    await page.route("**/api/v1/tickets/NV-1", (route) =>
      route.request().method() === "PATCH"
        ? route.fulfill({
            status: 500,
            json: { error: { code: "internal", message: "server words" } },
          })
        : route.continue(),
    );
    await side.getByRole("button", { name: "Priority" }).click();
    await page.getByRole("menuitemradio", { name: "Low" }).click();
    await page.getByText("The server had a problem. Try again.").waitFor();
    await side.getByRole("button", { name: /Urgent/ }).waitFor();
    await page.unroute("**/api/v1/tickets/NV-1");

    // An address without https:// is completed.
    await page.getByRole("button", { name: "Actions" }).click();
    await page.getByRole("menuitem", { name: "Attach a link" }).click();
    await page.getByLabel("Address").fill("http://nova.example");
    await page.keyboard.press("Enter");
    await page.getByText(/Use a secure address/).waitFor();
    await page.getByLabel("Address").fill("nova.example/report");
    await page.keyboard.press("Enter");
    await page.getByRole("link", { name: "nova.example/report" }).waitFor();
    assert.equal((await read()).attachments[0]?.url, "https://nova.example/report");
    assert.equal(
      await page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
      "Actions",
    );

    await side.getByRole("button", { name: "Edit" }).click();
    const links = page.getByRole("dialog", { name: "Links" });
    await links.getByLabel("Ticket").fill("measure");
    await links.getByRole("button", { name: /LAB-1/ }).click();
    await links.getByRole("button", { name: "Add the link" }).click();
    await links.getByText("Measure the start time").waitFor();
    assert.equal((await read()).links.length, 2);
    await links.getByRole("button", { name: "Remove the link with LAB-1" }).click();
    await links.getByText("Measure the start time").waitFor({ state: "detached" });
    await page.keyboard.press("Escape");

    await page.getByLabel("Write a comment").fill("Looks good.");
    await page.getByRole("button", { name: "Send" }).click();
    await page.getByRole("button", { name: "Edit your comment" }).first().click();
    await page.getByLabel("Comment", { exact: true }).fill("Looks very good.");
    await page.keyboard.press("Control+Enter");
    await page.getByText("Looks very good.").waitFor();
    await page.getByText("(edited)").waitFor();
    // Only its author can correct a comment.
    assert.equal(await page.getByRole("button", { name: "Edit your comment" }).count(), 2);
    assert.deepEqual(
      (await problems()).filter((problem) => !/status of 500/.test(problem)),
      [],
    );
    await close();
  });

  test("a long text is parsed aside: a hostile one never blocks the page", async () => {
    const { page, problems, close } = await open(app, "/tickets", owner.signedIn);
    const long = `${"A line of text.\n\n".repeat(400)}**The end**`;
    // Almost a minute of parsing.
    const slow = `${"*a **b ".repeat(5_500)}c${"** *".repeat(5_500)}`;
    for (const [title, description] of [
      ["Long text", long],
      ["Hostile text", slow],
    ])
      await owner.call("POST", "/api/v1/tickets", { space: "LAB", title, description });
    await page.reload();
    await page.getByRole("link", { name: "Long text" }).click();
    await page.locator(".prose strong", { hasText: "The end" }).waitFor();
    await page.goBack();
    await page.getByRole("link", { name: "Hostile text" }).click();
    await page.getByRole("heading", { name: "Hostile text" }).waitFor();
    const start = Date.now();
    for (let i = 0; i < 5; i++) await page.evaluate(() => new Promise(requestAnimationFrame));
    assert.ok(Date.now() - start < 1_000);
    // Given up: still the text as it was written, and the next text is parsed.
    await page.waitForTimeout(4_500);
    assert.equal(await page.locator(".prose :is(em, strong)").count(), 0);
    await page.goBack();
    await page.getByRole("link", { name: "Long text" }).click();
    await page.locator(".prose strong", { hasText: "The end" }).waitFor();
    assert.deepEqual(await problems(), []);
    await close();
  });

  test("projects: the list, a project, a comment", async () => {
    const { page, problems, close } = await open(app, "/projects", owner.signedIn);
    await page.getByRole("link", { name: /Nova 1\.0/ }).click();
    await page.getByRole("heading", { name: "Nova 1.0" }).waitFor();
    await page.getByRole("progressbar", { name: "Progress of Nova 1.0" }).waitFor();
    // A short text is whole; a long one is cut, until asked or reached with the keyboard.
    assert.equal(await page.getByRole("button", { name: "Show all" }).count(), 0);
    // Its progress counts the archived tickets: they are in the list too.
    await owner.call("PATCH", "/api/v1/tickets/NV-3", { archived: true });
    const content = `${"A line of text.\n\n".repeat(30)}The end, see NV-1.`;
    await owner.call("PATCH", "/api/v1/projects/P-NV-1", { content });
    await page.reload();
    const end = page.locator(".prose").getByRole("link", { name: "NV-1" });
    await page.getByRole("button", { name: "Show all" }).click();
    await end.click({ trial: true });
    await page.getByRole("button", { name: "Show less" }).click();
    await end.focus();
    await page.getByRole("button", { name: "Show less" }).waitFor();
    await page.getByText("Ten players").waitFor();
    assert.equal(await page.locator("a[data-ticket]").count(), 2);
    await page.getByLabel("Write a comment").fill("On track.");
    await page.getByRole("button", { name: "Send" }).click();
    await page.locator("article").getByText("On track.").waitFor();
    assert.equal(await page.title(), "Nova 1.0 · Clusterfuck");
    assert.deepEqual(await problems(), []);
    await close();
  });

  test("a stretched bar of dots draws whole columns, whatever its width", async () => {
    const { page, close } = await open(app, "/projects/P-NV-1", owner.signedIn);
    const bar = page.getByRole("progressbar", { name: "Progress of Nova 1.0" }).first();
    let trimmed = 0;
    for (const width of [1280, 1283, 1101, 390, 377]) {
      await page.setViewportSize({ width, height: 800 });
      const { box, drawn, pitch, gap } = await bar.evaluate((element) => {
        const style = getComputedStyle(element);
        const size = (property: string) => Number.parseFloat(style.getPropertyValue(property));
        return {
          box: element.getBoundingClientRect().width,
          drawn: Number.parseFloat(getComputedStyle(element, "::before").width),
          pitch: size("--pitch"),
          gap: size("--pitch") - size("--dot"),
        };
      });
      // From the first dot to the last, without the gap that would follow.
      assert.equal((drawn + gap) % pitch, 0, `${width} px: a dot is cut (${drawn} px drawn)`);
      const left = box - drawn;
      assert.ok(left >= 0 && left < pitch, `${width} px: ${drawn} px drawn in ${box}`);
      if (left > 0) trimmed++;
    }
    assert.ok(trimmed > 0, "no width tried leaves a part of a column");
    await close();
  });

  test("settings: the accent follows the account, a token is shown once then revoked", async () => {
    const first = await open(app, "/settings", owner.signedIn);
    const { page } = first;
    // Not saved to the account: said, and the choice holds in this browser.
    await page.route("**/auth/preferences", (route) => route.abort(), { times: 1 });
    await page.getByRole("radio", { name: "Light" }).click();
    await page.getByText(/The server cannot be reached/).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "light");
    const saved = page.waitForResponse((r) => r.url().endsWith("/auth/preferences"));
    await page.getByRole("radio", { name: "Violet" }).click();
    assert.equal((await saved).status(), 200);
    const accent = () =>
      page.evaluate(() => document.documentElement.style.getPropertyValue("--accent"));
    await page.reload();
    await page.getByRole("heading", { name: "Settings" }).waitFor();
    assert.equal((await accent()).toUpperCase(), "#8E7CFF");
    // Another browser, which has never seen this choice.
    const second = await open(app, "/settings", owner.signedIn);
    await second.page.waitForFunction(
      () => document.documentElement.style.getPropertyValue("--accent").toUpperCase() === "#8E7CFF",
    );
    await second.close();

    // The name of a token is what tells it from the others: it keeps its place in a narrow column.
    const name = page.locator(".row").getByText("Build agent", { exact: true });
    assert.ok(((await name.boundingBox())?.width ?? 0) > 60);

    await page.getByRole("button", { name: "Create a token" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Name").fill("Build agent");
    await dialog.getByRole("radio", { name: "Read only" }).click();
    await dialog.getByRole("button", { name: "Create the token" }).click();
    await dialog.getByText("An active token already has this name").waitFor();
    await dialog.getByLabel("Name").fill("Reader");
    await dialog.getByRole("switch", { name: "All spaces" }).click();
    await dialog.getByRole("switch", { name: "Nova Lab" }).click();
    await dialog.getByRole("button", { name: "Create the token" }).click();
    await dialog.getByText(/^cf_/).waitFor();
    await dialog.getByText(/claude mcp add/).waitFor();
    // Escape must not lose a secret shown once.
    await page.keyboard.press("Escape");
    await dialog.getByText(/^cf_/).waitFor();
    await dialog.getByRole("button", { name: "I have saved it" }).click();
    await page.getByRole("button", { name: 'Revoke "Reader"' }).click();
    await dialog.getByRole("button", { name: "Revoke" }).click();
    await page.getByRole("button", { name: 'Revoke "Reader"' }).waitFor({ state: "detached" });
    await page.getByText("Token revoked").waitFor();

    // One-letter shortcuts can be switched off.
    await page.getByRole("switch", { name: "One-letter shortcuts" }).click();
    await page.locator("main").focus();
    await page.keyboard.press("c");
    await page.waitForTimeout(200);
    assert.equal(await page.getByRole("dialog").count(), 0);
    assert.deepEqual(
      (await first.problems()).filter((problem) => !/status of 409|ERR_FAILED/.test(problem)),
      [],
    );
    await first.close();
  });

  test("an unknown ticket or address says so", async () => {
    // (`/constructor`: a word every object knows is an address like any other.)
    for (const path of ["/tickets/NV-999", "/projects/P-NV-99", "/nowhere", "/constructor"]) {
      const { page, close } = await open(app, path, owner.signedIn);
      await page.getByRole("heading", { name: "Page not found" }).waitFor();
      await close();
    }
  });

  test("every screen fits, from phone to wide, with 44 px targets under the thumb", async () => {
    const paths = [
      "/",
      "/inbox",
      "/tickets",
      "/tickets/NV-1",
      "/projects",
      "/projects/P-NV-1",
      "/settings",
    ];
    for (const path of paths) {
      const { page, problems, close } = await open(app, path, { ...owner.signedIn, ...PHONE });
      await page.locator("main h1").waitFor();
      assert.deepEqual(await smallTargets(page), [], path);
      for (const width of [390, 768, 1024, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        assert.equal(await spill(page), 0, `${path} at ${width} px`);
      }
      assert.deepEqual(await problems(), [], path);
      await close();
    }
  });

  test("the changes of one request are read in the order they were made", async () => {
    const call = <T>(path: string, body: unknown, method = "POST") =>
      owner.call<T>(method, `/api/v1${path}`, body);
    const place = async (name: string) => {
      const project = await call<{ key: string }>("/projects", { space: "NV", name });
      const { milestones } = await call<{ milestones: { id: number }[] }>(
        `/projects/${project.key}/milestones`,
        { name },
      );
      return { project: project.key, milestone: milestones[0]?.id };
    };
    const from = await place("First");
    const to = await place("Second");
    const ticket = await call<{ key: string }>("/tickets", { space: "NV", title: "Move", ...from });
    await call(`/tickets/${ticket.key}`, to, "PATCH");
    const { page, close } = await open(app, `/tickets/${ticket.key}`, owner.signedIn);
    const changes = page.getByText(/changed the ticket/);
    await changes.first().waitFor();
    const [project, left, joined, ...more] = await changes.allInnerTexts();
    assert.match(project ?? "", new RegExp(to.project));
    assert.match(left ?? "", /First/);
    assert.match(joined ?? "", /Second/);
    assert.deepEqual(more, []);
    await close();
  });

  test("tickets: changed from the list, one or several, without opening them", async () => {
    const call = <T>(method: string, path: string, body?: unknown) =>
      owner.call<T>(method, `/api/v1${path}`, body);
    await call("POST", "/spaces", { key: "QE", name: "Quick" });
    for (const title of ["First", "Second", "Third", "Fourth"])
      await call("POST", "/tickets", { space: "QE", title, state: "todo" });
    type Read = { state: string; priority: string; labels: string[]; archivedAt: string | null };
    const read = (key: string) => call<Read>("GET", `/tickets/${key}`);

    const { page, problems, close } = await open(app, "/tickets?space=QE", owner.signedIn);
    const link = (key: string) => page.locator(`a[data-ticket="${key}"]`);
    const row = (key: string) => page.locator(".row", { has: link(key) });
    const saved = (key: string) => patched(page, `/tickets/${key}`);
    await link("QE-1").waitFor();

    // The key at the end of a row.
    await row("QE-1").hover();
    await page.getByRole("button", { name: "Change QE-1" }).click();
    await page.getByRole("menuitem", { name: "Priority" }).click();
    let answer = saved("QE-1");
    await page.getByRole("menuitemradio", { name: "Urgent" }).click();
    await link("QE-1").locator('[data-priority="urgent"]').waitFor();
    await answer;
    assert.equal((await read("QE-1")).priority, "urgent");

    // A right-click: the same menu, with what the browser's own offered on a link.
    await row("QE-2").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Copy the link" }).waitFor();
    const [tab] = await Promise.all([
      page.waitForEvent("popup"),
      page.getByRole("menuitem", { name: "Open in a new tab" }).click(),
    ]);
    await tab.waitForURL(/\/tickets\/QE-2$/);
    await tab.close();
    await row("QE-2").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Status" }).click();
    answer = saved("QE-2");
    await page.getByRole("menuitemradio", { name: "In progress" }).click();
    await link("QE-2").locator('[data-state="in_progress"]').waitFor();
    await answer;
    assert.equal((await read("QE-2")).state, "in_progress");
    await page.getByRole("heading", { name: "In progress" }).waitFor();

    // A selection: a box, a range with Shift, the keyboard, a whole group.
    const bar = page.getByRole("toolbar", { name: "Selected tickets" });
    const todo = page.locator('.row:has([data-state="todo"]) input[type="checkbox"]');
    await page.waitForFunction(
      () => document.querySelectorAll('.row:has([data-state="todo"])').length === 3,
    );
    await todo.nth(0).click();
    await todo.nth(2).click({ modifiers: ["Shift"] });
    await bar.getByText("3 selected").waitFor();
    await page.locator("main h1").click();
    await page.keyboard.press("Escape");
    await bar.waitFor({ state: "detached" });
    await page.keyboard.press("j");
    await page.keyboard.press("x");
    await bar.getByText("1 selected").waitFor();
    await page.keyboard.press("x");
    await bar.waitFor({ state: "detached" });
    await page.getByRole("checkbox", { name: "Select all: To do" }).click();
    await bar.getByText("3 selected").waitFor();

    // The bar changes them all at once; they stay selected for the next change.
    const others = ["QE-1", "QE-3", "QE-4"];
    let answers = Promise.all(others.map(saved));
    await bar.getByRole("button", { name: "Labels" }).click();
    const bug = page.getByRole("menuitemcheckbox", { name: "Bug" });
    await bug.click();
    await answers;
    await page.waitForFunction(() => document.querySelectorAll(".row [data-ticket]").length === 4);
    assert.equal(await bug.getAttribute("aria-checked"), "true");
    await page.keyboard.press("Escape");
    for (const key of others) assert.deepEqual((await read(key)).labels, ["Bug"], key);
    await bar.getByText("3 selected").waitFor();

    // Only the tickets a choice changes are sent: QE-1 already is urgent.
    const sent: string[] = [];
    const note = (request: { method(): string; url(): string }) => {
      if (request.method() === "PATCH") sent.push(request.url().split("/").pop() ?? "");
    };
    page.on("request", note);
    await bar.getByRole("button", { name: "Priority" }).click();
    await page.getByRole("menuitemradio", { name: "Urgent" }).click();
    await page.getByText("2 tickets changed").waitFor();
    page.off("request", note);
    assert.deepEqual(sent.sort(), ["QE-3", "QE-4"]);
    assert.equal((await read("QE-4")).priority, "urgent");

    // A right-click on a selected row is about the selection; archiving several asks first.
    await row("QE-3").click({ button: "right" });
    await page.getByRole("menu").getByText("3 tickets").waitFor();
    assert.equal(await page.getByRole("menuitem", { name: "Open in a new tab" }).count(), 0);
    await page.getByRole("menuitem", { name: "Archive" }).click();
    const question = page.getByRole("dialog", { name: "Archive 3 tickets?" });
    await question.waitFor();
    answers = Promise.all(others.map(saved));
    await question.getByRole("button", { name: "Archive" }).click();
    await answers;
    await page.getByText("3 tickets archived").waitFor();
    await link("QE-1").waitFor({ state: "detached" });
    await bar.waitFor({ state: "detached" });
    for (const key of others) assert.ok((await read(key)).archivedAt, key);
    assert.equal(await page.locator("a[data-ticket]").count(), 1);

    assert.deepEqual(await problems(), []);

    // A refusal names the ticket and the row comes back as it was.
    await page.route("**/api/v1/tickets/QE-2", (route) =>
      route.request().method() === "PATCH"
        ? route.fulfill({ status: 403, json: { error: { code: "forbidden", message: "no" } } })
        : route.continue(),
    );
    await row("QE-2").hover();
    await page.getByRole("button", { name: "Change QE-2" }).click();
    await page.getByRole("menuitem", { name: "Priority" }).click();
    await page.getByRole("menuitemradio", { name: "High" }).click();
    await page.getByText(/1 ticket not changed \(QE-2\)/).waitFor();
    await link("QE-2").locator('[data-priority="none"]').waitFor();
    await close();

    // On a phone: the key is always there, the boxes come with a first selection.
    const phone = await open(app, "/tickets?space=QE", { ...owner.signedIn, ...PHONE });
    const key = phone.page.getByRole("button", { name: "Change QE-2" });
    await key.waitFor();
    assert.equal(await key.evaluate((element) => getComputedStyle(element).opacity), "1");
    assert.equal(await phone.page.getByRole("checkbox").count(), 0);
    await key.tap();
    await phone.page.getByRole("menuitem", { name: "Status" }).tap();
    const choices = phone.page.getByRole("menuitemradio", { name: "Backlog" });
    await choices.waitFor();
    const box = await phone.page.getByRole("menu").last().boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= 390, JSON.stringify(box));
    await phone.page.keyboard.press("Escape");
    await phone.page.keyboard.press("Escape");
    await key.tap();
    await phone.page.getByRole("menuitem", { name: "Select" }).tap();
    await phone.page.getByText("1 selected").waitFor();
    assert.equal(await phone.page.getByRole("checkbox").count(), 2);
    assert.deepEqual(await smallTargets(phone.page), []);
    assert.equal(await spill(phone.page), 0);
    assert.deepEqual(await phone.problems(), []);
    await phone.close();
  });

  test('a project from the "+": its texts, dates, spaces and milestones, then the archive', async () => {
    const { page, problems, close } = await open(app, "/", owner.signedIn);
    await page.getByRole("button", { name: "Create" }).click();
    await page.getByRole("menuitem", { name: "New project" }).click();
    const window = page.getByRole("dialog", { name: "New project" });
    await window.waitFor();
    await page.keyboard.press("Enter");
    await window.getByText("Enter a name.").waitFor();
    await page.keyboard.type("Pocket edition");
    await window.getByLabel("Summary").fill("The same, smaller.");
    await window.getByLabel("Target").fill("2027-03-01");
    await window.getByRole("button", { name: "Space" }).click();
    await page.getByRole("menuitemradio", { name: "Nova", exact: true }).click();
    await window.getByRole("button", { name: "Create the project" }).click();
    await page.waitForURL(/\/projects\/P-NV-\d+$/);
    await page.getByRole("heading", { name: "Pocket edition" }).waitFor();
    const path = `/api/v1${new URL(page.url()).pathname}`;
    const read = () => owner.call<ProjectDetail>("GET", path);
    const made = await read();
    assert.deepEqual(
      [made.space, made.summary, made.targetDate, made.startDate, made.state],
      ["NV", "The same, smaller.", "2027-03-01", null, "planned"],
    );

    // Its properties, at the side.
    const saved = () => patched(page, path);
    const side = page.getByRole("complementary", { name: "Properties" });
    let answer = saved();
    await side.getByRole("button", { name: "Status" }).click();
    await page.getByRole("menuitemradio", { name: "In progress" }).click();
    await answer;
    answer = saved();
    await side.getByRole("button", { name: "Spaces" }).click();
    assert.ok(
      await page.getByRole("menuitemcheckbox", { name: "Nova", exact: true }).isDisabled(),
      "a project cannot leave the space its number comes from",
    );
    await page.getByRole("menuitemcheckbox", { name: "Nova Lab" }).click();
    await answer;
    await page.keyboard.press("Escape");
    // A typed day goes through the years 2, 20 and 202: only the last one is sent.
    const sent: string[] = [];
    const note = (request: Request) => {
      if (request.method() === "PATCH") sent.push(request.postData() ?? "");
    };
    page.on("request", note);
    answer = saved();
    await side.getByLabel("Start").focus();
    // (The same day and month: the field follows the browser's language, not the page's.)
    await page.keyboard.type("02022027");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await answer;
    assert.deepEqual(sent, ['{"startDate":"2027-02-02"}']);
    // Half a day is not a day: it goes back to the one it had, and nothing is sent.
    await side.getByLabel("Start").focus();
    await page.keyboard.press("Backspace");
    await side.getByLabel("Target").focus();
    assert.equal(await side.getByLabel("Start").inputValue(), "2027-02-02");
    assert.equal(sent.length, 1);
    page.off("request", note);
    const changed = await read();
    assert.deepEqual(
      [changed.state, changed.spaces, changed.startDate],
      ["in_progress", ["NV", "LAB"], "2027-02-02"],
    );

    // Its texts: only the ones changed here are sent, and somebody else's change to the same one is
    // not lost without a warning.
    await page.getByRole("button", { name: "Edit" }).click();
    await page.getByLabel("Name").fill("Pocket edition 2");
    await page.getByLabel("Description").fill("## Why");
    await owner.call("PATCH", path, { summary: "An agent's summary.", content: "An agent's." });
    await page.getByRole("button", { name: "Save" }).click();
    await page.getByText(/This text changed while you were writing/).waitFor();
    await page.getByRole("button", { name: "Replace it anyway" }).click();
    await page.getByRole("heading", { name: "Pocket edition 2" }).waitFor();
    await page.getByRole("heading", { name: "Why" }).waitFor();
    const written = await read();
    assert.deepEqual([written.summary, written.content], ["An agent's summary.", "## Why"]);
    // Nothing changed: nothing to refuse.
    await page.getByRole("button", { name: "Edit" }).click();
    await page.getByRole("button", { name: "Save" }).click();
    await page.getByRole("button", { name: "Edit" }).waitFor();

    // A milestone: added, changed, deleted.
    await side.getByRole("button", { name: "Add" }).click();
    await page.keyboard.type("Trial run");
    await page.keyboard.press("Enter");
    await side.getByText("Trial run").waitFor();
    const actions = side.getByRole("button", { name: "Actions on Trial run" });
    await actions.click();
    await page.getByRole("menuitem", { name: "Edit" }).click();
    const milestone = page.getByRole("dialog", { name: "Change the milestone" });
    await milestone.getByLabel("Target").fill("2027-02-01");
    await milestone.getByRole("button", { name: "Save" }).click();
    await side.getByText("1 Feb 2027").waitFor();
    await actions.click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await page
      .getByRole("dialog", { name: 'Delete "Trial run"?' })
      .getByRole("button", { name: "Delete" })
      .click();
    await actions.waitFor({ state: "detached" });
    assert.deepEqual((await read()).milestones, []);

    // Archived: it leaves the list, its page brings it back.
    answer = saved();
    await page.getByRole("button", { name: "Actions", exact: true }).click();
    await page.getByRole("menuitem", { name: "Archive" }).click();
    await page.getByText(/^Archived/).waitFor();
    await answer;
    assert.ok((await read()).archivedAt);
    await page.getByRole("button", { name: "Actions", exact: true }).click();
    await page.getByRole("menuitem", { name: "Take out of the archive" }).waitFor();
    assert.deepEqual(await problems(), []);
    await close();
  });

  test("a label made from a new ticket is ticked on it, then changed and deleted", async () => {
    const { page, problems, close } = await open(app, "/tickets", owner.signedIn);
    await page.getByRole("button", { name: "New ticket" }).click();
    const ticket = page.getByRole("dialog", { name: "New ticket" });
    await ticket.getByLabel("Title").fill("Label me");
    await ticket.getByRole("button", { name: "Labels" }).click();
    await page.getByRole("menuitem", { name: "New label" }).click();
    const label = page.getByRole("dialog", { name: "New label" });
    // Taken: said next to the name.
    await label.getByLabel("Name").fill("bug");
    await page.keyboard.press("Enter");
    await label.getByText("Already used.").waitFor();
    await label.getByLabel("Name").fill("Research");
    await label.getByRole("radio", { name: "Green" }).click();
    await label.getByRole("button", { name: "Create the label" }).click();
    await label.waitFor({ state: "detached" });
    await ticket.getByRole("button", { name: /Labels.*Research/ }).waitFor();
    await ticket.getByRole("button", { name: "Create the ticket" }).click();
    await ticket.waitFor({ state: "detached" });
    type Named = { name: string; color: string; description: string; ticketCount: number };
    const read = async () => {
      const { items } = await owner.call<{ items: Named[] }>("GET", "/api/v1/labels");
      return items.find((item) => item.name.startsWith("Re"));
    };
    assert.deepEqual(await read(), {
      name: "Research",
      color: "#4CB782",
      description: "",
      ticketCount: 1,
    });

    await page.goto(`${app.origin}/settings`);
    await page.getByRole("button", { name: 'Change "Research"' }).click();
    const change = page.getByRole("dialog", { name: "Change the label" });
    await change.getByLabel("Name").fill("Reading");
    await change.getByLabel("Description").fill("Nothing to build.");
    await change.getByRole("button", { name: "Save" }).click();
    await page.getByText("Nothing to build.").waitFor();
    assert.equal((await read())?.name, "Reading");
    await page.getByRole("button", { name: 'Delete "Reading"' }).click();
    const sure = page.getByRole("dialog", { name: 'Delete "Reading"?' });
    await sure.getByText(/1 ticket loses it/).waitFor();
    await sure.getByRole("button", { name: "Delete" }).click();
    await page.getByText("Nothing to build.").waitFor({ state: "detached" });
    assert.equal(await read(), undefined);
    assert.deepEqual(
      // The refusal of the name already taken, said by the browser itself.
      (await problems()).filter((problem) => !problem.includes("409")),
      [],
    );
    await close();
  });

  test('on a phone, the "+" offers everything and its windows fit', async () => {
    const { page, problems, close } = await open(app, "/", { ...owner.signedIn, ...PHONE });
    const create = page.getByRole("button", { name: "Create" });
    for (const name of ["New ticket", "New project", "New space", "New label"]) {
      await create.tap();
      await page.getByRole("menuitem", { name }).tap();
      await page.getByRole("dialog", { name }).waitFor();
      assert.deepEqual(await smallTargets(page), [], name);
      assert.equal(await spill(page), 0, name);
      await page.keyboard.press("Escape");
      await page.getByRole("dialog").waitFor({ state: "detached" });
    }
    assert.deepEqual(await problems(), []);
    await close();
  });

  test("sidebar: the names of the spaces line up, whatever the length of their keys", async () => {
    await owner.call("POST", "/api/v1/spaces", { key: "LANTERNS", name: "Lanterns" });
    const { page, close } = await open(app, "/", owner.signedIn);
    const names = page.getByRole("navigation", { name: "Spaces" }).locator("a > :nth-child(2)");
    await names.getByText("Lanterns").waitFor();
    const starts = await names.evaluateAll((all) =>
      all.map((name) => name.getBoundingClientRect().x),
    );
    assert.ok(starts.length > 2);
    assert.equal(new Set(starts).size, 1, String(starts));
    await close();
  });
});
