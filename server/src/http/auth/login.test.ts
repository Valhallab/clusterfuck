import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { authConfig } from "../../auth/config.ts";
import { passwordWork } from "../../auth/password.ts";
import {
  addTotp,
  ageAuthentication,
  Browser,
  currentCode,
  EMAIL,
  enroll,
  type Owner,
  PASSWORD,
  passkeyLogin,
  type RequestOptions,
  SoftAuthenticator,
  type TestApp,
  testApp,
  testEnv,
} from "../../auth/testkit.ts";
import { accountKey, createAuthState, emailKey } from "./context.ts";

/** An owner with a passkey and an authenticator code, plus a fresh browser to sign in from. */
async function owner(): Promise<{ t: TestApp; o: Owner; totp: Buffer; b: Browser }> {
  const t = testApp();
  const o = await enroll(t, "passkey");
  const totp = await addTotp(o.browser);
  return { t, o, totp, b: new Browser(t.app) };
}

const login = (b: Browser, password = PASSWORD, email = EMAIL) =>
  b.post("/auth/login", { email, password });

describe("sign-in with password, then a second factor", () => {
  it("opens nothing after the password alone, then signs in with the 6-digit code", async () => {
    const { b, totp } = await owner();
    const first = await login(b);
    assert.equal(first.status, 200);
    assert.deepEqual(first.body, {
      state: "second_factor",
      methods: ["passkey", "totp", "recovery"],
    });
    assert.match(
      first.cookies.join("\n"),
      /__Host-cf_pending=[^;]+; Max-Age=600; Path=\/; HttpOnly; Secure; SameSite=Lax/,
    );
    assert.equal((await b.get("/api/v1/whoami")).status, 401, "a waiting login is not a session");
    assert.equal((await b.get("/auth/session")).body.state, "second_factor");
    const second = await b.post("/auth/login/totp", { code: currentCode(totp, 1) });
    assert.equal(second.status, 200, JSON.stringify(second.body));
    assert.equal(second.body.state, "signed_in");
    const cookie = second.cookies.find((c) => c.startsWith("__Host-cf_session="));
    assert.match(
      cookie ?? "",
      /^__Host-cf_session=[A-Za-z0-9_-]{43}; Max-Age=2592000; Path=\/; HttpOnly; Secure; SameSite=Lax$/,
    );
    assert.ok(!b.jar.has("__Host-cf_pending"), "the waiting login is over");
    assert.equal((await b.get("/api/v1/whoami")).status, 200);
  });

  it("gives the same answer and the same work for an unknown e-mail and a wrong password", async () => {
    const { t, b } = await owner();
    const before = passwordWork.verifications;
    const unknown = await login(b, PASSWORD, "nobody@nova.test");
    const wrong = await login(new Browser(t.app), "nova wrong password");
    assert.equal(passwordWork.verifications - before, 2, "both ran Argon2id once");
    assert.equal(unknown.status, 401);
    assert.deepEqual(unknown.body, wrong.body);
    assert.equal(unknown.body.error?.code, "invalid_credentials");
    assert.deepEqual(unknown.cookies, []);
    assert.deepEqual(wrong.cookies, []);
  });

  it("refuses a wrong code, a replayed code and an expired-looking one", async () => {
    const { t, b, totp } = await owner();
    await login(b);
    const wrong = await b.post("/auth/login/totp", { code: currentCode(totp, 5) });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.body.error?.code, "invalid_code");
    // The code used at addTotp() (current step) is spent: same code again is refused.
    const replay = await b.post("/auth/login/totp", { code: currentCode(totp) });
    assert.equal(replay.status, 401);
    assert.equal((await b.post("/auth/login/totp", { code: currentCode(totp, 1) })).status, 200);
    // And the next step's code cannot serve twice either.
    const again = new Browser(t.app);
    await login(again);
    assert.equal(
      (await again.post("/auth/login/totp", { code: currentCode(totp, 1) })).status,
      401,
    );
  });

  it("accepts a code once even when two requests race with it", async () => {
    const { t, totp } = await owner();
    const a = new Browser(t.app);
    const c = new Browser(t.app);
    await login(a);
    await login(c);
    const code = currentCode(totp, 1);
    const results = await Promise.all([
      a.post("/auth/login/totp", { code }),
      c.post("/auth/login/totp", { code }),
    ]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 401]);
  });

  it("drops the waiting login after 5 wrong codes", async () => {
    const { b, totp } = await owner();
    b.ip = "198.51.100.9";
    await login(b);
    for (let i = 0; i < 5; i++) await b.post("/auth/login/totp", { code: "000000" });
    const after = await b.post("/auth/login/totp", { code: currentCode(totp, 1) });
    assert.equal(after.status, 401);
    assert.equal(
      after.body.error?.code === "unauthorized" || after.body.error?.code === "rate_limited",
      true,
    );
  });

  it("drops a waiting login when the password changes meanwhile", async () => {
    const { o, totp, b } = await owner();
    assert.equal((await login(b)).status, 200);
    const changed = await o.browser.post("/auth/password", {
      current: PASSWORD,
      new: "nova another long password",
    });
    assert.equal(changed.status, 200);
    assert.equal((await b.get("/auth/session")).body.state, "signed_out");
    const r = await b.post("/auth/login/totp", { code: currentCode(totp, 1) });
    assert.equal(r.status, 401);
    assert.equal(r.body.error?.code, "unauthorized");
  });

  it("refuses the second factor without a waiting login", async () => {
    const { b, totp } = await owner();
    const r = await b.post("/auth/login/totp", { code: currentCode(totp, 1) });
    assert.equal(r.status, 401);
    assert.equal(r.body.error?.code, "unauthorized");
  });

  it("signs in with a recovery code, once", async () => {
    const { t, o } = await owner();
    const b = new Browser(t.app);
    await login(b);
    const code = (o.recoveryCodes[3] as string).toLowerCase().replace(/-/g, " ");
    const r = await b.post("/auth/login/recovery", { code });
    assert.equal(r.status, 200);
    assert.equal(r.body.recoveryCodesLeft, 9);
    const b2 = new Browser(t.app);
    await login(b2);
    assert.equal((await b2.post("/auth/login/recovery", { code: o.recoveryCodes[3] })).status, 401);
  });
});

