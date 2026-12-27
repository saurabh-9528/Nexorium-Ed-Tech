import { test, expect } from "@playwright/test";
import { buildSync } from "esbuild";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

const FIXTURE_DIR = path.resolve(process.cwd(), "tests/fixtures/video/generated");

const bundle = buildSync({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `
      import * as React from "react";
      import { createRoot } from "react-dom/client";
      import { LessonVideoPlayer } from "./src/modules/enrollments/components/LessonVideoPlayer";
      createRoot(document.querySelector("#hls-player")).render(
        <LessonVideoPlayer
          courseId="course-hls-1"
          lessonId="lesson-hls-1"
          lessonTitle="Adaptive HLS Multi-Variant Test"
          hasVideo={true}
          durationSeconds={24}
          captionTracks={[
            { lang: "en", label: "English", src: "http://127.0.0.1:3000/__hls/captions-en.vtt" },
            { lang: "hi", label: "हिन्दी", src: "http://127.0.0.1:3000/__hls/captions-hi.vtt" },
          ]}
        />
      );`,
  },
  bundle: true,
  write: false,
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
}).outputFiles[0]!.text;

function mimeFor(filePath: string): string {
  if (filePath.endsWith(".m3u8")) return "application/vnd.apple.mpegurl";
  if (filePath.endsWith(".ts")) return "video/mp2t";
  if (filePath.endsWith(".vtt")) return "text/vtt; charset=utf-8";
  return "application/octet-stream";
}

