export interface RateLimitDecision {
  allowed: boolean;
  /** Seconds until the caller may try again. Zero when allowed. */
  retryAfterSeconds: number;
}

export interface RateLimiterOptions {
  /** Requests allowed per key in one window. */
  limit: number;
  windowMs: number;
  /** Most keys held at once. A new key past this is refused, so a flood cannot grow memory. */
  maxKeys: number;
  now?: () => number;
}

interface Window {
  startedAt: number;
  count: number;
}

/**
 * A fixed-window counter per key, held in this process's memory only.
 * It resets when the server restarts and is not shared between replicas: enough to slow one
 * person filling a form in a loop, not a defence against a distributed flood.
 */
export class FixedWindowRateLimiter {
  private readonly windows = new Map<string, Window>();
  private readonly now: () => number;

  constructor(private readonly options: RateLimiterOptions) {
    this.now = options.now ?? Date.now;
  }

  /**
   * Counts one request for the key.
   *
   * @param key - who is asking, for example a client address
   * @returns whether the request may go ahead, and when to retry if not
   */
  hit(key: string): RateLimitDecision {
    const now = this.now();
    const current = this.windows.get(key);

    if (!current || now - current.startedAt >= this.options.windowMs) {
      if (!current && !this.hasRoomForNewKey(now)) {
        return { allowed: false, retryAfterSeconds: this.secondsLeft(now, now) };
      }
      this.windows.set(key, { startedAt: now, count: 1 });
      return { allowed: true, retryAfterSeconds: 0 };
    }

    if (current.count >= this.options.limit) {
      return { allowed: false, retryAfterSeconds: this.secondsLeft(current.startedAt, now) };
    }
    current.count += 1;
    return { allowed: true, retryAfterSeconds: 0 };
  }

  private hasRoomForNewKey(now: number): boolean {
    if (this.windows.size < this.options.maxKeys) return true;
    for (const [key, window] of this.windows) {
      if (now - window.startedAt >= this.options.windowMs) this.windows.delete(key);
    }
    return this.windows.size < this.options.maxKeys;
  }

  private secondsLeft(startedAt: number, now: number): number {
    return Math.max(1, Math.ceil((startedAt + this.options.windowMs - now) / 1000));
  }
}

const UNKNOWN_CLIENT = 'unknown';

/**
 * Reads the client address from X-Forwarded-For, counting trusted proxies from the right.
 * Entries further left were written by the client and can be forged, so they are never used.
 *
 * @param forwardedFor - the X-Forwarded-For header, if any
 * @param trustedProxyHops - proxies in front of the site that append to the header
 * @returns the address, or "unknown" when there are no trusted proxies or too few entries
 */
export function clientAddress(forwardedFor: string | null, trustedProxyHops: number): string {
  if (trustedProxyHops === 0 || !forwardedFor) return UNKNOWN_CLIENT;
  const hops = forwardedFor
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  return hops[hops.length - trustedProxyHops] ?? UNKNOWN_CLIENT;
}