describe("sign-in with a passkey", () => {
  it("opens a session directly with a discoverable passkey", async () => {
    const { b, o } = await owner();
    const opts = await b.post("/auth/passkey/options");
    const options = opts.body.options as RequestOptions & {
      userVerification: string;
      rpId: string;
    };
    assert.equal(options.userVerification, "required");
    assert.equal(options.rpId, "cf.nova.test");
    assert.deepEqual(options.allowCredentials, []);
    const r = await b.post("/auth/passkey/login", { response: o.authenticator.assert(options) });
    assert.equal(r.status, 200);
    assert.equal(r.body.state, "signed_in");
  });

  it("serves as the second factor after the password (options list the account's keys)", async () => {
    const { b, o } = await owner();
    await login(b);
    const opts = await b.post("/auth/passkey/options");
    const options = opts.body.options as RequestOptions;
    assert.equal(options.allowCredentials?.length, 1);
    const r = await b.post("/auth/passkey/login", { response: o.authenticator.assert(options) });
    assert.equal(r.status, 200);
    assert.ok(!b.jar.has("__Host-cf_pending"));
  });

  it("refuses: no user verification, wrong origin, wrong rpID, replayed challenge, unknown key", async () => {
    const { t, o } = await owner();
    const b = new Browser(t.app);
    const fresh = async () =>
      (await b.post("/auth/passkey/options")).body.options as RequestOptions;
    for (const opts of [{ uv: false }, { origin: "https://evil.test" }, { rpId: "evil.test" }]) {
      const r = await b.post("/auth/passkey/login", {
        response: o.authenticator.assert(await fresh(), opts),
      });
      assert.equal(r.status, 401, JSON.stringify(opts));
      assert.equal(r.body.error?.code, "invalid_passkey");
    }
    const options = await fresh();
    const response = o.authenticator.assert(options);
    assert.equal((await b.post("/auth/passkey/login", { response })).status, 200);
    assert.equal((await b.post("/auth/passkey/login", { response })).status, 401, "challenge used");
    const stranger = new SoftAuthenticator();
    stranger.register({ challenge: "x", user: { id: "AAAA" }, rp: { id: "cf.nova.test" } });
    assert.equal(
      (await b.post("/auth/passkey/login", { response: stranger.assert(await fresh()) })).status,
      401,
    );
  });

  it("checks the signature counter: a lower counter is refused (cloned key)", async () => {
    const t = testApp();
    const o = await enroll(t, "passkey");
    o.authenticator.counting = true;
    const b = new Browser(t.app);
    assert.equal((await passkeyLogin(b, o.authenticator)).status, 200);
    assert.equal((await passkeyLogin(b, o.authenticator)).status, 200);
    const cloned = await passkeyLogin(b, o.authenticator, { counter: 1 });
    assert.equal(cloned.status, 401);
  });

  it("rate-limits challenge requests per client address", async () => {
    const { b } = await owner();
    let last = 0;
    for (let i = 0; i < 31; i++) last = (await b.post("/auth/passkey/options")).status;
    assert.equal(last, 429);
  });
});

