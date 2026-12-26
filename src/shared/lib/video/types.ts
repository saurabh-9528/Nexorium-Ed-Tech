export type VideoPlaybackPolicy = "signed" | "public";

export interface VideoPlaybackOptions {
  /**
   * "signed" (default) requires valid server-side signing credentials and
   * never falls back to an unsigned URL. "public" is strictly for
   * intentionally public preview lessons.
   */
  policy?: VideoPlaybackPolicy;
  /** Desired token TTL in seconds (bounded by provider implementation). */
  ttlSeconds?: number;
}

export interface VideoPlaybackInfo {
  playbackId: string;
  hlsUrl: string;
  isSigned: boolean;
  expiresAt: string | null;
}

export type VideoPlaybackErrorCode =
  | "INVALID_PLAYBACK_ID"
  | "SIGNING_CONFIG_MISSING"
  | "SIGNING_CONFIG_INVALID"
  | "SIGNING_FAILED";

/**
 * Controlled error thrown by video providers. Messages never contain signing
 * credentials, tokens, or protected playback URLs.
 */
export class VideoPlaybackError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: VideoPlaybackErrorCode,
    message: string
  ) {
    super(message);
    this.name = "VideoPlaybackError";
  }
}

export interface VideoStreamingProvider {
  readonly providerName: string;
  getPlaybackInfo(
    playbackId: string,
    optionsOrTtl?: number | VideoPlaybackOptions
  ): VideoPlaybackInfo;
}
