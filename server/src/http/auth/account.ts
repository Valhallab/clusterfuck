import type { Context, Hono } from "hono";
import { z } from "zod";
import {
  AddPasskeyInput,
  CodeInput,
  CreateTokenInput,
  EventsQuery,
  PasswordChangeInput,
  Preferences,
  PreferencesPatch,
  RenamePasskeyInput,
} from "#shared/auth.ts";
import {
  accountInfo,
  addPasskey,
  createRecoveryCodes,
  disableTotp,
  enableTotp,
  passkeyByCredential,
  passkeyInfo,
  passkeysOf,
  readPreferences,
  removePasskey,
  renamePasskey,
  setPassword,
  writePreferences,
} from "../../auth/accounts.ts";
import type { AppEnv } from "../../auth/actor.ts";
import { authError } from "../../auth/errors.ts";
import { listEvents } from "../../auth/events.ts";
import { hashPassword } from "../../auth/password.ts";
import { base32 } from "../../auth/secrets.ts";
import { closeOtherSessions, deleteSession, listSessions } from "../../auth/sessions.ts";
import { createToken, listTokens, revokeToken } from "../../auth/tokens.ts";
import { matchTotp, newTotpSecret, totpUri } from "../../auth/totp.ts";
import { registrationOptions, verifyRegistration } from "../../auth/webauthn.ts";
import { iso } from "../../core/base.ts";
import { notFound, parse } from "../../core/errors.ts";
import {
  type AuthCtx,
  accountKey,
  changeAs,
  checkLimits,
  checkPassword,
  clearSessionCookie,
  failed,
  log,
  owner,
  ownerBody,
  recentOwner,
  resetLimits,
  startSession,
  takeChallenge,
} from "./context.ts";

const IdParam = z.coerce.number().int().positive();
const idOf = (c: Context) => parse(IdParam, c.req.param("id"));

/**
 * The owner's account: preferences, password, passkeys, authenticator code, recovery codes,
 * sessions, agent tokens, access journal. Session cookie only; sensitive actions need a recent
 * authentication (403 reauth_required).
 */
