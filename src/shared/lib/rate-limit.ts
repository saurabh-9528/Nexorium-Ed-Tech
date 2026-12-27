import "server-only";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAtMs: number;
}

export interface RateLimiter {
  check(key: string, maxRequests: number, windowSeconds: number): Promise<RateLimitResult>;
}

interface MemoryBucket {
  count: number;
  resetAtMs: number;
}

export interface InMemoryRateLimiterOptions {
  /** Maximum number of tracked keys before pruning/evicting oldest entries. */
  maxEntries?: number;
  /** Optional clock provider for deterministic unit testing. */
  now?: () => number;
}

const DEFAULT_MAX_MEMORY_ENTRIES = 10_000;

/**
 * Local-dev / test fallback rate limiter using a bounded in-memory map.
 * Performs lazy expired-bucket cleanup on check() with no persistent timers
 * so Node.js processes exit naturally.
 */
export class InMemoryRateLimiter implements RateLimiter {
  private readonly buckets = new Map<string, MemoryBucket>();
  private readonly maxEntries: number;
  private readonly now: () => number;
  private checksSincePrune = 0;

  constructor(options: InMemoryRateLimiterOptions = {}) {
    this.maxEntries = Math.max(1, options.maxEntries ?? DEFAULT_MAX_MEMORY_ENTRIES);
    this.now = options.now ?? (() => Date.now());
  }

  get size(): number {
    return this.buckets.size;
  }

  pruneExpired(nowMs: number = this.now()): number {
    let removed = 0;
    for (const [k, bucket] of this.buckets) {
      if (nowMs >= bucket.resetAtMs) {
        this.buckets.delete(k);
        removed += 1;
      }
    }
    return removed;
  }

  async check(
    key: string,
    maxRequests: number,
    windowSeconds: number
  ): Promise<RateLimitResult> {
    const now = this.now();
    this.checksSincePrune += 1;

    if (this.buckets.size >= this.maxEntries || this.checksSincePrune >= 256) {
      this.pruneExpired(now);
      this.checksSincePrune = 0;
    }

    const existing = this.buckets.get(key);

    if (!existing || now >= existing.resetAtMs) {
      // Bound map memory if still at capacity after expired-entry pruning.
      if (!existing && this.buckets.size >= this.maxEntries) {
        const oldestKey = this.buckets.keys().next().value;
        if (oldestKey !== undefined) {
          this.buckets.delete(oldestKey);
        }
      }
      const resetAtMs = now + windowSeconds * 1000;
      this.buckets.set(key, { count: 1, resetAtMs });
      return {
        allowed: true,
        limit: maxRequests,
        remaining: Math.max(0, maxRequests - 1),
        resetAtMs,
      };
    }

    existing.count += 1;
    const allowed = existing.count <= maxRequests;
    return {
      allowed,
      limit: maxRequests,
      remaining: Math.max(0, maxRequests - existing.count),
      resetAtMs: existing.resetAtMs,
    };
  }
}

/**
 * Upstash Redis distributed rate limiter for production & staging.
 * Caches Ratelimit instances per `(maxRequests, windowSeconds)` policy
 * to avoid per-request allocations (QA-BUG-013).
 */
export class UpstashRateLimiter implements RateLimiter {
  private readonly redis: Redis;
  private readonly limiters = new Map<string, Ratelimit>();

  constructor(url: string, token: string) {
    this.redis = new Redis({ url, token });
  }

  get cachedPolicyCount(): number {
    return this.limiters.size;
  }

  private getOrCreateLimiter(maxRequests: number, windowSeconds: number): Ratelimit {
    const policyKey = `${maxRequests}:${windowSeconds}`;
    let limiter = this.limiters.get(policyKey);
    if (!limiter) {
      limiter = new Ratelimit({
        redis: this.redis,
        limiter: Ratelimit.slidingWindow(maxRequests, `${windowSeconds} s`),
        prefix: "nexorium:rl",
      });
      this.limiters.set(policyKey, limiter);
    }
    return limiter;
  }

  async check(
    key: string,
    maxRequests: number,
    windowSeconds: number
  ): Promise<RateLimitResult> {
    const ratelimit = this.getOrCreateLimiter(maxRequests, windowSeconds);
    const result = await ratelimit.limit(key);
    return {
      allowed: result.success,
      limit: result.limit,
      remaining: result.remaining,
      resetAtMs: result.reset,
    };
  }
}

let cachedRateLimiter: RateLimiter | null = null;

export function getRateLimiter(): RateLimiter {
  if (cachedRateLimiter) {
    return cachedRateLimiter;
  }

  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (url && token) {
    cachedRateLimiter = new UpstashRateLimiter(url, token);
  } else {
    cachedRateLimiter = new InMemoryRateLimiter();
  }

  return cachedRateLimiter;
}

export function resetRateLimiterForTest(): void {
  cachedRateLimiter = null;
}
