import { randomBytes } from "node:crypto";
import {
  type AccountInfo,
  AUTH_LIMITS,
  type PasskeyInfo,
  Preferences,
  type SecondFactor,
} from "#shared/auth.ts";
import { createActor } from "../core/actors.ts";
import { iso } from "../core/base.ts";
import { notFound } from "../core/errors.ts";
import type { Db } from "../db/db.ts";
import { DURATIONS } from "./config.ts";
import { authError } from "./errors.ts";
import { open, randomToken, sameBytes, seal, sha256 } from "./secrets.ts";
import { closeOtherSessions } from "./sessions.ts";
import { matchTotp } from "./totp.ts";
import type { VerifiedRegistration } from "./webauthn.ts";

export type AccountRow = {
  id: number;
  actor_id: number;
  email: string;
  name: string;
  password_hash: string;
  webauthn_user_id: Uint8Array;
  totp_secret: Uint8Array | null;
  totp_enabled_at: number | null;
  totp_last_step: number | null;
  preferences: string;
};

const ACCOUNT = `SELECT ac.id, ac.actor_id, ac.email, a.name, ac.password_hash, ac.webauthn_user_id,
  ac.totp_secret, ac.totp_enabled_at, ac.totp_last_step, ac.preferences
  FROM accounts ac JOIN actors a ON a.id = ac.actor_id`;

const TOTP_OFF =
  "UPDATE accounts SET totp_secret = NULL, totp_enabled_at = NULL, totp_last_step = NULL WHERE id = ?";

/** An active account by e-mail (already lower-cased by the schema). */
export const accountByEmail = (db: Db, email: string): AccountRow | undefined =>
  db.get<AccountRow>(`${ACCOUNT} WHERE ac.email = ? AND a.disabled_at IS NULL`, email);

export const accountById = (db: Db, id: number): AccountRow | undefined =>
  db.get<AccountRow>(`${ACCOUNT} WHERE ac.id = ? AND a.disabled_at IS NULL`, id);

export const anyAccount = (db: Db): boolean => db.get("SELECT 1 FROM accounts") !== undefined;