export function registerAccount(app: Hono<AppEnv>, ctx: (c: Context) => AuthCtx): void {
  app.get("/auth/account", (c) => {
    const x = ctx(c);
    const { account } = owner(x);
    return c.json(accountInfo(x.db, account));
  });

  // ---- Interface preferences ----

  app.get("/auth/preferences", (c) => c.json(readPreferences(owner(ctx(c)).account)));

  app.patch("/auth/preferences", async (c) => {
    const x = ctx(c);
    const { input: patch } = await ownerBody(x, owner, PreferencesPatch);
    const prefs = changeAs(x, owner, ({ account }) => {
      const merged = Preferences.parse({ ...readPreferences(account), ...patch });
      writePreferences(x.db, account.id, merged);
      return merged;
    });
    return c.json(prefs);
  });

  // ---- Password ----

  app.post("/auth/password", async (c) => {
    const x = ctx(c);
    const { account, input } = await ownerBody(x, recentOwner, PasswordChangeInput);
    const key = accountKey(account.id);
    await checkPassword(x, key, input.current, account, "sign_in_failed", "password change");
    resetLimits(x, key);
    const hash = await hashPassword(input.new);
    const now = changeAs(x, recentOwner, (o) => {
      setPassword(x.db, account.id, hash);
      // Every session closes; this browser gets a new one.
      closeOtherSessions(x.db, account.id, null);
      log(x, "password_changed", account.id);
      return o;
    });
    return c.json(startSession(x, now.account, now.session.method));
  });

  // ---- Passkeys ----

  app.post("/auth/passkeys/options", async (c) => {
    const x = ctx(c);
    const { session, account } = recentOwner(x);
    const options = await registrationOptions(
      x.cfg,
      { id: account.webauthn_user_id, email: account.email, name: account.name },
      passkeysOf(x.db, account.id),
    );
    x.state.challenges.set(options.challenge, { purpose: "register", sessionId: session.id });
    return c.json({ options });
  });

  app.post("/auth/passkeys", async (c) => {
    const x = ctx(c);
    const { session, input } = await ownerBody(x, recentOwner, AddPasskeyInput);
    const { name, response } = input;
    const challenge = takeChallenge(
      x,
      response,
      (ch) => ch.purpose === "register" && ch.sessionId === session.id,
    );
    const verified = await verifyRegistration(x.cfg, response, challenge);
    const row = changeAs(x, recentOwner, ({ account }) => {
      if (passkeyByCredential(x.db, verified.credentialId)) throw authError.passkeyExists();
      log(x, "passkey_added", account.id, name);
      return addPasskey(x.db, account.id, { ...verified, name });
    });
    return c.json({ passkey: passkeyInfo(row) }, 201);
  });

  app.patch("/auth/passkeys/:id", async (c) => {
    const x = ctx(c);
    const { name } = (await ownerBody(x, owner, RenamePasskeyInput)).input;
    const row = changeAs(x, owner, ({ account }) => renamePasskey(x.db, account.id, idOf(c), name));
    return c.json({ passkey: passkeyInfo(row) });
  });

  app.delete("/auth/passkeys/:id", (c) => {
    const x = ctx(c);
    changeAs(x, recentOwner, ({ account }) => {
      const row = removePasskey(x.db, account.id, idOf(c));
      log(x, "passkey_removed", account.id, row.name);
    });
    return c.body(null, 204);
  });

  // ---- Authenticator code (TOTP) ----

  app.post("/auth/totp/setup", (c) => {
    const x = ctx(c);
    const { session, account } = recentOwner(x);
    const secret = newTotpSecret();
    x.state.totpSetups.set(String(session.id), secret);
    return c.json({ secret: base32(secret), uri: totpUri(secret, account.email, x.cfg.rpName) });
  });

  app.post("/auth/totp", async (c) => {
    const x = ctx(c);
    const { session, account, input } = await ownerBody(x, recentOwner, CodeInput);
    const key = accountKey(account.id);
    const setup = String(session.id);
    const now = Date.now();
    const enabled = changeAs(x, recentOwner, () => {
      checkLimits(x, key);
      const secret = x.state.totpSetups.get(setup);
      if (!secret) throw authError.flowExpired("Authenticator setup");
      const step = matchTotp(secret, input.code, now, null);
      if (step === null) return false;
      enableTotp(x.db, account.id, secret, step, x.cfg.totpKey, now);
      log(x, "totp_enabled", account.id);
      return true;
    });
    if (!enabled) throw failed(x, authError.code(), key);
    resetLimits(x, key);
    x.state.totpSetups.delete(setup);
    return c.json({ totp: { enabledAt: iso(now) } });
  });

  app.delete("/auth/totp", (c) => {
    const x = ctx(c);
    changeAs(x, recentOwner, ({ account }) => {
      disableTotp(x.db, account.id);
      log(x, "totp_disabled", account.id);
    });
    return c.body(null, 204);
  });

  // ---- Recovery codes ----

  app.post("/auth/recovery-codes", (c) => {
    const x = ctx(c);
    const codes = changeAs(x, recentOwner, ({ account }) => {
      log(x, "recovery_codes_created", account.id);
      return createRecoveryCodes(x.db, account.id);
    });
    return c.json({ codes });
  });

  // ---- Sessions ----

  app.get("/auth/sessions", (c) => {
    const x = ctx(c);
    const { session, account } = owner(x);
    return c.json({ sessions: listSessions(x.db, account.id, session.id) });
  });

  app.delete("/auth/sessions/:id", (c) => {
    const x = ctx(c);
    const own = changeAs(x, owner, ({ session, account }) => {
      const id = idOf(c);
      if (!deleteSession(x.db, account.id, id)) throw notFound(`Session ${id}`);
      log(x, "session_closed", account.id);
      return id === session.id;
    });
    if (own) clearSessionCookie(x);
    return c.body(null, 204);
  });

  app.delete("/auth/sessions", (c) => {
    const x = ctx(c);
    const closed = changeAs(x, owner, ({ session, account }) => {
      const n = closeOtherSessions(x.db, account.id, session.id);
      if (n) log(x, "session_closed", account.id, `${n} others`);
      return n;
    });
    return c.json({ closed });
  });

  // ---- Agent tokens ----

  app.get("/auth/tokens", (c) => {
    const x = ctx(c);
    owner(x);
    return c.json({ tokens: listTokens(x.db) });
  });

  app.post("/auth/tokens", async (c) => {
    const x = ctx(c);
    const { input } = await ownerBody(x, recentOwner, CreateTokenInput);
    const created = changeAs(x, recentOwner, ({ account }) => {
      const made = createToken(x.db, account.id, input);
      log(x, "token_created", account.id, made.token.name);
      return made;
    });
    return c.json(created, 201);
  });

  app.delete("/auth/tokens/:id", (c) => {
    const x = ctx(c);
    changeAs(x, owner, ({ account }) => {
      const token = revokeToken(x.db, idOf(c));
      log(x, "token_revoked", account.id, token.name);
    });
    return c.body(null, 204);
  });

  // ---- Access journal ----

  app.get("/auth/events", (c) => {
    const x = ctx(c);
    const { account } = owner(x);
    return c.json(listEvents(x.db, account.id, parse(EventsQuery, c.req.query())));
  });
}
