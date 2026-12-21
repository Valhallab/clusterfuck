import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ServerModule } from "../../app.ts";
import { createApp } from "../../app.ts";
import { type Actor, requireActor } from "../../auth/actor.ts";
import {
  ageAuthentication,
  Browser,
  EMAIL,
  enroll,
  ORIGIN,
  PASSWORD,
  passkeyLogin,
  testApp,
} from "../../auth/testkit.ts";
import { createActor, disableActor } from "../../core/actors.ts";
import { createSpace } from "../../core/spaces.ts";
import { createTicket, getTicket } from "../../core/tickets.ts";
import { loadEnv } from "../../env.ts";
import { memoryDb } from "../../test/helpers.ts";

const DEV_TOKEN = "nova-dev-token-0123456789abcdefghijklmnop";

/** Another module's routes, guarded by the seam only (as the API module does). */
const ticketsModule: ServerModule = {
  name: "nova tickets",
  register(app, deps) {
    app.get("/api/v1/nova/tickets/:key", requireActor(deps, "read"), (c) =>
      c.json(getTicket(deps.db, c.get("actor"), c.req.param("key"))),
    );
    app.post("/api/v1/nova/tickets", requireActor(deps, "write"), async (c) =>
      c.json(createTicket(deps.db, c.get("actor"), await c.req.json()), 201),
    );
    app.post("/mcp-nova", requireActor(deps, "read"), (c) => c.json({ ok: true }));
  },
};

/** Owner signed in, spaces NV and LAB with one ticket each, and a bearer helper. */
async function setup() {
  const t = testApp({}, [ticketsModule]);
  const o = await enroll(t, "passkey");
  const system: Actor = {
    id: 0,
    kind: "system",
    name: "Nova",
    label: null,
    canWrite: true,
    spaces: "all",
  };
  const sys = { ...system, id: createActor(t.db, { kind: "system", name: "Nova" }).id };
  createSpace(t.db, sys, { key: "NV", name: "Nova" });
  createSpace(t.db, sys, { key: "LAB", name: "Nova Lab" });
  createTicket(t.db, sys, { space: "NV", title: "Nova first" });
  createTicket(t.db, sys, { space: "LAB", title: "Lab first" });
  const token = async (body: { name: string; canWrite: boolean; spaces: "all" | string[] }) => {
    const r = await o.browser.post("/auth/tokens", body);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    return r.body as { token: { id: number; prefix: string }; secret: string };
  };
  const agent = (secret: string, extra: Record<string, string> = {}) => ({
    authorization: `Bearer ${secret}`,
    ...extra,
  });
  return { t, o, token, agent };
}

