import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { startModules } from "../../app.ts";
import { createEnrollmentLink, issueBootstrapLink } from "../../auth/accounts.ts";
import {
  Browser,
  base32Decode,
  type CreationOptions,
  currentCode,
  EMAIL,
  enroll,
  newLink,
  ORIGIN,
  PASSWORD,
  passkeyLogin,
  SoftAuthenticator,
  testApp,
} from "../../auth/testkit.ts";

type Start = {
  passkey: CreationOptions & { pubKeyCredParams: { alg: number }[] };
  totp: { secret: string; uri: string };
};

async function start(b: Browser, token: string) {
  const r = await b.post("/auth/enroll/start", { token, email: EMAIL, name: "Nova Owner" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body as unknown as Start;
}

const count = (t: ReturnType<typeof testApp>, table: string) =>
  t.db.one<{ n: number }>(`SELECT count(*) AS n FROM ${table}`).n;

describe("enrollment", () => {
  it("prints a bootstrap link with the token in the fragment, only while no account exists", async () => {
    const t = testApp();
    const link = issueBootstrapLink(t.db, ORIGIN);
    assert.match(link ?? "", /^https:\/\/cf\.nova\.test\/enroll#[A-Za-z0-9_-]{43}$/);
    const b = new Browser(t.app);
    const check = await b.post("/auth/enroll/check", { token: link?.split("#")[1] });
    assert.equal(check.status, 200);
    assert.equal(check.body.kind, "new");
    await enroll(t);
    assert.equal(issueBootstrapLink(t.db, ORIGIN), null);
  });

  it("prints that link when the server starts, not when its routes are built", (c) => {
    const printed: string[] = [];
    for (const method of ["log", "warn"] as const)
      c.mock.method(console, method, (line: string) => printed.push(line));
    const t = testApp({ NODE_ENV: "production", CLIENT_IP_HEADER: "" });
    assert.deepEqual([printed, count(t, "enrollment_links")], [[], 0]);
    startModules(t);
    assert.equal(count(t, "enrollment_links"), 1);
    assert.match(printed.join("\n"), /CLIENT_IP_HEADER is not set/);
    assert.match(printed.join("\n"), /No account yet\. .*\/enroll#[A-Za-z0-9_-]{43}/);
  });

  it("creates the account with a passkey, signs in, shows 10 recovery codes once", async () => {
    const t = testApp();
    const o = await enroll(t, "passkey");
    assert.equal(o.recoveryCodes.length, 10);
    for (const code of o.recoveryCodes)
      assert.match(code, /^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){3}$/);
    const s = await o.browser.get("/auth/session");
    assert.equal(s.body.state, "signed_in");
    assert.deepEqual((s.body.account as { email: string }).email, EMAIL);
    const acc = await o.browser.get("/auth/account");
    assert.equal((acc.body.passkeys as unknown[]).length, 1);
    assert.equal(acc.body.totp, null);
    assert.deepEqual(acc.body.recoveryCodes, { left: 10, total: 10 });
    const who = await o.browser.get("/api/v1/whoami");
    assert.deepEqual(
      {
        kind: who.body.kind,
        name: who.body.name,
        canWrite: who.body.canWrite,
        spaces: who.body.spaces,
      },
      { kind: "human", name: "Nova Owner", canWrite: true, spaces: "all" },
    );
    // The passkey opens a session on its own afterwards.
    const other = new Browser(t.app);
    assert.equal((await passkeyLogin(other, o.authenticator)).status, 200);
  });

  it("offers ES256 and RS256 only, and refuses a passkey of another key type", async () => {
    const t = testApp();
    const b = new Browser(t.app);
    const token = newLink(t.db);
    const s = await start(b, token);
    assert.deepEqual(
      s.passkey.pubKeyCredParams.map((p) => p.alg),
      [-7, -257],
    );
    const other = await b.post("/auth/enroll/finish", {
      token,
      password: PASSWORD,
      factor: {
        type: "passkey",
        name: "Nova",
        response: new SoftAuthenticator().register(s.passkey, { ed25519: true }),
      },
    });
    assert.equal(other.status, 401, "a key type that was not offered is refused");
    assert.equal(count(t, "accounts"), 0);
  });

  it("creates the account with an authenticator code", async () => {
    const t = testApp();
    const o = await enroll(t, "totp");
    const acc = await o.browser.get("/auth/account");
    assert.notEqual(acc.body.totp, null);
    assert.deepEqual(acc.body.passkeys, []);
  });

  it("refuses a replayed link, and any new-account link once an account exists", async () => {
    const t = testApp();
    const b = new Browser(t.app);
    const token = newLink(t.db);
    const s = await start(b, token);
    const secret = base32Decode(s.totp.secret);
    const factor = { type: "totp", code: currentCode(secret) };
    assert.equal(
      (await b.post("/auth/enroll/finish", { token, password: PASSWORD, factor })).status,
      200,
    );
    const again = await new Browser(t.app).post("/auth/enroll/finish", {
      token,
      password: PASSWORD,
      factor: { type: "totp", code: currentCode(secret, 1) },
    });
    assert.equal(again.status, 404);
    assert.equal(again.body.error?.code, "invalid_link");
    // A link issued before the account existed is closed too.
    const t2 = testApp();
    const early = newLink(t2.db);
    await enroll(t2);
    const late = await new Browser(t2.app).post("/auth/enroll/check", { token: early });
    assert.equal(late.status, 404);
    assert.equal(count(t2, "accounts"), 1);
  });

  it("refuses an expired or unknown link", async () => {
    const t = testApp();
    const { token } = createEnrollmentLink(t.db, null, Date.now() - 61 * 60_000);
    const b = new Browser(t.app);
    assert.equal((await b.post("/auth/enroll/check", { token })).status, 404);
    assert.equal(
      (await b.post("/auth/enroll/start", { token, email: EMAIL, name: "N" })).status,
      404,
    );
    assert.equal((await b.post("/auth/enroll/check", { token: "x".repeat(43) })).status, 404);
  });

  it("is all or nothing: a wrong code or passkey leaves no account and the link usable", async () => {
    const t = testApp();
    const b = new Browser(t.app);
    const token = newLink(t.db);
    const s = await start(b, token);
    const wrong = await b.post("/auth/enroll/finish", {
      token,
      password: PASSWORD,
      factor: {
        type: "totp",
        code: "000000" === currentCode(base32Decode(s.totp.secret)) ? "111111" : "000000",
      },
    });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.body.error?.code, "invalid_code");
    const noUv = await b.post("/auth/enroll/finish", {
      token,
      password: PASSWORD,
      factor: {
        type: "passkey",
        name: "Nova",
        response: new SoftAuthenticator().register(s.passkey, { uv: false }),
      },
    });
    assert.equal(noUv.status, 401, "user verification is required");
    const otherOrigin = await b.post("/auth/enroll/finish", {
      token,
      password: PASSWORD,
      factor: {
        type: "passkey",
        name: "Nova",
        response: new SoftAuthenticator().register(s.passkey, { origin: "https://evil.test" }),
      },
    });
    assert.equal(otherOrigin.status, 401);
    const short = await b.post("/auth/enroll/finish", {
      token,
      password: "elevenchars",
      factor: { type: "totp", code: currentCode(base32Decode(s.totp.secret)) },
    });
    assert.equal(short.status, 400);
    assert.match(short.body.error?.message ?? "", /password: must be at least 12 characters/);
    assert.equal(count(t, "accounts"), 0);
    assert.equal(count(t, "actors"), 0);
    assert.equal((await b.post("/auth/enroll/check", { token })).status, 200, "link still usable");
  });

  it("lets only one of two concurrent finishes through", async () => {
    const t = testApp();
    const b = new Browser(t.app);
    const token = newLink(t.db);
    const s = await start(b, token);
    const secret = base32Decode(s.totp.secret);
    const send = (offset: number) =>
      new Browser(t.app).post("/auth/enroll/finish", {
        token,
        password: PASSWORD,
        factor: { type: "totp", code: currentCode(secret, offset) },
      });
    const results = await Promise.all([send(0), send(1)]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 404]);
    assert.equal(count(t, "accounts"), 1);
  });

  it("asks to start again when finish comes without start", async () => {
    const t = testApp();
    const r = await new Browser(t.app).post("/auth/enroll/finish", {
      token: newLink(t.db),
      password: PASSWORD,
      factor: { type: "totp", code: "123456" },
    });
    assert.equal(r.status, 409);
    assert.equal(r.body.error?.code, "flow_expired");
  });

  it("resets a lost account by a reset link: new password and factor, old ones gone", async () => {
    const t = testApp();
    const o = await enroll(t, "passkey");
    const accountId = t.db.one<{ id: number }>("SELECT id FROM accounts").id;
    const token = newLink(t.db, accountId);
    const b = new Browser(t.app);
    const check = await b.post("/auth/enroll/check", { token });
    assert.deepEqual([check.body.kind, check.body.email], ["reset", EMAIL]);
    const s = (await b.post("/auth/enroll/start", { token })).body as unknown as Start;
    const fresh = new SoftAuthenticator();
    const r = await b.post("/auth/enroll/finish", {
      token,
      password: "nova brand new password",
      factor: { type: "passkey", name: "Nova phone", response: fresh.register(s.passkey) },
    });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal((await o.browser.get("/api/v1/whoami")).status, 401, "old sessions closed");
    assert.equal(
      (await passkeyLogin(new Browser(t.app), o.authenticator)).status,
      401,
      "old passkey gone",
    );
    assert.equal((await passkeyLogin(new Browser(t.app), fresh)).status, 200);
    assert.equal(count(t, "accounts"), 1);
    assert.equal(count(t, "actors"), 1, "same actor: history kept");
    const old = await new Browser(t.app).post("/auth/enroll/check", { token });
    assert.equal(old.status, 404);
  });

  it("rate-limits link guessing per client address", async () => {
    const t = testApp();
    const b = new Browser(t.app);
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++)
      statuses.push(
        (await b.post("/auth/enroll/check", { token: `nova-guess-${i}`.padEnd(43, "x") })).status,
      );
    assert.deepEqual(statuses.slice(0, 10), Array(10).fill(404));
    assert.equal(statuses[11], 429);
  });
});