/** 12 wrong passwords in a row, each for another e-mail, from the address `ip(i)`. */
async function wrongTries(t: TestApp, ip: (i: number) => string): Promise<number[]> {
  const statuses: number[] = [];
  for (let i = 0; i < 12; i++) {
    const b = new Browser(t.app);
    b.ip = ip(i);
    statuses.push((await login(b, "nova wrong password", `nova${i}@nova.test`)).status);
  }
  return statuses;
}

describe("rate limits and lockout", () => {
  it("backs off per e-mail with a growing wait, the same for unknown and known e-mails", async () => {
    const { t } = await owner();
    const run = async (email: string) => {
      const statuses: number[] = [];
      for (let i = 0; i < 7; i++) {
        const b = new Browser(t.app);
        b.ip = `203.0.113.${i + 1}`; // one address per try: only the e-mail key adds up
        const r = await login(b, "nova wrong password", email);
        statuses.push(r.status);
        if (r.status === 429) assert.match(r.headers.get("retry-after") ?? "", /^\d+$/);
      }
      return statuses;
    };
    const known = await run(EMAIL);
    const unknown = await run("nobody@nova.test");
    assert.deepEqual(known, [401, 401, 401, 401, 401, 401, 429]);
    assert.deepEqual(unknown, known);
  });

  it("backs off per client address across e-mails, waits grow", async () => {
    const { t } = await owner();
    const b = new Browser(t.app);
    const waits: number[] = [];
    for (let i = 0; i < 12; i++) {
      const r = await login(b, "nova wrong password", `nova${i}@nova.test`);
      if (r.status === 429) waits.push(Number(r.headers.get("retry-after")));
    }
    assert.ok(waits.length >= 1);
    assert.equal(waits[0], 1);
  });

  it("counts a whole IPv6 /64 as one client", async () => {
    const { t } = await owner();
    const statuses = await wrongTries(t, (i) => `2001:db8:1:2:${i + 1}::${i + 1}`);
    assert.equal(statuses.filter((s) => s === 401).length, 11, "10 free failures, then a wait");
    assert.equal(statuses.at(-1), 429);
  });

  it("does not let concurrent tries slip in under the limits", async () => {
    const { t } = await owner();
    const burst = async (ip: (i: number) => string, email: (i: number) => string) => {
      const tries = Array.from({ length: 40 }, (_, i) => {
        const b = new Browser(t.app);
        b.ip = ip(i);
        return login(b, "nova wrong password", email(i));
      });
      const statuses = (await Promise.all(tries)).map((r) => r.status);
      assert.ok(!statuses.includes(503), "one client cannot fill the password queue");
      return statuses.filter((s) => s === 401).length;
    };
    assert.equal(
      await burst(
        (i) => `203.0.113.${i}`,
        () => EMAIL,
      ),
      5,
      "per e-mail",
    );
    assert.equal(
      await burst(
        () => "192.0.2.77",
        (i) => `nova${i}@nova.test`,
      ),
      10,
      "per address",
    );
  });

  it("keeps an account blocked however many other e-mails are tried", () => {
    const cfg = authConfig(testEnv());
    const { byAccount } = createAuthState();
    for (let i = 0; i < 20; i++) byAccount.fail(accountKey(1));
    const keys = new Set<string>();
    for (let i = 0; i < 120_000; i++) keys.add(emailKey(cfg, `nova${i}@nova.test`));
    for (const k of keys) byAccount.fail(k);
    assert.ok(keys.size <= 65_536, `${keys.size} keys`);
    assert.ok(byAccount.wait(accountKey(1)) > 0);
  });

  it("trusts the client-address header only when configured", async () => {
    const t = testApp({ CLIENT_IP_HEADER: "" });
    // Without the setting, every request comes from the same (unknown) socket address:
    // changing the header does not escape the per-address limit.
    const statuses = await wrongTries(t, (i) => `203.0.113.${i}`);
    assert.ok(statuses.includes(429));
  });

  it("reads the address our proxy added, not the ones the client sent before it", async () => {
    const { t } = await owner();
    const statuses = await wrongTries(t, (i) => `198.51.100.${i}, 203.0.113.9`);
    assert.equal(statuses.at(-1), 429);
    const ips = t.db.all<{ ip: string }>(
      "SELECT DISTINCT ip FROM auth_events WHERE kind = 'sign_in_failed'",
    );
    assert.deepEqual(ips, [{ ip: "203.0.113.9" }]);
  });

  it("does not lock the owner's known browser out when someone fails with the e-mail", async () => {
    const { t, o, totp } = await owner();
    for (let i = 0; i < 8; i++) {
      const a = new Browser(t.app);
      a.ip = `192.0.2.${i}`;
      await login(a, "nova wrong password");
    }
    const stranger = new Browser(t.app);
    stranger.ip = "192.0.2.200";
    assert.equal((await login(stranger)).status, 429, "an unknown browser waits");
    // The owner's browser signed in before: its known-device cookie has its own limit.
    const r = await login(o.browser);
    assert.equal(r.status, 200);
    assert.equal(
      (await o.browser.post("/auth/login/totp", { code: currentCode(totp, 1) })).status,
      200,
    );
    // And a passkey always works, from anywhere.
    assert.equal((await passkeyLogin(stranger, o.authenticator)).status, 200);
  });
});

