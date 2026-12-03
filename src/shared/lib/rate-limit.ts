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

/**
 * Local-dev / test fallback rate limiter using an in-memory sliding window map.
 */
export class InMemoryRateLimiter implements RateLimiter {
  private readonly buckets = new Map<string, MemoryBucket>();

  async check(
    key: string,
    maxRequests: number,
    windowSeconds: number
  ): Promise<RateLimitResult> {
    const now = Date.now();
    const existing = this.buckets.get(key);

    if (!existing || now >= existing.resetAtMs) {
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
 */
export class UpstashRateLimiter implements RateLimiter {
  private readonly redis: Redis;

  constructor(url: string, token: string) {
    this.redis = new Redis({ url, token });
  }

  async check(
    key: string,
    maxRequests: number,
    windowSeconds: number
  ): Promise<RateLimitResult> {
    const ratelimit = new Ratelimit({
      redis: this.redis,
      limiter: Ratelimit.slidingWindow(maxRequests, `${windowSeconds} s`),
      prefix: "nexorium:rl",
    });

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
