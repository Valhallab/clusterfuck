import type { Env } from "../env.ts";
import { deriveKey, randomToken } from "./secrets.ts";

/**
 * Outside production (where env.ts requires AUTH_SECRET) a missing secret is replaced by a random
 * one for this process: nothing secret is built into the code. Authenticator codes set up under it
 * stop working at the next restart.
 */
const EPHEMERAL_SECRET = randomToken(32);

export const MINUTE = 60_000;
export const DAY = 24 * 60 * MINUTE;

/** Durations of the access rules. */
export const DURATIONS = {
  sessionIdle: 7 * DAY,
  sessionMax: 30 * DAY,
  pendingLogin: 10 * MINUTE,
  recentAuth: 10 * MINUTE,
  enrollmentLink: 60 * MINUTE,
  enrollmentFlow: 10 * MINUTE,
  challenge: 5 * MINUTE,
  totpSetup: 10 * MINUTE,
  /** last_seen_at / last_used_at are written at most this often. */
  touch: MINUTE,
  /** A browser that completed a sign-in stays "known" this long (lockout protection). */
  knownDevice: 365 * DAY,
} as const;

export type AuthConfig = {
  origin: string;
  rpId: string;
  rpName: string;
  secure: boolean;
  sessionCookie: string;
  pendingCookie: string;
  deviceCookie: string;
  totpKey: Buffer;
  deviceKey: Buffer;
  clientIpHeader: string | undefined;
  /** Accept the development bearer token (never in production). */
  devToken: string | undefined;
  /** AUTH_SECRET is missing: keys last for this process only. */
  ephemeralSecret: boolean;
};

const cache = new WeakMap<Env, AuthConfig>();

/** Access settings derived once from the environment; nothing is read from the request. */
export function authConfig(env: Env): AuthConfig {
  let cfg = cache.get(env);
  if (cfg) return cfg;
  const url = new URL(env.PUBLIC_ORIGIN);
  const secure = url.protocol === "https:";
  const secret = env.AUTH_SECRET ?? EPHEMERAL_SECRET;
  cfg = {
    origin: url.origin,
    rpId: env.WEBAUTHN_RP_ID ?? url.hostname,
    rpName: "Clusterfuck",
    secure,
    // __Host- requires Secure, Path=/ and no Domain: only possible over https.
    sessionCookie: secure ? "__Host-cf_session" : "cf_session",
    pendingCookie: secure ? "__Host-cf_pending" : "cf_pending",
    deviceCookie: secure ? "__Host-cf_device" : "cf_device",
    totpKey: deriveKey(secret, "totp secret v1"),
    deviceKey: deriveKey(secret, "known device v1"),
    clientIpHeader: env.CLIENT_IP_HEADER,
    devToken: env.NODE_ENV === "production" ? undefined : env.DEV_TOKEN,
    ephemeralSecret: env.AUTH_SECRET === undefined,
  };
  cache.set(env, cfg);
  return cfg;
}
