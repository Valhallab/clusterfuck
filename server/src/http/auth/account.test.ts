import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { logEvent } from "../../auth/events.ts";
import {
  addTotp,
  ageAuthentication,
  Browser,
  type CreationOptions,
  currentCode,
  EMAIL,
  enroll,
  PASSWORD,
  passkeyLogin,
  SoftAuthenticator,
  testApp,
} from "../../auth/testkit.ts";

describe("passkeys of the account", () => {
  it("adds a named passkey, renames it, removes it; never the last second factor", async () => {
    const t = testApp();
    const o = await enroll(t, "passkey");
    const opts = await o.browser.post("/auth/passkeys/options");
    const options = opts.body.options as CreationOptions & {
      excludeCredentials: unknown[];
      authenticatorSelection: Record<string, unknown>;
    };
    assert.equal(options.excludeCredentials.length, 1, "the existing key is excluded");
    assert.equal(options.authenticatorSelection.residentKey, "required");
    assert.equal(options.authenticatorSelection.userVerification, "required");
    const phone = new SoftAuthenticator();
    const added = await o.browser.post("/auth/passkeys", {
      name: "Nova phone",
      response: phone.register(options),
    });
    assert.equal(added.status, 201, JSON.stringify(added.body));
    const id = (added.body.passkey as { id: number }).id;
    const renamed = await o.browser.patch(`/auth/passkeys/${id}`, { name: "Nova tablet" });
    assert.equal((renamed.body.passkey as { name: string }).name, "Nova tablet");
    assert.equal((await passkeyLogin(new Browser(t.app), phone)).status, 200);
    // Two keys: one can go; then the last one cannot.
    const list = (await o.browser.get("/auth/account")).body.passkeys as { id: number }[];
    assert.equal(list.length, 2);
    assert.equal((await o.browser.del(`/auth/passkeys/${id}`)).status, 204);
    const last = list.find((p) => p.id !== id)?.id;
    const refused = await o.browser.del(`/auth/passkeys/${last}`);
    assert.equal(refused.status, 409);
    assert.equal(refused.body.error?.code, "last_factor");
    // With an authenticator code on, the last passkey may go; then the code cannot.
    await addTotp(o.browser);
    assert.equal((await o.browser.del(`/auth/passkeys/${last}`)).status, 204);
    const totpOff = await o.browser.del("/auth/totp");
    assert.equal(totpOff.body.error?.code, "last_factor");
  });

  it("refuses a registration answering another session's challenge, or a replayed one", async () => {
    const t = testApp();
    const o = await enroll(t, "passkey");
    const other = new Browser(t.app);
    await passkeyLogin(other, o.authenticator);
    const opts = (await other.post("/auth/passkeys/options")).body.options as CreationOptions;
    const r = await o.browser.post("/auth/passkeys", {
      name: "Nova",
      response: new SoftAuthenticator().register(opts),
    });
    assert.equal(r.status, 401);
    const mine = (await o.browser.post("/auth/passkeys/options")).body.options as CreationOptions;
    const response = new SoftAuthenticator().register(mine);
    assert.equal((await o.browser.post("/auth/passkeys", { name: "Nova", response })).status, 201);
    assert.equal(
      (await o.browser.post("/auth/passkeys", { name: "Nova 2", response })).status,
      401,
    );
  });

  it("removing a passkey of another account, or an unknown one, is not found", async () => {
    const t = testApp();
    const o = await enroll(t, "passkey");
    assert.equal((await o.browser.del("/auth/passkeys/999")).status, 404);
    assert.equal((await o.browser.patch("/auth/passkeys/999", { name: "x" })).status, 404);
  });
});

describe("authenticator code and recovery codes", () => {
  it("sets up the code only with a valid code from the new secret", async () => {
    const t = testApp();
    const o = await enroll(t, "passkey");
    assert.equal((await o.browser.post("/auth/totp", { code: "123456" })).status, 409, "no setup");
    const setup = await o.browser.post("/auth/totp/setup");
    assert.match(
      setup.body.uri as string,
      /^otpauth:\/\/totp\/Clusterfuck:owner%40nova\.test\?secret=/,
    );
    const wrong = await o.browser.post("/auth/totp", { code: "12345" });
    assert.equal(wrong.status, 401);
    await addTotp(o.browser);
    assert.notEqual((await o.browser.get("/auth/account")).body.totp, null);
  });

  it("regenerating recovery codes cancels the old ones; new ones are shown once", async () => {
    const t = testApp();
    const o = await enroll(t, "totp");
    const r = await o.browser.post("/auth/recovery-codes");
    const codes = r.body.codes as string[];
    assert.equal(codes.length, 10);
    assert.equal(codes.filter((c) => o.recoveryCodes.includes(c)).length, 0);
    const b = new Browser(t.app);
    await b.post("/auth/login", { email: EMAIL, password: PASSWORD });
    assert.equal((await b.post("/auth/login/recovery", { code: o.recoveryCodes[0] })).status, 401);
    assert.equal((await b.post("/auth/login/recovery", { code: codes[0] })).status, 200);
    const account = await o.browser.get("/auth/account");
    assert.deepEqual(account.body.recoveryCodes, { left: 9, total: 10 });
    assert.equal(JSON.stringify(account.body).includes(codes[1] as string), false);
  });
});

