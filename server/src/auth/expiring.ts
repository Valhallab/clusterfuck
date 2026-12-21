import { prune } from "./limits.ts";

/**
 * Small in-memory map whose entries live `ttlMs`, capped in size (expired, then oldest, dropped first).
 * Holds short-lived login state: logins waiting for a second factor, WebAuthn challenges,
 * enrollments and authenticator setups in progress.
 */
export class Expiring<V> {
  private readonly entries = new Map<string, { value: V; expiresAt: number }>();
  private readonly max: number;
  private readonly ttlMs: number;
  constructor(max: number, ttlMs: number) {
    this.max = max;
    this.ttlMs = ttlMs;
  }

  set(key: string, value: V, now = Date.now()): void {
    this.entries.delete(key);
    this.entries.set(key, { value, expiresAt: now + this.ttlMs });
    prune(this.entries, this.max, (e) => e.expiresAt <= now);
  }

  get(key: string, now = Date.now()): V | undefined {
    const e = this.entries.get(key);
    if (e && e.expiresAt <= now) {
      this.entries.delete(key);
      return undefined;
    }
    return e?.value;
  }

  /** Gets and removes in one step: single use, even with concurrent requests. */
  take(key: string, now = Date.now()): V | undefined {
    const v = this.get(key, now);
    this.entries.delete(key);
    return v;
  }

  delete(key: string): void {
    this.entries.delete(key);
  }
}
