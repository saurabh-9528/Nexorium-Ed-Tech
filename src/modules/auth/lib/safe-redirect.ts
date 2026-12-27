const AUTH_PATHS = new Set([
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
  "/auth/callback",
]);

/**
 * Validates and normalizes an internal post-login redirect destination (`?next=`).
 *
 * Security invariants:
 * - Only accepts same-origin absolute paths beginning with a single `/`.
 * - Rejects protocol-relative URLs (`//...`), schemes (`https://`, `javascript:`),
 *   backslashes (`\\`), control characters, and auth pages (preventing loops).
 * - Preserves legitimate internal query parameters and hash fragments.
 * - Always falls back to `/dashboard` when missing or invalid.
 */
export function resolveSafeRedirectPath(
  rawNext: string | null | undefined,
  fallback = "/dashboard"
): string {
  if (!rawNext || typeof rawNext !== "string") {
    return fallback;
  }

  const candidate = rawNext.trim();
  if (!candidate || candidate.length > 512) {
    return fallback;
  }

  // Must start with a single '/' and never contain backslashes or control chars.
  if (
    !candidate.startsWith("/") ||
    candidate.startsWith("//") ||
    candidate.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(candidate)
  ) {
    return fallback;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate, "http://nexorium.local");
  } catch {
    return fallback;
  }

  if (parsed.origin !== "http://nexorium.local") {
    return fallback;
  }

  const normalizedPath = parsed.pathname;
  if (AUTH_PATHS.has(normalizedPath)) {
    return fallback;
  }

  return `${normalizedPath}${parsed.search}${parsed.hash}`;
}
