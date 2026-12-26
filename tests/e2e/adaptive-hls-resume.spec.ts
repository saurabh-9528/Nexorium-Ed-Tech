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
            { lang: "hi", label: "à¤¹à¤¿à¤¨à¥à¤¦à¥€", src: "http://127.0.0.1:3000/__hls/captions-hi.vtt" },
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

function serveFixture(
  route: import("@playwright/test").Route,
  url: URL,
  requestedPaths: string[]
) {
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

test("cross-session HLS resume watching (two isolated browser contexts)", async ({ browser }) => {
  let savedPositionSeconds = 0;

  const setupRoutes = async (
    page: import("@playwright/test").Page,
    requestedPaths: string[]
  ) => {
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== "http://127.0.0.1:3000") return route.abort();

      if (url.pathname === "/hls-fixture") {
        return route.fulfill({
          contentType: "text/html",
          body: '<meta charset="utf-8"><main class="bg-slate-50 min-h-screen p-6 max-w-3xl mx-auto space-y-4"><p class="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-2">SYNTHETIC CROSS-SESSION HLS RESUME VERIFICATION</p><h1 class="text-lg font-semibold">Cross-Session Resume</h1><div id="hls-player"></div></main>',
        });
      }

      if (url.pathname.endsWith("/progress")) {
        if (route.request().method() === "PUT") {
          const body = route.request().postDataJSON() as { positionSeconds?: number };
          if (typeof body.positionSeconds === "number" && body.positionSeconds >= 0) {
            savedPositionSeconds = body.positionSeconds;
          }
        }
        return route.fulfill({
          status: 200,
          json: {
            success: true,
            data: {
              enrollmentId: "enr-1",
              lessonId: "lesson-hls-1",
              lastPositionSeconds: savedPositionSeconds,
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
        return serveFixture(route, url, requestedPaths);
      }
      return route.abort();
    });
  };

  // Session A: Play, seek forward to ~12s, pause (persists position to backend)
  const ctxA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const pageA = await ctxA.newPage();
  const reqA: string[] = [];
  await setupRoutes(pageA, reqA);
  await pageA.goto("/hls-fixture");
  for (const file of readdirSync(".next/static/chunks").filter((f) => f.endsWith(".css"))) {
    await pageA.addStyleTag({ path: ".next/static/chunks/" + file });
  }
  await pageA.evaluate(bundle);

  await pageA.getByTestId("play-video-button").click();
  await pageA.waitForFunction(() => {
    const v = document.querySelector("video");
    return Boolean(v && v.readyState >= 1 && v.duration > 20);
  }, { timeout: 10_000 });

  await pageA.getByTestId("video-mute-toggle").click();
  await pageA.evaluate(() => {
    const v = document.querySelector("video")!;
    v.currentTime = 12;
    v.dispatchEvent(new Event("pause"));
  });

  await expect.poll(() => savedPositionSeconds, { timeout: 5_000 }).toBeGreaterThanOrEqual(11);
  await ctxA.close();

  // Session B (brand new context, zero shared sessionStorage): should show Resume button & restore ~12s
  const ctxB = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const pageB = await ctxB.newPage();
  const reqB: string[] = [];
  await setupRoutes(pageB, reqB);
  await pageB.goto("/hls-fixture");
  for (const file of readdirSync(".next/static/chunks").filter((f) => f.endsWith(".css"))) {
    await pageB.addStyleTag({ path: ".next/static/chunks/" + file });
  }
  await pageB.evaluate(bundle);

  await expect(pageB.getByTestId("play-video-button")).toContainText("Resume Video (0:12)");

  // Actually click Resume Video in Session B and confirm HTMLVideoElement.currentTime restores near 12s (does NOT restart at 0)
  await pageB.getByTestId("play-video-button").click();
  await pageB.waitForFunction(() => {
    const v = document.querySelector("video");
    return Boolean(v && v.readyState >= 1 && v.currentTime >= 11 && v.duration > 20);
  }, { timeout: 10_000 });

  const resumedTime = await pageB.evaluate(() => document.querySelector("video")!.currentTime);
  expect(resumedTime).toBeGreaterThanOrEqual(11);
  expect(resumedTime).toBeLessThanOrEqual(15);

  await pageB.screenshot({
    path: "docs/remediation/phase-2/evidence/P2-T05-F1-C4/resume-playing-1440.png",
    fullPage: true,
  });
  await ctxB.close();
});
