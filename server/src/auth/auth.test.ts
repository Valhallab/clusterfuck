import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadEnv } from "../env.ts";
import { normalizeRecoveryCode } from "./accounts.ts";
import { authConfig } from "./config.ts";
import { Expiring } from "./expiring.ts";
import { addressKey, Backoff, Window } from "./limits.ts";
import { hashPassword, verifyPassword } from "./password.ts";
import { base32, deriveKey, open, seal } from "./secrets.ts";
import { base32Decode } from "./testkit.ts";
import { matchTotp, normalizeTotp, totpCode, totpUri } from "./totp.ts";

describe("password", () => {
  it("hashes with Argon2id (PHC string, random salt) and verifies", async () => {
    const a = await hashPassword("nova correct horse");
    const b = await hashPassword("nova correct horse");
    assert.match(a, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/);
    assert.notEqual(a, b);
    assert.equal(await verifyPassword("nova correct horse", a), true);
    assert.equal(await verifyPassword("nova correct hors", a), false);
    assert.equal(await verifyPassword("anything", "not a hash"), false);
  });
});

describe("TOTP", () => {
  // RFC 6238 appendix B, SHA-1 secret "12345678901234567890".
  const secret = Buffer.from("12345678901234567890");
  it("matches the RFC 6238 test vectors", () => {
    assert.equal(totpCode(secret, Math.floor(59 / 30), 8), "94287082");
    assert.equal(totpCode(secret, Math.floor(1111111109 / 30), 8), "07081804");
    assert.equal(totpCode(secret, Math.floor(20000000000 / 30), 8), "65353130");
    assert.equal(totpCode(secret, 1), "287082");
  });

  it("accepts one step each way, refuses further and refuses used steps", () => {
    const now = 1_000_000 * 30_000;
    const step = 1_000_000;
    assert.equal(matchTotp(secret, totpCode(secret, step), now, null), step);
    assert.equal(matchTotp(secret, totpCode(secret, step - 1), now, null), step - 1);
    assert.equal(matchTotp(secret, totpCode(secret, step + 1), now, null), step + 1);
    assert.equal(matchTotp(secret, totpCode(secret, step - 2), now, null), null);
    assert.equal(matchTotp(secret, totpCode(secret, step + 2), now, null), null);
    // Replay: a step at or before the last accepted one is refused.
    assert.equal(matchTotp(secret, totpCode(secret, step), now, step), null);
    assert.equal(matchTotp(secret, totpCode(secret, step - 1), now, step - 1), null);
    assert.equal(matchTotp(secret, totpCode(secret, step + 1), now, step), step + 1);
  });

  it("normalises typed codes and builds the otpauth URI", () => {
    assert.equal(normalizeTotp(" 123 456 "), "123456");
    assert.equal(normalizeTotp("12345"), null);
    assert.equal(normalizeTotp("12345a"), null);
    const uri = totpUri(secret, "owner@nova.test", "Clusterfuck");
    assert.match(
      uri,
      /^otpauth:\/\/totp\/Clusterfuck:owner%40nova\.test\?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Clusterfuck/,
    );
    assert.deepEqual(base32Decode(base32(secret)), secret);
  });
});

describe("secrets", () => {
  it("seals with AES-GCM and refuses a wrong key or an altered value", () => {
    const key = deriveKey("nova-secret-0123456789abcdef0123456789", "purpose");
    const other = deriveKey("nova-secret-0123456789abcdef0123456789", "other purpose");
    const box = seal(key, Buffer.from("totp secret"));
    assert.equal(open(key, box)?.toString(), "totp secret");
    assert.equal(open(other, box), null);
    const altered = Buffer.from(box);
    altered[altered.length - 1] = (altered[altered.length - 1] as number) ^ 1;
    assert.equal(open(key, altered), null);
    assert.equal(open(key, Buffer.alloc(10)), null);
  });
});

