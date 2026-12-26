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
      createRoot(document.querySelector("#hls-lifecycle")).render(
        <LessonVideoPlayer
          courseId="course-hls-lc"
          lessonId="lesson-hls-lc"
          lessonTitle="HLS Lifecycle & Recovery Verification"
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

test("HLS quality position preservation, backward seek, keyboard mute, hidden CC & 1920px layout", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  let savedPos = 0;
  let segmentAttempts = 0;
  let failedOnce = false;

  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== "http://127.0.0.1:3000") return route.abort();

    if (url.pathname === "/hls-lc") {
      return route.fulfill({
        contentType: "text/html",
        body: '<meta charset="utf-8"><main class="bg-slate-50 min-h-screen p-6 max-w-4xl mx-auto space-y-4"><p class="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-2">SYNTHETIC LOCAL HLS LIFECYCLE & RECOVERY VERIFICATION</p><h1 class="text-lg font-semibold">HLS Lifecycle & Recovery (1920px)</h1><div id="hls-lifecycle"></div></main>',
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
            lessonId: "lesson-hls-lc",
            lastPositionSeconds: savedPos,
            isCompleted: false,
            completedAt: null,
            updatedAt: new Date().toISOString(),
          },
        },
      });
    }

    if (url.pathname === "/api/v1/courses/course-hls-lc/lessons/lesson-hls-lc/playback") {
      return route.fulfill({
        status: 200,
        json: {
          success: true,
          data: {
            lessonId: "lesson-hls-lc",
            courseId: "course-hls-lc",
            title: "HLS Lifecycle & Recovery Verification",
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
      // Inject a single transient segment failure to exercise hls.js bounded recovery
      if (rel.endsWith("seg_000.ts")) {
        segmentAttempts += 1;
        if (!failedOnce) {
          failedOnce = true;
          return route.fulfill({ status: 500, body: "Transient segment failure" });
        }
      }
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

  await page.goto("/hls-lc");
  for (const file of readdirSync(".next/static/chunks").filter((f) => f.endsWith(".css"))) {
    await page.addStyleTag({ path: ".next/static/chunks/" + file });
  }
  await page.evaluate(bundle);

  await page.getByTestId("play-video-button").click();

  // Recovery after transient seg_000.ts 500 -> real metadata loads & selector appears
  const qualitySelect = page.getByTestId("video-quality-select");
  await expect(qualitySelect).toBeVisible({ timeout: 10_000 });
  await page.waitForFunction(() => {
    const v = document.querySelector("video");
    return Boolean(v && v.readyState >= 1 && v.duration > 20);
  }, { timeout: 10_000 });
  expect(segmentAttempts).toBeGreaterThanOrEqual(2);

  // Missing captions track -> selector must remain hidden (TC-044)
  await expect(page.getByTestId("video-captions-select")).toHaveCount(0);

  // Keyboard shortcut 'm' toggles mute on focused container (TC-046)
  const container = page.getByTestId("lesson-video-player-lesson-hls-lc");
  await container.focus();
  await page.keyboard.press("m");
  expect(await page.evaluate(() => document.querySelector("video")!.muted)).toBe(true);

  // Seek forward to 14s, switch quality to 360p, confirm position preserved (TC-018)
  await page.evaluate(() => {
    document.querySelector("video")!.currentTime = 14;
  });
  await page.waitForFunction(() => document.querySelector("video")!.currentTime >= 13.5);
  const options = await qualitySelect.locator("option").evaluateAll((opts) =>
    opts.map((o) => ({ value: (o as HTMLOptionElement).value, text: o.textContent ?? "" }))
  );
  const v360 = options.find((o) => o.text.includes("360p"))!;
  await qualitySelect.selectOption(v360.value);
  const posAfterSwitch = await page.evaluate(() => document.querySelector("video")!.currentTime);
  expect(posAfterSwitch).toBeGreaterThanOrEqual(13);

  // Intentional backward seek to 4s (TC-009)
  await page.evaluate(() => {
    const v = document.querySelector("video")!;
    v.currentTime = 4;
    v.dispatchEvent(new Event("pause"));
  });
  await page.waitForFunction(() => document.querySelector("video")!.currentTime <= 5);
  await expect.poll(() => savedPos, { timeout: 5_000 }).toBeLessThanOrEqual(5);

  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1920);
  await page.screenshot({
    path: "docs/remediation/phase-2/evidence/P2-T05-F1-C4/hls-lifecycle-1920.png",
    fullPage: true,
  });
});
