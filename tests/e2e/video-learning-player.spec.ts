import { test, expect } from "@playwright/test";
import { buildSync } from "esbuild";
import { readdirSync } from "node:fs";

const bundle = buildSync({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `
      import * as React from "react";
      import { createRoot } from "react-dom/client";
      import { MyLearningWorkspace } from "./src/modules/enrollments/components/MyLearningWorkspace";

      const items = [{
        enrollment: {
          id: "enr-1",
          studentId: "stu-1",
          courseId: "course-1",
          courseTitle: "Distributed Systems in Practice",
          courseSlug: "distributed-systems",
          courseLevel: "intermediate",
          status: "active",
          progressPercent: 50,
          enrolledAt: "2026-12-01T00:00:00.000Z",
          completedAt: null,
        },
        course: {
          id: "course-1",
          title: "Distributed Systems in Practice",
          slug: "distributed-systems",
          subtitle: null,
          description: "Production systems course.",
          level: "intermediate",
          pricePaise: 199900,
          requiresVerifiedStudent: true,
          status: "published",
          instructorId: "inst-1",
          createdAt: "2026-12-01T00:00:00.000Z",
          updatedAt: "2026-12-01T00:00:00.000Z",
          modules: [
            {
              id: "mod-1",
              courseId: "course-1",
              title: "Foundations",
              sortOrder: 1,
              lessons: [
                {
                  id: "les-1",
                  moduleId: "mod-1",
                  title: "Protected Video Walkthrough",
                  contentType: "video",
                  markdownContent: "Watch how idempotent settlement protects student enrollments.",
                  muxPlaybackId: "play-syn-001",
                  playbackUrl: null,
                  isFreePreview: false,
                  durationSeconds: 300,
                  sortOrder: 1,
                  isLocked: false,
                },
                {
                  id: "les-2",
                  moduleId: "mod-1",
                  title: "Architecture Reading Notes",
                  contentType: "article",
                  markdownContent: "Key takeaway: always validate payment webhooks with atomic DB transactions.",
                  muxPlaybackId: null,
                  playbackUrl: null,
                  isFreePreview: true,
                  durationSeconds: 120,
                  sortOrder: 2,
                  isLocked: false,
                },
              ],
            },
          ],
        },
        assignments: [],
      }];

      createRoot(document.querySelector("#learning")).render(<MyLearningWorkspace initialItems={items} />);`,
  },
  bundle: true,
  write: false,
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
}).outputFiles[0]!.text;

