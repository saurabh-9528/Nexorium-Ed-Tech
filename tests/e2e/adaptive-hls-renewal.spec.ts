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
      createRoot(document.querySelector("#hls-renewal")).render(
        <LessonVideoPlayer
          courseId="course-hls-ren"
          lessonId="lesson-hls-ren"
          lessonTitle="Token Renewal Position Preservation"
          hasVideo={true}
          durationSeconds={24}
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
  return "application/octet-stream";
}

test("TC-030: authorization renewal preserves playback position and restores stream", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  let playbackCall = 0;
  let savedPos = 0;

  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== "http://127.0.0.1:3000") return route.abort();

    if (url.pathname === "/hls-renewal") {
      return route.fulfill({
        contentType: "text/html",
        body: '<meta charset="utf-8"><main class="bg-slate-50 min-h-screen p-6 max-w-3xl mx-auto space-y-4"><p class="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-2">SYNTHETIC LOCAL HLS TOKEN RENEWAL VERIFICATION</p><h1 class="text-lg font-semibold">Authorization Renewal</h1><div id="hls-renewal"></div></main>',
      });
    }

    if (url.pathname.endsWith("/progress")) {
      if (route.request().method() === "PUT") {
        const body = route.request().postDataJSON() as { positionSeconds?: number };
        if (typeof body.positionSeconds === "number") savedPos = body.positionSeconds;
      }
      return route.fulfill({
        status: 200,
        json: {
          success: true,
          data: {
            enrollmentId: "enr-1",
            lessonId: "lesson-hls-ren",
            lastPositionSeconds: savedPos,
            isCompleted: false,
            completedAt: null,
            updatedAt: new Date().toISOString(),
          },
        },
      });
    }

    if (url.pathname === "/api/v1/courses/course-hls-ren/lessons/lesson-hls-ren/playback") {
      playbackCall += 1;
      const expiresInMs = playbackCall === 1 ? 3500 : 300_000;
      return route.fulfill({
        status: 200,
        json: {
          success: true,
          data: {
            lessonId: "lesson-hls-ren",
            courseId: "course-hls-ren",
            title: "Token Renewal Position Preservation",
            playbackUrl: "http://127.0.0.1:3000/__hls/master.m3u8",
            isSigned: true,
            expiresAt: new Date(Date.now() + expiresInMs).toISOString(),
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
      return route.fulfill({
        status: 200,
        contentType: mimeFor(resolved),
        body: readFileSync(resolved),
      });
    }

    return route.abort();
  });

  await page.goto("/hls-renewal");
  for (const file of readdirSync(".next/static/chunks").filter((f) => f.endsWith(".css"))) {
    await page.addStyleTag({ path: ".next/static/chunks/" + file });
  }
  await page.evaluate(bundle);

  await page.getByTestId("play-video-button").click();
  await page.waitForFunction(() => {
    const v = document.querySelector("video");
    return Boolean(v && v.readyState >= 1 && v.duration > 20);
  }, { timeout: 10_000 });

  // Advance to 9s and confirm seek completes before first token expires at 3.5s
  await page.evaluate(() => {
    document.querySelector("video")!.currentTime = 9;
  });
  await page.waitForFunction(() => {
    const v = document.querySelector("video");
    return Boolean(v && v.currentTime >= 8.5);
  }, { timeout: 3_000 });

  // Token expires cleanly -> Renew Playback button appears
  await expect(page.getByTestId("retry-video-button")).toContainText("Renew Playback", {
    timeout: 6_000,
  });

  // Click Renew Playback -> position restores near 9s (does NOT reset to 0)
  await page.getByTestId("retry-video-button").click();
  await page.waitForFunction(() => {
    const v = document.querySelector("video");
    return Boolean(v && v.readyState >= 1 && v.currentTime >= 8);
  }, { timeout: 10_000 });
  expect(playbackCall).toBe(2);
  const restoredPos = await page.evaluate(() => document.querySelector("video")!.currentTime);
  expect(restoredPos).toBeGreaterThanOrEqual(8);
  expect(restoredPos).toBeLessThanOrEqual(11);
});
