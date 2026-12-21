import { createHmac, randomBytes } from "node:crypto";
import { base32, sameBytes } from "./secrets.ts";

/** RFC 6238: HMAC-SHA1, 6 digits, 30-second steps, one step of tolerance each way. */
const STEP_MS = 30_000;
const DIGITS = 6;

export const newTotpSecret = (): Buffer => randomBytes(20);

export const timeStep = (now: number): number => Math.floor(now / STEP_MS);

/** The code of one time step (RFC 4226 dynamic truncation). */
export function totpCode(secret: Uint8Array, step: number, digits = DIGITS): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", secret).update(counter).digest();
  const offset = (mac[mac.length - 1] as number) & 0xf;
  const bin = mac.readUInt32BE(offset) & 0x7fffffff;
  return String(bin % 10 ** digits).padStart(digits, "0");
}

/** "123 456" → "123456"; null when it is not 6 digits. */
export function normalizeTotp(input: string): string | null {
  const code = input.replace(/[\s-]/g, "");
  return /^\d{6}$/.test(code) ? code : null;
}

/**
 * The time step a code belongs to (now ± 1 step), or null. Steps at or before `lastStep`
 * are refused: a code is accepted once. Every candidate is compared, in constant time.
 */
export function matchTotp(
  secret: Uint8Array,
  input: string,
  now: number,
  lastStep: number | null,
): number | null {
  const code = normalizeTotp(input);
  if (!code) return null;
  const given = Buffer.from(code);
  const current = timeStep(now);
  let found: number | null = null;
  for (const step of [current - 1, current, current + 1]) {
    const ok = sameBytes(given, Buffer.from(totpCode(secret, step)));
    if (ok && (lastStep === null || step > lastStep) && found === null) found = step;
  }
  return found;
}

/** otpauth:// URI for authenticator apps (QR code drawn by the interface); `issuer` names the site. */
export function totpUri(secret: Uint8Array, email: string, issuer: string): string {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(email)}`;
  const q = new URLSearchParams({
    secret: base32(secret),
    issuer,
    algorithm: "SHA1",
    digits: String(DIGITS),
    period: String(STEP_MS / 1000),
  });
  return `otpauth://totp/${label}?${q}`;
}