/** A new account behind a new human actor; returns its id. */
export function createAccount(
  db: Db,
  a: { email: string; name: string; passwordHash: string; webauthnUserId: Uint8Array },
  now = Date.now(),
): number {
  const actor = createActor(db, { kind: "human", name: a.name });
  return db.run(
    `INSERT INTO accounts (actor_id, email, password_hash, password_changed_at, webauthn_user_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    actor.id,
    a.email,
    a.passwordHash,
    now,
    a.webauthnUserId,
    now,
  ).lastId;
}

export function setPassword(db: Db, accountId: number, hash: string, now = Date.now()): void {
  db.run(
    "UPDATE accounts SET password_hash = ?, password_changed_at = ? WHERE id = ?",
    hash,
    now,
    accountId,
  );
}

/** Reset by enrollment link: a new password; every former passkey, authenticator code and session goes. */
export function resetAccess(
  db: Db,
  accountId: number,
  passwordHash: string,
  now = Date.now(),
): void {
  setPassword(db, accountId, passwordHash, now);
  db.run(TOTP_OFF, accountId);
  db.run("DELETE FROM passkeys WHERE account_id = ?", accountId);
  closeOtherSessions(db, accountId, null);
}

// ---- Second factors ----

export type PasskeyRow = {
  id: number;
  account_id: number;
  credential_id: string;
  public_key: Uint8Array;
  counter: number;
  transports: string;
  synced: number;
  name: string;
  created_at: number;
  last_used_at: number | null;
};

export const passkeysOf = (db: Db, accountId: number): PasskeyRow[] =>
  db.all<PasskeyRow>("SELECT * FROM passkeys WHERE account_id = ? ORDER BY created_at", accountId);

export const passkeyByCredential = (db: Db, credentialId: string): PasskeyRow | undefined =>
  db.get<PasskeyRow>("SELECT * FROM passkeys WHERE credential_id = ?", credentialId);

export const passkeyInfo = (p: PasskeyRow): PasskeyInfo => ({
  id: p.id,
  name: p.name,
  createdAt: iso(p.created_at),
  lastUsedAt: iso(p.last_used_at),
  synced: p.synced === 1,
});

export function addPasskey(
  db: Db,
  accountId: number,
  p: VerifiedRegistration & { name: string },
  now = Date.now(),
): PasskeyRow {
  const { lastId } = db.run(
    `INSERT INTO passkeys (account_id, credential_id, public_key, counter, transports, synced, name, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    accountId,
    p.credentialId,
    p.publicKey,
    p.counter,
    JSON.stringify(p.transports),
    p.synced ? 1 : 0,
    p.name,
    now,
  );
  return db.one<PasskeyRow>("SELECT * FROM passkeys WHERE id = ?", lastId);
}

/**
 * Records a verified assertion. The counter only moves forward (the verification already refused a
 * lower one; the condition also closes the race between two concurrent assertions).
 */
export function recordPasskeyUse(
  db: Db,
  p: PasskeyRow,
  newCounter: number,
  now = Date.now(),
): boolean {
  const { changes } = db.run(
    `UPDATE passkeys SET counter = ?, last_used_at = ?
     WHERE id = ? AND (counter < ? OR (counter = 0 AND ? = 0))`,
    newCounter,
    now,
    p.id,
    newCounter,
    newCounter,
  );
  return changes === 1;
}

export function renamePasskey(db: Db, accountId: number, id: number, name: string): PasskeyRow {
  const { changes } = db.run(
    "UPDATE passkeys SET name = ? WHERE id = ? AND account_id = ?",
    name,
    id,
    accountId,
  );
  if (!changes) throw notFound(`Passkey ${id}`);
  return db.one<PasskeyRow>("SELECT * FROM passkeys WHERE id = ?", id);
}

/** The account's factors: passkeys, authenticator code (0 or 1), unused recovery codes. */
const factorCounts = (db: Db, accountId: number) =>
  db.one<{ passkeys: number; totp: number; codes: number }>(
    `SELECT (SELECT count(*) FROM passkeys WHERE account_id = ?) AS passkeys,
            (SELECT count(*) FROM accounts WHERE id = ? AND totp_secret IS NOT NULL) AS totp,
            (SELECT count(*) FROM recovery_codes WHERE account_id = ? AND used_at IS NULL) AS codes`,
    accountId,
    accountId,
    accountId,
  );

/** Second factors that can open a session after the password (recovery codes are a fallback). */
const strongFactors = (db: Db, accountId: number): number => {
  const f = factorCounts(db, accountId);
  return f.passkeys + f.totp;
};

export function removePasskey(db: Db, accountId: number, id: number): PasskeyRow {
  return db.tx(() => {
    const row = db.get<PasskeyRow>(
      "SELECT * FROM passkeys WHERE id = ? AND account_id = ?",
      id,
      accountId,
    );
    if (!row) throw notFound(`Passkey ${id}`);
    if (strongFactors(db, accountId) <= 1) throw authError.lastFactor();
    db.run("DELETE FROM passkeys WHERE id = ?", id);
    return row;
  });
}

export function secondFactors(db: Db, accountId: number): SecondFactor[] {
  const f = factorCounts(db, accountId);
  const methods: SecondFactor[] = [];
  if (f.passkeys) methods.push("passkey");
  if (f.totp) methods.push("totp");
  if (f.codes) methods.push("recovery");
  return methods;
}

// ---- TOTP ----

/** Turns on (or replaces) the authenticator code, remembering the step just used. */
export function enableTotp(
  db: Db,
  accountId: number,
  secret: Buffer,
  step: number,
  key: Buffer,
  now = Date.now(),
): void {
  db.run(
    "UPDATE accounts SET totp_secret = ?, totp_enabled_at = ?, totp_last_step = ? WHERE id = ?",
    seal(key, secret),
    now,
    step,
    accountId,
  );
}

export function disableTotp(db: Db, accountId: number): void {
  db.tx(() => {
    const on = db.get("SELECT 1 FROM accounts WHERE id = ? AND totp_secret IS NOT NULL", accountId);
    if (!on) throw notFound("Authenticator code");
    if (strongFactors(db, accountId) <= 1) throw authError.lastFactor();
    db.run(TOTP_OFF, accountId);
  });
}

/**
 * Checks a 6-digit code and consumes its time step: the same code (or an older one) is refused
 * afterwards, even inside its 30-second window, even by a concurrent request.
 */
export function consumeTotp(
  db: Db,
  account: AccountRow,
  code: string,
  key: Buffer,
  now = Date.now(),
): boolean {
  if (!account.totp_secret) return false;
  const secret = open(key, account.totp_secret);
  if (!secret) {
    console.error(
      `TOTP secret of account ${account.id} cannot be opened: was AUTH_SECRET changed?`,
    );
    return false;
  }
  const step = matchTotp(secret, code, now, account.totp_last_step);
  if (step === null) return false;
  const { changes } = db.run(
    `UPDATE accounts SET totp_last_step = ?
     WHERE id = ? AND totp_secret IS NOT NULL AND (totp_last_step IS NULL OR totp_last_step < ?)`,
    step,
    account.id,
    step,
  );
  return changes === 1;
}

// ---- Recovery codes ----

/** Crockford base32: no I, L, O, U; 16 characters = 80 random bits per code. */
const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

function newRecoveryCode(): string {
  const bytes = randomBytes(16);
  let code = "";
  for (const b of bytes) code += CROCKFORD[b & 31];
  return code.match(/.{4}/g)?.join("-") ?? code;
}

/** "7k2m 9qxd-4trb h8wn" → "7K2M9QXD4TRBH8WN" (O→0, I/L→1); null when it cannot be a code. */
export function normalizeRecoveryCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  return /^[0-9A-HJKMNP-TV-Z]{16}$/.test(code) ? code : null;
}

