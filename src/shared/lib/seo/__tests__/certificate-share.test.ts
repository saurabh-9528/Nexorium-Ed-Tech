import { describe, expect, it } from "vitest";
import {
  buildCertificateVerificationUrl,
  buildLinkedInAddProfileUrl,
  buildSocialShareUrls,
} from "@/modules/certificates/lib/share";

describe("certificates/lib/share", () => {
  const sample = {
    courseTitle: "System Design Mastery",
    certificateNumber: "NX-2026-AB12CD34",
    verificationCode: "tok_abc123",
    issuedAt: "2026-06-15T10:00:00Z",
  };

  it("builds canonical public verification URL", () => {
    expect(buildCertificateVerificationUrl("tok_abc123")).toBe(
      "https://nexorium.in/verify/tok_abc123"
    );
  });

  it("builds official LinkedIn Add-to-Profile URL with certification parameters", () => {
    const url = buildLinkedInAddProfileUrl(sample);
    const parsed = new URL(url);

    expect(parsed.origin).toBe("https://www.linkedin.com");
    expect(parsed.pathname).toBe("/profile/add");
    expect(parsed.searchParams.get("startTask")).toBe("CERTIFICATION_NAME");
    expect(parsed.searchParams.get("name")).toBe("System Design Mastery");
    expect(parsed.searchParams.get("organizationName")).toBe("Nexorium Ed Tech");
    expect(parsed.searchParams.get("issueYear")).toBe("2026");
    expect(parsed.searchParams.get("issueMonth")).toBe("6");
    expect(parsed.searchParams.get("certId")).toBe("NX-2026-AB12CD34");
    expect(parsed.searchParams.get("certUrl")).toBe(
      "https://nexorium.in/verify/tok_abc123"
    );
  });

  it("builds X, WhatsApp, LinkedIn share URLs and safe embed badge", () => {
    const urls = buildSocialShareUrls(sample);
    expect(urls.xShareUrl).toContain("twitter.com/intent/tweet");
    expect(urls.whatsappShareUrl).toContain("wa.me/?text=");
    expect(urls.embedBadgeHtml).toContain("https://nexorium.in/verify/tok_abc123");
  });
});
