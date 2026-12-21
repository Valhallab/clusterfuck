import type { z } from "zod";
import type { AuthErrorCode } from "#shared/auth.ts";
import type { ErrorCode } from "#shared/common.ts";

/**
 * The one error the server throws on purpose, from the business and the access layers alike.
 * `message` is English and says what to fix; http/base.ts gives each code its status.
 */
export class CoreError extends Error {
  readonly code: ErrorCode | AuthErrorCode;
  /** How long to wait before trying again, when that is the fix. */
  readonly retryAfterSeconds: number | undefined;
  constructor(code: ErrorCode | AuthErrorCode, message: string, retryAfterSeconds?: number) {
    super(message);
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
    this.name = "CoreError";
  }
}

export const notFound = (what: string) => new CoreError("not_found", `${what} not found`);
export const forbidden = (message: string) => new CoreError("forbidden", message);
export const invalid = (message: string) => new CoreError("invalid", message);
export const conflict = (message: string) => new CoreError("conflict", message);
export const unauthorized = (message: string) => new CoreError("unauthorized", message);

/** Parses input with a shared schema; a failure becomes an `invalid` error naming each field. */
export function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const r = schema.safeParse(input);
  if (r.success) return r.data;
  const parts = r.error.issues.slice(0, 5).map((i) => {
    const path = i.path.length ? `${i.path.join(".")}: ` : "";
    return `${path}${i.message}`;
  });
  throw invalid(parts.join("; "));
}