describe("recent authentication for sensitive actions", () => {
  it("refuses adding or removing a factor, new codes, a token, a password change after 10 minutes", async () => {
    const t = testApp();
    const o = await enroll(t, "passkey");
    ageAuthentication(t.db, 11);
    const attempts = [
      await o.browser.post("/auth/passkeys/options"),
      await o.browser.post("/auth/passkeys", { name: "x", response: {} }),
      await o.browser.del("/auth/passkeys/1"),
      await o.browser.post("/auth/totp/setup"),
      await o.browser.post("/auth/totp", { code: "123456" }),
      await o.browser.del("/auth/totp"),
      await o.browser.post("/auth/recovery-codes"),
      await o.browser.post("/auth/tokens", { name: "Nova", canWrite: true, spaces: "all" }),
      await o.browser.post("/auth/password", { current: PASSWORD, new: "nova another password" }),
    ];
    for (const r of attempts) {
      assert.equal(r.status, 403);
      assert.equal(r.body.error?.code, "reauth_required");
    }
    // Renaming, listing, revoking, preferences stay available.
    assert.equal((await o.browser.patch("/auth/passkeys/1", { name: "Nova desk" })).status, 200);
    assert.equal((await o.browser.get("/auth/tokens")).status, 200);
    assert.equal((await o.browser.patch("/auth/preferences", { theme: "dark" })).status, 200);
  });
});

describe("password change", () => {
  it("needs the current password, closes every other session, keeps this browser signed in", async () => {
    const t = testApp();
    const o = await enroll(t, "passkey");
    const other = new Browser(t.app);
    await passkeyLogin(other, o.authenticator);
    const wrong = await o.browser.post("/auth/password", {
      current: "nova wrong one",
      new: "nova another password",
    });
    assert.equal(wrong.status, 401);
    const short = await o.browser.post("/auth/password", { current: PASSWORD, new: "short" });
    assert.equal(short.status, 400);
    const ok = await o.browser.post("/auth/password", {
      current: PASSWORD,
      new: "nova another password",
    });
    assert.equal(ok.status, 200);
    assert.equal((await other.get("/api/v1/whoami")).status, 401, "other session closed");
    assert.equal((await o.browser.get("/api/v1/whoami")).status, 200);
    const b = new Browser(t.app);
    assert.equal((await b.post("/auth/login", { email: EMAIL, password: PASSWORD })).status, 401);
    assert.equal(
      (await b.post("/auth/login", { email: EMAIL, password: "nova another password" })).status,
      200,
    );
  });
});

describe("sessions", () => {
  it("lists sessions, closes one, closes all others", async () => {
    const t = testApp();
    const o = await enroll(t, "passkey");
    const b2 = new Browser(t.app);
    const b3 = new Browser(t.app);
    await passkeyLogin(b2, o.authenticator, {});
    await passkeyLogin(b3, o.authenticator, {});
    const list = (await o.browser.get("/auth/sessions")).body.sessions as {
      id: number;
      current: boolean;
      method: string;
      ip: string;
    }[];
    assert.equal(list.length, 3);
    assert.equal(list.filter((s) => s.current).length, 1);
    assert.equal(list.find((s) => s.current)?.method, "enrollment");
    assert.equal(list[0]?.ip, "198.51.100.1");
    const b2id = list.find((s) => !s.current)?.id;
    assert.equal((await o.browser.del(`/auth/sessions/${b2id}`)).status, 204);
    assert.equal((await o.browser.del("/auth/sessions")).body.closed, 1);
    assert.equal((await b2.get("/api/v1/whoami")).status, 401);
    assert.equal((await b3.get("/api/v1/whoami")).status, 401);
    assert.equal((await o.browser.get("/api/v1/whoami")).status, 200);
    assert.equal((await o.browser.del("/auth/sessions/999")).status, 404);
  });
});