describe("recovery codes", () => {
  it("normalises case, separators and look-alike letters", () => {
    assert.equal(normalizeRecoveryCode("7k2m-9qxd 4trb-h8wn"), "7K2M9QXD4TRBH8WN");
    assert.equal(normalizeRecoveryCode("OIL0-0000-0000-0000"), "0110000000000000");
    assert.equal(normalizeRecoveryCode("7K2M-9QXD-4TRB"), null);
    assert.equal(normalizeRecoveryCode("UUUU-UUUU-UUUU-UUUU"), null);
  });
});

describe("rate limits", () => {
  it("backs off with a doubling wait after the free failures, capped, reset on success", () => {
    const b = new Backoff({ free: 3, baseMs: 1_000, maxMs: 8_000, forgetMs: 60_000 });
    const t = 1_000_000;
    for (let i = 0; i < 3; i++) b.fail("k", t);
    assert.equal(b.wait("k", t), 0);
    const waits: number[] = [];
    for (let i = 0; i < 5; i++) {
      b.fail("k", t);
      waits.push(b.wait("k", t));
    }
    assert.deepEqual(waits, [1_000, 2_000, 4_000, 8_000, 8_000]);
    assert.equal(b.wait("other", t), 0);
    b.reset("k");
    assert.equal(b.wait("k", t), 0);
  });

  it("forgets a key after a quiet period, and bounds its memory", () => {
    const b = new Backoff({ free: 0, baseMs: 1_000, maxMs: 1_000, forgetMs: 10_000, maxKeys: 3 });
    b.fail("a", 0);
    assert.equal(b.wait("a", 500), 500);
    b.fail("a", 600);
    assert.equal(b.wait("a", 20_000), 0);
    b.fail("a", 20_000);
    assert.equal(b.wait("a", 20_000), 1_000, "a forgotten key starts over");
    for (const k of ["b", "c", "d", "e"]) b.fail(k, 20_000);
    assert.equal(b.wait("a", 20_000), 0, "oldest key dropped when full");
    assert.equal(b.wait("e", 20_000), 1_000);
  });

  it("counts attempts still being checked as failures", () => {
    const b = new Backoff({ free: 2, baseMs: 1_000, maxMs: 8_000, forgetMs: 60_000 });
    const one = b.hold("k");
    assert.equal(b.wait("k", 0), 0);
    const two = b.hold("k");
    assert.equal(b.wait("k", 0), 1_000, "both free tries are taken");
    one();
    assert.equal(b.wait("k", 0), 0);
    two();
    b.fail("k", 0);
    b.fail("k", 0);
    assert.equal(b.wait("k", 0), 0, "one try at a time once the free ones are spent");
    b.hold("k");
    assert.equal(b.wait("k", 0), 1_000);
  });

  it("counts an IPv6 client by its /64", () => {
    assert.equal(addressKey("203.0.113.7"), "203.0.113.7");
    assert.equal(addressKey("::ffff:203.0.113.7"), "203.0.113.7");
    assert.equal(addressKey("2001:db8:0:2:1:2:3:4"), "2001:db8:0:2::/64");
    assert.equal(addressKey("2001:DB8::2:0:0:0:9"), "2001:db8:0:2::/64");
    assert.equal(addressKey("2001:db8::1"), "2001:db8:0:0::/64");
    assert.equal(addressKey("fe80::1%eth0"), "fe80:0:0:0::/64");
    assert.equal(addressKey("::1"), "0:0:0:0::/64");
    assert.equal(addressKey("unknown"), "unknown");
  });

  it("counts hits in a window", () => {
    const w = new Window({ limit: 2, windowMs: 1_000 });
    assert.equal(w.hit("ip", 0), 0);
    assert.equal(w.hit("ip", 10), 0);
    assert.equal(w.hit("ip", 20), 980);
    assert.equal(w.hit("ip", 1_000), 0);
  });

  it("keeps short-lived entries until they expire, once when taken", () => {
    const e = new Expiring<number>(2, 100);
    e.set("a", 1, 0);
    assert.equal(e.get("a", 50), 1);
    assert.equal(e.get("a", 100), undefined);
    e.set("b", 2, 0);
    assert.equal(e.take("b", 0), 2);
    assert.equal(e.take("b", 0), undefined);
    e.set("c", 3, 0);
    e.set("d", 4, 0);
    e.set("f", 5, 0);
    assert.equal(e.get("c", 0), undefined, "oldest dropped when full");
  });
});