/** Replaces every recovery code of the account; the new ones are returned once. */
export function createRecoveryCodes(db: Db, accountId: number, now = Date.now()): string[] {
  const codes = Array.from({ length: AUTH_LIMITS.recoveryCodes }, newRecoveryCode);
  db.tx(() => {
    db.run("DELETE FROM recovery_codes WHERE account_id = ?", accountId);
    for (const code of codes)
      db.run(
        "INSERT INTO recovery_codes (account_id, code_hash, created_at) VALUES (?, ?, ?)",
        accountId,
        sha256(normalizeRecoveryCode(code) as string),
        now,
      );
  });
  return codes;
}

/** Consumes one recovery code; false when unknown or already used. */
export function consumeRecoveryCode(
  db: Db,
  accountId: number,
  input: string,
  now = Date.now(),
): boolean {
  const code = normalizeRecoveryCode(input);
  if (!code) return false;
  return (
    db.run(
      "UPDATE recovery_codes SET used_at = ? WHERE account_id = ? AND code_hash = ? AND used_at IS NULL",
      now,
      accountId,
      sha256(code),
    ).changes === 1
  );
}

export const recoveryCodesLeft = (db: Db, accountId: number): number =>
  factorCounts(db, accountId).codes;

// ---- Account view and preferences ----

export function readPreferences(account: Pick<AccountRow, "preferences">): Preferences {
  const r = Preferences.safeParse(JSON.parse(account.preferences));
  return r.success ? r.data : Preferences.parse({});
}

export function writePreferences(db: Db, accountId: number, prefs: Preferences): void {
  db.run("UPDATE accounts SET preferences = ? WHERE id = ?", JSON.stringify(prefs), accountId);
}

export function accountInfo(db: Db, account: AccountRow): AccountInfo {
  return {
    email: account.email,
    name: account.name,
    passkeys: passkeysOf(db, account.id).map(passkeyInfo),
    totp: account.totp_enabled_at === null ? null : { enabledAt: iso(account.totp_enabled_at) },
    recoveryCodes: { left: recoveryCodesLeft(db, account.id), total: AUTH_LIMITS.recoveryCodes },
  };
}

// ---- Enrollment links ----

export type LinkRow = {
  id: number;
  account_id: number | null;
  created_by: number | null;
  expires_at: number;
};

/**
 * Creates a single-use enrollment link token: for a new account (`accountId` null; valid only while
 * no account exists when issued by the server), or to reset an account's access. Replaces the
 * unused links of the same kind. The token is returned once and stored hashed.
 */
export function createEnrollmentLink(
  db: Db,
  accountId: number | null,
  now = Date.now(),
): { token: string; expiresAt: number } {
  const token = randomToken();
  const expiresAt = now + DURATIONS.enrollmentLink;
  db.tx(() => {
    db.run(
      "DELETE FROM enrollment_links WHERE used_at IS NULL AND account_id IS ? AND created_by IS NULL",
      accountId,
    );
    db.run(
      "INSERT INTO enrollment_links (token_hash, account_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
      sha256(token),
      accountId,
      now,
      expiresAt,
    );
  });
  return { token, expiresAt };
}

/** A usable link: unused, unexpired, and (for a server-issued new-account link) no account yet. */
export function findEnrollmentLink(db: Db, token: string, now = Date.now()): LinkRow | null {
  const hash = sha256(token);
  const row = db.get<LinkRow & { token_hash: Uint8Array }>(
    `SELECT id, token_hash, account_id, created_by, expires_at FROM enrollment_links
     WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?`,
    hash,
    now,
  );
  if (!row || !sameBytes(row.token_hash, hash)) return null;
  if (row.account_id === null && row.created_by === null && anyAccount(db)) return null;
  const { token_hash: _, ...link } = row;
  return link;
}

/** Marks a link used, inside the enrollment transaction; false when another request took it first. */
export const consumeEnrollmentLink = (db: Db, id: number, now = Date.now()): boolean =>
  db.run("UPDATE enrollment_links SET used_at = ? WHERE id = ? AND used_at IS NULL", now, id)
    .changes === 1;

export const newWebauthnUserId = (): Buffer => randomBytes(32);

/** Interface route that receives enrollment links; the token rides in the fragment (never logged). */
const ENROLL_PATH = "/enroll";

export const enrollmentUrl = (origin: string, token: string): string =>
  `${origin}${ENROLL_PATH}#${token}`;

/** A new-account link, only while no account exists (start-up and command line). */
export function issueBootstrapLink(db: Db, origin: string): string | null {
  if (anyAccount(db)) return null;
  return enrollmentUrl(origin, createEnrollmentLink(db, null).token);
}
