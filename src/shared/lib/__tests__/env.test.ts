import { describe, expect, it } from "vitest";
import { parsePublicEnv, parseServerEnv } from "@/shared/lib/env";

describe("env: Zod environment validation", () => {
  it("validates public environment variables", () => {
    const parsed = parsePublicEnv({
      NEXT_PUBLIC_APP_URL: "https://nexorium.in",
      NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key-123",
    });

    expect(parsed.NEXT_PUBLIC_APP_URL).toBe("https://nexorium.in");
    expect(parsed.NEXT_PUBLIC_SUPABASE_URL).toBe("https://abc.supabase.co");
  });

  it("throws when required server secrets are missing", () => {
    expect(() =>
      parseServerEnv({
        NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key-123",
      })
    ).toThrowError(/Invalid server environment variables/);
  });

  it("accepts valid server environment variables", () => {
    const parsed = parseServerEnv({
      NODE_ENV: "test",
      NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key-123",
      SUPABASE_SERVICE_ROLE_KEY: "service-role-secret",
    });

    expect(parsed.SUPABASE_SERVICE_ROLE_KEY).toBe("service-role-secret");
    expect(parsed.NODE_ENV).toBe("test");
  });
});