describe("agent tokens", () => {
  it("creates a token shown once, stored hashed; the agent acts under the token's name", async () => {
    const { t, o, token, agent } = await setup();
    const { token: info, secret } = await token({
      name: "Nova orchestrator",
      canWrite: true,
      spaces: "all",
    });
    assert.match(secret, /^cf_[A-Za-z0-9_-]{43}$/);
    assert.equal(info.prefix, secret.slice(0, 8));
    const list = await o.browser.get("/auth/tokens");
    assert.equal(JSON.stringify(list.body).includes(secret), false, "never shown again");
    const b = new Browser(t.app);
    b.jar.clear();
    const who = await b.get("/api/v1/whoami", agent(secret, { "x-actor-label": "Nightly triage" }));
    assert.equal(who.status, 200);
    assert.deepEqual(
      {
        kind: who.body.kind,
        name: who.body.name,
        label: who.body.label,
        canWrite: who.body.canWrite,
        spaces: who.body.spaces,
      },
      {
        kind: "agent",
        name: "Nova orchestrator",
        label: "Nightly triage",
        canWrite: true,
        spaces: "all",
      },
    );
    const created = await b.post(
      "/api/v1/nova/tickets",
      { space: "NV", title: "From the agent" },
      agent(secret),
    );
    assert.equal(created.status, 201, "a bearer write needs no Origin");
  });

  it("read-only token cannot write; space-limited token cannot see other spaces", async () => {
    const { t, token, agent } = await setup();
    const reader = (await token({ name: "Nova reader", canWrite: false, spaces: "all" })).secret;
    const nv = (await token({ name: "Nova NV", canWrite: true, spaces: ["nv"] })).secret;
    const b = new Browser(t.app);
    b.origin = null;
    assert.equal((await b.get("/api/v1/nova/tickets/LAB-1", agent(reader))).status, 200);
    const write = await b.post("/api/v1/nova/tickets", { space: "NV", title: "x" }, agent(reader));
    assert.equal(write.status, 403);
    assert.equal(write.body.error?.code, "forbidden");
    assert.equal((await b.get("/api/v1/nova/tickets/NV-1", agent(nv))).status, 200);
    const hidden = await b.get("/api/v1/nova/tickets/LAB-1", agent(nv));
    assert.equal(hidden.status, 404);
    const elsewhere = await b.post("/api/v1/nova/tickets", { space: "LAB", title: "x" }, agent(nv));
    assert.equal(elsewhere.status, 404);
  });

  it("revoking refuses the very next request; the name is free again", async () => {
    const { t, o, token, agent } = await setup();
    const { token: info, secret } = await token({
      name: "Nova agent",
      canWrite: true,
      spaces: "all",
    });
    const b = new Browser(t.app);
    assert.equal((await b.get("/api/v1/whoami", agent(secret))).status, 200);
    assert.equal((await o.browser.del(`/auth/tokens/${info.id}`)).status, 204);
    assert.equal((await b.get("/api/v1/whoami", agent(secret))).status, 401);
    assert.equal((await o.browser.del(`/auth/tokens/${info.id}`)).status, 404);
    const list = (await o.browser.get("/auth/tokens")).body.tokens as {
      revokedAt: string | null;
    }[];
    assert.notEqual(list[0]?.revokedAt, null);
    assert.equal(
      (await token({ name: "Nova agent", canWrite: false, spaces: "all" })).token.prefix.length,
      8,
    );
  });

  it("refuses a duplicate active name, an unknown space, an empty list", async () => {
    const { o, token } = await setup();
    await token({ name: "Nova twin", canWrite: true, spaces: "all" });
    const twin = await o.browser.post("/auth/tokens", {
      name: "nova TWIN",
      canWrite: true,
      spaces: "all",
    });
    assert.equal(twin.status, 409);
    assert.equal(twin.body.error?.code, "name_taken");
    const unknown = await o.browser.post("/auth/tokens", {
      name: "Nova x",
      canWrite: true,
      spaces: ["ZZ"],
    });
    assert.equal(unknown.status, 400);
    assert.match(unknown.body.error?.message ?? "", /unknown space ZZ/);
    const empty = await o.browser.post("/auth/tokens", {
      name: "Nova y",
      canWrite: true,
      spaces: [],
    });
    assert.equal(empty.status, 400);
  });

  it("notes the last use at most once a minute", async () => {
    const { t, token, agent } = await setup();
    const { token: info, secret } = await token({
      name: "Nova clock",
      canWrite: true,
      spaces: "all",
    });
    const b = new Browser(t.app);
    const lastUsed = () =>
      t.db.one<{ last_used_at: number | null }>(
        "SELECT last_used_at FROM agent_tokens WHERE id = ?",
        info.id,
      ).last_used_at;
    assert.equal(lastUsed(), null);
    await b.get("/api/v1/whoami", agent(secret));
    const first = lastUsed();
    assert.ok(first !== null);
    const writes = () => t.db.queries;
    const before = writes();
    await b.get("/api/v1/whoami", agent(secret));
    assert.equal(lastUsed(), first, "not written again within a minute");
    assert.ok(writes() - before <= 2, "one read, no write");
    t.db.run("UPDATE agent_tokens SET last_used_at = last_used_at - 61000 WHERE id = ?", info.id);
    await b.get("/api/v1/whoami", agent(secret));
    assert.ok((lastUsed() ?? 0) > (first ?? 0) - 61_000);
  });

  it("takes the token only from Authorization: Bearer, never the address or a cookie", async () => {
    const { t, token } = await setup();
    const { secret } = await token({ name: "Nova query", canWrite: true, spaces: "all" });
    const b = new Browser(t.app);
    assert.equal((await b.get(`/api/v1/whoami?token=${secret}`)).status, 401);
    assert.equal((await b.get(`/api/v1/whoami?access_token=${secret}`)).status, 401);
    b.jar.set("__Host-cf_session", secret);
    assert.equal((await b.get("/api/v1/whoami")).status, 401);
  });

  it("refuses account routes to an agent token", async () => {
    const { t, token, agent } = await setup();
    const { secret } = await token({ name: "Nova sneaky", canWrite: true, spaces: "all" });
    const b = new Browser(t.app);
    for (const path of ["/auth/account", "/auth/tokens", "/auth/sessions", "/auth/preferences"]) {
      const r = await b.get(path, agent(secret));
      assert.equal(r.status, 403, path);
    }
    const create = await b.post(
      "/auth/tokens",
      { name: "Nova more", canWrite: true, spaces: "all" },
      agent(secret),
    );
    assert.equal(create.status, 403);
  });
});

