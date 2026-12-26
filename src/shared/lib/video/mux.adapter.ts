import "server-only";
import crypto from "node:crypto";
import {
  VideoPlaybackError,
  type VideoPlaybackInfo,
  type VideoPlaybackOptions,
  type VideoPlaybackPolicy,
  type VideoStreamingProvider,
} from "@/shared/lib/video/types";

export const MUX_DEFAULT_TTL_SECONDS = 3600;
export const MUX_MIN_TTL_SECONDS = 60;
export const MUX_MAX_TTL_SECONDS = 14_400; // 4 hours max
const PLAYBACK_ID_REGEX = /^[A-Za-z0-9_-]{4,128}$/;

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function normalizeOptions(
  optionsOrTtl?: number | VideoPlaybackOptions
): { policy: VideoPlaybackPolicy; ttlSeconds: number } {
  if (typeof optionsOrTtl === "number") {
    return { policy: "signed", ttlSeconds: optionsOrTtl };
  }
  return {
    policy: optionsOrTtl?.policy ?? "signed",
    ttlSeconds: optionsOrTtl?.ttlSeconds ?? MUX_DEFAULT_TTL_SECONDS,
  };
}

function boundTtlSeconds(ttlSeconds: number): number {
  if (!Number.isFinite(ttlSeconds)) return MUX_DEFAULT_TTL_SECONDS;
  return Math.max(
    MUX_MIN_TTL_SECONDS,
    Math.min(Math.floor(ttlSeconds), MUX_MAX_TTL_SECONDS)
  );
}

/**
 * Decodes Mux signing private keys provided either as raw PEM (supporting
 * literal `\n` escapes from env files) or as base64-encoded PEM (Mux's
 * dashboard export format).
 */
function parseRsaPrivateKey(rawKey: string): crypto.KeyObject {
  const trimmed = rawKey.trim();
  if (!trimmed) {
    throw new VideoPlaybackError(
      503,
      "SIGNING_CONFIG_MISSING",
      "Protected video playback is temporarily unavailable."
    );
  }

  let pemCandidate = trimmed.replace(/\\n/g, "\n");
  if (!pemCandidate.includes("BEGIN")) {
    try {
      const decoded = Buffer.from(trimmed, "base64").toString("utf8").trim();
      if (decoded.includes("BEGIN")) {
        pemCandidate = decoded;
      }
    } catch {
      // handled below
    }
  }

  let keyObject: crypto.KeyObject;
  try {
    keyObject = crypto.createPrivateKey(pemCandidate);
  } catch {
    throw new VideoPlaybackError(
      503,
      "SIGNING_CONFIG_INVALID",
      "Protected video playback is temporarily unavailable."
    );
  }

  if (keyObject.asymmetricKeyType !== "rsa") {
    throw new VideoPlaybackError(
      503,
      "SIGNING_CONFIG_INVALID",
      "Protected video playback is temporarily unavailable."
    );
  }

  return keyObject;
}

/**
 * Server-only Mux video streaming adapter (BUG-016 / P1-T03).
 *
 * Security invariants:
 * - Defaults to `policy: "signed"` and NEVER falls back to an unsigned URL
 *   for protected content when signing credentials are missing or invalid.
 * - Unsigned playback URLs are issued ONLY when a caller explicitly passes
 *   `{ policy: "public" }` for an intentionally public preview lesson.
 * - Uses Node.js standard library RS256 signing following the official Mux
 *   playback JWT specification (`alg: RS256`, `typ: JWT`, `kid`, `sub`, `aud: "v"`, `exp`).
 * - Never logs keys, tokens, or signed URLs.
 */
export class MuxVideoStreamingProvider implements VideoStreamingProvider {
  public readonly providerName = "mux";

  constructor(
    private readonly signingKeyId = process.env.MUX_SIGNING_KEY_ID ?? "",
    private readonly signingPrivateKey = process.env.MUX_SIGNING_PRIVATE_KEY ?? ""
  ) {}

  getPlaybackInfo(
    playbackId: string,
    optionsOrTtl?: number | VideoPlaybackOptions
  ): VideoPlaybackInfo {
    const cleanId = (playbackId ?? "").trim();
    if (!PLAYBACK_ID_REGEX.test(cleanId)) {
      throw new VideoPlaybackError(
        400,
        "INVALID_PLAYBACK_ID",
        "Video playback reference is missing or invalid."
      );
    }

    const { policy, ttlSeconds } = normalizeOptions(optionsOrTtl);
    const baseUrl = `https://stream.mux.com/${cleanId}.m3u8`;

    if (policy === "public") {
      return {
        playbackId: cleanId,
        hlsUrl: baseUrl,
        isSigned: false,
        expiresAt: null,
      };
    }

    const cleanKeyId = this.signingKeyId.trim();
    const cleanPrivateKey = this.signingPrivateKey.trim();
    if (!cleanKeyId || !cleanPrivateKey) {
      throw new VideoPlaybackError(
        503,
        "SIGNING_CONFIG_MISSING",
        "Protected video playback is temporarily unavailable."
      );
    }

    const privateKey = parseRsaPrivateKey(cleanPrivateKey);
    const boundedTtl = boundTtlSeconds(ttlSeconds);
    const exp = Math.floor(Date.now() / 1000) + boundedTtl;

    const header = base64UrlEncode(
      JSON.stringify({ alg: "RS256", typ: "JWT", kid: cleanKeyId })
    );
    const payload = base64UrlEncode(
      JSON.stringify({ sub: cleanId, aud: "v", exp })
    );
    const signingInput = `${header}.${payload}`;

    let signature: Buffer;
    try {
      signature = crypto
        .createSign("RSA-SHA256")
        .update(signingInput)
        .sign(privateKey);
    } catch {
      throw new VideoPlaybackError(
        502,
        "SIGNING_FAILED",
        "Unable to authorize video playback right now."
      );
    }

    const token = `${signingInput}.${base64UrlEncode(signature)}`;

    return {
      playbackId: cleanId,
      hlsUrl: `${baseUrl}?token=${token}`,
      isSigned: true,
      expiresAt: new Date(exp * 1000).toISOString(),
    };
  }
}

export function getVideoStreamingProvider(): VideoStreamingProvider {
  return new MuxVideoStreamingProvider();
}
