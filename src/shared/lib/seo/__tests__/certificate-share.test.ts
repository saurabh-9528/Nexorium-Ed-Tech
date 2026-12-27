import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildCertificateVerificationUrl,
  buildLinkedInAddProfileUrl,
  buildSocialShareUrls,
} from "@/modules/certificates/lib/share";

const PRODUCTION_APP_URL = "https://nexorium.in";

const sample = {
  courseTitle: "System Design Mastery",
  certificateNumber: "NX-2026-AB12CD34",
  verificationCode: "tok_abc123",
  issuedAt: "2026-06-15T10:00:00Z",
};

interface ShareUrlEnvCase {
  label: string;
  env: string | undefined;
  expectedBase: string;
}

const SHARE_URL_ENV_CASES: readonly ShareUrlEnvCase[] = [
  {
    label: "default production fallback when unset",
    env: undefined,
    expectedBase: "https://nexorium.in",
  },
  {
    label: "empty value fallback",
    env: "",
    expectedBase: "https://nexorium.in",
  },
  {
    label: "whitespace-only fallback",
    env: "   \t  ",
    expectedBase: "https://nexorium.in",
  },
  {
    label: "CI localhost configuration",
    env: "http://localhost:3000",
    expectedBase: "http://localhost:3000",
  },
  {
    label: "custom staging domain",
    env: "https://staging.nexorium.in",
    expectedBase: "https://staging.nexorium.in",
  },
  {
    label: "custom production domain",
    env: "https://app.nexorium.in",
    expectedBase: "https://app.nexorium.in",
  },
  {
    label: "trailing slash normalization",
    env: "https://nexorium.in///",
    expectedBase: "https://nexorium.in",
  },
];

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("certificates/lib/share", () => {
  it("builds canonical public verification URL", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", undefined);

    expect(buildCertificateVerificationUrl("tok_abc123")).toBe(
      "https://nexorium.in/verify/tok_abc123"
    );
    expect(buildCertificateVerificationUrl("tok abc/123")).toBe(
      "https://nexorium.in/verify/tok%20abc%2F123"
    );
  });

  it("builds official LinkedIn Add-to-Profile URL with certification parameters", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", PRODUCTION_APP_URL);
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
    vi.stubEnv("NEXT_PUBLIC_APP_URL", PRODUCTION_APP_URL);
    const urls = buildSocialShareUrls(sample);
    const verificationUrl = "https://nexorium.in/verify/tok_abc123";
    const shareText =
      'I earned a verified certificate for "System Design Mastery" from Nexorium Ed Tech! Verify here:';

    expect(urls.verificationUrl).toBe(verificationUrl);
    expect(urls.linkedInAddUrl).toBe(buildLinkedInAddProfileUrl(sample));
    expect(urls.linkedInShareUrl).toBe(
      `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(verificationUrl)}`
    );
    expect(urls.xShareUrl).toContain("twitter.com/intent/tweet");
    expect(urls.xShareUrl).toBe(
      `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(verificationUrl)}`
    );
    expect(urls.whatsappShareUrl).toContain("wa.me/?text=");
    expect(urls.whatsappShareUrl).toBe(
      `https://wa.me/?text=${encodeURIComponent(`${shareText} ${verificationUrl}`)}`
    );
    expect(urls.embedBadgeHtml).toContain(verificationUrl);
    expect(urls.embedBadgeHtml).toBe(
      `<a href="${verificationUrl}" target="_blank" rel="noopener noreferrer">Verified by Nexorium Ed Tech — System Design Mastery (NX-2026-AB12CD34)</a>`
    );
  });
});

describe("certificates/lib/share: environment-dependent URLs", () => {
  it.each(SHARE_URL_ENV_CASES)(
    "builds verification and sharing URLs for $label",
    ({ env, expectedBase }) => {
      vi.stubEnv("NEXT_PUBLIC_APP_URL", env);
      const verificationUrl = `${expectedBase}/verify/tok_abc123`;
      const shareText =
        'I earned a verified certificate for "System Design Mastery" from Nexorium Ed Tech! Verify here:';
      const urls = buildSocialShareUrls(sample);

      expect(buildCertificateVerificationUrl("tok_abc123")).toBe(
        verificationUrl
      );
      expect(urls.verificationUrl).toBe(verificationUrl);
      expect(new URL(urls.linkedInAddUrl).searchParams.get("certUrl")).toBe(
        verificationUrl
      );
      expect(urls.linkedInShareUrl).toBe(
        `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(verificationUrl)}`
      );
      expect(urls.xShareUrl).toBe(
        `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(verificationUrl)}`
      );
      expect(urls.whatsappShareUrl).toBe(
        `https://wa.me/?text=${encodeURIComponent(`${shareText} ${verificationUrl}`)}`
      );
      expect(urls.embedBadgeHtml).toBe(
        `<a href="${verificationUrl}" target="_blank" rel="noopener noreferrer">Verified by Nexorium Ed Tech — System Design Mastery (NX-2026-AB12CD34)</a>`
      );
    }
  );
});
