import { isIP } from "node:net";
import type { RequestMeta } from "@/modules/auth/types/auth.types";

export type TrustedProxyProvider =
  | "none"
  | "vercel"
  | "cloudflare"
  | "reverse_proxy";

export interface RequestMetaOptions {
  proxyProvider?: TrustedProxyProvider;
  trustedProxyHops?: number;
  nodeEnv?: string;
}

const MAX_USER_AGENT_LENGTH = 256;
const MAX_FORWARDED_HEADER_LENGTH = 1024;

/**
 * Normalizes and validates a candidate IPv4 or IPv6 address string.
 * Strips IPv6 brackets and optional ports (e.g. "203.0.113.10:443" or "[2001:db8::1]:443").
 * Returns null if the candidate is empty or not a valid IP address.
 */
export function normalizeIpAddress(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let candidate = raw.trim();
  if (!candidate || candidate.length > 64) return null;

  // Handle RFC 3986 bracketed IPv6, with or without :port.
  if (candidate.startsWith("[")) {
    const closeIdx = candidate.indexOf("]");
    if (closeIdx === -1) return null;
    candidate = candidate.slice(1, closeIdx);
  } else {
    // Handle IPv4 with optional :port (do not strip colons from bare IPv6).
    const firstColon = candidate.indexOf(":");
    const lastColon = candidate.lastIndexOf(":");
    if (firstColon !== -1 && firstColon === lastColon) {
      const host = candidate.slice(0, firstColon);
      const port = candidate.slice(firstColon + 1);
      if (/^\d{1,5}$/.test(port)) {
        candidate = host;
      }
    }
  }

  // Strip IPv6 zone identifier if present (e.g. fe80::1%eth0).
  const zoneIdx = candidate.indexOf("%");
  if (zoneIdx !== -1) {
    candidate = candidate.slice(0, zoneIdx);
  }

  const version = isIP(candidate);
  if (version === 0) return null;
  return candidate.toLowerCase();
}

export function sanitizeUserAgent(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[\r\n\0\t]+/g, " ").trim();
  if (!cleaned) return null;
  return cleaned.slice(0, MAX_USER_AGENT_LENGTH);
}

function parseForwardedForList(headerValue: string | null): string[] {
  if (!headerValue) return [];
  const bounded = headerValue.slice(0, MAX_FORWARDED_HEADER_LENGTH);
  return bounded
    .split(",")
    .map((entry) => normalizeIpAddress(entry))
    .filter((ip): ip is string => ip !== null);
}

function resolveProxyProvider(raw?: string): TrustedProxyProvider {
  switch ((raw ?? "").trim().toLowerCase()) {
    case "vercel":
      return "vercel";
    case "cloudflare":
      return "cloudflare";
    case "reverse_proxy":
      return "reverse_proxy";
    default:
      return "none";
  }
}

function resolveTrustedProxyHops(raw?: number | string): number {
  const num = typeof raw === "number" ? raw : Number.parseInt(String(raw ?? ""), 10);
  if (!Number.isFinite(num) || num < 1) return 1;
  return Math.min(Math.floor(num), 10);
}

/**
 * Extracts validated, proxy-boundary-aware client metadata from request headers.
 *
 * Security model:
 * - Never trusts arbitrary leftmost X-Forwarded-For values (client-spoofable).
 * - Under `vercel`: trusts `x-vercel-forwarded-for` (rightmost), then `x-forwarded-for` (rightmost), then `x-real-ip`.
 * - Under `cloudflare`: trusts `cf-connecting-ip` (or `true-client-ip`).
 * - Under `reverse_proxy`: selects the entry `trustedProxyHops` from the right of `x-forwarded-for`, falling back to `x-real-ip`.
 * - Under `none` (default): in non-production environments accepts validated `x-real-ip` for local testing; in production returns `null` rather than trusting unverified headers.
 */
export function extractTrustedRequestMeta(
  headers: Pick<Headers, "get">,
  options: RequestMetaOptions = {}
): RequestMeta {
  const provider =
    options.proxyProvider ?? resolveProxyProvider(process.env.TRUSTED_PROXY_PROVIDER);
  const hops = resolveTrustedProxyHops(
    options.trustedProxyHops ?? process.env.TRUSTED_PROXY_HOPS
  );
  const nodeEnv = options.nodeEnv ?? process.env.NODE_ENV ?? "development";

  let ipAddress: string | null = null;

  if (provider === "cloudflare") {
    ipAddress =
      normalizeIpAddress(headers.get("cf-connecting-ip")) ??
      normalizeIpAddress(headers.get("true-client-ip"));
  } else if (provider === "vercel") {
    const vercelChain = parseForwardedForList(headers.get("x-vercel-forwarded-for"));
    if (vercelChain.length > 0) {
      ipAddress = vercelChain[vercelChain.length - 1] ?? null;
    } else {
      const forwardedChain = parseForwardedForList(headers.get("x-forwarded-for"));
      ipAddress =
        forwardedChain.length > 0
          ? (forwardedChain[forwardedChain.length - 1] ?? null)
          : normalizeIpAddress(headers.get("x-real-ip"));
    }
  } else if (provider === "reverse_proxy") {
    const forwardedChain = parseForwardedForList(headers.get("x-forwarded-for"));
    if (forwardedChain.length > 0) {
      const targetIndex = Math.max(0, forwardedChain.length - hops);
      ipAddress = forwardedChain[targetIndex] ?? null;
    } else {
      ipAddress = normalizeIpAddress(headers.get("x-real-ip"));
    }
  } else {
    // Explicit untrusted proxy mode: never accept spoofable X-Forwarded-For.
    // Allow validated x-real-ip outside production for local development/tests.
    if (nodeEnv !== "production") {
      ipAddress = normalizeIpAddress(headers.get("x-real-ip"));
    }
  }

  return {
    ipAddress,
    userAgent: sanitizeUserAgent(headers.get("user-agent")),
  };
}
