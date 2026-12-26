import { describe, expect, it } from "vitest";
import {
  extractTrustedRequestMeta,
  normalizeIpAddress,
  sanitizeUserAgent,
} from "@/shared/lib/request-meta";

describe("BUG-014 trusted request metadata utility", () => {
  it("normalizes IPv4, IPv4:port, IPv6, bracketed IPv6, and rejects malformed input", () => {
    expect(normalizeIpAddress("203.0.113.10")).toBe("203.0.113.10");
    expect(normalizeIpAddress("203.0.113.10:54321")).toBe("203.0.113.10");
    expect(normalizeIpAddress("2001:DB8::1")).toBe("2001:db8::1");
    expect(normalizeIpAddress("[2001:db8::1]:443")).toBe("2001:db8::1");
    expect(normalizeIpAddress("fe80::1%eth0")).toBe("fe80::1");
    expect(normalizeIpAddress("not-an-ip")).toBeNull();
    expect(normalizeIpAddress("999.999.999.999")).toBeNull();
    expect(normalizeIpAddress("")).toBeNull();
  });

  it("ignores spoofed x-forwarded-for in default untrusted proxy mode", () => {
    const map = new Map<string, string>([
      ["x-forwarded-for", "198.51.100.77, 203.0.113.1"],
      ["user-agent", "Mozilla/5.0\r\nInjected: header"],
    ]);
    const headers = { get: (name: string) => map.get(name.toLowerCase()) ?? null };

    const prodMeta = extractTrustedRequestMeta(headers, {
      proxyProvider: "none",
      nodeEnv: "production",
    });
    expect(prodMeta.ipAddress).toBeNull();
    expect(prodMeta.userAgent).toBe("Mozilla/5.0 Injected: header");
  });

  it("respects vercel, cloudflare, and reverse_proxy hop trust boundaries", () => {
    const vercelHeaders = new Headers({
      "x-vercel-forwarded-for": "198.51.100.99, 203.0.113.25",
    });
    expect(
      extractTrustedRequestMeta(vercelHeaders, { proxyProvider: "vercel" }).ipAddress
    ).toBe("203.0.113.25");

    const cfHeaders = new Headers({
      "cf-connecting-ip": "2001:db8::42",
      "x-forwarded-for": "1.2.3.4",
    });
    expect(
      extractTrustedRequestMeta(cfHeaders, { proxyProvider: "cloudflare" }).ipAddress
    ).toBe("2001:db8::42");

    const proxyHeaders = new Headers({
      "x-forwarded-for": "198.51.100.1, 203.0.113.50, 10.0.0.2",
    });
    expect(
      extractTrustedRequestMeta(proxyHeaders, {
        proxyProvider: "reverse_proxy",
        trustedProxyHops: 2,
      }).ipAddress
    ).toBe("203.0.113.50");
  });

  it("caps user agent length to avoid storing excessive metadata", () => {
    const longUa = "A".repeat(500);
    expect(sanitizeUserAgent(longUa)?.length).toBe(256);
  });
});
