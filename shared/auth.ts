import { z } from "zod";
import { Cursor, LIMITS, line, SpaceKey } from "./common.ts";

/** Access limits (characters unless stated). */
export const AUTH_LIMITS = {
  email: 254,
  passwordMin: 12,
  passwordMax: 256,
  factorName: 60,
  tokenName: LIMITS.actorName,
  tokenSpaces: 50,
  recoveryCodes: 10,
} as const;

/** Error codes of the access routes, besides the common ones (`invalid`, `not_found`, `conflict`, `forbidden`). */
export const AUTH_ERROR_CODES = [
  "invalid_credentials",
  "invalid_code",
  "invalid_passkey",
  "invalid_link",
  "unauthorized",
  "reauth_required",
  "last_factor",
  "name_taken",
  "passkey_exists",
  "flow_expired",
  "factor_missing",
  "rate_limited",
  "busy",
] as const;
export type AuthErrorCode = (typeof AUTH_ERROR_CODES)[number];

export const Email = z
  .string()
  .trim()
  .toLowerCase()
  .max(AUTH_LIMITS.email, `must be at most ${AUTH_LIMITS.email} characters`)
  .pipe(z.email("must be an e-mail address"));

/** New password: 12 to 256 characters, no composition rule. */
export const NewPassword = z
  .string()
  .min(AUTH_LIMITS.passwordMin, `must be at least ${AUTH_LIMITS.passwordMin} characters`)
  .max(AUTH_LIMITS.passwordMax, `must be at most ${AUTH_LIMITS.passwordMax} characters`);

/** A password being checked: never rejected for its shape beyond the size cap. */
const AnyPassword = z
  .string()
  .min(1, "must not be empty")
  .max(AUTH_LIMITS.passwordMax, `must be at most ${AUTH_LIMITS.passwordMax} characters`);

/** Short codes typed by hand (6 digits, recovery code); normalised later. */
const TypedCode = z.string().trim().min(1, "must not be empty").max(40, "is too long");

export const FactorName = line(AUTH_LIMITS.factorName);
export const AccountName = line(LIMITS.actorName);

// WebAuthn responses: shape and size only; the cryptographic checks happen on the server.
const b64url = (max: number) =>
  z
    .string()
    .max(max, "is too long")
    .regex(/^[A-Za-z0-9_-]*$/, "must be base64url");

export const RegistrationResponse = z.object({
  id: b64url(1400),
  rawId: b64url(1400),
  type: z.literal("public-key"),
  response: z.object({
    clientDataJSON: b64url(8_000),
    attestationObject: b64url(64_000),
    transports: z.array(z.string().max(20)).max(10).optional(),
    authenticatorData: b64url(64_000).optional(),
    publicKey: b64url(16_000).optional(),
    publicKeyAlgorithm: z.number().int().optional(),
  }),
  authenticatorAttachment: z.enum(["platform", "cross-platform"]).optional(),
  clientExtensionResults: z.record(z.string(), z.unknown()).default({}),
});

export const AuthenticationResponse = z.object({
  id: b64url(1400),
  rawId: b64url(1400),
  type: z.literal("public-key"),
  response: z.object({
    clientDataJSON: b64url(8_000),
    authenticatorData: b64url(64_000),
    signature: b64url(16_000),
    userHandle: b64url(200).optional(),
  }),
  authenticatorAttachment: z.enum(["platform", "cross-platform"]).optional(),
  clientExtensionResults: z.record(z.string(), z.unknown()).default({}),
});

// ---- Inputs ----

export const LoginInput = z.strictObject({ email: Email, password: AnyPassword });
export const CodeInput = z.strictObject({ code: TypedCode });
export const PasskeyLoginInput = z.strictObject({ response: AuthenticationResponse });

const Token = z.string().min(20).max(100);
export const EnrollCheckInput = z.strictObject({ token: Token });
/** `email` and `name` are required for a new account, and ignored for a reset (the account keeps its own). */
export const EnrollStartInput = z.strictObject({
  token: Token,
  email: Email.optional(),
  name: AccountName.optional(),
});
export const EnrollFinishInput = z.strictObject({
  token: Token,
  password: NewPassword,
  factor: z.discriminatedUnion("type", [
    z.strictObject({
      type: z.literal("passkey"),
      name: FactorName,
      response: RegistrationResponse,
    }),
    z.strictObject({ type: z.literal("totp"), code: TypedCode }),
  ]),
});