for (const width of [360, 1440]) {
  test(`real multi-variant HLS playback via hls.js at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });

    const requestedPaths: string[] = [];

    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== "http://127.0.0.1:3000") return route.abort();

      if (url.pathname === "/hls-fixture") {
        return route.fulfill({
          contentType: "text/html",
          body: '<meta charset="utf-8"><main class="bg-slate-50 min-h-screen p-4 sm:p-6 max-w-3xl mx-auto space-y-4"><p class="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-2">SYNTHETIC LOCAL HLS VERIFICATION — REAL H.264/AAC MULTI-VARIANT STREAM VIA HLS.JS</p><h1 class="text-lg font-semibold">Adaptive HLS Multi-Variant Test</h1><div id="hls-player"></div></main>',
        });
      }

      if (url.pathname.endsWith("/progress")) {
        return route.fulfill({
          status: 200,
          json: {
            success: true,
            data: {
              enrollmentId: "enr-1",
              lessonId: "lesson-hls-1",
              lastPositionSeconds: 0,
              isCompleted: false,
              completedAt: null,
              updatedAt: new Date().toISOString(),
            },
          },
        });
      }

      if (url.pathname === "/api/v1/courses/course-hls-1/lessons/lesson-hls-1/playback") {
        return route.fulfill({
          status: 200,
          json: {
            success: true,
            data: {
              lessonId: "lesson-hls-1",
              courseId: "course-hls-1",
              title: "Adaptive HLS Multi-Variant Test",
              playbackUrl: "http://127.0.0.1:3000/__hls/master.m3u8",
              isSigned: true,
              expiresAt: new Date(Date.now() + 300_000).toISOString(),
              durationSeconds: 24,
            },
          },
        });
      }

      if (url.pathname.startsWith("/__hls/")) {
        const rel = url.pathname.replace("/__hls/", "");
        const resolved = path.resolve(FIXTURE_DIR, rel);
        if (!resolved.startsWith(FIXTURE_DIR) || !existsSync(resolved)) {
          return route.fulfill({ status: 404, body: "Not found" });
        }
        requestedPaths.push(rel);
        return route.fulfill({
          status: 200,
          contentType: mimeFor(resolved),
          body: readFileSync(resolved),
        });
      }

      return route.abort();
    });

    await page.goto("/hls-fixture");
    for (const file of readdirSync(".next/static/chunks").filter((f) => f.endsWith(".css"))) {
      await page.addStyleTag({ path: ".next/static/chunks/" + file });
    }
    await page.evaluate(bundle);

    await page.getByTestId("play-video-button").click();

    // Wait for real HLS manifest parsing & quality selector populated from manifest
    const qualitySelect = page.getByTestId("video-quality-select");
    await expect(qualitySelect).toBeVisible({ timeout: 10_000 });
    await expect(qualitySelect).toContainText("360p");
    await expect(qualitySelect).toContainText("720p");
    await expect(qualitySelect).toContainText("Auto");

    // Wait for real media metadata & confirm dimensions + ~24s duration
    await page.waitForFunction(() => {
      const v = document.querySelector("video");
      return Boolean(v && v.readyState >= 1 && v.videoWidth > 0 && v.duration > 20);
    }, { timeout: 10_000 });

    // Verify real manifest, variant playlist, and MPEG-TS segments were requested
    expect(requestedPaths).toContain("master.m3u8");
    expect(requestedPaths.some((p) => p.endsWith("index.m3u8"))).toBe(true);
    expect(requestedPaths.some((p) => p.endsWith(".ts"))).toBe(true);

    const meta = await page.evaluate(() => {
      const v = document.querySelector("video")!;
      return { w: v.videoWidth, h: v.videoHeight, d: v.duration };
    });
    expect(meta.w).toBeGreaterThan(0);
    expect(meta.h).toBeGreaterThan(0);
    expect(meta.d).toBeGreaterThanOrEqual(22);
    expect(meta.d).toBeLessThanOrEqual(26);

    // Mute so autoplay works cleanly, start playback & verify time advances
    await page.getByTestId("video-mute-toggle").click();
    await page.getByTestId("video-play-pause-toggle").click();
    await page.waitForFunction(() => {
      const v = document.querySelector("video");
      return Boolean(v && v.currentTime > 0.3);
    }, { timeout: 10_000 });

    // Switch captions to English, then Hindi, then Off and confirm textTrack modes
    const captionsSelect = page.getByTestId("video-captions-select");
    await expect(captionsSelect.locator('option[value="en"]')).toHaveText("English");
    await expect(captionsSelect.locator('option[value="hi"]')).toHaveText("हिन्दी");
    await captionsSelect.selectOption("en");
    expect(
      await page.evaluate(() => {
        const tracks = document.querySelector("video")!.textTracks;
        return Array.from(tracks).find((t) => t.language === "en")?.mode;
      })
    ).toBe("showing");
    await page.waitForFunction(() => {
      const track = Array.from(document.querySelector("video")!.textTracks).find(
        (t) => t.language === "en"
      );
      const cues = track?.cues;
      if (!cues) return false;
      for (let i = 0; i < cues.length; i += 1) {
        const cue = cues[i];
        if (cue && "text" in cue && (cue as VTTCue).text.includes("Nexorium")) return true;
      }
      return false;
    }, { timeout: 5_000 });

    await captionsSelect.selectOption("hi");
    expect(
      await page.evaluate(() => {
        const tracks = document.querySelector("video")!.textTracks;
        return Array.from(tracks).find((t) => t.language === "hi")?.mode;
      })
    ).toBe("showing");
    await page.waitForFunction(() => {
      const track = Array.from(document.querySelector("video")!.textTracks).find(
        (t) => t.language === "hi"
      );
      const cues = track?.cues;
      if (!cues) return false;
      for (let i = 0; i < cues.length; i += 1) {
        const cue = cues[i];
        if (cue && "text" in cue && /[\u0900-\u097F]/.test((cue as VTTCue).text)) return true;
      }
      return false;
    }, { timeout: 5_000 });

    // Capture screenshot with active Hindi captions & real decoded video frame
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.screenshot({
      path: `docs/remediation/phase-2/evidence/P2-T05-F1-C2/hls-${width}-captions-hi.png`,
      fullPage: true,
    });

    await captionsSelect.selectOption("off");

    // Switch manually to 720p, then 360p, then back to Auto
    const optionValues = await qualitySelect.locator("option").evaluateAll((opts) =>
      opts.map((o) => ({ value: (o as HTMLOptionElement).value, text: o.textContent ?? "" }))
    );
    const v360 = optionValues.find((o) => o.text.includes("360p"))!;
    const v720 = optionValues.find((o) => o.text.includes("720p"))!;
    await qualitySelect.selectOption(v720.value);
    await qualitySelect.selectOption(v360.value);
    await qualitySelect.selectOption("-1");

    // Seek forward to ~12s and verify position
    await page.evaluate(() => {
      const v = document.querySelector("video")!;
      v.currentTime = 12;
    });
    await page.waitForFunction(() => {
      const v = document.querySelector("video");
      return Boolean(v && v.currentTime >= 11.5);
    }, { timeout: 5_000 });

    // Pause and capture final verified state
    await page.getByTestId("video-play-pause-toggle").click();
    expect(await page.evaluate(() => document.querySelector("video")!.paused)).toBe(true);
  });
}
