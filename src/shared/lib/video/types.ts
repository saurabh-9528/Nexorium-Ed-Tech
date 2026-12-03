export interface VideoPlaybackInfo {
  playbackId: string;
  hlsUrl: string;
  isSigned: boolean;
  expiresAt: string | null;
}

export interface VideoStreamingProvider {
  readonly providerName: string;
  getPlaybackInfo(playbackId: string, ttlSeconds?: number): VideoPlaybackInfo;
}
