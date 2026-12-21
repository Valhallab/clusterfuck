// A request may reach the server in two parts: the headers, which pass the guard, then the body.
// Between the two its credential can be revoked: over a real connection, it must write nothing.
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { connect } from "node:net";
import { after, before, describe, it } from "node:test";
import { type ServerType, serve } from "@hono/node-server";
import { Hono } from "hono";
import { contentHash } from "../import/linear.ts";
import { type AppEnv, requireActor } from "./actor.ts";
import { closeOtherSessions } from "./sessions.ts";
import {
  addTotp,
  ageAuthentication,
  Browser,
  type CreationOptions,
  currentCode,
  enroll,
  ORIGIN,
  PASSWORD,
  passkeyLogin,
  type RequestOptions,
  SoftAuthenticator,
  setupTotp,
  type TestApp,
  testApp,
} from "./testkit.ts";
import { createToken, revokeToken } from "./tokens.ts";

describe("a credential revoked between the headers and the body of a request", () => {
  let t: TestApp;
  let browser: Browser;
  let authenticator: SoftAuthenticator;
  let server: ServerType;
  before(async () => {
    t = testApp();
    ({ browser, authenticator } = await enroll(t));
    await browser.post("/api/v1/spaces", { key: "NV", name: "Nova" });
    await browser.post("/api/v1/tickets", { space: "NV", title: "First" });
    server = await new Promise((resolve) => {
      const s = serve({ fetch: t.app.fetch, hostname: "127.0.0.1", port: 0 }, () => resolve(s));
    });
  });
  after(() => {
    server.close();
    t.db.close();
  });

  /** Sends the headers, runs `between` once the guard has let them through, then sends the body. */
  async function inTwoParts(
    route: string,
    headers: Record<string, string>,
    data: object,
    between: () => void,
    /** Runs once the body is in too, while the route is still checking a password. */
    during?: () => void,
  ): Promise<string> {
    const body = JSON.stringify(data);
    const socket = connect((server.address() as AddressInfo).port, "127.0.0.1");
    const reply = new Promise<string>((resolve, reject) => {
      let text = "";
      socket.setEncoding("utf8");
      socket.on("data", (part) => {
        text += part;
      });
      socket.on("end", () => resolve(text));
      socket.on("error", reject);
    });
    const guarded = t.db.queries;
    const all = {
      host: "nova.test",
      connection: "close",
      accept: "application/json, text/event-stream",
      "content-type": "application/json",
      "content-length": String(Buffer.byteLength(body)),
      ...headers,
    };
    const lines = Object.entries(all).map(([name, value]) => `${name}: ${value}\r\n`);
    socket.write(`${route} HTTP/1.1\r\n${lines.join("")}\r\n`);
    // The guard reads the credential in the database: that is when the headers are through.
    while (t.db.queries === guarded) await new Promise((resolve) => setTimeout(resolve, 2));
    between();
    const reading = t.db.queries;
    socket.write(body);
    if (during) {
      while (t.db.queries === reading) await new Promise((resolve) => setImmediate(resolve));
      during();
    }
    // Two answers are compared whole, but for the second they were given.
    return (await reply).replace(/^date: .*\r\n/im, "");
  }

  let made = 0;
  /** A new write token: its headers, and how to revoke it. */
  function token() {
    const { token, secret } = createToken(t.db, 1, {
      name: `Nova agent ${made++}`,
      canWrite: true,
      spaces: "all",
    });
    return {
      headers: { authorization: `Bearer ${secret}` },
      revoke: () => void revokeToken(t.db, token.id),
    };
  }
  const count = () => t.db.one<{ n: number }>("SELECT count(*) AS n FROM tickets").n;

  const ticket = { space: "NV", title: "Late" };
  const rpc = {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name: "create_tickets", arguments: { tickets: [ticket] } },
  };

  it("writes when nothing is revoked: the requests below are good ones", async () => {
    const { headers } = token();
    const n = count();
    assert.match(
      await inTwoParts("POST /api/v1/tickets", headers, ticket, () => {}),
      /^HTTP\/1.1 201 /,
    );
    assert.match(await inTwoParts("POST /mcp", headers, rpc, () => {}), /Created NV-/);
    assert.equal(count(), n + 2);
  });

  it("an agent token: the API answers 401", async () => {
    const { headers, revoke } = token();
    const n = count();
    const reply = await inTwoParts("POST /api/v1/tickets", headers, ticket, revoke);
    assert.match(reply, /^HTTP\/1.1 401 /);
    assert.match(reply, /www-authenticate: Bearer/i);
    assert.match(reply, /"code":"unauthorized"/);
    assert.equal(count(), n);
  });

  it("an agent token: the API does not tell what exists either", async () => {
    const change = { title: "Late", project: "P-NV-99" };
    const late = async (key: string) => {
      const { headers, revoke } = token();
      let before = "";
      const reply = await inTwoParts(`PATCH /api/v1/tickets/${key}`, headers, change, () => {
        revoke();
        before = contentHash(t.db);
      });
      assert.equal(contentHash(t.db), before);
      return reply;
    };
    const known = await late("NV-1");
    assert.match(known, /^HTTP\/1.1 401 .*"code":"unauthorized"/s);
    assert.equal(known, await late("NV-99"));
    assert.equal(known, await late("LAB-1"));
  });

  it("every credential gives an actor that can be checked again", async () => {
    const { headers, revoke } = token();
    for (const [name, sent, end] of [
      ["agent token", headers, revoke],
      ["session", { cookie: browser.cookie }, () => closeOtherSessions(t.db, 1, null)],
    ] as const) {
      let checked = false;
      const probe = new Hono<AppEnv>();
      probe.get("/probe", requireActor({ db: t.db, env: t.env }, "read"), (c) => {
        c.get("actor").recheck();
        end();
        assert.throws(() => c.get("actor").recheck(), { code: "unauthorized" }, name);
        checked = true;
        return c.body(null, 204);
      });
      await probe.request("/probe", { headers: sent });
      assert.ok(checked, name);
    }
  });

  it("an agent token: the MCP tool is refused", async () => {
    const { headers, revoke } = token();
    const n = count();
    const reply = await inTwoParts("POST /mcp", headers, rpc, revoke);
    assert.match(reply, /"isError":true/);
    assert.match(reply, /unauthorized: /);
    assert.equal(count(), n);
  });

  it("an agent token: an MCP tool that only reads is refused too", async () => {
    const read = {
      ...rpc,
      params: { name: "get_ticket", arguments: { key: "NV-1" } },
    };
    const good = token();
    assert.match(await inTwoParts("POST /mcp", good.headers, read, () => {}), /"title":"First"/);
    const { headers, revoke } = token();
    const reply = await inTwoParts("POST /mcp", headers, read, revoke);
    assert.doesNotMatch(reply, /First/);
    assert.match(reply, /"isError":true/);
    // The same words as the 401 the next request gets.
    const next = await t.app.request("/mcp", { method: "POST", headers });
    assert.equal(next.status, 401);
    const { error } = (await next.json()) as { error: { code: string; message: string } };
    assert.ok(reply.includes(JSON.stringify(`${error.code}: ${error.message}`)), reply);
  });

  it("the owner's session", async () => {
    const n = count();
    const reply = await inTwoParts(
      "POST /api/v1/tickets",
      { cookie: browser.cookie, origin: ORIGIN },
      ticket,
      () => closeOtherSessions(t.db, 1, null),
    );
    assert.match(reply, /^HTTP\/1.1 401 /);
    assert.equal(count(), n);
  });

  // ---- The owner's account: what a session closed (or too old) in between must not change ----

  type Change = {
    route: string;
    /** The body, made with the session that is about to close. */
    data: (b: Browser) => Promise<object> | object;
    /** Refused with `reauth_required` once the last full authentication is too old. */
    recent: boolean;
    /**
     * The body with a wrong password, when it holds one. Checking it takes a while: the session may
     * also be closed meanwhile.
     */
    wrong?: object;
  };
  const changes: Change[] = [
    {
      route: "POST /auth/tokens",
      data: () => ({ name: "Nova late", canWrite: true, spaces: "all" }),
      recent: true,
    },
    {
      route: "POST /auth/passkeys",
      data: async (b) => {
        const { options } = (await b.post("/auth/passkeys/options")).body;
        const response = new SoftAuthenticator().register(options as CreationOptions);
        return { name: "Nova late", response };
      },
      recent: true,
    },
    {
      route: "PATCH /auth/passkeys/1",
      data: () => ({ name: `Nova late ${made++}` }),
      recent: false,
    },
    {
      route: "PATCH /auth/preferences",
      data: () => ({ theme: "dark" }),
      recent: false,
    },
    {
      route: "POST /auth/totp",
      data: async (b) => ({ code: currentCode(await setupTotp(b)) }),
      recent: true,
    },
    {
      route: "POST /auth/confirm/password",
      data: async (b) => ({ password: PASSWORD, code: currentCode(await addTotp(b), 1) }),
      recent: false,
      wrong: { password: "wrong", code: "000000" },
    },
    {
      route: "POST /auth/confirm/passkey",
      data: async (b) => {
        const { options } = (await b.post("/auth/confirm/passkey/options")).body;
        return { response: authenticator.assert(options as RequestOptions) };
      },
      recent: false,
    },
    // Last: it closes every session and changes the password.
    {
      route: "POST /auth/password",
      data: () => ({ current: PASSWORD, new: "nova other horse battery" }),
      recent: true,
      wrong: { current: "wrong", new: "nova other horse battery" },
    },
  ];

  /** Sends the change in two parts; returns its answer and the one the next request gets. */
  async function late(change: Change, cut: () => void, when: "between" | "during" = "between") {
    const b = new Browser(t.app);
    // Its own address: sign-ins are limited per address.
    b.ip = `198.51.100.${made++}`;
    assert.equal((await passkeyLogin(b, authenticator)).status, 200);
    const data = await change.data(b);
    const headers = { cookie: b.cookie, origin: ORIGIN };
    const send = (between: () => void, during?: () => void) =>
      inTwoParts(change.route, headers, data, between, during);
    let before = "";
    const now = () => {
      cut();
      before = contentHash(t.db);
    };
    const got = await (when === "between" ? send(now) : send(() => {}, now));
    return { got, before, after: contentHash(t.db), next: () => send(() => {}) };
  }

  /** Refused like the next request, whose headers already meet the closed (or old) session. */
  async function refused(answer: RegExp, sent: ReturnType<typeof late>) {
    const { got, before, after, next } = await sent;
    assert.match(got, answer);
    assert.equal(after, before);
    assert.equal(got, await next());
  }

  for (const change of changes)
    it(`the owner's account: ${change.route}`, async () => {
      const close = () => void closeOtherSessions(t.db, 1, null);
      const closed = /^HTTP\/1.1 401 .*"code":"unauthorized"/s;
      await refused(closed, late(change, close));
      // Nor does it learn whether what it sent was right.
      await refused(closed, late({ ...change, data: () => ({}) }, close));
      const { wrong } = change;
      if (wrong) {
        await refused(closed, late({ ...change, data: () => wrong }, close));
        await refused(closed, late(change, close, "during"));
      }

      if (change.recent)
        await refused(
          /^HTTP\/1.1 403 .*"code":"reauth_required"/s,
          late(change, () => ageAuthentication(t.db, 60)),
        );

      // The same request with nothing in between is a good one.
      assert.match((await late(change, () => {})).got, /^HTTP\/1.1 20[01] /);
    });

  it("the list above misses no route that reads a body, then changes the account", () => {
    // They need no session, or change nothing in the database.
    const others = [
      /^POST \/auth\/(login|passkey|enroll)\b/,
      /^POST \/auth\/logout$/,
      /\/(options|setup)$/,
      // No body: the only check is the one in the transaction.
      /^DELETE /,
      /^POST \/auth\/recovery-codes$/,
    ];
    const routes = t.app.routes
      .filter((r) => r.path.startsWith("/auth/") && !["ALL", "GET"].includes(r.method))
      .map((r) => `${r.method} ${r.path.replace(":id", "1")}`)
      .filter((route) => !others.some((o) => o.test(route)));
    assert.deepEqual([...new Set(routes)].sort(), changes.map((c) => c.route).sort());
  });
});
