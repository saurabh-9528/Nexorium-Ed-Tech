import { describe, expect, it, vi } from "vitest";
import { InMemoryRateLimiter } from "@/shared/lib/rate-limit";
import {
  loginUser,
  registerUser,
  requestPasswordRecovery,
} from "@/modules/auth/services/auth.service";
import type { AuthRepository } from "@/modules/auth/repositories/auth.repository";

vi.mock("@/shared/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    auth: {
      resetPasswordForEmail: vi.fn().mockResolvedValue({ data: {}, error: null }),
    },
  }),
}));

vi.mock("@/shared/lib/env", () => ({
  getServerEnv: () => ({
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon",
    SUPABASE_SERVICE_ROLE_KEY: "service",
  }),
}));

const stubRepo: AuthRepository = {
  getProfileById: async () => null,
  getRolesByUserId: async () => [],
  isPartnerCollegeActive: async () => false,
};

describe("auth.service", () => {
  it("enforces rate limit on registerUser", async () => {
    const blockedLimiter = {
      check: async () => ({
        allowed: false,
        limit: 5,
        remaining: 0,
        resetAtMs: Date.now() + 60_000,
      }),
    };

    await expect(
      registerUser(
        {
          fullName: "Aarav Sharma",
          email: "aarav@college.edu.in",
          mobile: "+919876543210",
          password: "StrongPass1!",
        },
        { ipAddress: "127.0.0.1", userAgent: "vitest" },
        { rateLimiter: blockedLimiter, repo: stubRepo, audit: vi.fn() }
      )
    ).rejects.toMatchObject({ statusCode: 429, code: "RATE_LIMITED" });
  });

  it("enforces rate limit on loginUser", async () => {
    const blockedLimiter = {
      check: async () => ({
        allowed: false,
        limit: 10,
        remaining: 0,
        resetAtMs: Date.now() + 60_000,
      }),
    };

    await expect(
      loginUser(
        { email: "aarav@college.edu.in", password: "StrongPass1!" },
        { ipAddress: "127.0.0.1", userAgent: "vitest" },
        { rateLimiter: blockedLimiter, repo: stubRepo, audit: vi.fn() }
      )
    ).rejects.toMatchObject({ statusCode: 429, code: "RATE_LIMITED" });
  });

  it("returns uniform anti-enumeration message on requestPasswordRecovery and enforces rate limit", async () => {
    const limiter = new InMemoryRateLimiter();
    const deps = { rateLimiter: limiter, repo: stubRepo, audit: vi.fn() };
    const meta = { ipAddress: "10.0.0.1", userAgent: "vitest" };

    const res = await requestPasswordRecovery(
      { email: "nonexistent@example.com" },
      meta,
      deps
    );
    expect(res.message).toContain("If an account exists");

    // Exhaust remaining 4 attempts (limit = 5)
    for (let i = 0; i < 4; i++) {
      await requestPasswordRecovery({ email: "nonexistent@example.com" }, meta, deps);
    }

    await expect(
      requestPasswordRecovery({ email: "nonexistent@example.com" }, meta, deps)
    ).rejects.toMatchObject({ statusCode: 429, code: "RATE_LIMITED" });
  });
});
