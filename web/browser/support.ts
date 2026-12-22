/**
 * Browser tests run the built application on the production server, the only setup that sends the
 * content security policy. They need a Chromium on the machine (CHROMIUM_PATH, or a usual place)
 * and are skipped without one: no browser is downloaded.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Browser, type BrowserContextOptions, chromium, type Page } from "playwright-core";
import { base32Decode, currentCode } from "../../server/src/auth/testkit.ts";

export const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const CANDIDATES = [
  process.env.CHROMIUM_PATH,
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
];

export const chromiumPath = CANDIDATES.find((path) => path && existsSync(path));
export const built = existsSync(join(ROOT, "dist/web/index.html"));
/** Why the browser tests cannot run here, or `false` when they can. */
export const skip = !chromiumPath
  ? "no Chromium found (set CHROMIUM_PATH)"
  : !built
    ? "the application is not built (npm run build)"
    : false;

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      probe.close(() =>
        address && typeof address === "object" ? resolve(address.port) : reject(),
      );
    });
  });
}

export type App = {
  origin: string;
  browser: Browser;
  /** Link of the first access, written by the server when it starts without an account. */
  enrollLink: string;
  stop(): Promise<void>;
};

/**
 * Starts the production server on a free port, and a browser. The database is empty, unless
 * `prepare` fills the file it is given before the server opens it.
 */
export async function startApp(prepare?: (databasePath: string) => void): Promise<App> {
  const port = await freePort();
  // Passkeys need a name: browsers refuse them on a bare address.
  const origin = `http://localhost:${port}`;
  mkdirSync(join(ROOT, ".tmp"), { recursive: true });
  const data = mkdtempSync(join(ROOT, ".tmp", "browser-"));
  const databasePath = join(data, "test.db");
  prepare?.(databasePath);
  const server: ChildProcess = spawn(process.execPath, ["server/src/main.ts"], {
    cwd: ROOT,
    env: {
      ...process.env,
      NODE_ENV: "production",
      HOST: "127.0.0.1",
      PORT: String(port),
      PUBLIC_ORIGIN: origin,
      DATABASE_PATH: databasePath,
      AUTH_SECRET: randomBytes(32).toString("base64"),
      DEV_TOKEN: "",
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  let output = "";
  const enrollLink = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("the server did not start")), 15_000);
    server.stdout?.on("data", (chunk) => {
      output += String(chunk);
      const link = /\S+\/enroll#\S+/.exec(output)?.[0];
      if (link && output.includes("on http://")) {
        clearTimeout(timer);
        resolve(link);
      }
    });
    server.once("exit", (code) => reject(new Error(`the server stopped (${code})`)));
  });
  const browser = await chromium.launch({ executablePath: chromiumPath });
  return {
    origin,
    browser,
    enrollLink,
    async stop() {
      await browser.close();
      await new Promise<void>((resolve) => {
        server.once("exit", () => resolve());
        server.kill("SIGTERM");
      });
      rmSync(data, { recursive: true, force: true });
    },
  };
}

export type Watched = {
  page: Page;
  /** Console errors, page errors and content security policy violations seen so far. */
  problems(): Promise<string[]>;
  /** Every request made by the page. */
  requests: string[];
  close(): Promise<void>;
};

/** Opens a page and records what must stay empty: errors and policy violations. */
export async function open(
  app: App,
  path: string,
  options: BrowserContextOptions = {},
): Promise<Watched> {
  const context = await app.browser.newContext({
    viewport: { width: 1280, height: 800 },
    locale: "en-US",
    ...options,
  });
  const page = await context.newPage();
  const errors: string[] = [];
  const requests: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => requests.push(request.url()));
  await page.addInitScript(() => {
    const seen: string[] = [];
    Object.assign(window, { __violations: seen });
    document.addEventListener("securitypolicyviolation", (event) =>
      seen.push(`${event.violatedDirective} ${event.blockedURI}`),
    );
  });
  await page.goto(app.origin + path, { waitUntil: "networkidle" });
  return {
    page,
    requests,
    async problems() {
      const violations = await page.evaluate(
        () => (window as unknown as { __violations: string[] }).__violations,
      );
      return [...errors, ...violations];
    },
    close: () => context.close(),
  };
}

/** The answer to the next change sent to an address of the API that ends with `path`. */
export const patched = (page: Page, path: string) =>
  page.waitForResponse(
    (response) => response.request().method() === "PATCH" && response.url().endsWith(path),
  );

export const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

/** Whether this browser draws the glass and the wave that turns the page. */
export const drawsGlass = (page: Page) =>
  page.evaluate(() => document.createElement("canvas").getContext("webgl2") !== null);

