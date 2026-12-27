import { describe, expect, it } from "vitest";
import { resolveSafeRedirectPath } from "@/modules/auth/lib/safe-redirect";

describe("resolveSafeRedirectPath (QA-BUG-002)", () => {
  it("falls back to /dashboard when next is missing or empty", () => {
    expect(resolveSafeRedirectPath(null)).toBe("/dashboard");
    expect(resolveSafeRedirectPath(undefined)).toBe("/dashboard");
    expect(resolveSafeRedirectPath("")).toBe("/dashboard");
    expect(resolveSafeRedirectPath("   ")).toBe("/dashboard");
  });

  it("allows internal dashboard deep links and preserves query parameters", () => {
    expect(resolveSafeRedirectPath("/dashboard/courses")).toBe("/dashboard/courses");
    expect(resolveSafeRedirectPath("/dashboard/projects?tab=active")).toBe(
      "/dashboard/projects?tab=active"
    );
    expect(resolveSafeRedirectPath("/dashboard/notifications?filter=unread")).toBe(
      "/dashboard/notifications?filter=unread"
    );
    expect(resolveSafeRedirectPath("/dashboard/certificates#issued")).toBe(
      "/dashboard/certificates#issued"
    );
  });

  it("rejects external, protocol-relative, scheme, and backslash URLs", () => {
    expect(resolveSafeRedirectPath("https://evil.example/phish")).toBe("/dashboard");
    expect(resolveSafeRedirectPath("http://evil.example")).toBe("/dashboard");
    expect(resolveSafeRedirectPath("//evil.example/dashboard")).toBe("/dashboard");
    expect(resolveSafeRedirectPath("javascript:alert(1)")).toBe("/dashboard");
    expect(resolveSafeRedirectPath("/\\evil.example")).toBe("/dashboard");
    expect(resolveSafeRedirectPath("dashboard/courses")).toBe("/dashboard");
  });

  it("rejects auth routes to prevent redirect loops", () => {
    expect(resolveSafeRedirectPath("/login")).toBe("/dashboard");
    expect(resolveSafeRedirectPath("/register")).toBe("/dashboard");
    expect(resolveSafeRedirectPath("/forgot-password")).toBe("/dashboard");
    expect(resolveSafeRedirectPath("/reset-password")).toBe("/dashboard");
    expect(resolveSafeRedirectPath("/verify-email")).toBe("/dashboard");
    expect(resolveSafeRedirectPath("/auth/callback")).toBe("/dashboard");
  });

  it("rejects overly long or control-character strings", () => {
    expect(resolveSafeRedirectPath("/dashboard\r\nSet-Cookie: bad=1")).toBe("/dashboard");
    expect(resolveSafeRedirectPath(`/${"a".repeat(600)}`)).toBe("/dashboard");
  });
});
