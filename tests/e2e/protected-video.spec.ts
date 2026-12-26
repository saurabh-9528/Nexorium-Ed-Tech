import { test, expect } from "@playwright/test";
import { buildSync } from "esbuild";
import { readdirSync } from "node:fs";

// Exercise the actual LessonVideoPlayer React component with synthetic mocked responses.
const bundle = buildSync({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `
      import { createRoot } from "react-dom/client";
      import { LessonVideoPlayer } from "./src/modules/enrollments/components/LessonVideoPlayer";
      createRoot(document.querySelector("#player")).render(
        <LessonVideoPlayer
          courseId="11111111-1111-4111-8111-111111111111"
          lessonId="22222222-2222-4222-8222-222222222222"
          lessonTitle="Protected Lesson: Async Patterns"
          hasVideo={true}
        />
      );`,
  },
  bundle: true,
  write: false,
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
}).outputFiles[0]!.text;

for (const width of [360, 375, 768, 1024, 1440]) {
  test(`protected video player states at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    let callCount = 0;

    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== "http://127.0.0.1:3000") return route.abort();
      if (url.pathname === "/video-fixture") {
        return route.fulfill({
          contentType: "text/html",
          body: '<meta charset="utf-8"><main class="p-6 max-w-2xl mx-auto space-y-4"><p class="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-2">SYNTHETIC LOCAL UI VERIFICATION â€” NOT MUX-HOSTED PLAYBACK</p><h1 class="text-lg font-semibold">Protected Lesson: Async Patterns</h1><div id="player"></div></main>',
        });
      }
      if (url.pathname.endsWith("/playback")) {
        callCount += 1;
        if (callCount === 1) {
          return route.fulfill({
            status: 503,
            json: {
              success: false,
              error: { code: "INTERNAL_ERROR", message: "Protected video playback is temporarily unavailable." },
            },
          });
        }
        if (callCount === 2) {
          return route.fulfill({
            status: 403,
            json: {
              success: false,
              error: { code: "FORBIDDEN", message: "Enrollment required." },
            },
          });
        }
        return route.fulfill({
          status: 200,
          json: {
            success: true,
            data: {
              lessonId: "22222222-2222-4222-8222-222222222222",
              courseId: "11111111-1111-4111-8111-111111111111",
              title: "Protected Lesson: Async Patterns",
              playbackUrl: "https://invalid.local/synthetic-video.m3u8",
              isSigned: true,
              expiresAt: new Date(Date.now() + 250).toISOString(),
              durationSeconds: 120,
            },
          },
        });
      }
      return route.abort();
    });

    await page.goto("/video-fixture");
    for (const file of readdirSync(".next/static/chunks").filter((f) => f.endsWith(".css"))) {
      await page.addStyleTag({ path: ".next/static/chunks/" + file });
    }
    await page.evaluate(bundle);

    const shot = async (state: string) => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await page.screenshot({ path: `docs/remediation/phase-1/evidence/P1-T03/video-${width}-${state}.png` });
    };

    // Idle state
    await expect(page.getByTestId("play-video-button")).toBeVisible();
    await shot("idle");

    // 503 missing signing config state
    await page.getByTestId("play-video-button").click();
    await expect(page.getByRole("status")).toContainText("temporarily unavailable");
    await expect(page.getByTestId("retry-video-button")).toBeVisible();
    await shot("config-unavailable");

    // 403 enrollment required state
    await page.getByTestId("retry-video-button").click();
    await expect(page.getByRole("status")).toContainText("Enrollment is required");
    await shot("enrollment-required");

    // Reload for clean idle -> authorized -> expired transition
    await page.goto("/video-fixture");
    for (const file of readdirSync(".next/static/chunks").filter((f) => f.endsWith(".css"))) {
      await page.addStyleTag({ path: ".next/static/chunks/" + file });
    }
    await page.evaluate(bundle);
    await page.getByTestId("play-video-button").click();
    await expect(page.getByRole("status")).toContainText("Playback authorization expired", { timeout: 3000 });
    await expect(page.getByTestId("retry-video-button")).toContainText("Renew Playback");
    // Raw URL must never be visible as student-facing text
    await expect(page.locator("body")).not.toContainText("synthetic-video.m3u8");
    await shot("expired");
  });
}
