import "server-only";
import crypto from "node:crypto";
import type {
  VideoPlaybackInfo,
  VideoStreamingProvider,
} from "@/shared/lib/video/types";

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

/**
 * Replaceable Mux video streaming adapter.
 * Signs playback JWTs when MUX_SIGNING_KEY_ID & MUX_SIGNING_PRIVATE_KEY are set;
 * falls back cleanly to standard unsigned HLS URLs in local dev.
 */
export class MuxVideoStreamingProvider implements VideoStreamingProvider {
  public readonly providerName = "mux";

  constructor(
    private readonly signingKeyId = process.env.MUX_SIGNING_KEY_ID ?? "",
    private readonly signingPrivateKey = process.env.MUX_SIGNING_PRIVATE_KEY ?? ""
  ) {}

  getPlaybackInfo(playbackId: string, ttlSeconds = 3600): VideoPlaybackInfo {
    const cleanId = playbackId.trim();
    const baseUrl = `https://stream.mux.com/${cleanId}.m3u8`;

    if (!this.signingKeyId || !this.signingPrivateKey) {
      return {
        playbackId: cleanId,
        hlsUrl: baseUrl,
        isSigned: false,
        expiresAt: null,
      };
    }

    const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
    const header = base64UrlEncode(
      JSON.stringify({ alg: "RS256", typ: "JWT", kid: this.signingKeyId })
    );
    const payload = base64UrlEncode(
      JSON.stringify({ sub: cleanId, aud: "v", exp })
    );
    const signingInput = `${header}.${payload}`;
    const privateKeyPem = this.signingPrivateKey.replace(/\\n/g, "\n");
    const signature = crypto
      .createSign("RSA-SHA256")
      .update(signingInput)
      .sign(privateKeyPem);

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
