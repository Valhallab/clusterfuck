// Test kit for the access layer: a software WebAuthn authenticator (no browser), a cookie-keeping
// client, and the shortest paths to an enrolled, signed-in owner. Invented data only ("nova").
import { generateKeyPairSync, type KeyObject, randomBytes, sign } from "node:crypto";
import type { Hono } from "hono";
import { createApp, type ServerModule } from "../app.ts";
import type { Db } from "../db/db.ts";
import { type Env, loadEnv } from "../env.ts";
import { memoryDb } from "../test/helpers.ts";
import { createEnrollmentLink } from "./accounts.ts";
import type { AppEnv } from "./actor.ts";
import { MINUTE } from "./config.ts";
import { sha256 } from "./secrets.ts";
import { timeStep, totpCode } from "./totp.ts";

export const ORIGIN = "https://cf.nova.test";
export const RP_ID = "cf.nova.test";
export const IP_HEADER = "x-nova-client";
export const PASSWORD = "nova correct horse battery";
export const EMAIL = "owner@nova.test";

export function testEnv(extra: Record<string, string> = {}): Env {
  return loadEnv({
    NODE_ENV: "test",
    PUBLIC_ORIGIN: ORIGIN,
    AUTH_SECRET: "nova-test-auth-secret-0123456789abcdef",
    CLIENT_IP_HEADER: IP_HEADER,
    ...extra,
  });
}

export type TestApp = { app: Hono<AppEnv>; db: Db; env: Env };

export function testApp(extra: Record<string, string> = {}, modules: ServerModule[] = []): TestApp {
  const db = memoryDb();
  const env = testEnv(extra);
  return { app: createApp({ db, env }, modules), db, env };
}

// ---- Minimal CBOR (what attestation objects and COSE keys need) ----

function head(major: number, n: number): Buffer {
  if (n < 24) return Buffer.from([(major << 5) | n]);
  if (n < 256) return Buffer.from([(major << 5) | 24, n]);
  if (n < 65_536) return Buffer.from([(major << 5) | 25, n >> 8, n & 255]);
  const b = Buffer.alloc(5);
  b[0] = (major << 5) | 26;
  b.writeUInt32BE(n, 1);
  return b;
}

export function cbor(v: unknown): Buffer {
  if (v instanceof Uint8Array) return Buffer.concat([head(2, v.length), Buffer.from(v)]);
  if (typeof v === "string") {
    const b = Buffer.from(v);
    return Buffer.concat([head(3, b.length), b]);
  }
  if (typeof v === "number") return v >= 0 ? head(0, v) : head(1, -1 - v);
  if (v instanceof Map) {
    const parts = [head(5, v.size)];
    for (const [k, x] of v) parts.push(cbor(k), cbor(x));
    return Buffer.concat(parts);
  }
  throw new Error(`cbor: unsupported ${typeof v}`);
}

const b64u = (b: Uint8Array | string) => Buffer.from(b).toString("base64url");

// ---- Software authenticator ----

type Cred = { id: Buffer; key: KeyObject; userId: Buffer; rpId: string; counter: number };

/** Options as the server sends them for navigator.credentials.create() and .get(). */
export type CreationOptions = { challenge: string; user: { id: string }; rp: { id?: string } };
export type RequestOptions = { challenge: string; allowCredentials?: { id: string }[] };

type Flags = { uv?: boolean; synced?: boolean };

function flagsByte(f: Flags & { at?: boolean }): number {
  let b = 0x01; // user present
  if (f.uv ?? true) b |= 0x04;
  if (f.synced) b |= 0x08 | 0x10;
  if (f.at) b |= 0x40;
  return b;
}

/** ES256 platform authenticator. Counters start at 0 (like synced passkeys) unless `counting`. */
export class SoftAuthenticator {
  readonly creds: Cred[] = [];
  counting: boolean;
  constructor(counting = false) {
    this.counting = counting;
  }