for (const width of [360, 375, 768, 1024, 1440]) {
  test(`student video learning player & curriculum at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1100 });

    // Generate a tiny real playable WebM clip directly inside Chromium (no ffmpeg/external network).
    await page.setContent("<canvas width='320' height='180'></canvas>");
    const webmBase64 = await page.evaluate(async () => {
      const canvas = document.querySelector("canvas")!;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(0, 0, 320, 180);
      ctx.fillStyle = "#e2e8f0";
      ctx.font = "16px sans-serif";
      ctx.fillText("Nexorium Synthetic Clip", 60, 95);
      const stream = canvas.captureStream(10);
      const recorder = new MediaRecorder(stream, { mimeType: "video/webm" });
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      const done = new Promise<void>((resolve) => {
        recorder.onstop = () => resolve();
      });
      recorder.start();
      let tick = 0;
      const timer = setInterval(() => {
        tick += 1;
        ctx.fillStyle = "#0f172a";
        ctx.fillRect(0, 120, 320, 40);
        ctx.fillStyle = "#94a3b8";
        ctx.fillText(`Frame ${tick}`, 120, 145);
      }, 100);
      await new Promise((r) => setTimeout(r, 700));
      clearInterval(timer);
      recorder.stop();
      await done;
      const blob = new Blob(chunks, { type: "video/webm" });
      const buf = new Uint8Array(await blob.arrayBuffer());
      let binary = "";
      for (let i = 0; i < buf.length; i++) binary += String.fromCharCode(buf[i]!);
      return btoa(binary);
    });
    const webmBuffer = Buffer.from(webmBase64, "base64");

    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== "http://127.0.0.1:3000") return route.abort();

      if (url.pathname === "/learning-player-fixture") {
        return route.fulfill({
          contentType: "text/html",
          body: '<meta charset="utf-8"><main class="bg-slate-50 min-h-screen"><p class="text-xs text-amber-800 bg-amber-50 border-b border-amber-200 px-4 py-2 text-center">SYNTHETIC LOCAL UI VERIFICATION â€” MOCKED PROTECTED PLAYBACK</p><div id="learning"></div></main>',
        });
      }

      if (url.pathname.endsWith("/progress")) {
        if (route.request().method() === "GET") {
          return route.fulfill({
            status: 200,
            json: {
              success: true,
              data: {
                enrollmentId: "enr-1",
                lessonId: "les-1",
                lastPositionSeconds: 0,
                isCompleted: false,
                completedAt: null,
                updatedAt: new Date().toISOString(),
              },
            },
          });
        }
        return route.fulfill({
          status: 200,
          json: {
            success: true,
            data: {
              enrollmentId: "enr-1",
              lessonId: "les-1",
              lastPositionSeconds: 0,
              isCompleted: false,
              completedAt: null,
              updatedAt: new Date().toISOString(),
            },
          },
        });
      }

      if (url.pathname === "/api/v1/courses/course-1/lessons/les-1/playback") {
        return route.fulfill({
          status: 200,
          json: {
            success: true,
            data: {
              lessonId: "les-1",
              courseId: "course-1",
              title: "Protected Video Walkthrough",
              playbackUrl: "http://127.0.0.1:3000/synthetic-video.webm",
              isSigned: true,
              expiresAt: new Date(Date.now() + 300_000).toISOString(),
              durationSeconds: 300,
            },
          },
        });
      }

      if (url.pathname === "/synthetic-video.webm") {
        return route.fulfill({
          status: 200,
          contentType: "video/webm",
          headers: { "Accept-Ranges": "bytes" },
          body: webmBuffer,
        });
      }

      if (url.pathname === "/api/v1/enrollments/course-1/lessons/les-2/complete") {
        return route.fulfill({
          status: 200,
          json: { success: true, data: { progressPercent: 100, status: "completed" } },
        });
      }

      return route.abort();
    });

    await page.goto("/learning-player-fixture");
    for (const file of readdirSync(".next/static/chunks").filter((f) => f.endsWith(".css"))) {
      await page.addStyleTag({ path: ".next/static/chunks/" + file });
    }
    await page.evaluate(bundle);

    await expect(page.getByTestId("active-lesson-title")).toContainText("Protected Video Walkthrough");
    await expect(page.getByTestId("curriculum-sidebar")).toContainText("Foundations");

    // Initialize protected video playback & verify real controls bar
    await page.getByTestId("play-video-button").click();
    await expect(page.getByTestId("video-controls-bar")).toBeVisible();
    await expect(page.getByTestId("video-seek-bar")).toBeVisible();
    await expect(page.getByTestId("video-speed-select")).toBeVisible();
    await expect(page.getByTestId("video-fullscreen-toggle")).toBeVisible();

    // Capture player + curriculum screenshot before switching
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.screenshot({
      path: `docs/remediation/phase-2/evidence/P2-T05/player-${width}.png`,
      fullPage: true,
    });

    // Navigate to next lesson (article) & verify completion updates progress
    await page.getByTestId("next-lesson-button").click();
    await expect(page.getByTestId("active-lesson-title")).toContainText("Architecture Reading Notes");
    await expect(page.getByTestId("lesson-article-content")).toContainText("atomic DB transactions");
    await page.getByTestId("mark-lesson-complete-button").click();
    await expect(page.getByTestId("learning-course-course-1")).toContainText("100% (completed)");

    // Navigate back via Previous button
    await page.getByTestId("prev-lesson-button").click();
    await expect(page.getByTestId("active-lesson-title")).toContainText("Protected Video Walkthrough");
  });
}
