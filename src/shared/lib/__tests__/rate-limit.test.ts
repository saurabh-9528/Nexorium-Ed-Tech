import { describe, expect, it } from "vitest";
import {
  InMemoryRateLimiter,
  getRateLimiter,
  resetRateLimiterForTest,
} from "@/shared/lib/rate-limit";

describe("InMemoryRateLimiter (QA-BUG-013)", () => {
  it("tracks initial request, allowed count, limit reached, and window expiration", async () => {
    let now = 1_000_000;
    const limiter = new InMemoryRateLimiter({ maxEntries: 100, now: () => now });

    const r1 = await limiter.check("user-a", 2, 60);
    expect(r1.allowed).toBe(true);
    expect(r1.remaining).toBe(1);

    const r2 = await limiter.check("user-a", 2, 60);
    expect(r2.allowed).toBe(true);
    expect(r2.remaining).toBe(0);

    const r3 = await limiter.check("user-a", 2, 60);
    expect(r3.allowed).toBe(false);
    expect(r3.remaining).toBe(0);

    // Advance past the 60s window
    now += 61_000;
    const r4 = await limiter.check("user-a", 2, 60);
    expect(r4.allowed).toBe(true);
    expect(r4.remaining).toBe(1);
  });

  it("isolates independent logical users", async () => {
    const limiter = new InMemoryRateLimiter({ now: () => 500_000 });
    expect((await limiter.check("u1", 1, 60)).allowed).toBe(true);
    expect((await limiter.check("u1", 1, 60)).allowed).toBe(false);
    expect((await limiter.check("u2", 1, 60)).allowed).toBe(true);
  });

  it("prunes expired buckets and enforces bounded maxEntries capacity", async () => {
    let now = 1_000;
    const limiter = new InMemoryRateLimiter({ maxEntries: 3, now: () => now });

    await limiter.check("k1", 5, 10);
    await limiter.check("k2", 5, 10);
    await limiter.check("k3", 5, 10);
    expect(limiter.size).toBe(3);

    // Adding k4 before expiry evicts oldest entry so size stays bounded at maxEntries.
    await limiter.check("k4", 5, 10);
    expect(limiter.size).toBe(3);

    // After expiry, prune removes all expired buckets cleanly.
    now += 20_000;
    expect(limiter.pruneExpired(now)).toBe(3);
    expect(limiter.size).toBe(0);
  });

  it("reuses the cached singleton limiter instance until reset", () => {
    resetRateLimiterForTest();
    const first = getRateLimiter();
    const second = getRateLimiter();
    expect(second).toBe(first);
    resetRateLimiterForTest();
  });
});