describe("refused actors", () => {
  it("refuses a disabled actor, behind a session or a token", async () => {
    const { t, o, token, agent } = await setup();
    const { secret } = await token({ name: "Nova disabled", canWrite: true, spaces: "all" });
    const tokenActorId = t.db.one<{ actor_id: number }>(
      "SELECT actor_id FROM agent_tokens",
    ).actor_id;
    disableActor(t.db, tokenActorId);
    assert.equal((await new Browser(t.app).get("/api/v1/whoami", agent(secret))).status, 401);
    const ownerActorId = t.db.one<{ actor_id: number }>("SELECT actor_id FROM accounts").actor_id;
    disableActor(t.db, ownerActorId);
    assert.equal((await o.browser.get("/api/v1/whoami")).status, 401);
    assert.equal((await o.browser.get("/auth/session")).body.state, "signed_out");
    assert.equal(
      (await new Browser(t.app).post("/auth/login", { email: EMAIL, password: PASSWORD })).status,
      401,
    );
  });

  it("an invalid Authorization header never falls back to the session cookie", async () => {
    const { o } = await setup();
    assert.equal((await o.browser.get("/api/v1/whoami")).status, 200);
    assert.equal(
      (await o.browser.get("/api/v1/whoami", { authorization: "Bearer cf_nothing" })).status,
      401,
    );
    assert.equal(
      (await o.browser.get("/api/v1/whoami", { authorization: "Basic abc" })).status,
      401,
    );
  });

  it("refuses the development token in production, accepts it in test and development", async () => {
    const env = {
      ...loadEnv({ NODE_ENV: "production", AUTH_SECRET: "x".repeat(32), PUBLIC_ORIGIN: ORIGIN }),
      DEV_TOKEN, // forced in, bypassing the start-up check
    };
    const prod = createApp({ db: memoryDb(), env });
    const r = await prod.request("/api/v1/whoami", {
      headers: { authorization: `Bearer ${DEV_TOKEN}` },
    });
    assert.equal(r.status, 401);
    for (const NODE_ENV of ["test", "development"]) {
      const app = createApp({ db: memoryDb(), env: loadEnv({ NODE_ENV, DEV_TOKEN }) });
      const ok = await app.request("/api/v1/whoami", {
        headers: { authorization: `Bearer ${DEV_TOKEN}` },
      });
      assert.equal(ok.status, 200, NODE_ENV);
    }
  });
});

