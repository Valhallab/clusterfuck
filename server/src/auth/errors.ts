import { CoreError, forbidden, unauthorized } from "../core/errors.ts";

/** Refusals of the access layer. */
export const authError = {
  unauthorized: (message = "Not signed in: sign in first.") => unauthorized(message),
  credentials: () =>
    new CoreError("invalid_credentials", "Wrong e-mail or password: check both and retry."),
  code: () =>
    new CoreError("invalid_code", "Wrong, expired or already used code: type the current one."),
  passkey: (message = "Passkey refused: try again, or use another passkey.") =>
    new CoreError("invalid_passkey", message),
  link: () =>
    new CoreError(
      "invalid_link",
      "This enrollment link is unknown, used or expired: ask for a new one (restart the server, or run npm run access -- enroll-link).",
    ),
  reauth: () =>
    new CoreError(
      "reauth_required",
      "Confirm your identity first (passkey, or password and code), then retry.",
    ),
  lastFactor: () =>
    new CoreError(
      "last_factor",
      "This is your last passkey or authenticator code: add another one before removing it.",
    ),
  nameTaken: (name: string) =>
    new CoreError(
      "name_taken",
      `An active token is already called "${name}": choose another name.`,
    ),
  passkeyExists: () => new CoreError("passkey_exists", "This passkey is already registered."),
  flowExpired: (what: string) =>
    new CoreError("flow_expired", `${what} not started, or started too long ago: start again.`),
  factorMissing: (message: string) => new CoreError("factor_missing", message),
  rateLimited: (waitMs: number) => {
    const s = Math.max(1, Math.ceil(waitMs / 1000));
    return new CoreError("rate_limited", `Too many attempts: wait ${s} s, then retry.`, s);
  },
  busy: () => new CoreError("busy", "Too many sign-ins at once: retry in a second.", 1),
  ownerOnly: () =>
    forbidden("Account routes take the owner's signed-in session, not an agent token."),
};
