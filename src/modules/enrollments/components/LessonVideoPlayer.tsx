"use client";

import * as React from "react";
import type HlsType from "hls.js";
import {
  AlertTriangle,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  PictureInPicture2,
  Play,
  PlayCircle,
  RefreshCw,
  RotateCcw,
  Volume2,
  VolumeX,
} from "lucide-react";
import { Alert, AlertDescription } from "@/shared/components/ui/alert";
import { Button } from "@/shared/components/ui/button";

export type VideoPlayerPhase =
  | "idle"
  | "loading"
  | "ready"
  | "expired"
  | "unavailable"
  | "config_unavailable"
  | "enrollment_required"
  | "session_expired"
  | "error";

interface PlaybackPayload {
  lessonId: string;
  courseId: string;
  title: string;
  playbackUrl: string;
  isSigned: boolean;
  expiresAt: string | null;
  durationSeconds: number;
}

export interface VideoCaptionTrack {
  lang: string;
  label: string;
  src: string;
}

export interface VideoQualityOption {
  levelIndex: number;
  height: number;
  label: string;
  bitrate: number;
}

interface LessonVideoPlayerProps {
  courseId: string;
  lessonId: string;
  lessonTitle: string;
  hasVideo: boolean;
  /** Optional known duration used before media metadata loads. */
  durationSeconds?: number;
  /** Optional authorized poster image URL (never persisted). */
  posterUrl?: string | null;
  /** Optional legitimate WebVTT subtitle tracks (selector hidden when empty). */
  captionTracks?: VideoCaptionTrack[];
  /** Optional callback for external resume-position tracking (never auto-completes). */
  onPositionSave?: (positionSeconds: number) => void;
}

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
const MAX_HLS_AUTO_RETRIES = 2;