describe("CSRF", () => {
  it("refuses a cookie write to another module's route without our Origin", async () => {
    const { o } = await setup();
    const body = { space: "NV", title: "Nova via cookie" };
    const cases: [Record<string, string>, number][] = [
      [{ origin: ORIGIN }, 201],
      [{ origin: "https://evil.test" }, 403],
      [{ origin: "https://sub.cf.nova.test" }, 403],
      [{ origin: "null" }, 403],
      [{ "sec-fetch-site": "same-origin" }, 201],
      [{ "sec-fetch-site": "same-site" }, 403],
      [{ "sec-fetch-site": "cross-site" }, 403],
      [{}, 403],
    ];
    o.browser.origin = null;
    for (const [headers, status] of cases) {
      const r = await o.browser.post("/api/v1/nova/tickets", body, headers);
      assert.equal(r.status, status, JSON.stringify(headers));
      if (status === 403) assert.equal(r.body.error?.code, "forbidden");
    }
    // Also on routes guarded for reading but written with POST (the MCP endpoint).
    assert.equal(
      (await o.browser.post("/mcp-nova", {}, { origin: "https://evil.test" })).status,
      403,
    );
    assert.equal((await o.browser.post("/mcp-nova", {}, { origin: ORIGIN })).status, 200);
    // Reads by cookie need no Origin.
    assert.equal((await o.browser.get("/api/v1/nova/tickets/NV-1")).status, 200);
  });

  it("refuses every write under /auth from another origin, sign-in included", async () => {
    const { t, o } = await setup();
    const b = new Browser(t.app);
    b.origin = "https://evil.test";
    assert.equal((await b.post("/auth/login", { email: EMAIL, password: PASSWORD })).status, 403);
    assert.equal((await b.post("/auth/passkey/options")).status, 403);
    o.browser.origin = "https://evil.test";
    assert.equal((await o.browser.post("/auth/logout")).status, 403);
    assert.equal((await o.browser.del("/auth/sessions")).status, 403);
    o.browser.origin = null;
    assert.equal((await o.browser.post("/auth/recovery-codes")).status, 403);
    o.browser.origin = ORIGIN;
    assert.equal((await o.browser.get("/api/v1/whoami")).status, 200, "still signed in");
  });
});

describe("a login waiting for its second factor opens nothing", () => {
  it("is refused by every route except the second-factor ones", async () => {
    const { t } = await setup();
    const b = new Browser(t.app);
    const first = await b.post("/auth/login", { email: EMAIL, password: PASSWORD });
    assert.equal(first.status, 200);
    assert.ok(b.jar.has("__Host-cf_pending"));
    // Routes a waiting login may reach (they need no session, or are the second step itself).
    const open = new Set([
      "GET /auth/session",
      "POST /auth/login",
      "POST /auth/login/totp",
      "POST /auth/login/recovery",
      "POST /auth/passkey/options",
      "POST /auth/passkey/login",
      "POST /auth/logout",
      "POST /auth/enroll/check",
      "POST /auth/enroll/start",
      "POST /auth/enroll/finish",
      "GET /healthz",
    ]);
    const routes = t.app.routes.filter((r) => r.method !== "ALL" && !r.path.includes("*"));
    assert.ok(routes.length > 25);
    for (const r of routes) {
      const key = `${r.method} ${r.path}`;
      if (open.has(key)) continue;
      const path = r.path.replace(/:[a-z]+/g, "1").replace(/\/NV-1$/, "/NV-1");
      const res = await b.request(
        r.method,
        path,
        r.method === "GET" || r.method === "DELETE" ? undefined : {},
      );
      assert.equal(res.status, 401, `${key} answered ${res.status}`);
    }
  });
});

describe("sign-in state", () => {
  it("reports signed out, waiting, signed in with reauthUntil and preferences", async () => {
    const { t, o } = await setup();
    const b = new Browser(t.app);
    assert.deepEqual((await b.get("/auth/session")).body, { state: "signed_out" });
    const s = await o.browser.get("/auth/session");
    assert.equal(s.body.state, "signed_in");
    assert.ok(Date.parse(s.body.reauthUntil as string) > Date.now());
    assert.deepEqual(s.body.preferences, { theme: "system", accent: "lime" });
    assert.equal(s.headers.get("cache-control"), "no-store");
    ageAuthentication(t.db, 20);
    assert.ok(
      Date.parse((await o.browser.get("/auth/session")).body.reauthUntil as string) < Date.now(),
    );
    await passkeyLogin(o.browser, o.authenticator);
    assert.ok(
      Date.parse((await o.browser.get("/auth/session")).body.reauthUntil as string) > Date.now(),
    );
  });

  it("answers unknown /auth paths with a JSON 404", async () => {
    const { o } = await setup();
    const r = await o.browser.get("/auth/nothing-here");
    assert.equal(r.status, 404);
    assert.equal(r.body.error?.code, "not_found");
  });
});
