import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type { Page } from "playwright-core";
import { base32Decode, currentCode } from "../../server/src/auth/testkit.ts";
import {
  type App,
  createOwner,
  drawsGlass,
  OWNER,
  type Owner,
  open,
  PHONE,
  skip,
  smallTargets,
  spill,
  startApp,
  type Watched,
  watchWave,
  waveGone,
  waveSeen,
} from "./support.ts";

/** A simulated device that says yes to every passkey request. */
async function withPasskeys(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
}

/** Refused requests are errors for the browser's console; anything else must stay empty. */
const unexpected = async (watched: Watched) =>
  (await watched.problems()).filter((problem) => !/status of 4\d\d/.test(problem));

describe("access: first access with a passkey", { skip }, () => {
  let app: App;
  before(async () => {
    app = await startApp();
  });
  after(() => app?.stop());

  test("the whole path, then out and in again with the passkey alone", async () => {
    const watched = await open(app, `/${app.enrollLink.split("/").at(-1)}`);
    const { page } = watched;
    await withPasskeys(page);
    await page.getByRole("heading", { name: "Create your access" }).waitFor();

    // Every wrong field says what is wrong, before anything is sent.
    await page.getByRole("button", { name: "Continue" }).click();
    assert.equal(await page.getByRole("alert").count(), 3);
    // (The focus moves on the next frame, once the messages are there to be read out.)
    await page.waitForFunction(() => document.activeElement?.getAttribute("name") === "email");
    await page.getByLabel("Email address").fill(OWNER.email);
    await page.getByLabel("Your name").fill(OWNER.name);
    await page.getByLabel("Password", { exact: true }).fill("short");
    await page.getByLabel("Password", { exact: true }).press("Enter");
    await page.getByText("Use at least 12 characters.").waitFor();
    await page.getByLabel("Password", { exact: true }).fill(OWNER.password);
    await page.getByRole("button", { name: "Show the password" }).click();
    assert.equal(await page.getByLabel("Password", { exact: true }).getAttribute("type"), "text");
    await page.getByLabel("Password", { exact: true }).press("Enter");

    await page.getByRole("button", { name: "Create a passkey" }).click();
    await page.getByRole("heading", { name: "Keep your recovery codes" }).waitFor();
    assert.equal(await page.getByRole("listitem").count(), 10);
    // The wave that leaves this screen pictures the page: the codes are not in that picture.
    assert.equal(await page.locator("[data-glass-skip] > li").count(), 10);
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download" }).click();
    assert.equal((await download).suggestedFilename(), "clusterfuck-recovery-codes.txt");
    await page.getByRole("button", { name: "I have saved them" }).click();
    await page.getByRole("heading", { name: "Overview" }).waitFor();
    assert.equal(new URL(page.url()).hash, "");

    await page.goto(`${app.origin}/settings`);
    await page.getByText(/Passkey "/).waitFor();
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.getByRole("heading", { name: "Sign in" }).waitFor();
    await page.getByRole("button", { name: "Use a passkey" }).click();
    await page.getByRole("heading", { name: "Settings" }).waitFor();

    // After the password, the passkey is the second step's main key.
    const secondStep = async () => {
      await page.getByRole("button", { name: "Sign out" }).click();
      await page.getByLabel("Email address").fill(OWNER.email);
      await page.getByLabel("Password", { exact: true }).fill(OWNER.password);
      await page.getByLabel("Password", { exact: true }).press("Enter");
      await page.getByRole("heading", { name: "Second step" }).waitFor();
    };
    await secondStep();
    await page.getByRole("button", { name: "Use a passkey" }).click();
    await page.getByRole("heading", { name: "Settings" }).waitFor();
    await waveGone(page);

    // An address that leads nowhere keeps no one out: the application opens on it.
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.getByRole("heading", { name: "Sign in" }).waitFor();
    await page.goto(`${app.origin}/sign-in?next=/constructor`);
    await page.getByRole("button", { name: "Use a passkey" }).click();
    await page.getByRole("heading", { name: "Page not found" }).waitFor();
    await page.goto(`${app.origin}/settings`);

    // Nor does a wave that starts and never turns the page: the page turns without it.
    await page.evaluate(() => {
      const never = new Promise<never>(() => {});
      const stuck = { ready: never, finished: never, updateCallbackDone: never };
      document.startViewTransition = () => {
        document.documentElement.setAttribute("data-stuck", "");
        return { ...stuck, skipTransition() {} } as unknown as ViewTransition;
      };
    });
    await secondStep();
    await page.getByRole("button", { name: "Use a passkey" }).click();
    await page.getByRole("heading", { name: "Settings" }).waitFor();
    assert.equal(await page.locator("html[data-stuck]").count(), (await drawsGlass(page)) ? 1 : 0);

    // A passkey request that never ends does not hold the recovery code back.
    await secondStep();
    await page.route("**/auth/passkey/options", () => {});
    await page.getByRole("button", { name: "Use a passkey" }).click();
    await page.getByRole("button", { name: "Use a recovery code" }).click();
    await page.getByLabel("Recovery code").waitFor();
    const signIn = page.getByRole("button", { name: "Sign in" });
    assert.equal(await signIn.getAttribute("data-state"), "idle");
    // The code field is there: no second offer to show it.
    assert.equal(await page.getByRole("button", { name: "Use a recovery code" }).count(), 0);
    await page.unroute("**/auth/passkey/options");

    // Nothing the page could read or keep holds a secret.
    const kept = await page.evaluate(() => JSON.stringify(localStorage) + document.cookie);
    assert.doesNotMatch(kept, /cf_|session|token/i);
    assert.deepEqual(await unexpected(watched), []);
    await watched.close();
  });

  test("a used link says so and leads to the sign-in", async () => {
    const { page, close } = await open(app, `/${app.enrollLink.split("/").at(-1)}`);
    await page.getByRole("heading", { name: "This link is no longer valid" }).waitFor();
    await page.getByRole("link", { name: "Sign in" }).click();
    await page.getByLabel("Email address").waitFor();
    await close();
  });
});

describe("access: first access with an authenticator application", { skip }, () => {
  let app: App;
  before(async () => {
    app = await startApp();
  });
  after(() => app?.stop());

  test("the QR code and its secret, then in again with a recovery code", async () => {
    const watched = await open(app, `/${app.enrollLink.split("/").at(-1)}`);
    const { page } = watched;
    await page.getByLabel("Email address").fill(OWNER.email);
    await page.getByLabel("Your name").fill(OWNER.name);
    await page.getByLabel("Password", { exact: true }).fill(OWNER.password);
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("button", { name: "Use an authenticator app" }).click();
    await page.getByRole("img", { name: "QR code to scan with an authenticator app" }).waitFor();
    const secret = (await page.locator("code").innerText()).replaceAll(" ", "");
    await page.getByLabel("6-digit code").fill("123");
    await page.getByLabel("6-digit code").press("Enter");
    await page.getByRole("alert").waitFor();
    await page.getByLabel("6-digit code").fill(currentCode(base32Decode(secret)));
    await page.getByLabel("6-digit code").press("Enter");
    await page.getByRole("heading", { name: "Keep your recovery codes" }).waitFor();
    const recovery = await page.getByRole("listitem").first().innerText();
    await page.getByRole("button", { name: "I have saved them" }).click();
    await page.getByRole("heading", { name: "Overview" }).waitFor();

    await page.context().clearCookies();
    await page.goto(`${app.origin}/settings`);
    await page.getByLabel("Email address").fill(OWNER.email);
    await page.getByLabel("Password", { exact: true }).fill(OWNER.password);
    await page.getByLabel("Password", { exact: true }).press("Enter");
    await page.getByRole("button", { name: "Use a recovery code" }).click();
    await page.getByLabel("Recovery code").fill(recovery);
    await page.getByLabel("Recovery code").press("Enter");
    await page.getByRole("heading", { name: "Settings" }).waitFor();
    await page.getByText("9 of 10 left").waitFor();
    assert.deepEqual(await unexpected(watched), []);
    await watched.close();
  });
});

describe("access: password and code", { skip }, () => {
  let app: App;
  let owner: Owner;
  before(async () => {
    app = await startApp();
    owner = await createOwner(app);
  });
  after(() => app?.stop());

  test("without a session: the sign-in first, then the page that was asked", async () => {
    const watched = await open(app, "/tickets?state=all&sort=number");
    const { page, requests } = watched;
    // Nothing of the application was read or shown before knowing.
    assert.equal(requests.filter((url) => url.includes("/api/v1/")).length, 0);
    assert.match(page.url(), /\/sign-in\?next=%2Ftickets%3Fstate%3Dall%26sort%3Dnumber$/);
    await watchWave(page);

    await page.getByLabel("Email address").fill(OWNER.email);
    await page.getByLabel("Password", { exact: true }).fill("not the password");
    await page.getByLabel("Password", { exact: true }).press("Enter");
    await page.getByText("Wrong email address or password.").waitFor();
    await page.getByLabel("Password", { exact: true }).fill(OWNER.password);
    // The background is marked: the next step keeps it, or its lights would start again.
    await page.locator(".gate-dots").evaluate((dots) => dots.setAttribute("data-kept", ""));
    await page.getByRole("button", { name: "Continue" }).click();

    await page.getByRole("heading", { name: "Second step" }).waitFor();
    assert.equal(await page.locator(".gate-dots[data-kept]").count(), 1);
    // A refusal and the next step of the same screen stay still: no wave yet.
    assert.equal(await waveSeen(page), false);
    await page.getByLabel("6-digit code").fill("000000");
    await page.getByLabel("6-digit code").press("Enter");
    await page.getByText(/This code is wrong/).waitFor();
    assert.equal(await page.getByRole("button", { name: "Use a passkey" }).count(), 0);
    await page.getByLabel("6-digit code").fill(currentCode(owner.totpSecret));
    await page.getByLabel("6-digit code").press("Enter");
    await page.getByRole("heading", { name: "Create your first space" }).waitFor();
    assert.match(page.url(), /\/tickets\?state=all&sort=number$/);
    // A wave turned the page, and leaves nothing on it.
    assert.equal(await waveSeen(page), await drawsGlass(page));
    await waveGone(page);
    assert.deepEqual(await unexpected(watched), []);
    await watched.close();
  });

  test("a session closed elsewhere: back to the sign-in, the address kept", async () => {
    const { page, close } = await open(app, "/tickets", owner.signedIn);
    await page.route("**/api/v1/**", (route) =>
      route.fulfill({
        status: 401,
        json: { error: { code: "unauthorized", message: "no session" } },
      }),
    );
    await page.getByRole("link", { name: "Projects" }).first().click();
    await page.getByRole("heading", { name: "Sign in" }).waitFor();
    assert.match(page.url(), /next=%2Fprojects$/);
    await close();
  });

  test("too many attempts: how long to wait is written", async () => {
    const { page, close } = await open(app, "/sign-in");
    await page.route("**/auth/login", (route) =>
      route.fulfill({
        status: 429,
        headers: { "Retry-After": "120" },
        json: { error: { code: "rate_limited", message: "wait 120 s" } },
      }),
    );
    await page.getByLabel("Email address").fill(OWNER.email);
    await page.getByLabel("Password", { exact: true }).fill("x");
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByText("Too many attempts. Try again in 2 min.").waitFor();
    await close();
  });

  test("a sensitive action asks who is there, then runs by itself", async () => {
    const watched = await open(app, "/settings", owner.signedIn);
    const { page } = watched;
    await withPasskeys(page);
    // The server asks once, as it does ten minutes after a sign-in.
    let asked = 0;
    await page.route("**/auth/passkeys/options", (route) =>
      asked++ === 0
        ? route.fulfill({
            status: 403,
            json: { error: { code: "reauth_required", message: "confirm" } },
          })
        : route.continue(),
    );
    await page.getByRole("button", { name: "Add a passkey" }).click();
    await page.getByLabel("Name").fill("Office computer");
    await page.getByRole("button", { name: "Continue" }).click();

    const confirm = page.getByRole("dialog", { name: "Is it you?" });
    await confirm.waitFor();
    // This account has no passkey yet: only the password and the code are offered.
    assert.equal(await confirm.getByRole("button", { name: "Use a passkey" }).count(), 0);
    await confirm.getByLabel("Password", { exact: true }).fill(OWNER.password);
    await confirm.getByLabel("6-digit code").fill(currentCode(owner.totpSecret, 1));
    await confirm.getByRole("button", { name: "Confirm" }).click();
    await page.getByText('Passkey "Office computer"').waitFor();
    assert.equal(await page.getByRole("dialog").count(), 0);
    assert.equal(asked, 2);

    // Closing the question gives up the action, without an error.
    asked = 0;
    await page.getByRole("button", { name: "Add a passkey" }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    await confirm.waitFor();
    await page.keyboard.press("Escape");
    await confirm.waitFor({ state: "detached" });
    assert.equal(await page.getByRole("alert").count(), 0);

    // Leaving the page gives it up too: nothing runs later, out of sight.
    asked = 0;
    await page.getByRole("button", { name: "Continue" }).click();
    await confirm.waitFor();
    await page.evaluate(() => window.history.pushState(null, "", "/projects"));
    await page.evaluate(() => window.dispatchEvent(new PopStateEvent("popstate")));
    await page.getByRole("heading", { name: "Projects" }).waitFor();
    assert.equal(await page.getByRole("dialog").count(), 0);
    assert.equal(asked, 1);
    await page.goBack();

    // The same when the server's question comes after the page was left.
    let answer = () => {};
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    await page.route("**/auth/recovery-codes", async (route) => {
      await held;
      await route.fulfill({
        status: 403,
        json: { error: { code: "reauth_required", message: "confirm" } },
      });
    });
    await page.getByRole("button", { name: "Renew" }).click();
    const renew = page.getByRole("dialog");
    await renew.getByRole("button", { name: "Renew" }).click();
    // The window that will show the codes cannot be closed meanwhile.
    for (let i = 0; i < 4; i++) await page.keyboard.press("Escape");
    await page.waitForTimeout(100);
    assert.equal(await renew.count(), 1);
    await page.goForward();
    await page.getByRole("heading", { name: "Projects" }).waitFor();
    assert.equal(await renew.count(), 0);
    const answered = page.waitForResponse("**/auth/recovery-codes");
    answer();
    await answered;
    await page.waitForTimeout(300);
    assert.equal(await page.getByRole("dialog").count(), 0);
    await page.goto(`${app.origin}/settings`);

    // The last second factor stays, and the reason is written.
    await page.getByRole("switch", { name: "6-digit code" }).click();
    await page.getByRole("button", { name: "Remove", exact: true }).last().click();
    await page.getByText("From an authenticator app").waitFor();
    await page.getByRole("button", { name: "Remove", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
    await page.getByText(/This is your last second way to sign in/).waitFor();
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
    assert.deepEqual(await unexpected(watched), []);
    await watched.close();
  });

  test("without any space, a new project asks for one first, then goes on", async () => {
    const { page, close } = await open(app, "/", owner.signedIn);
    await page.getByRole("button", { name: "Create" }).click();
    await page.getByRole("menuitem", { name: "New project" }).click();
    const first = page.getByRole("dialog", { name: "Create your first space" });
    await first.getByLabel("Name").fill("Nova Lab");
    assert.equal(await first.getByLabel("Prefix").inputValue(), "NL");
    await first.getByRole("button", { name: "Create the space" }).click();
    await page.getByRole("dialog", { name: "New project" }).waitFor();
    assert.equal(await first.count(), 0);
    await page.keyboard.press("Escape");
    // The next ones, from the same menu: the prefix already taken is said next to its field.
    await page.getByRole("button", { name: "Create" }).click();
    await page.getByRole("menuitem", { name: "New space" }).click();
    const next = page.getByRole("dialog", { name: "New space" });
    await next.getByLabel("Name").fill("New Lands");
    await next.getByRole("button", { name: "Create the space" }).click();
    await next.getByText("Already used.").waitFor();
    await next.getByLabel("Prefix").fill("LAND");
    await next.getByRole("button", { name: "Create the space" }).click();
    await page.getByText("Space New Lands created").waitFor();
    await page.getByRole("link", { name: "New Lands" }).waitFor();
    await close();
  });
});

describe("access: the theme of the sign-in screen", { skip }, () => {
  let app: App;
  let owner: Owner;
  before(async () => {
    app = await startApp();
    owner = await createOwner(app);
  });
  after(() => app?.stop());

  test("a theme chosen there becomes the account's, which comes back otherwise", async () => {
    // The system is light and a new account follows it: only the choice can make the page dark.
    const watched = await open(app, "/settings", { colorScheme: "light" });
    const { page } = watched;
    const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
    const saves = (url: string) => url.endsWith("/auth/preferences");
    const signIn = async (code: string) => {
      await page.getByLabel("Email address").fill(OWNER.email);
      await page.getByLabel("Password", { exact: true }).fill(OWNER.password);
      await page.getByLabel("Password", { exact: true }).press("Enter");
      await page.getByLabel("6-digit code").fill(code);
      await page.getByLabel("6-digit code").press("Enter");
      await page.getByRole("heading", { name: "Settings" }).waitFor();
    };
    await page.getByRole("heading", { name: "Sign in" }).waitFor();
    assert.equal(await theme(), "light");
    await page.getByRole("radio", { name: "Dark" }).click();
    assert.equal(await theme(), "dark");
    const saved = page.waitForResponse((response) => saves(response.url()));
    await signIn(currentCode(owner.totpSecret));
    assert.deepEqual((await saved).request().postDataJSON(), { theme: "dark" });
    assert.equal(await theme(), "dark");
    const account = () => owner.call<{ theme: string }>("GET", "/auth/preferences");
    assert.equal((await account()).theme, "dark");

    // The demonstration has the same keys. Pressed while signed in, they change this account,
    // and the next sign-in is not theirs: the account's theme, changed elsewhere meanwhile, comes
    // back and nothing is written to it.
    await page.evaluate(() => window.history.pushState(null, "", "/demo/sign-in"));
    await page.evaluate(() => window.dispatchEvent(new PopStateEvent("popstate")));
    const light = page.waitForResponse((response) => saves(response.url()));
    await page.getByRole("radio", { name: "Light" }).click();
    assert.equal((await light).status(), 200);
    await page.goBack();
    await owner.call("PATCH", "/auth/preferences", { theme: "dark" });
    let written = 0;
    page.on("request", (request) => {
      if (saves(request.url())) written++;
    });
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.getByRole("heading", { name: "Sign in" }).waitFor();
    assert.equal(await theme(), "light");
    await signIn(currentCode(owner.totpSecret, 1));
    assert.equal(await theme(), "dark");
    // (Longer than the wait before a change is saved.)
    await page.waitForTimeout(600);
    assert.equal(written, 0);
    assert.equal((await account()).theme, "dark");
    assert.deepEqual(await unexpected(watched), []);
    await watched.close();
  });

  test("under the thumb: the keys beside the name, under it on the narrowest phone", async () => {
    // A page per width: resized, the glass of the main key follows a moment later.
    for (const [width, beside] of [
      [390, true],
      [360, true],
      [320, false],
    ] as const) {
      const viewport = { width, height: 800 };
      const { page, close } = await open(app, "/sign-in", { ...PHONE, viewport });
      const found = await page.evaluate(() => {
        const keys = document.querySelector('[role="radiogroup"]');
        const [name, row] = [keys?.previousElementSibling, keys?.parentElement];
        if (!keys || !name || !row) throw new Error("no theme keys");
        const box = (element: Element) => element.getBoundingClientRect();
        if (box(keys).right > box(row).right) throw new Error("the keys leave the panel");
        return box(keys).top < box(name).bottom;
      });
      assert.equal(found, beside, `${width} px`);
      assert.deepEqual(await smallTargets(page), [], `${width} px`);
      assert.equal(await spill(page), 0, `${width} px`);
      await close();
    }
  });
});