describe("configuration", () => {
  it("derives cookie names, origin and rpID from the environment", () => {
    const https = authConfig(
      loadEnv({ PUBLIC_ORIGIN: "https://cf.nova.test/", AUTH_SECRET: "x".repeat(32) }),
    );
    assert.equal(https.origin, "https://cf.nova.test");
    assert.equal(https.rpId, "cf.nova.test");
    assert.equal(https.sessionCookie, "__Host-cf_session");
    assert.equal(https.pendingCookie, "__Host-cf_pending");
    const local = authConfig(loadEnv({ PUBLIC_ORIGIN: "http://localhost:4621" }));
    assert.equal(local.sessionCookie, "cf_session");
    assert.equal(local.secure, false);
    assert.equal(
      authConfig(loadEnv({ PUBLIC_ORIGIN: "https://cf.nova.test", WEBAUTHN_RP_ID: "nova.test" }))
        .rpId,
      "nova.test",
    );
  });

  it("refuses unsafe production settings and a foreign rpID", () => {
    const secret = { AUTH_SECRET: "x".repeat(32) };
    assert.throws(
      () => loadEnv({ NODE_ENV: "production", PUBLIC_ORIGIN: "https://cf.nova.test" }),
      /AUTH_SECRET is required in production/,
    );
    assert.throws(
      () => loadEnv({ NODE_ENV: "production", PUBLIC_ORIGIN: "http://cf.nova.test", ...secret }),
      /must use https/,
    );
    assert.doesNotThrow(() =>
      loadEnv({ NODE_ENV: "production", PUBLIC_ORIGIN: "http://localhost:4660", ...secret }),
    );
    assert.throws(
      () => loadEnv({ PUBLIC_ORIGIN: "https://cf.nova.test", WEBAUTHN_RP_ID: "evil.test" }),
      /WEBAUTHN_RP_ID must be cf\.nova\.test/,
    );
    assert.throws(() => loadEnv({ AUTH_SECRET: "short" }), /at least 32/);
  });

  it("reads an empty variable as unset, but never an empty NODE_ENV as development", () => {
    const env = loadEnv({ PORT: "", PUBLIC_ORIGIN: "", AUTH_SECRET: "", CLIENT_IP_HEADER: "" });
    assert.equal(env.PORT, 4610);
    assert.equal(env.PUBLIC_ORIGIN, "http://localhost:4610");
    assert.equal(env.AUTH_SECRET, undefined);
    assert.equal(env.CLIENT_IP_HEADER, undefined);
    assert.throws(
      () =>
        loadEnv({
          NODE_ENV: "production",
          PUBLIC_ORIGIN: "https://cf.nova.test",
          AUTH_SECRET: "",
        }),
      /AUTH_SECRET is required in production/,
    );
    assert.throws(() => loadEnv({ NODE_ENV: "" }), /NODE_ENV/);
  });

  it("never accepts the development token in production, even if forced into the env", () => {
    const env = {
      ...loadEnv({
        NODE_ENV: "production",
        AUTH_SECRET: "x".repeat(32),
        PUBLIC_ORIGIN: "https://cf.nova.test",
      }),
      DEV_TOKEN: "nova-dev-token-0123456789abcdefghijklmnop",
    };
    assert.equal(authConfig(env).devToken, undefined);
  });
});
