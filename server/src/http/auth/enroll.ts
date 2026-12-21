import type { Context, Hono } from "hono";
import type { z } from "zod";
import { EnrollCheckInput, EnrollFinishInput, EnrollStartInput } from "#shared/auth.ts";
import {
  accountById,
  addPasskey,
  anyAccount,
  consumeEnrollmentLink,
  createAccount,
  createRecoveryCodes,
  enableTotp,
  findEnrollmentLink,
  newWebauthnUserId,
  resetAccess,
} from "../../auth/accounts.ts";
import type { AppEnv } from "../../auth/actor.ts";
import { authError } from "../../auth/errors.ts";
import { hashPassword } from "../../auth/password.ts";
import { base32 } from "../../auth/secrets.ts";
import { matchTotp, newTotpSecret, totpUri } from "../../auth/totp.ts";
import { claimedChallenge, registrationOptions, verifyRegistration } from "../../auth/webauthn.ts";
import { iso } from "../../core/base.ts";
import { invalid } from "../../core/errors.ts";
import {
  type AuthCtx,
  body,
  checkLimits,
  type EnrollFlow,
  failed,
  log,
  startSession,
} from "./context.ts";

/** A usable link, or 404 `invalid_link` (counted as a failure for the client address). */
function usableLink(x: AuthCtx, token: string) {
  checkLimits(x);
  const link = findEnrollmentLink(x.db, token);
  if (!link) throw failed(x, authError.link());
  return link;
}

type FirstFactor = z.output<typeof EnrollFinishInput>["factor"];

/**
 * Verifies the first second factor (everything that awaits, before the transaction) and returns
 * how to save it inside the enrollment transaction.
 */
async function verifyFactor(
  x: AuthCtx,
  flow: EnrollFlow,
  factor: FirstFactor,
): Promise<(accountId: number, now: number) => void> {
  if (factor.type === "passkey") {
    if (claimedChallenge(factor.response) !== flow.challenge)
      throw authError.passkey("This passkey answers another request: start again.");
    const passkey = await verifyRegistration(x.cfg, factor.response, flow.challenge);
    return (id, now) => addPasskey(x.db, id, { ...passkey, name: factor.name }, now);
  }
  const step = matchTotp(flow.totpSecret, factor.code, Date.now(), null);
  if (step === null) throw authError.code();
  return (id, now) => enableTotp(x.db, id, flow.totpSecret, step, x.cfg.totpKey, now);
}

/**
 * Enrollment by single-use link: the first account, or a reset of an account's access.
 * All or nothing: no account row, and the link stays unused, until the password and a first
 * second factor are both verified, in one transaction.
 */
export function registerEnroll(app: Hono<AppEnv>, ctx: (c: Context) => AuthCtx): void {
  app.post("/auth/enroll/check", async (c) => {
    const x = ctx(c);
    const { token } = await body(c, EnrollCheckInput);
    const link = usableLink(x, token);
    const account = link.account_id === null ? undefined : accountById(x.db, link.account_id);
    return c.json({
      kind: link.account_id === null ? "new" : "reset",
      email: account?.email ?? null,
      name: account?.name ?? null,
      expiresAt: iso(link.expires_at),
    });
  });

  app.post("/auth/enroll/start", async (c) => {
    const x = ctx(c);
    const input = await body(c, EnrollStartInput);
    const link = usableLink(x, input.token);
    const target = link.account_id === null ? undefined : accountById(x.db, link.account_id);
    if (link.account_id !== null && !target) throw authError.link();
    const email = target?.email ?? input.email;
    const name = target?.name ?? input.name;
    if (!email || !name) throw invalid("email and name: both are required for a new account");
    const userId = target ? Buffer.from(target.webauthn_user_id) : newWebauthnUserId();
    const passkey = await registrationOptions(x.cfg, { id: userId, email, name }, []);
    const totpSecret = newTotpSecret();
    x.state.enrollments.set(String(link.id), {
      email,
      name,
      userId,
      challenge: passkey.challenge,
      totpSecret,
    });
    return c.json({
      passkey,
      totp: { secret: base32(totpSecret), uri: totpUri(totpSecret, email, x.cfg.rpName) },
    });
  });

  app.post("/auth/enroll/finish", async (c) => {
    const x = ctx(c);
    const input = await body(c, EnrollFinishInput);
    const link = usableLink(x, input.token);
    const flow = x.state.enrollments.get(String(link.id));
    if (!flow) throw authError.flowExpired("Enrollment");

    const addFactor = await verifyFactor(x, flow, input.factor).catch((error: unknown) => {
      throw failed(x, error);
    });
    const passwordHash = await hashPassword(input.password);

    const { accountId, codes } = x.db.tx(() => {
      if (!consumeEnrollmentLink(x.db, link.id)) throw authError.link();
      const now = Date.now();
      let id: number;
      if (link.account_id === null) {
        if (link.created_by === null && anyAccount(x.db)) throw authError.link();
        id = createAccount(
          x.db,
          { email: flow.email, name: flow.name, passwordHash, webauthnUserId: flow.userId },
          now,
        );
      } else {
        id = link.account_id;
        resetAccess(x.db, id, passwordHash, now);
      }
      addFactor(id, now);
      const recovery = createRecoveryCodes(x.db, id, now);
      log(x, link.account_id === null ? "enrolled" : "access_reset", id, input.factor.type);
      return { accountId: id, codes: recovery };
    });
    x.state.enrollments.delete(String(link.id));
    const account = accountById(x.db, accountId);
    if (!account) throw authError.link();
    return c.json({ ...startSession(x, account, "enrollment"), recoveryCodes: codes });
  });
}
