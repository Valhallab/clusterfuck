import type { Context, Hono } from "hono";
import type { z } from "zod";
import type { AuthEventKind } from "#shared/auth.ts";
import {
  type AuthenticationResponse,
  CodeInput,
  ConfirmPasswordInput,
  LoginInput,
  PasskeyLoginInput,
} from "#shared/auth.ts";
import {
  type AccountRow,
  accountByEmail,
  accountById,
  consumeRecoveryCode,
  consumeTotp,
  passkeyByCredential,
  passkeysOf,
  recordPasskeyUse,
  recoveryCodesLeft,
  secondFactors,
} from "../../auth/accounts.ts";
import type { AppEnv } from "../../auth/actor.ts";
import { authError } from "../../auth/errors.ts";
import { sameBytes } from "../../auth/secrets.ts";
import { markAuthenticated, reauthUntil } from "../../auth/sessions.ts";
import { authenticationOptions, verifyAuthentication } from "../../auth/webauthn.ts";
import { iso } from "../../core/base.ts";
import {
  type AuthCtx,
  accountKey,
  body,
  type Challenge,
  changeAs,
  checkLimits,
  checkOpening,
  checkPassword,
  currentPending,
  currentSession,
  endSession,
  failed,
  log,
  type Owner,
  openPending,
  owner,
  ownerBody,
  passwordKey,
  pendingFailed,
  resetLimits,
  signedIn,
  startSession,
  takeChallenge,
} from "./context.ts";

type Assertion = z.infer<typeof AuthenticationResponse>;

/**
 * Checks a passkey assertion against the single-use challenge it answers (and, when `expected` is
 * given, that the passkey belongs to that account). Failures count against the client address and
 * land in the journal as `failedEvent`.
 */
async function assertPasskey(
  x: AuthCtx,
  response: Assertion,
  accept: (ch: Challenge) => boolean,
  failedEvent: AuthEventKind,
  expected?: AccountRow,
): Promise<AccountRow> {
  checkLimits(x);
  let known: number | null = expected?.id ?? null;
  try {
    const challenge = takeChallenge(x, response, accept);
    const stored = passkeyByCredential(x.db, response.id);
    if (!stored || (expected && stored.account_id !== expected.id))
      throw authError.passkey("Unknown passkey for this site: use another one, or your password.");
    known = stored.account_id;
    const account = expected ?? accountById(x.db, stored.account_id);
    if (!account) throw authError.passkey();
    const handle = response.response.userHandle;
    if (handle && !sameBytes(Buffer.from(handle, "base64url"), account.webauthn_user_id))
      throw authError.passkey();
    const counter = await verifyAuthentication(x.cfg, response, challenge, stored);
    if (!recordPasskeyUse(x.db, stored, counter)) throw authError.passkey();
    return account;
  } catch (error) {
    throw failed(x, error, undefined, { kind: failedEvent, accountId: known, detail: "passkey" });
  }
}

async function passkeyOptions(
  x: AuthCtx,
  allow: Parameters<typeof authenticationOptions>[1],
  ch: Challenge,
) {
  const options = await authenticationOptions(x.cfg, allow);
  x.state.challenges.set(options.challenge, ch);
  return { options };
}

const noPending = () =>
  authError.unauthorized(
    "No sign-in waiting for a second factor (or it expired): enter your e-mail and password again.",
  );