describe("confirmation inside the session", () => {
  it("renews reauthUntil with a passkey, without closing the session", async () => {
    const { o, t } = await owner();
    ageAuthentication(t.db, 30);
    assert.equal(
      (await o.browser.post("/auth/recovery-codes")).body.error?.code,
      "reauth_required",
    );
    const sessionBefore = o.browser.jar.get("__Host-cf_session");
    const opts = await o.browser.post("/auth/confirm/passkey/options");
    assert.equal(opts.status, 200);
    const r = await o.browser.post("/auth/confirm/passkey", {
      response: o.authenticator.assert(opts.body.options as RequestOptions),
    });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(Date.parse(r.body.reauthUntil as string) > Date.now() + 9 * 60_000);
    assert.equal(o.browser.jar.get("__Host-cf_session"), sessionBefore, "same session");
    assert.equal((await o.browser.post("/auth/recovery-codes")).status, 200);
  });

  it("renews reauthUntil with password and code; a failure keeps the session", async () => {
    const { o, t, totp } = await owner();
    ageAuthentication(t.db, 30);
    const wrong = await o.browser.post("/auth/confirm/password", {
      password: "nova wrong one",
      code: currentCode(totp, 1),
    });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.body.error?.code, "invalid_credentials");
    const badCode = await o.browser.post("/auth/confirm/password", {
      password: PASSWORD,
      code: "000000",
    });
    assert.equal(badCode.status, 401);
    assert.equal((await o.browser.get("/api/v1/whoami")).status, 200, "still signed in");
    const ok = await o.browser.post("/auth/confirm/password", {
      password: PASSWORD,
      code: currentCode(totp, 1),
    });
    assert.equal(ok.status, 200);
    assert.equal((await o.browser.post("/auth/recovery-codes")).status, 200);
    const kinds = t.db.all<{ kind: string }>("SELECT kind FROM auth_events").map((e) => e.kind);
    assert.ok(kinds.includes("confirmation_failed") && kinds.includes("identity_confirmed"));
  });

  it("rate-limits confirmation attempts", async () => {
    const { o, totp } = await owner();
    let last = 0;
    for (let i = 0; i < 7; i++)
      last = (
        await o.browser.post("/auth/confirm/password", {
          password: "nova wrong one",
          code: currentCode(totp, 1),
        })
      ).status;
    assert.equal(last, 429);
  });

  it("refuses a recovery code, and a login still waiting for its second factor", async () => {
    const { t, o } = await owner();
    const r = await o.browser.post("/auth/confirm/password", {
      password: PASSWORD,
      code: o.recoveryCodes[0],
    });
    assert.equal(r.status, 401);
    const b = new Browser(t.app);
    await login(b);
    const pending = await b.post("/auth/confirm/password", { password: PASSWORD, code: "123456" });
    assert.equal(pending.status, 401);
    assert.equal(pending.body.error?.code, "unauthorized");
    assert.equal((await b.post("/auth/confirm/passkey/options")).status, 401);
  });

  it("refuses a passkey challenge issued to another session", async () => {
    const { t, o } = await owner();
    const other = new Browser(t.app);
    await passkeyLogin(other, o.authenticator);
    const opts = await other.post("/auth/confirm/passkey/options");
    const r = await o.browser.post("/auth/confirm/passkey", {
      response: o.authenticator.assert(opts.body.options as RequestOptions),
    });
    assert.equal(r.status, 401);
  });
});