/** Confirming one's identity inside the current session: password and 6-digit code. */
export const ConfirmPasswordInput = z.strictObject({ password: AnyPassword, code: TypedCode });

export const PasswordChangeInput = z.strictObject({ current: AnyPassword, new: NewPassword });
export const AddPasskeyInput = z.strictObject({ name: FactorName, response: RegistrationResponse });
export const RenamePasskeyInput = z.strictObject({ name: FactorName });

export const ACCENT_PRESETS = ["lime", "violet", "orange", "cyan", "rose"] as const;
const Theme = z.enum(["system", "light", "dark"]);
/** A preset name, or a free colour #rrggbb. */
const Accent = z.union([
  z.enum(ACCENT_PRESETS),
  z.string().regex(/^#[0-9a-fA-F]{6}$/, "must be a preset or #rrggbb"),
]);
/** Interface preferences of the account (bounded, validated). */
export const Preferences = z.strictObject({
  theme: Theme.default("system"),
  accent: Accent.default("lime"),
});
export type Preferences = z.infer<typeof Preferences>;
/** Fields present only (no defaults: a patch never resets the other field). */
export const PreferencesPatch = z.strictObject({
  theme: Theme.optional(),
  accent: Accent.optional(),
});

export const TokenScope = z.union([
  z.literal("all"),
  z
    .array(SpaceKey)
    .min(1, 'must name at least one space, or be "all"')
    .max(AUTH_LIMITS.tokenSpaces)
    .transform((keys) => [...new Set(keys)]),
]);
export const CreateTokenInput = z.strictObject({
  name: line(AUTH_LIMITS.tokenName),
  canWrite: z.boolean(),
  spaces: TokenScope,
});

/** Newest first; pass back `nextCursor` for older events. */
export const EventsQuery = z.object({
  limit: z.coerce.number().int().min(1).max(LIMITS.pageSize).default(50),
  cursor: Cursor.optional(),
});

// ---- Outputs ----

export const SECOND_FACTORS = ["passkey", "totp", "recovery"] as const;
export type SecondFactor = (typeof SECOND_FACTORS)[number];

export const SESSION_METHODS = [
  "passkey",
  "password+totp",
  "password+recovery",
  "enrollment",
] as const;
export type SessionMethod = (typeof SESSION_METHODS)[number];

export type SignedIn = {
  state: "signed_in";
  account: { actorId: number; email: string; name: string };
  reauthUntil: string;
  preferences: Preferences;
};
export type SessionState =
  { state: "signed_out" } | { state: "second_factor"; methods: SecondFactor[] } | SignedIn;

export type PasskeyInfo = {
  id: number;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
  synced: boolean;
};

export type AccountInfo = {
  email: string;
  name: string;
  passkeys: PasskeyInfo[];
  totp: { enabledAt: string } | null;
  recoveryCodes: { left: number; total: number };
};

export type SessionInfo = {
  id: number;
  current: boolean;
  method: SessionMethod;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  userAgent: string | null;
  ip: string | null;
};

export type TokenInfo = {
  id: number;
  name: string;
  prefix: string;
  canWrite: boolean;
  spaces: "all" | string[];
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
};

export const AUTH_EVENT_KINDS = [
  "enrolled",
  "access_reset",
  "signed_in",
  "sign_in_failed",
  "identity_confirmed",
  "confirmation_failed",
  "second_factor_failed",
  "signed_out",
  "password_changed",
  "passkey_added",
  "passkey_removed",
  "totp_enabled",
  "totp_disabled",
  "recovery_codes_created",
  "recovery_code_used",
  "token_created",
  "token_revoked",
  "session_closed",
] as const;
export type AuthEventKind = (typeof AUTH_EVENT_KINDS)[number];

export type AuthEvent = {
  id: number;
  at: string;
  kind: AuthEventKind;
  detail: string | null;
  ip: string | null;
};