export function formatPlaybackTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${m}:${String(s).padStart(2, "0")}`;
}

function getStorageKey(courseId: string, lessonId: string): string {
  return `nx_lesson_pos:${courseId}:${lessonId}`;
}

function readSavedPosition(courseId: string, lessonId: string): number {
  if (typeof window === "undefined") return 0;
  try {
    const raw = window.sessionStorage.getItem(getStorageKey(courseId, lessonId));
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function writeSavedPosition(courseId: string, lessonId: string, seconds: number): void {
  if (typeof window === "undefined") return;
  if (!Number.isFinite(seconds) || seconds < 0) return;
  try {
    window.sessionStorage.setItem(
      getStorageKey(courseId, lessonId),
      String(Math.floor(seconds))
    );
  } catch {
    // Ignore storage quota/privacy mode failures.
  }
}

function isHlsStreamUrl(url: string): boolean {
  return /\.m3u8(\?|$)/i.test(url);
}

/**
 * Adaptive protected HLS video learning player (BUG-016 + BUG-022 / P2-T05-F1-C2).
 *
 * - Dynamically imports `hls.js` client-side only when playing `.m3u8` on browsers
 *   requiring MSE (uses native HLS directly on Safari/iOS when supported).
 * - Populates quality selector dynamically from actual manifest levels (Auto +
 *   real resolutions such as 360p, 720p; never hardcoded or faked).
 * - Preserves playback position, speed, volume, mute, caption preference, and
 *   manual quality selection across token renewals and quality switches.
 * - Durable cross-device resume persistence via GET/PUT
 *   `/api/v1/enrollments/[courseId]/lessons/[lessonId]/progress` (15s bounded
 *   interval + pause/expiry/unmount; never stores signed URLs or auto-completes).
 */
export function LessonVideoPlayer({
  courseId,
  lessonId,
  lessonTitle,
  hasVideo,
  durationSeconds = 0,
  posterUrl = null,
  captionTracks = [],
  onPositionSave,
}: LessonVideoPlayerProps) {
  const [phase, setPhase] = React.useState<VideoPlayerPhase>("idle");
  const [playbackUrl, setPlaybackUrl] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);
  const [isPlaying, setIsPlaying] = React.useState(false);
  const [isEnded, setIsEnded] = React.useState(false);
  const [isBuffering, setIsBuffering] = React.useState(false);
  const [currentTime, setCurrentTime] = React.useState(0);
  const [duration, setDuration] = React.useState(durationSeconds);
  const [volume, setVolume] = React.useState(1);
  const [isMuted, setIsMuted] = React.useState(false);
  const [playbackRate, setPlaybackRate] = React.useState(1);
  const [isFullscreen, setIsFullscreen] = React.useState(false);
  const pipSupported = React.useSyncExternalStore(
    () => () => {},
    () => typeof document !== "undefined" && Boolean(document.pictureInPictureEnabled),
    () => false
  );
  const [resumeHint, setResumeHint] = React.useState(0);
  const [selectedCaptionLang, setSelectedCaptionLang] = React.useState<string>("off");

  // Adaptive HLS quality state (populated strictly from actual manifest levels).
  const [qualityOptions, setQualityOptions] = React.useState<VideoQualityOption[]>([]);
  const [selectedQuality, setSelectedQuality] = React.useState<number>(-1); // -1 = Auto
  const [effectiveHeight, setEffectiveHeight] = React.useState<number | null>(null);

  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const hlsRef = React.useRef<HlsType | null>(null);
  const abortRef = React.useRef<AbortController | null>(null);
  const expiryTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSavedRef = React.useRef(0);
  const lastRemoteSavedRef = React.useRef(0);
  const resumeTargetRef = React.useRef(0);
  const selectedQualityRef = React.useRef(-1);
  const retryCountRef = React.useRef(0);
  const renewingRef = React.useRef(false);

  const destroyHls = React.useCallback(() => {
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    setQualityOptions([]);
    setEffectiveHeight(null);
  }, []);

  React.useEffect(() => {
    const localSaved = readSavedPosition(courseId, lessonId);
    resumeTargetRef.current = localSaved;

    if (!hasVideo) return;
    const controller = new AbortController();
    fetch(
      `/api/v1/enrollments/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(lessonId)}/progress`,
      { method: "GET", cache: "no-store", signal: controller.signal }
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((body: { success?: boolean; data?: { lastPositionSeconds?: number } } | null) => {
        if (controller.signal.aborted) return;
        const serverPos = Number(body?.data?.lastPositionSeconds ?? 0);
        if (Number.isFinite(serverPos) && serverPos > 0) {
          resumeTargetRef.current = serverPos;
          lastRemoteSavedRef.current = serverPos;
          setResumeHint(serverPos);
          writeSavedPosition(courseId, lessonId, serverPos);
        } else if (localSaved > 0) {
          setResumeHint(localSaved);
        }
      })
      .catch(() => {
        // Offline/unauthenticated fallback silently keeps sessionStorage hint.
        if (!controller.signal.aborted && localSaved > 0) {
          setResumeHint(localSaved);
        }
      });

    return () => controller.abort();
  }, [courseId, hasVideo, lessonId]);

  const persistPosition = React.useCallback(
    (seconds: number, force = false, allowZero = false) => {
      if (!Number.isFinite(seconds) || seconds < 0) return;
      // Never allow an uninitialized 0 (e.g. remount/teardown) to clobber a valid saved position.
      if (seconds === 0 && !allowZero && resumeTargetRef.current > 0) return;
      if (!force && Math.abs(seconds - lastSavedRef.current) < 5) return;
      lastSavedRef.current = seconds;
      resumeTargetRef.current = seconds;
      writeSavedPosition(courseId, lessonId, seconds);
      onPositionSave?.(seconds);

      if (force || Math.abs(seconds - lastRemoteSavedRef.current) >= 15) {
        if (Math.abs(seconds - lastRemoteSavedRef.current) >= 1 || seconds === 0) {
          lastRemoteSavedRef.current = seconds;
          void fetch(
            `/api/v1/enrollments/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(lessonId)}/progress`,
            {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ positionSeconds: Math.round(seconds * 100) / 100 }),
              keepalive: true,
            }
          ).catch(() => {
            // Preserve local fallback silently when offline.
          });
        }
      }
    },
    [courseId, lessonId, onPositionSave]
  );

  const clearTimers = React.useCallback(() => {
    if (expiryTimerRef.current) {
      clearTimeout(expiryTimerRef.current);
      expiryTimerRef.current = null;
    }
  }, []);

  React.useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement === containerRef.current));
    };
    document.addEventListener("fullscreenchange", handleFsChange);
    return () => {
      document.removeEventListener("fullscreenchange", handleFsChange);
    };
  }, []);

  React.useEffect(() => {
    const videoEl = videoRef.current;
    return () => {
      if (videoEl) {
        persistPosition(videoEl.currentTime, true);
        videoEl.pause();
      }
      destroyHls();
      abortRef.current?.abort();
      clearTimers();
    };
  }, [clearTimers, destroyHls, persistPosition]);

  // Attach genuine hls.js or native HTML5 media source whenever playbackUrl changes.
  const handleStreamUnavailable = React.useCallback((reason: string) => {
    setIsPlaying(false);
    setIsBuffering(false);
    setPlaybackUrl(null);
    setPhase("unavailable");
    setMessage(reason);
  }, []);

  React.useEffect(() => {
    const videoEl = videoRef.current;
    if (phase !== "ready" || !playbackUrl || !videoEl) {
      return;
    }

    let cancelled = false;
    retryCountRef.current = 0;

    async function loadMedia() {
      if (!videoEl || !playbackUrl) return;
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }

      if (!isHlsStreamUrl(playbackUrl)) {
        videoEl.src = playbackUrl;
        videoEl.load();
        return;
      }

      // Prefer hls.js MSE when supported so quality selector & recovery are exposed.
      const { default: Hls } = await import("hls.js");
      if (cancelled) return;

      if (Hls.isSupported()) {
        const startPos = resumeTargetRef.current > 0 ? resumeTargetRef.current : -1;
        const hls = new Hls({
          enableWorker: true,
          lowLatencyMode: false,
          startLevel: -1,
          startPosition: startPos,
        });
        hlsRef.current = hls;

        hls.on(Hls.Events.MANIFEST_PARSED, (_event, data) => {
          if (cancelled) return;
          const seenHeights = new Set<number>();
          const options: VideoQualityOption[] = [];
          data.levels.forEach((lvl, idx) => {
            if (!lvl.height || seenHeights.has(lvl.height)) return;
            seenHeights.add(lvl.height);
            options.push({
              levelIndex: idx,
              height: lvl.height,
              label: `${lvl.height}p`,
              bitrate: lvl.bitrate,
            });
          });
          options.sort((a, b) => a.height - b.height);
          setQualityOptions(options);

          if (
            selectedQualityRef.current >= 0 &&
            selectedQualityRef.current < data.levels.length
          ) {
            hls.currentLevel = selectedQualityRef.current;
          } else {
            hls.currentLevel = -1;
          }

          if (resumeTargetRef.current > 0 && videoEl.duration > resumeTargetRef.current) {
            videoEl.currentTime = resumeTargetRef.current;
            setCurrentTime(resumeTargetRef.current);
          }
          videoEl.playbackRate = playbackRate;
          videoEl.volume = volume;
          videoEl.muted = isMuted;
        });

        hls.on(Hls.Events.LEVEL_SWITCHED, (_event, data) => {
          if (cancelled) return;
          const level = hls.levels[data.level];
          if (level?.height) {
            setEffectiveHeight(level.height);
          }
        });

        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (cancelled || !data.fatal) return;

          if (retryCountRef.current < MAX_HLS_AUTO_RETRIES) {
            retryCountRef.current += 1;
            setIsBuffering(true);
            if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
              hls.startLoad();
              return;
            }
            if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
              hls.recoverMediaError();
              return;
            }
          }

          destroyHls();
          handleStreamUnavailable("Video stream could not be loaded. Please retry playback.");
        });

        hls.loadSource(playbackUrl);
        hls.attachMedia(videoEl);
        return;
      }

      // Fallback for Safari/iOS native HLS.
      if (videoEl.canPlayType("application/vnd.apple.mpegurl")) {
        videoEl.src = playbackUrl;
        videoEl.load();
        return;
      }

      handleStreamUnavailable("Adaptive HLS playback is not supported in this browser.");
    }

    void loadMedia();

    return () => {
      cancelled = true;
      destroyHls();
    };
    // Intentionally keyed on phase/playbackUrl only so speed/volume changes never reload HLS.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, playbackUrl, destroyHls, handleStreamUnavailable]);

  const requestPlayback = React.useCallback(async () => {
    if (!hasVideo || renewingRef.current) return;
    renewingRef.current = true;

    if (videoRef.current && videoRef.current.currentTime > 0) {
      persistPosition(videoRef.current.currentTime, true);
    }

    destroyHls();
    abortRef.current?.abort();
    clearTimers();

    const controller = new AbortController();
    abortRef.current = controller;

    setPhase("loading");
    setMessage(null);
    setPlaybackUrl(null);
    setIsPlaying(false);
    setIsEnded(false);
    setIsBuffering(false);

    try {
      const res = await fetch(
        `/api/v1/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(lessonId)}/playback`,
        {
          method: "GET",
          cache: "no-store",
          signal: controller.signal,
          headers: { Accept: "application/json" },
        }
      );

      if (controller.signal.aborted) return;

      const body = (await res.json().catch(() => null)) as {
        success?: boolean;
        data?: PlaybackPayload;
        error?: { code?: string; message?: string };
      } | null;

      if (res.status === 401) {
        setPhase("session_expired");
        setMessage("Your session has expired. Please sign in again to watch this lesson.");
        return;
      }
      if (res.status === 403) {
        setPhase("enrollment_required");
        setMessage("Enrollment is required to access this protected video.");
        return;
      }
      if (res.status === 404) {
        setPhase("unavailable");
        setMessage("Video is temporarily unavailable for this lesson.");
        return;
      }
      if (res.status === 503) {
        setPhase("config_unavailable");
        setMessage(
          "Protected video playback is temporarily unavailable. Please try again later."
        );
        return;
      }
      if (!res.ok || !body?.success || !body.data?.playbackUrl) {
        setPhase("error");
        setMessage("Unable to prepare this video right now. Please try again.");
        return;
      }

      const data = body.data;
      if (data.durationSeconds > 0) {
        setDuration(data.durationSeconds);
      }
      setPlaybackUrl(data.playbackUrl);
      setPhase("ready");

      if (data.expiresAt) {
        const msUntilExpiry = new Date(data.expiresAt).getTime() - Date.now();
        if (Number.isFinite(msUntilExpiry) && msUntilExpiry > 0) {
          expiryTimerRef.current = setTimeout(() => {
            if (videoRef.current) {
              persistPosition(videoRef.current.currentTime, true);
              videoRef.current.pause();
            }
            destroyHls();
            setIsPlaying(false);
            setPlaybackUrl(null);
            setPhase("expired");
            setMessage(
              "Playback authorization expired. Renew access to continue watching from where you left off."
            );
          }, msUntilExpiry);
        } else {
          destroyHls();
          setPlaybackUrl(null);
          setPhase("expired");
          setMessage(
            "Playback authorization expired. Renew access to continue watching."
          );
        }
      }
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      if (controller.signal.aborted) return;
      setPhase("error");
      setMessage("Unable to prepare this video right now. Please try again.");
    } finally {
      renewingRef.current = false;
    }
  }, [clearTimers, courseId, destroyHls, hasVideo, lessonId, persistPosition]);

  function togglePlayPause() {
    const v = videoRef.current;
    if (!v) return;
    if (isEnded) {
      v.currentTime = 0;
      setCurrentTime(0);
      setIsEnded(false);
      void v.play().catch(() => {});
      return;
    }
    if (v.paused) {
      void v.play().catch(() => {
        setMessage("Playback could not start automatically. Click Play to retry.");
      });
    } else {
      v.pause();
    }
  }

  function handleSeek(nextTime: number) {
    const v = videoRef.current;
    if (!v || !Number.isFinite(nextTime)) return;
    const maxTime = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : duration;
    const clamped = Math.max(0, Math.min(nextTime, maxTime || nextTime));
    v.currentTime = clamped;
    setCurrentTime(clamped);
    setIsEnded(false);
    persistPosition(clamped, true, clamped === 0);
  }

  function handleVolumeChange(nextVol: number) {
    const v = videoRef.current;
    const clamped = Math.max(0, Math.min(1, nextVol));
    setVolume(clamped);
    setIsMuted(clamped === 0);
    if (v) {
      v.volume = clamped;
      v.muted = clamped === 0;
    }
  }

  function toggleMute() {
    const v = videoRef.current;
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    if (v) v.muted = nextMuted;
  }

  function handleQualityChange(levelValue: number) {
    selectedQualityRef.current = levelValue;
    setSelectedQuality(levelValue);
    if (hlsRef.current) {
      hlsRef.current.currentLevel = levelValue; // -1 restores Auto ABR
    }
  }

  function handleCaptionChange(lang: string) {
    setSelectedCaptionLang(lang);
    const v = videoRef.current;
    if (!v || !v.textTracks) return;
    for (let i = 0; i < v.textTracks.length; i++) {
      const track = v.textTracks[i];
      if (!track) continue;
      track.mode = lang !== "off" && track.language === lang ? "showing" : "hidden";
    }
  }

  function handleSpeedChange(rate: number) {
    setPlaybackRate(rate);
    if (videoRef.current) videoRef.current.playbackRate = rate;
  }

  async function toggleFullscreen() {
    const el = containerRef.current;
    if (!el || typeof document === "undefined") return;
    try {
      if (document.fullscreenElement === el) {
        await document.exitFullscreen();
      } else if (el.requestFullscreen) {
        await el.requestFullscreen();
      }
    } catch {
      // Fullscreen denied or unsupported by browser.
    }
  }

  async function togglePip() {
    const v = videoRef.current as
      | (HTMLVideoElement & {
          requestPictureInPicture?: () => Promise<unknown>;
        })
      | null;
    if (!v || typeof document === "undefined") return;
    try {
      if (document.pictureInPictureElement === v) {
        await document.exitPictureInPicture();
      } else if (v.requestPictureInPicture) {
        await v.requestPictureInPicture();
      }
    } catch {
      // Picture-in-Picture rejected or unsupported.
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (phase !== "ready") return;
    const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
    if (tag === "input" || tag === "select" || tag === "textarea") return;

    if (e.key === " " || e.key.toLowerCase() === "k") {
      e.preventDefault();
      togglePlayPause();
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      handleSeek(currentTime - 5);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      handleSeek(currentTime + 5);
    } else if (e.key.toLowerCase() === "m") {
      e.preventDefault();
      toggleMute();
    } else if (e.key.toLowerCase() === "f") {
      e.preventDefault();
      void toggleFullscreen();
    }
  }

  if (!hasVideo) {
    return null;
  }

  return (
    <div
      ref={containerRef}
      tabIndex={phase === "ready" ? 0 : -1}
      onKeyDown={handleKeyDown}
      className="space-y-3 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
      data-testid={`lesson-video-player-${lessonId}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        {phase === "idle" && (
          <Button
            type="button"
            size="sm"
            variant="default"
            onClick={() => void requestPlayback()}
            data-testid="play-video-button"
          >
            <PlayCircle className="h-4 w-4" />
            {resumeHint > 5
              ? `Resume Video (${formatPlaybackTime(resumeHint)})`
              : "Play Video"}
          </Button>
        )}

        {phase === "loading" && (
          <Button type="button" size="sm" variant="default" disabled aria-busy="true">
            <Loader2 className="h-4 w-4 animate-spin" />
            Preparing video…
          </Button>
        )}

        {(phase === "expired" ||
          phase === "error" ||
          phase === "unavailable" ||
          phase === "config_unavailable") && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void requestPlayback()}
            data-testid="retry-video-button"
          >
            <RefreshCw className="h-4 w-4" />
            {phase === "expired" ? "Renew Playback" : "Retry Playback"}
          </Button>
        )}
      </div>

      {phase === "ready" && playbackUrl && (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-950">
          <div className="relative aspect-video w-full bg-black">
            <video
              ref={videoRef}
              playsInline
              preload="metadata"
              poster={posterUrl ?? undefined}
              aria-label={lessonTitle}
              className="h-full w-full object-contain"
              onClick={togglePlayPause}
              onLoadedMetadata={(e) => {
                const v = e.currentTarget;
                if (Number.isFinite(v.duration) && v.duration > 0) {
                  setDuration(v.duration);
                }
                if (
                  resumeTargetRef.current > 0 &&
                  Number.isFinite(v.duration) &&
                  resumeTargetRef.current < v.duration
                ) {
                  v.currentTime = resumeTargetRef.current;
                  setCurrentTime(resumeTargetRef.current);
                }
                v.playbackRate = playbackRate;
                v.volume = volume;
                v.muted = isMuted;
                if (selectedCaptionLang !== "off") {
                  handleCaptionChange(selectedCaptionLang);
                }
              }}
              onTimeUpdate={(e) => {
                const t = e.currentTarget.currentTime;
                setCurrentTime(t);
                persistPosition(t, false);
              }}
              onPlay={() => {
                setIsPlaying(true);
                setIsEnded(false);
                setIsBuffering(false);
              }}
              onPause={(e) => {
                setIsPlaying(false);
                persistPosition(e.currentTarget.currentTime, true);
              }}
              onWaiting={() => setIsBuffering(true)}
              onCanPlay={() => setIsBuffering(false)}
              onPlaying={() => setIsBuffering(false)}
              onEnded={() => {
                setIsPlaying(false);
                setIsEnded(true);
                persistPosition(0, true, true);
              }}
              onError={() => {
                if (hlsRef.current) return; // hls.js handles its own bounded error recovery
                setIsPlaying(false);
                setIsBuffering(false);
                setPlaybackUrl(null);
                setPhase("unavailable");
                setMessage("Video playback could not start. Please retry.");
              }}
            >
              {captionTracks.map((t) => (
                <track
                  key={t.lang}
                  kind="subtitles"
                  srcLang={t.lang}
                  label={t.label}
                  src={t.src}
                  default={selectedCaptionLang === t.lang}
                />
              ))}
            </video>

            {isBuffering && (
              <div
                className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/40"
                data-testid="video-buffering-indicator"
              >
                <Loader2 className="h-7 w-7 animate-spin text-white" />
              </div>
            )}
          </div>

          <div
            className="flex flex-col gap-2 bg-slate-900 px-3 py-2 text-xs text-slate-100"
            data-testid="video-controls-bar"
          >
            <div className="flex items-center gap-2">
              <input
                type="range"
                min={0}
                max={duration > 0 ? duration : 1}
                step={0.1}
                value={Math.min(currentTime, duration > 0 ? duration : 1)}
                onChange={(e) => handleSeek(Number(e.target.value))}
                aria-label="Seek video"
                className="h-1.5 flex-1 cursor-pointer accent-slate-100"
                data-testid="video-seek-bar"
              />
              <span
                className="shrink-0 tabular-nums text-[11px] text-slate-300"
                data-testid="video-time-display"
              >
                {formatPlaybackTime(currentTime)} / {formatPlaybackTime(duration)}
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={togglePlayPause}
                  aria-label={isEnded ? "Replay video" : isPlaying ? "Pause video" : "Play video"}
                  className="rounded p-1.5 hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-300"
                  data-testid="video-play-pause-toggle"
                >
                  {isEnded ? (
                    <RotateCcw className="h-4 w-4" />
                  ) : isPlaying ? (
                    <Pause className="h-4 w-4" />
                  ) : (
                    <Play className="h-4 w-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={isMuted ? "Unmute video" : "Mute video"}
                  className="rounded p-1.5 hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-300"
                  data-testid="video-mute-toggle"
                >
                  {isMuted ? (
                    <VolumeX className="h-4 w-4" />
                  ) : (
                    <Volume2 className="h-4 w-4" />
                  )}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={isMuted ? 0 : volume}
                  onChange={(e) => handleVolumeChange(Number(e.target.value))}
                  aria-label="Volume"
                  className="hidden h-1 w-16 cursor-pointer accent-slate-100 sm:block"
                  data-testid="video-volume-slider"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {qualityOptions.length > 0 && (
                  <select
                    value={selectedQuality}
                    onChange={(e) => handleQualityChange(Number(e.target.value))}
                    aria-label="Video quality"
                    className="rounded border border-slate-700 bg-slate-800 px-1.5 py-1 text-[11px] text-slate-100 focus:outline-none focus:ring-2 focus:ring-slate-300"
                    data-testid="video-quality-select"
                  >
                    <option value={-1}>
                      {effectiveHeight ? `Auto (${effectiveHeight}p)` : "Auto"}
                    </option>
                    {qualityOptions.map((q) => (
                      <option key={q.levelIndex} value={q.levelIndex}>
                        {q.label}
                      </option>
                    ))}
                  </select>
                )}

                {captionTracks.length > 0 && (
                  <select
                    value={selectedCaptionLang}
                    onChange={(e) => handleCaptionChange(e.target.value)}
                    aria-label="Subtitles"
                    className="rounded border border-slate-700 bg-slate-800 px-1.5 py-1 text-[11px] text-slate-100 focus:outline-none focus:ring-2 focus:ring-slate-300"
                    data-testid="video-captions-select"
                  >
                    <option value="off">CC Off</option>
                    {captionTracks.map((t) => (
                      <option key={t.lang} value={t.lang}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                )}

                <select
                  value={playbackRate}
                  onChange={(e) => handleSpeedChange(Number(e.target.value))}
                  aria-label="Playback speed"
                  className="rounded border border-slate-700 bg-slate-800 px-1.5 py-1 text-[11px] text-slate-100 focus:outline-none focus:ring-2 focus:ring-slate-300"
                  data-testid="video-speed-select"
                >
                  {SPEED_OPTIONS.map((rate) => (
                    <option key={rate} value={rate}>
                      {rate}×
                    </option>
                  ))}
                </select>

                {pipSupported && (
                  <button
                    type="button"
                    onClick={() => void togglePip()}
                    aria-label="Toggle Picture-in-Picture"
                    className="rounded p-1.5 hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-300"
                    data-testid="video-pip-toggle"
                  >
                    <PictureInPicture2 className="h-4 w-4" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => void toggleFullscreen()}
                  aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
                  className="rounded p-1.5 hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-300"
                  data-testid="video-fullscreen-toggle"
                >
                  {isFullscreen ? (
                    <Minimize2 className="h-4 w-4" />
                  ) : (
                    <Maximize2 className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <div role="status" aria-live="polite">
        {message && (
          <Alert
            variant={
              phase === "expired" || phase === "config_unavailable"
                ? "warning"
                : "destructive"
            }
          >
            <AlertTriangle className="h-4 w-4" />
            <AlertDescription>{message}</AlertDescription>
          </Alert>
        )}
      </div>
    </div>
  );
}