describe("sign-out and session lifetime", () => {
  it("signs out: the session row and cookie go", async () => {
    const { o, t } = await owner();
    const r = await o.browser.post("/auth/logout");
    assert.equal(r.status, 204);
    assert.match(r.cookies.join("\n"), /__Host-cf_session=; Max-Age=0/);
    assert.equal(t.db.one<{ n: number }>("SELECT count(*) AS n FROM sessions").n, 0);
    assert.equal((await o.browser.get("/auth/session")).body.state, "signed_out");
  });

  it("ends a session after 7 idle days or 30 days in all, slides otherwise", async () => {
    const { o, t } = await owner();
    const day = 24 * 60 * 60_000;
    t.db.run("UPDATE sessions SET last_seen_at = last_seen_at - ?", 2 * 60_000);
    await o.browser.get("/api/v1/whoami");
    const slid = t.db.one<{ last_seen_at: number }>("SELECT last_seen_at FROM sessions");
    assert.ok(Date.now() - slid.last_seen_at < 5_000, "last seen updated");
    t.db.run("UPDATE sessions SET expires_at = ?", Date.now() - 1);
    assert.equal((await o.browser.get("/api/v1/whoami")).status, 401);
    // Absolute limit: a session created 30 days ago cannot slide further.
    await passkeyLogin(o.browser, o.authenticator);
    t.db.run(
      "UPDATE sessions SET created_at = created_at - ?, last_seen_at = last_seen_at - ?",
      30 * day - 30_000,
      2 * 60_000,
    );
    await o.browser.get("/api/v1/whoami");
    const capped = t.db.one<{ created_at: number; expires_at: number }>(
      "SELECT created_at, expires_at FROM sessions",
    );
    assert.equal(capped.expires_at, capped.created_at + 30 * day);
  });

  it("replaces the browser's session on a new sign-in (no fixation, no leftovers)", async () => {
    const { o, t } = await owner();
    const before = o.browser.jar.get("__Host-cf_session");
    await passkeyLogin(o.browser, o.authenticator);
    assert.notEqual(o.browser.jar.get("__Host-cf_session"), before);
    assert.equal(t.db.one<{ n: number }>("SELECT count(*) AS n FROM sessions").n, 1);
  });
});
