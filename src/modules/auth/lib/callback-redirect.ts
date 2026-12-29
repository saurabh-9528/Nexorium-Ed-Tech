import { resolveSafeRedirectPath } from "@/modules/auth/lib/safe-redirect";

const ALLOWED_CALLBACK_PATHS = new Set(["/reset-password"]);

/**
 * Resolves the trusted origin for auth callback redirects.
 *
 * Uses the configured `NEXT_PUBLIC_APP_URL` origin so redirects stay on the
 * exact host that owns the PKCE verifier and session cookies (preventing
 * `127.0.0.1` <-> `localhost` cookie splits and never trusting arbitrary
 * request `Host` headers). Falls back to `requestUrl`'s origin only when
 * no valid configured app URL is provided.
 */
export function resolveTrustedCallbackOrigin(
  configuredAppUrl: string | null | undefined,
  requestUrl: string
): string {
  if (configuredAppUrl && configuredAppUrl.trim().length > 0) {
    try {
      return new URL(configuredAppUrl.trim()).origin;
    } catch {
      // Fall through to request URL origin.
    }
  }
  return new URL(requestUrl).origin;
}

/**
 * Validates the `?next=` destination for `/auth/callback`, explicitly allowing
 * `/reset-password` for password recovery while reusing the strict open-redirect
 * protections in `resolveSafeRedirectPath` for all other destinations.
 */
export function resolveCallbackNextPath(
  rawNext: string | null | undefined,
  fallback = "/dashboard"
): string {
  if (typeof rawNext === "string") {
    const trimmed = rawNext.trim();
    if (trimmed.startsWith("/") && !trimmed.startsWith("//") && !trimmed.includes("\\") && !/[\u0000-\u001f\u007f]/.test(trimmed)) {
      try {
        const parsed = new URL(trimmed, "http://nexorium.local");
        if (parsed.origin === "http://nexorium.local" && ALLOWED_CALLBACK_PATHS.has(parsed.pathname)) {
          return `${parsed.pathname}${parsed.search}${parsed.hash}`;
        }
      } catch {
        // Fall through to standard safe redirect handling.
      }
    }
  }
  return resolveSafeRedirectPath(rawNext, fallback);
}

export function buildCallbackRedirectUrl(
  requestUrl: string,
  rawNext: string | null | undefined,
  configuredAppUrl: string | null | undefined
): string {
  const origin = resolveTrustedCallbackOrigin(configuredAppUrl, requestUrl);
  const nextPath = resolveCallbackNextPath(rawNext, "/dashboard");
  return `${origin}${nextPath}`;
}

export function buildCallbackErrorRedirectUrl(
  requestUrl: string,
  configuredAppUrl: string | null | undefined
): string {
  const origin = resolveTrustedCallbackOrigin(configuredAppUrl, requestUrl);
  return `${origin}/login?error=auth_callback_failed`;
}
