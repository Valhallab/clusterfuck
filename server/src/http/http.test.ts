import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { Hono } from "hono";
import { createApp, type ServerModule } from "../app.ts";
import { type Actor, type AppEnv, checkAccess, requireActor } from "../auth/actor.ts";
import { notFound } from "../core/errors.ts";
import { loadEnv } from "../env.ts";
import { memoryDb } from "../test/helpers.ts";
import { registerUi } from "./ui.ts";

const TOKEN = "nova-dev-token-0123456789abcdefghijklmnop";
/** Production needs AUTH_SECRET. */
const PROD = { NODE_ENV: "production", AUTH_SECRET: "nova-auth-secret-0123456789abcdefghijkl" };

function app(extra: ServerModule[] = [], env: Record<string, string> = {}) {
  const db = memoryDb();
  return createApp({ db, env: loadEnv({ NODE_ENV: "test", DEV_TOKEN: TOKEN, ...env }) }, extra);
}
const auth = { authorization: `Bearer ${TOKEN}` };
type Body = { error: { code: string; message: string } } & Record<string, unknown>;
const body = async (r: Response) => (await r.json()) as Body;

describe("health and headers", () => {
  it("answers /healthz without access, with security headers", async () => {
    const res = await app().request("/healthz");
    assert.equal(res.status, 200);
    assert.deepEqual(Object.keys(await body(res)).sort(), ["ok", "version"]);
    const csp = res.headers.get("content-security-policy") ?? "";
    assert.match(csp, /default-src 'self'/);
    assert.match(csp, /script-src 'self';/);
    assert.doesNotMatch(csp, /unsafe|https?:/);
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    assert.equal(res.headers.get("referrer-policy"), "no-referrer");
    assert.equal(res.headers.get("x-powered-by"), null);
  });

  it("lets no browser keep private data on disk, refusals included", async () => {
    const init = { jsonrpc: "2.0", id: 1, method: "tools/list" };
    const rpc = {
      method: "POST",
      headers: {
        ...auth,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify(init),
    };
    for (const [path, status, request] of [
      ["/api/v1/spaces", 200, { headers: auth }],
      ["/api/v1/spaces", 401, {}],
      ["/api/v1/nothing", 404, { headers: auth }],
      ["/mcp", 200, rpc],
      ["/mcp", 401, { method: "POST" }],
      ["/auth/session", 200, {}],
      ["/auth/account", 401, {}],
      ["/auth/login", 403, { method: "POST", headers: { origin: "https://other.test" } }],
    ] as const) {
      const res = await app().request(path, request);
      assert.equal(res.status, status, path);
      assert.equal(res.headers.get("cache-control"), "no-store", `${path} ${status}`);
    }
    assert.equal((await app().request("/healthz")).headers.get("cache-control"), null);
  });

  it("answers unknown routes with a JSON 404", async () => {
    const res = await app().request("/api/v1/nothing");
    assert.equal(res.status, 404);
    assert.equal((await body(res)).error.code, "not_found");
  });
});

describe("access seam", () => {
  it("refuses a request without a token, or with a wrong one", async () => {
    for (const headers of [{}, { authorization: "Bearer wrong" }, { authorization: TOKEN }]) {
      const res = await app().request("/api/v1/whoami", { headers });
      assert.equal(res.status, 401);
      assert.equal((await body(res)).error.code, "unauthorized");
      assert.match(res.headers.get("www-authenticate") ?? "", /Bearer/);
    }
  });

  it("refuses the development token when none is configured", async () => {
    const db = memoryDb();
    const a = createApp({ db, env: loadEnv({ NODE_ENV: "test" }) });
    assert.equal((await a.request("/api/v1/whoami", { headers: auth })).status, 401);
  });

  it("gives the development actor, with the session label", async () => {
    const res = await app().request("/api/v1/whoami", {
      headers: { ...auth, "x-actor-label": "Run NV-7" },
    });
    assert.equal(res.status, 200);
    assert.deepEqual(await body(res), {
      id: 1,
      kind: "agent",
      name: "Development token",
      label: "Run NV-7",
      canWrite: true,
      spaces: "all",
    });
  });

  it("refuses a label over 60 characters", async () => {
    const res = await app().request("/api/v1/whoami", {
      headers: { ...auth, "x-actor-label": "x".repeat(61) },
    });
    assert.equal(res.status, 400);
  });

  it("refuses writing to a read-only actor", () => {
    const reader: Actor = {
      id: 1,
      kind: "agent",
      name: "R",
      label: null,
      canWrite: false,
      spaces: "all",
    };
    assert.throws(() => checkAccess(reader, "write"), /read-only/);
    assert.doesNotThrow(() => checkAccess(reader, "read"));
  });

  it("maps business errors and oversized bodies to JSON", async () => {
    const mod: ServerModule = {
      name: "test",
      register(a, deps) {
        a.get("/api/v1/missing", requireActor(deps, "read"), () => {
          throw notFound("Ticket NV-9");
        });
        a.post("/api/v1/echo", requireActor(deps, "write"), async (c) =>
          c.json(await c.req.json()),
        );
      },
    };
    const a = app([mod]);
    const res = await a.request("/api/v1/missing", { headers: auth });
    assert.equal(res.status, 404);
    assert.deepEqual(await body(res), {
      error: { code: "not_found", message: "Ticket NV-9 not found" },
    });
    const big = await a.request("/api/v1/echo", {
      method: "POST",
      headers: { ...auth, "content-type": "application/json" },
      body: JSON.stringify({ x: "y".repeat(1_100_000) }),
    });
    assert.equal(big.status, 413);
  });
});

describe("environment", () => {
  it("refuses a development token in production, and a short one", () => {
    assert.throws(
      () => loadEnv({ NODE_ENV: "production", DEV_TOKEN: TOKEN }),
      /must not be set in production/,
    );
    assert.throws(() => loadEnv({ DEV_TOKEN: "short" }), /at least 32/);
    assert.equal(loadEnv({ ...PROD, DEV_TOKEN: "" }).DEV_TOKEN, undefined);
    assert.equal(loadEnv({}).PORT, 4610);
  });
});

describe("interface", () => {
  it("serves files, falls back to index.html, never for server paths", async () => {
    const dir = join(import.meta.dirname, "../../../.tmp/ui-test");
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(join(dir, "assets"), { recursive: true });
    writeFileSync(join(dir, "index.html"), "<!doctype html><title>UI</title>");
    writeFileSync(join(dir, "assets", "app-1.js"), "console.log(1)");
    writeFileSync(join(dir, "boot.js"), "console.log(0)");
    const a = new Hono<AppEnv>();
    registerUi(a, { db: memoryDb(), env: loadEnv(PROD) }, dir);
    const page = await a.request("/tickets/NV-1");
    assert.equal(page.status, 200);
    assert.match(await page.text(), /<title>UI/);
    const js = await a.request("/assets/app-1.js");
    assert.match(js.headers.get("cache-control") ?? "", /immutable/);
    // A file whose name never changes: a proxy that caches by extension must ask again.
    const boot = await a.request("/boot.js");
    assert.equal(await boot.text(), "console.log(0)");
    assert.equal(boot.headers.get("cache-control"), "no-cache");
    assert.equal((await a.request("/api/v1/x")).status, 404);
    for (const path of [
      "/assets/../../package.json",
      "/%2e%2e/%2e%2e/%2e%2e/package.json",
      "/..%2f..%2fpackage.json",
    ])
      assert.doesNotMatch(await (await a.request(path)).text(), /"name": "clusterfuck"/, path);
    rmSync(dir, { recursive: true, force: true });
  });
});