  /** Answers navigator.credentials.create() options. */
  register(
    options: CreationOptions,
    o: Flags & { origin?: string; rpId?: string; type?: string; ed25519?: boolean } = {},
  ) {
    const { privateKey, publicKey } = o.ed25519
      ? generateKeyPairSync("ed25519")
      : generateKeyPairSync("ec", { namedCurve: "P-256" });
    const jwk = publicKey.export({ format: "jwk" });
    const x = Buffer.from(jwk.x as string, "base64url");
    // COSE key: EdDSA on Ed25519 (a key type the server does not offer), or ES256.
    const cose = cbor(
      new Map<number, unknown>(
        o.ed25519
          ? [
              [1, 1],
              [3, -8],
              [-1, 6],
              [-2, x],
            ]
          : [
              [1, 2],
              [3, -7],
              [-1, 1],
              [-2, x],
              [-3, Buffer.from(jwk.y as string, "base64url")],
            ],
      ),
    );
    const id = randomBytes(16);
    const rpId = o.rpId ?? options.rp.id ?? RP_ID;
    const cred: Cred = {
      id,
      key: privateKey,
      userId: Buffer.from(options.user.id, "base64url"),
      rpId,
      counter: 0,
    };
    const authData = Buffer.concat([
      sha256(rpId),
      Buffer.from([flagsByte({ ...o, at: true })]),
      Buffer.alloc(4),
      Buffer.alloc(16),
      Buffer.from([0, id.length]),
      id,
      cose,
    ]);
    const clientData = JSON.stringify({
      type: o.type ?? "webauthn.create",
      challenge: options.challenge,
      origin: o.origin ?? ORIGIN,
      crossOrigin: false,
    });
    const attestation = cbor(
      new Map<string, unknown>([
        ["fmt", "none"],
        ["attStmt", new Map()],
        ["authData", authData],
      ]),
    );
    this.creds.push(cred);
    return {
      id: b64u(id),
      rawId: b64u(id),
      type: "public-key" as const,
      response: {
        clientDataJSON: b64u(clientData),
        attestationObject: b64u(attestation),
        transports: ["internal"],
      },
      authenticatorAttachment: "platform" as const,
      clientExtensionResults: {},
    };
  }

  /** Answers navigator.credentials.get() options (first allowed credential, or the newest). */
  assert(
    options: RequestOptions,
    o: Flags & { origin?: string; rpId?: string; counter?: number; cred?: Cred } = {},
  ) {
    const allowed = options.allowCredentials?.map((c) => c.id) ?? [];
    const cred =
      o.cred ??
      (allowed.length
        ? this.creds.find((c) => allowed.includes(b64u(c.id)))
        : this.creds[this.creds.length - 1]);
    if (!cred) throw new Error("no credential");
    if (this.counting) cred.counter++;
    const counter = Buffer.alloc(4);
    counter.writeUInt32BE(o.counter ?? cred.counter);
    const authData = Buffer.concat([
      sha256(o.rpId ?? cred.rpId),
      Buffer.from([flagsByte(o)]),
      counter,
    ]);
    const clientData = JSON.stringify({
      type: "webauthn.get",
      challenge: options.challenge,
      origin: o.origin ?? ORIGIN,
      crossOrigin: false,
    });
    const signature = sign("sha256", Buffer.concat([authData, sha256(clientData)]), cred.key);
    return {
      id: b64u(cred.id),
      rawId: b64u(cred.id),
      type: "public-key" as const,
      response: {
        clientDataJSON: b64u(clientData),
        authenticatorData: b64u(authData),
        signature: b64u(signature),
        userHandle: b64u(cred.userId),
      },
      authenticatorAttachment: "platform" as const,
      clientExtensionResults: {},
    };
  }
}

// ---- HTTP client with a cookie jar ----

type Json = Record<string, unknown> & { error?: { code: string; message: string } };

export type Reply = { status: number; body: Json; headers: Headers; cookies: string[] };

/** One browser: keeps its cookies, sends Origin on writes like a browser does. */
export class Browser {
  readonly jar = new Map<string, string>();
  ip = "198.51.100.1";
  origin: string | null = ORIGIN;
  private readonly app: Hono<AppEnv>;
  constructor(app: Hono<AppEnv>) {
    this.app = app;
  }

  /** The Cookie header this browser sends. */
  get cookie(): string {
    return [...this.jar].map(([k, v]) => `${k}=${v}`).join("; ");
  }

