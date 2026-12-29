import { describe, expect, it } from "vitest";
import {
  buildCallbackErrorRedirectUrl,
  buildCallbackRedirectUrl,
  resolveCallbackNextPath,
  resolveTrustedCallbackOrigin,
} from "@/modules/auth/lib/callback-redirect";

describe("DEFECT-P05C-01 auth callback origin & redirect hardening", () => {
  it("prefers configured NEXT_PUBLIC_APP_URL origin over localhost request URL", () => {
    expect(
      resolveTrustedCallbackOrigin(
        "http://127.0.0.1:3200",
        "http://localhost:3200/auth/callback?code=abc&next=/reset-password"
      )
    ).toBe("http://127.0.0.1:3200");
  });

  it("supports localhost and production HTTPS origins independently", () => {
    expect(
      resolveTrustedCallbackOrigin(
        "http://localhost:3000/",
        "http://127.0.0.1:3000/auth/callback?code=abc"
      )
    ).toBe("http://localhost:3000");

    expect(
      resolveTrustedCallbackOrigin(
        "https://nexorium-ed-tech.vercel.app",
        "http://127.0.0.1:3000/auth/callback?code=abc"
      )
    ).toBe("https://nexorium-ed-tech.vercel.app");
  });

  it("falls back to request origin when configured app URL is missing or invalid", () => {
    expect(
      resolveTrustedCallbackOrigin(undefined, "http://127.0.0.1:3200/auth/callback")
    ).toBe("http://127.0.0.1:3200");
    expect(
      resolveTrustedCallbackOrigin("not-a-url", "http://127.0.0.1:3200/auth/callback")
    ).toBe("http://127.0.0.1:3200");
  });

  it("allows /reset-password and safe internal paths while blocking open redirects", () => {
    expect(resolveCallbackNextPath("/reset-password")).toBe("/reset-password");
    expect(resolveCallbackNextPath("/dashboard")).toBe("/dashboard");
    expect(resolveCallbackNextPath("/dashboard/onboarding?step=2")).toBe(
      "/dashboard/onboarding?step=2"
    );
    expect(resolveCallbackNextPath("//evil.example/phish")).toBe("/dashboard");
    expect(resolveCallbackNextPath("https://evil.example/phish")).toBe("/dashboard");
    expect(resolveCallbackNextPath("/\\evil.example")).toBe("/dashboard");
    expect(resolveCallbackNextPath("/login")).toBe("/dashboard");
  });

  it("builds consistent success and error redirect URLs on the trusted origin", () => {
    expect(
      buildCallbackRedirectUrl(
        "http://localhost:3200/auth/callback?code=abc&next=/reset-password",
        "/reset-password",
        "http://127.0.0.1:3200"
      )
    ).toBe("http://127.0.0.1:3200/reset-password");

    expect(
      buildCallbackErrorRedirectUrl(
        "http://localhost:3200/auth/callback?code=bad",
        "http://127.0.0.1:3200"
      )
    ).toBe("http://127.0.0.1:3200/login?error=auth_callback_failed");
  });
});
