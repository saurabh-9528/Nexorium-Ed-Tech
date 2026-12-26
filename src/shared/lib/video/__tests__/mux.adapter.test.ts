import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  MUX_MAX_TTL_SECONDS,
  MUX_MIN_TTL_SECONDS,
  MuxVideoStreamingProvider,
} from "@/shared/lib/video/mux.adapter";
import { VideoPlaybackError } from "@/shared/lib/video/types";

const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});
const ecKeyPair = crypto.generateKeyPairSync("ec", {
  namedCurve: "prime256v1",
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});

const KEY_ID = "mux_test_signing_key_001";

function decodePart<T>(b64url: string): T {
  const padded = b64url.replace(/-/g, "+").replace(/_/g, "/");
  return JSON.parse(Buffer.from(padded, "base64").toString("utf8")) as T;
}

describe("MuxVideoStreamingProvider (BUG-016 / P1-T03)", () => {
  it("TC-014/TC-015: signs a valid RS256 Mux playback JWT verifiable with the matching RSA public key", () => {
    const provider = new MuxVideoStreamingProvider(KEY_ID, privateKey);
    const info = provider.getPlaybackInfo("abc123PlayId", { policy: "signed", ttlSeconds: 900 });

    expect(info.isSigned).toBe(true);
    expect(info.playbackId).toBe("abc123PlayId");
    expect(info.expiresAt).toBeTruthy();

    const parsed = new URL(info.hlsUrl);
    expect(parsed.origin).toBe("https://stream.mux.com");
    expect(parsed.pathname).toBe("/abc123PlayId.m3u8");
    const token = parsed.searchParams.get("token");
    expect(token).toBeTruthy();

    const parts = token!.split(".");
    expect(parts).toHaveLength(3);
    const [headerB64, payloadB64, sigB64] = parts as [string, string, string];

    const header = decodePart<{ alg: string; typ: string; kid: string }>(headerB64);
    expect(header).toEqual({ alg: "RS256", typ: "JWT", kid: KEY_ID });

    const payload = decodePart<{ sub: string; aud: string; exp: number }>(payloadB64);
    expect(payload.sub).toBe("abc123PlayId");
    expect(payload.aud).toBe("v");
    const nowSec = Math.floor(Date.now() / 1000);
    expect(payload.exp).toBeGreaterThanOrEqual(nowSec + 890);
    expect(payload.exp).toBeLessThanOrEqual(nowSec + 910);

    // Interoperability check with Node.js RSA-SHA256 verifier
    const verifier = crypto.createVerify("RSA-SHA256");
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const signature = Buffer.from(sigB64.replace(/-/g, "+").replace(/_/g, "/"), "base64");
    expect(verifier.verify(publicKey, signature)).toBe(true);
  });

  it("supports base64-encoded PEM private keys and bounds TTL", () => {
    const base64Key = Buffer.from(privateKey, "utf8").toString("base64");
    const provider = new MuxVideoStreamingProvider(KEY_ID, base64Key);

    const short = provider.getPlaybackInfo("abc123PlayId", { ttlSeconds: 5 });
    const long = provider.getPlaybackInfo("abc123PlayId", { ttlSeconds: 999_999 });
    const now = Date.now();

    expect(new Date(short.expiresAt!).getTime() - now).toBeGreaterThanOrEqual((MUX_MIN_TTL_SECONDS - 5) * 1000);
    expect(new Date(long.expiresAt!).getTime() - now).toBeLessThanOrEqual((MUX_MAX_TTL_SECONDS + 5) * 1000);
  });

  it("TC-010/TC-013: missing signing key ID fails closed and NEVER returns an unsigned URL", () => {
    const provider = new MuxVideoStreamingProvider("", privateKey);
    expect(() => provider.getPlaybackInfo("abc123PlayId")).toThrowError(VideoPlaybackError);
    try {
      provider.getPlaybackInfo("abc123PlayId");
    } catch (err) {
      expect(err).toBeInstanceOf(VideoPlaybackError);
      expect((err as VideoPlaybackError).statusCode).toBe(503);
      expect((err as VideoPlaybackError).code).toBe("SIGNING_CONFIG_MISSING");
      expect((err as Error).message).not.toContain("stream.mux.com");
    }
  });

  it("TC-011/TC-013: missing signing private key fails closed and NEVER returns an unsigned URL", () => {
    const provider = new MuxVideoStreamingProvider(KEY_ID, "");
    expect(() => provider.getPlaybackInfo("abc123PlayId")).toThrowError(VideoPlaybackError);
    try {
      provider.getPlaybackInfo("abc123PlayId");
    } catch (err) {
      expect((err as VideoPlaybackError).statusCode).toBe(503);
      expect((err as VideoPlaybackError).code).toBe("SIGNING_CONFIG_MISSING");
    }
  });

  it("TC-012: invalid or non-RSA private key fails closed with SIGNING_CONFIG_INVALID", () => {
    const badPem = new MuxVideoStreamingProvider(KEY_ID, "not-a-valid-key");
    expect(() => badPem.getPlaybackInfo("abc123PlayId")).toThrowError(
      expect.objectContaining({ statusCode: 503, code: "SIGNING_CONFIG_INVALID" })
    );

    const ecProvider = new MuxVideoStreamingProvider(KEY_ID, ecKeyPair.privateKey);
    expect(() => ecProvider.getPlaybackInfo("abc123PlayId")).toThrowError(
      expect.objectContaining({ statusCode: 503, code: "SIGNING_CONFIG_INVALID" })
    );
  });

  it("TC-009: invalid or blank playback ID is rejected with INVALID_PLAYBACK_ID", () => {
    const provider = new MuxVideoStreamingProvider(KEY_ID, privateKey);
    expect(() => provider.getPlaybackInfo("")).toThrowError(
      expect.objectContaining({ statusCode: 400, code: "INVALID_PLAYBACK_ID" })
    );
    expect(() => provider.getPlaybackInfo("../bad")).toThrowError(
      expect.objectContaining({ statusCode: 400, code: "INVALID_PLAYBACK_ID" })
    );
  });

  it("TC-020: explicit public policy returns unsigned preview URL without requiring signing keys", () => {
    const provider = new MuxVideoStreamingProvider("", "");
    const info = provider.getPlaybackInfo("previewPlay1", { policy: "public" });
    expect(info).toEqual({
      playbackId: "previewPlay1",
      hlsUrl: "https://stream.mux.com/previewPlay1.m3u8",
      isSigned: false,
      expiresAt: null,
    });
  });
});
