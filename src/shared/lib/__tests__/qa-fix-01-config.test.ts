import { describe, expect, it } from "vitest";
import nextConfig from "../../../../next.config";
import robots from "@/app/robots";

describe("QA-FIX-01 security headers & robots regression", () => {
  it("configures standard security headers and report-only CSP on all routes (QA-BUG-001)", async () => {
    expect(nextConfig.poweredByHeader).toBe(false);
    expect(typeof nextConfig.headers).toBe("function");
    const rules = await nextConfig.headers!();
    const globalRule = rules.find((r) => r.source === "/:path*");
    expect(globalRule).toBeDefined();

    const byName = new Map(
      (globalRule?.headers ?? []).map((h) => [h.key.toLowerCase(), h.value])
    );

    expect(byName.get("x-content-type-options")).toBe("nosniff");
    expect(byName.get("x-frame-options")).toBe("DENY");
    expect(byName.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
    expect(byName.get("permissions-policy")).toContain("checkout.razorpay.com");

    const csp = byName.get("content-security-policy-report-only") ?? "";
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("https://checkout.razorpay.com");
    expect(csp).toContain("https://stream.mux.com");
    expect(csp).toContain("worker-src 'self' blob:");
    expect(csp).toContain("frame-ancestors 'none'");
  });

  it("disallows /verify-email and private routes in robots.txt (QA-BUG-007)", () => {
    const output = robots();
    const rule = Array.isArray(output.rules) ? output.rules[0] : output.rules;
    const disallow = Array.isArray(rule?.disallow) ? rule.disallow : [rule?.disallow];

    expect(disallow).toContain("/verify-email");
    expect(disallow).toContain("/login");
    expect(disallow).toContain("/register");
    expect(disallow).toContain("/forgot-password");
    expect(disallow).toContain("/reset-password");
    expect(disallow).toContain("/dashboard/");
    expect(disallow).toContain("/api/");
  });
});
