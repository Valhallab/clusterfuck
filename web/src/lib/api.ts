/**
 * The client of the server's JSON routes. The session is a cookie the page cannot read: nothing
 * here holds a secret. Every failure is an `ApiError` whose `code` picks the text shown
 * (`errors.ts`).
 */
import type { ErrorBody } from "#shared/common.ts";

export class ApiError extends Error {
  /** Code given by the server, or `offline` when it did not answer. */
  readonly code: string;
  readonly status: number;
  /** Seconds to wait before another try (`Retry-After`), when the server asks for it. */
  readonly retryAfter: number | null;
  constructor(code: string, message: string, status = 0, retryAfter: number | null = null) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

let signedOut: () => void = () => {};
/** Called whenever the server says there is no session any more. */
export function onSignedOut(handler: () => void): void {
  signedOut = handler;
}

type AskIdentity = (sentAt: number) => Promise<void>;
let confirmIdentity: AskIdentity | undefined;
/**
 * Called when the server wants to know who is there again, with the time the request was sent
 * (`performance.now()`); the request is sent again after it.
 */
export function onIdentityAsked(handler: AskIdentity): void {
  confirmIdentity = handler;
}

async function send<T>(
  method: string,
  path: string,
  body?: unknown,
  init?: RequestInit,
): Promise<T> {
  const sentAt = performance.now();
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      ...(body === undefined
        ? {}
        : { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }),
      ...init,
    });
  } catch (error) {
    // A canceled request (another search typed) is not a failure to report.
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError("offline", "The server did not answer");
  }
  if (response.status === 204) return undefined as T;
  const data: unknown = await response.json().catch(() => null);
  if (response.ok && data !== null) return data as T;
  const { code = "internal", message = response.statusText } =
    (data as Partial<ErrorBody> | null)?.error ?? {};
  if (code === "unauthorized") signedOut();
  if (code === "reauth_required" && confirmIdentity) {
    await confirmIdentity(sentAt);
    return send(method, path, body, init);
  }
  const wait = Number(response.headers.get("Retry-After"));
  throw new ApiError(code, message, response.status, wait > 0 ? wait : null);
}

export const api = {
  get: <T>(path: string, signal?: AbortSignal) => send<T>("GET", path, undefined, { signal }),
  post: <T>(path: string, body: unknown = {}) => send<T>("POST", path, body),
  patch: <T>(path: string, body: unknown, init?: RequestInit) => send<T>("PATCH", path, body, init),
  delete: <T = void>(path: string) => send<T>("DELETE", path),
};

/** `/api/v1` path with its query string: a list repeats its key, empty values are left out. */
export function apiPath(path: string, query: Record<string, unknown> = {}): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query))
    for (const one of Array.isArray(value) ? value : [value])
      if (one !== undefined && one !== null && one !== "") params.append(key, String(one));
  const search = params.toString();
  return `/api/v1${path}${search ? `?${search}` : ""}`;
}