/** From now on, notes whether a wave turns the page (`html[data-sweep]`): read with `waveSeen`. */
export const watchWave = (page: Page) =>
  page.evaluate(() => {
    const seen = { wave: false };
    Object.assign(window, { __seen: seen });
    new MutationObserver(() => {
      seen.wave = true;
    }).observe(document.documentElement, { attributeFilter: ["data-sweep"] });
  });

export const waveSeen = (page: Page) =>
  page.evaluate(() => (window as unknown as { __seen: { wave: boolean } }).__seen.wave);

/** What a wave must not leave on the page once it has gone. */
export const waveGone = (page: Page) =>
  page.waitForFunction(
    () =>
      document.querySelector(
        "html[data-sweep], canvas[data-sweep-band], [inert], [data-sweep-kept], [data-sweep-unnamed]",
      ) === null,
  );

/** How far the page can scroll sideways, in pixels: it never should. */
export const spill = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** What a thumb would miss: the visible controls under 44 px, enlarged area included. */
export const smallTargets = (page: Page) =>
  page.evaluate(() => {
    const found: string[] = [];
    for (const target of document.querySelectorAll<HTMLElement>(
      'a[href], button, input, textarea, summary, [role="radio"], [role="switch"], [role="slider"]',
    )) {
      const box = target.getBoundingClientRect();
      if (
        box.width === 0 ||
        box.height === 0 ||
        // A link inside a sentence is exempt, as in WCAG 2.5.8.
        target.closest(".prose, main p, [inert], [hidden], dialog:not([open])") ||
        // The form's own copy of a choice, under the key that shows it: nothing presses it.
        target.matches('input[aria-hidden="true"]')
      )
        continue;
      const area = getComputedStyle(target, "::after");
      const grown = (side: string) => (area.content === "none" ? 0 : Number.parseFloat(side) || 0);
      const width = Math.max(box.width, grown(area.width));
      const height = Math.max(box.height, grown(area.height));
      if (width < 44 || height < 44)
        found.push(`${Math.round(width)}x${Math.round(height)} ${target.outerHTML.slice(0, 140)}`);
    }
    return found;
  });

/** Invented data only: "Nova" is a fictitious publisher. */
export const OWNER = {
  email: "camille@nova.example",
  name: "Camille R.",
  password: "nova correct horse battery",
};

export type Call = <T>(method: string, path: string, body?: unknown) => Promise<T>;

/** A client of the server's routes, with a cookie or a token. */
export function client(origin: string, headers: Record<string, string>): Call {
  return async <T>(method: string, path: string, body?: unknown) => {
    const response = await fetch(origin + path, {
      method,
      headers: { Origin: origin, "Content-Type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${text}`);
    return (text ? JSON.parse(text) : undefined) as T;
  };
}

export type Owner = {
  /** Browser options of a signed-in context. */
  signedIn: BrowserContextOptions;
  call: Call;
  totpSecret: Buffer;
};

/** Creates the owner through the server's routes (a password and the 6-digit code). */
export async function createOwner(app: App, name = OWNER.name): Promise<Owner> {
  const token = app.enrollLink.split("#")[1] ?? "";
  const visitor = client(app.origin, {});
  const { totp } = await visitor<{ totp: { secret: string } }>("POST", "/auth/enroll/start", {
    token,
    email: OWNER.email,
    name,
  });
  const totpSecret = base32Decode(totp.secret);
  // Cookies are read from the response itself: `client` is for what comes after.
  const finished = await fetch(`${app.origin}/auth/enroll/finish`, {
    method: "POST",
    headers: { Origin: app.origin, "Content-Type": "application/json" },
    body: JSON.stringify({
      token,
      password: OWNER.password,
      // The code of the previous half minute: the current one stays usable by the tests.
      factor: { type: "totp", code: currentCode(totpSecret, -1) },
    }),
  });
  if (!finished.ok) throw new Error(`enroll: ${finished.status} ${await finished.text()}`);
  const pairs = finished.headers
    .getSetCookie()
    .map((line) => /^([^=]+)=([^;]+)/.exec(line))
    .filter((match) => match !== null)
    .map(([, name = "", value = ""]) => ({ name, value }));
  return {
    signedIn: {
      storageState: {
        cookies: pairs.map((pair) => ({
          ...pair,
          domain: "localhost",
          path: "/",
          expires: -1,
          httpOnly: true,
          secure: false,
          sameSite: "Lax" as const,
        })),
        origins: [],
      },
    },
    call: client(app.origin, {
      Cookie: pairs.map(({ name, value }) => `${name}=${value}`).join("; "),
    }),
    totpSecret,
  };
}