/** Sign-in, second factor, passkey sign-in, sign-out, and confirmation inside a session. */
export function registerLogin(app: Hono<AppEnv>, ctx: (c: Context) => AuthCtx): void {
  app.get("/auth/session", (c) => {
    const x = ctx(c);
    const session = currentSession(x);
    const account = session && accountById(x.db, session.account_id);
    if (session && account) return c.json(signedIn(account, session));
    const pending = currentPending(x);
    if (pending)
      return c.json({ state: "second_factor", methods: secondFactors(x.db, pending.account.id) });
    return c.json({ state: "signed_out" });
  });

  app.post("/auth/login", async (c) => {
    const x = ctx(c);
    const { email, password } = await body(c, LoginInput);
    const known = accountByEmail(x.db, email);
    const key = passwordKey(x, email, known?.id ?? null);
    const account = await checkPassword(x, key, password, known, "sign_in_failed");
    resetLimits(x, key);
    openPending(x, account);
    return c.json({ state: "second_factor", methods: secondFactors(x.db, account.id) });
  });

  /** Second factor after the password: 6-digit code or recovery code. */
  const secondFactor = (kind: "totp" | "recovery") => async (c: Context) => {
    const x = ctx(c);
    const { code } = await body(c, CodeInput);
    const pending = currentPending(x);
    if (!pending) throw noPending();
    const { account } = pending;
    const key = accountKey(account.id);
    checkLimits(x, key);
    const ok =
      kind === "totp"
        ? consumeTotp(x.db, account, code, x.cfg.totpKey)
        : consumeRecoveryCode(x.db, account.id, code);
    if (!ok) {
      pendingFailed(x, pending.login);
      throw failed(x, authError.code(), key, {
        kind: "second_factor_failed",
        accountId: account.id,
        detail: kind,
      });
    }
    resetLimits(x, key);
    if (kind === "totp") return c.json(startSession(x, account, "password+totp"));
    log(x, "recovery_code_used", account.id);
    const signed = startSession(x, account, "password+recovery");
    return c.json({ ...signed, recoveryCodesLeft: recoveryCodesLeft(x.db, account.id) });
  };
  app.post("/auth/login/totp", secondFactor("totp"));
  app.post("/auth/login/recovery", secondFactor("recovery"));

  app.post("/auth/passkey/options", async (c) => {
    const x = ctx(c);
    checkOpening(x);
    const pending = currentPending(x);
    const allow = pending ? passkeysOf(x.db, pending.account.id) : [];
    return c.json(await passkeyOptions(x, allow, { purpose: "login" }));
  });

  app.post("/auth/passkey/login", async (c) => {
    const x = ctx(c);
    const { response } = await body(c, PasskeyLoginInput);
    const account = await assertPasskey(
      x,
      response,
      (ch) => ch.purpose === "login",
      "sign_in_failed",
    );
    return c.json(startSession(x, account, "passkey"));
  });

  app.post("/auth/logout", (c) => {
    const x = ctx(c);
    endSession(x);
    return c.body(null, 204);
  });

  // ---- Confirmation inside the current session (renews reauthUntil, keeps the session) ----

  const confirmed = (x: AuthCtx, { session, account }: Owner, how: string) => {
    const now = Date.now();
    markAuthenticated(x.db, session.id, now);
    log(x, "identity_confirmed", account.id, how);
    return { reauthUntil: iso(reauthUntil({ authenticated_at: now })) };
  };

  app.post("/auth/confirm/passkey/options", async (c) => {
    const x = ctx(c);
    const { session, account } = owner(x);
    const allow = passkeysOf(x.db, account.id);
    if (!allow.length)
      throw authError.factorMissing(
        "No passkey on this account: confirm with your password and code.",
      );
    return c.json(await passkeyOptions(x, allow, { purpose: "confirm", sessionId: session.id }));
  });

  app.post("/auth/confirm/passkey", async (c) => {
    const x = ctx(c);
    const { session, account, input } = await ownerBody(x, owner, PasskeyLoginInput);
    await assertPasskey(
      x,
      input.response,
      (ch) => ch.purpose === "confirm" && ch.sessionId === session.id,
      "confirmation_failed",
      account,
    );
    return c.json(changeAs(x, owner, (o) => confirmed(x, o, "passkey")));
  });

  app.post("/auth/confirm/password", async (c) => {
    const x = ctx(c);
    const { account, input } = await ownerBody(x, owner, ConfirmPasswordInput);
    const key = accountKey(account.id);
    if (!account.totp_secret)
      throw authError.factorMissing(
        "No authenticator code on this account: confirm with a passkey.",
      );
    await checkPassword(x, key, input.password, account, "confirmation_failed");
    const renewed = changeAs(x, owner, (o) =>
      consumeTotp(x.db, o.account, input.code, x.cfg.totpKey)
        ? confirmed(x, o, "password+totp")
        : null,
    );
    if (!renewed)
      throw failed(x, authError.code(), key, {
        kind: "confirmation_failed",
        accountId: account.id,
        detail: "totp",
      });
    resetLimits(x, key);
    return c.json(renewed);
  });
}