describe("preferences", () => {
  it("reads defaults, merges a patch, refuses unknown fields and bad colours", async () => {
    const t = testApp();
    const o = await enroll(t, "passkey");
    assert.deepEqual((await o.browser.get("/auth/preferences")).body, {
      theme: "system",
      accent: "lime",
    });
    const r = await o.browser.patch("/auth/preferences", { accent: "#3d7bff" });
    assert.deepEqual(r.body, { theme: "system", accent: "#3d7bff" });
    assert.deepEqual((await o.browser.patch("/auth/preferences", { theme: "dark" })).body, {
      theme: "dark",
      accent: "#3d7bff",
    });
    for (const bad of [{ accent: "red" }, { accent: "#12345" }, { theme: "sepia" }, { font: "x" }])
      assert.equal(
        (await o.browser.patch("/auth/preferences", bad)).status,
        400,
        JSON.stringify(bad),
      );
    const session = await o.browser.get("/auth/session");
    assert.deepEqual(session.body.preferences, { theme: "dark", accent: "#3d7bff" });
  });
});

describe("access journal", () => {
  it("records sign-ins, failures and changes without any secret", async () => {
    const t = testApp();
    const o = await enroll(t, "passkey");
    const secret = await addTotp(o.browser);
    await new Browser(t.app).post("/auth/login", { email: EMAIL, password: "nova wrong one" });
    const created = await o.browser.post("/auth/tokens", {
      name: "Nova agent",
      canWrite: true,
      spaces: "all",
    });
    const page = await o.browser.get("/auth/events?limit=3");
    const events = page.body.events as { kind: string; detail: string | null }[];
    assert.equal(events.length, 3);
    assert.equal(events[0]?.kind, "token_created");
    assert.equal(events[0]?.detail, "Nova agent");
    const all = await o.browser.get(`/auth/events?limit=200`);
    const kinds = (all.body.events as { kind: string }[]).map((e) => e.kind);
    for (const k of ["enrolled", "signed_in", "totp_enabled", "sign_in_failed", "token_created"])
      assert.ok(kinds.includes(k), k);
    const cursor = encodeURIComponent(page.body.nextCursor as string);
    const next = await o.browser.get(`/auth/events?limit=3&cursor=${cursor}`);
    assert.equal((next.body.events as unknown[]).length, 2);
    assert.equal(next.body.nextCursor, null);
    const text = JSON.stringify(t.db.all("SELECT * FROM auth_events"));
    for (const s of [
      PASSWORD,
      "nova wrong one",
      created.body.secret as string,
      currentCode(secret),
    ])
      assert.equal(text.includes(s), false);
  });
});

describe("access journal under a flood", () => {
  it("keeps the account's history when attempts naming no account pile up", async () => {
    const t = testApp();
    await enroll(t, "passkey");
    const own = () =>
      t.db.one<{ n: number }>("SELECT count(*) AS n FROM auth_events WHERE account_id IS NOT NULL")
        .n;
    const before = own();
    assert.ok(before > 0);
    for (let i = 0; i < 12_000; i++) logEvent(t.db, "sign_in_failed", null, "192.0.2.1", "passkey");
    assert.equal(own(), before);
    const anonymous = t.db.one<{ n: number }>(
      "SELECT count(*) AS n FROM auth_events WHERE account_id IS NULL",
    ).n;
    assert.ok(anonymous >= 1_000 && anonymous <= 1_200, `${anonymous} rows`);
  });
});

describe("no secret in clear in the database", () => {
  it("stores the password, tokens, codes and TOTP secret only hashed or sealed", async () => {
    const t = testApp();
    const o = await enroll(t, "passkey");
    const setup = await o.browser.post("/auth/totp/setup");
    const base32Secret = setup.body.secret as string;
    await o.browser.post("/auth/totp", { code: "000000" });
    const created = await o.browser.post("/auth/tokens", {
      name: "Nova agent",
      canWrite: false,
      spaces: "all",
    });
    const sessionCookie = o.browser.jar.get("__Host-cf_session") as string;
    const dump = JSON.stringify(
      [
        "accounts",
        "passkeys",
        "recovery_codes",
        "sessions",
        "agent_tokens",
        "enrollment_links",
        "auth_events",
      ].map((table) =>
        t.db
          .all(`SELECT * FROM ${table}`)
          .map((row) =>
            Object.fromEntries(
              Object.entries(row).map(([k, v]) => [
                k,
                v instanceof Uint8Array ? Buffer.from(v).toString("base64url") : v,
              ]),
            ),
          ),
      ),
    );
    const secrets = [
      PASSWORD,
      created.body.secret as string,
      sessionCookie,
      base32Secret,
      ...o.recoveryCodes,
      ...o.recoveryCodes.map((c) => c.replace(/-/g, "")),
    ];
    for (const s of secrets) assert.equal(dump.includes(s), false, `found ${s.slice(0, 6)}…`);
    assert.match(dump, /\$argon2id\$/);
  });
});