  async request(
    method: string,
    path: string,
    data?: unknown,
    headers: Record<string, string> = {},
  ): Promise<Reply> {
    const h: Record<string, string> = { [IP_HEADER]: this.ip, ...headers };
    if (this.jar.size) h.cookie = this.cookie;
    if (method !== "GET" && this.origin && !("origin" in headers)) h.origin = this.origin;
    if (data !== undefined) h["content-type"] = "application/json";
    const res = await this.app.request(path, {
      method,
      headers: h,
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    const cookies = res.headers.getSetCookie();
    for (const line of cookies) {
      const [pair = ""] = line.split(";");
      const eq = pair.indexOf("=");
      const name = pair.slice(0, eq);
      const value = pair.slice(eq + 1);
      if (/max-age=0/i.test(line) || value === "") this.jar.delete(name);
      else this.jar.set(name, value);
    }
    const text = await res.text();
    return {
      status: res.status,
      body: text ? (JSON.parse(text) as Json) : {},
      headers: res.headers,
      cookies,
    };
  }

  get = (path: string, headers?: Record<string, string>) =>
    this.request("GET", path, undefined, headers);
  post = (path: string, data: unknown = {}, headers?: Record<string, string>) =>
    this.request("POST", path, data, headers);
  patch = (path: string, data: unknown, headers?: Record<string, string>) =>
    this.request("PATCH", path, data, headers);
  del = (path: string, headers?: Record<string, string>) =>
    this.request("DELETE", path, undefined, headers);
}

// ---- Shortcuts ----

export function base32Decode(s: string): Buffer {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of s) {
    value = (value << 5) | alphabet.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** The current code of an authenticator app holding this secret (offset in 30-second steps). */
export const currentCode = (secret: Buffer, offset = 0) =>
  totpCode(secret, timeStep(Date.now()) + offset);

export const newLink = (db: Db, accountId: number | null = null) =>
  createEnrollmentLink(db, accountId).token;

export type Owner = {
  browser: Browser;
  authenticator: SoftAuthenticator;
  totpSecret: Buffer | null;
  recoveryCodes: string[];
};

/** Enrolls the owner through the routes; signed in on `browser` afterwards. */
export async function enroll(
  t: TestApp,
  factor: "passkey" | "totp" = "passkey",
  browser = new Browser(t.app),
): Promise<Owner> {
  const token = newLink(t.db);
  const start = await browser.post("/auth/enroll/start", {
    token,
    email: EMAIL,
    name: "Nova Owner",
  });
  if (start.status !== 200)
    throw new Error(`enroll/start ${start.status} ${JSON.stringify(start.body)}`);
  const authenticator = new SoftAuthenticator();
  const totp = start.body.totp as { secret: string };
  const totpSecret = base32Decode(totp.secret);
  const f =
    factor === "passkey"
      ? {
          type: "passkey",
          name: "Nova laptop",
          response: authenticator.register(start.body.passkey as CreationOptions),
        }
      : { type: "totp", code: currentCode(totpSecret) };
  const finish = await browser.post("/auth/enroll/finish", {
    token,
    password: PASSWORD,
    factor: f,
  });
  if (finish.status !== 200)
    throw new Error(`enroll/finish ${finish.status} ${JSON.stringify(finish.body)}`);
  return {
    browser,
    authenticator,
    totpSecret: factor === "totp" ? totpSecret : null,
    recoveryCodes: finish.body.recoveryCodes as string[],
  };
}

/** Signs in with the passkey alone; returns the reply. */
export async function passkeyLogin(browser: Browser, authenticator: SoftAuthenticator, o = {}) {
  const opts = await browser.post("/auth/passkey/options");
  const options = opts.body.options as RequestOptions;
  return browser.post("/auth/passkey/login", { response: authenticator.assert(options, o) });
}

/** Starts the set-up of an authenticator code for a signed-in owner; returns its secret. */
export async function setupTotp(browser: Browser): Promise<Buffer> {
  const setup = await browser.post("/auth/totp/setup");
  return base32Decode((setup.body as { secret: string }).secret);
}

/** Turns on the authenticator code for a signed-in owner; returns its secret. */
export async function addTotp(browser: Browser): Promise<Buffer> {
  const secret = await setupTotp(browser);
  const r = await browser.post("/auth/totp", { code: currentCode(secret) });
  if (r.status !== 200) throw new Error(`totp ${r.status} ${JSON.stringify(r.body)}`);
  return secret;
}

/** Moves the session's last full authentication into the past (recent-auth rule). */
export function ageAuthentication(db: Db, minutes: number): void {
  db.run("UPDATE sessions SET authenticated_at = authenticated_at - ?", minutes * MINUTE);
}
