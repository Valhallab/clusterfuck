import { isIP } from "node:net";

/**
 * In-memory rate limits (one process, one container). Two shapes:
 * - Backoff: after `free` failures, each further failure doubles the wait (from `baseMs` up to
 *   `maxMs`); a success or `forgetMs` without failure clears the key.
 * - Window: at most `limit` hits per `windowMs` (requests that create server state).
 * Both keep at most `maxKeys` keys (10,000 by default); when full, expired keys go first, then the oldest.
 */
const MAX_KEYS = 10_000;

type BackoffEntry = { failures: number; blockedUntil: number; last: number };

type BackoffOptions = {
  free: number;
  baseMs: number;
  maxMs: number;
  forgetMs: number;
  maxKeys?: number;
};

export class Backoff {
  private readonly entries = new Map<string, BackoffEntry>();
  /** Attempts being checked right now, per key. */
  private readonly held = new Map<string, number>();
  private readonly opts: BackoffOptions;
  constructor(opts: BackoffOptions) {
    this.opts = opts;
  }

  /** Milliseconds to wait before the next attempt on this key (0: go ahead). */
  wait(key: string, now = Date.now()): number {
    const e = this.live(key, now);
    if (e && e.blockedUntil > now) return e.blockedUntil - now;
    const held = this.held.get(key) ?? 0;
    return held > 0 && (e?.failures ?? 0) + held >= this.opts.free ? this.opts.baseMs : 0;
  }

  /**
   * Holds a place for an attempt whose check takes time, until the returned function is called.
   * Held attempts count as failures, so concurrent tries cannot all pass under the limit.
   */
  hold(key: string): () => void {
    this.held.set(key, (this.held.get(key) ?? 0) + 1);
    return () => {
      const left = (this.held.get(key) ?? 1) - 1;
      if (left > 0) this.held.set(key, left);
      else this.held.delete(key);
    };
  }

  fail(key: string, now = Date.now()): void {
    const e = this.live(key, now) ?? { failures: 0, blockedUntil: 0, last: now };
    e.failures++;
    e.last = now;
    const over = e.failures - this.opts.free;
    if (over > 0)
      e.blockedUntil = now + Math.min(this.opts.baseMs * 2 ** (over - 1), this.opts.maxMs);
    this.entries.delete(key);
    this.entries.set(key, e);
    prune(this.entries, this.opts.maxKeys ?? MAX_KEYS, (x) => this.expired(x, now));
  }

  reset(key: string): void {
    this.entries.delete(key);
  }

  private expired(e: BackoffEntry, now: number): boolean {
    return now >= e.blockedUntil && now - e.last >= this.opts.forgetMs;
  }

  private live(key: string, now: number): BackoffEntry | undefined {
    const e = this.entries.get(key);
    if (e && this.expired(e, now)) {
      this.entries.delete(key);
      return undefined;
    }
    return e;
  }
}

type WindowEntry = { start: number; hits: number };

type WindowOptions = { limit: number; windowMs: number };

export class Window {
  private readonly entries = new Map<string, WindowEntry>();
  private readonly opts: WindowOptions;
  constructor(opts: WindowOptions) {
    this.opts = opts;
  }

  /** Counts a hit; returns the milliseconds to wait when over the limit (0: allowed). */
  hit(key: string, now = Date.now()): number {
    let e = this.entries.get(key);
    if (!e || now - e.start >= this.opts.windowMs) {
      e = { start: now, hits: 0 };
      this.entries.delete(key);
      this.entries.set(key, e);
      prune(this.entries, MAX_KEYS, (x) => now - x.start >= this.opts.windowMs);
    }
    if (e.hits >= this.opts.limit) return e.start + this.opts.windowMs - now;
    e.hits++;
    return 0;
  }
}

/** Caps a map at `max` keys: expired entries go first, then the oldest. */
export function prune<T>(map: Map<string, T>, max: number, expired: (e: T) => boolean): void {
  if (map.size <= max) return;
  for (const [k, e] of map) if (expired(e)) map.delete(k);
  // Still full: drop the oldest keys (Map keeps insertion order; updated keys were re-inserted).
  for (const k of map.keys()) {
    if (map.size <= max) break;
    map.delete(k);
  }
}

/**
 * What a per-address limit counts: an IPv4 address, or the /64 network of an IPv6 one. A single
 * client usually holds a whole /64 and could otherwise use a new address for every request.
 */
export function addressKey(ip: string): string {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1];
  if (mapped) return mapped;
  if (isIP(ip) !== 6) return ip;
  // Canonical form: lower case, no leading zeros, no dotted tail; only "::" is left to expand.
  const canonical = new URL(`http://[${ip.replace(/%.*$/, "")}]`).hostname.slice(1, -1);
  const [before = [], after = []] = canonical.split("::").map((s) => (s ? s.split(":") : []));
  while (before.length + after.length < 8) before.push("0");
  return `${[...before, ...after].slice(0, 4).join(":")}::/64`;
}
