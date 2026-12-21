import { z } from "zod";

/** Every environment variable the server reads, validated in one place. */
const EnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
    HOST: z.string().default("127.0.0.1"),
    PORT: z.coerce.number().int().min(1).max(65_535).default(4610),
    /** SQLite file; created and migrated on start. */
    DATABASE_PATH: z.string().min(1).default("data/clusterfuck.db"),
    /** Public origin, e.g. https://tickets.example.com: links, passkeys (WebAuthn) and the CSRF check. */
    PUBLIC_ORIGIN: z.url().default("http://localhost:4610"),
    /** Development-only bearer token giving a write agent on every space. Refused in production. */
    DEV_TOKEN: z.string().min(32, "DEV_TOKEN must be at least 32 characters").optional(),
    /** Encrypts TOTP secrets at rest (key derived by HKDF). Required in production. */
    AUTH_SECRET: z.string().min(32, "AUTH_SECRET must be at least 32 characters").optional(),
    /** WebAuthn relying party ID; defaults to the PUBLIC_ORIGIN host name. */
    WEBAUTHN_RP_ID: z.string().min(1).optional(),
    /** Header the proxy writes the client address in (e.g. cf-connecting-ip; last one of a list). Unset: trust none. */
    CLIENT_IP_HEADER: z
      .string()
      .toLowerCase()
      .regex(/^[a-z0-9-]+$/, "a header name")
      .optional(),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === "production" && env.DEV_TOKEN)
      ctx.addIssue({
        code: "custom",
        path: ["DEV_TOKEN"],
        message: "DEV_TOKEN must not be set in production: remove it from the environment",
      });
    const origin = new URL(env.PUBLIC_ORIGIN);
    const local = origin.hostname === "localhost" || origin.hostname === "127.0.0.1";
    if (env.NODE_ENV === "production" && origin.protocol !== "https:" && !local)
      ctx.addIssue({
        code: "custom",
        path: ["PUBLIC_ORIGIN"],
        message: "PUBLIC_ORIGIN must use https:// in production",
      });
    if (env.NODE_ENV === "production" && !env.AUTH_SECRET)
      ctx.addIssue({
        code: "custom",
        path: ["AUTH_SECRET"],
        message:
          "AUTH_SECRET is required in production: set 32+ random characters (openssl rand -base64 32)",
      });
    const rp = env.WEBAUTHN_RP_ID;
    if (rp && origin.hostname !== rp && !origin.hostname.endsWith(`.${rp}`))
      ctx.addIssue({
        code: "custom",
        path: ["WEBAUTHN_RP_ID"],
        message: `WEBAUTHN_RP_ID must be ${origin.hostname} or one of its parent domains`,
      });
  });

export type Env = z.infer<typeof EnvSchema>;

/**
 * Reads and validates the environment; an empty variable counts as unset (its default applies),
 * except NODE_ENV: an empty one is refused rather than read as "development", which is less strict.
 * Throws an Error naming each bad variable.
 */
export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const set = Object.fromEntries(
    Object.entries(source).filter(([name, v]) => v !== "" || name === "NODE_ENV"),
  );
  const r = EnvSchema.safeParse(set);
  if (r.success) return r.data;
  const lines = r.error.issues.map((i) => `${i.path.join(".") || "env"}: ${i.message}`);
  throw new Error(`Invalid environment:\n${lines.join("\n")}`);
}
