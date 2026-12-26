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
      import { InstructorCoursesWorkspace } from "./src/modules/courses/components/InstructorCoursesWorkspace";
      createRoot(document.querySelector("#studio")).render(
        <InstructorCoursesWorkspace initialCourses={[{
          id: "course-1",
          title: "Distributed Systems in Practice",
          slug: "distributed-systems",
          subtitle: null,
          description: "Production architecture course.",
          level: "intermediate",
          pricePaise: 199900,
          requiresVerifiedStudent: true,
          status: "draft",
          instructorId: "inst-1",
          createdAt: "2026-12-01T00:00:00.000Z",
          updatedAt: "2026-12-01T00:00:00.000Z",
        }]} />
      );`,
  },
  bundle: true,
  write: false,
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
}).outputFiles[0]!.text;

for (const width of [360, 375, 768, 1024, 1440]) {
  test(`instructor course authoring curriculum UI at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1200 });

    let courseStatus = "draft";
    const modules: Array<{
      id: string;
      courseId: string;
      title: string;
      sortOrder: number;
      lessons: Array<{
        id: string;
        moduleId: string;
        title: string;
        contentType: "video" | "article" | "resource";
        markdownContent: string | null;
        muxPlaybackId: string | null;
        playbackUrl: string | null;
        isFreePreview: boolean;
        durationSeconds: number;
        sortOrder: number;
        isLocked: boolean;
      }>;
    }> = [];

    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== "http://127.0.0.1:3000") return route.abort();

      if (url.pathname === "/course-authoring-fixture") {
        return route.fulfill({
          contentType: "text/html",
          body: '<meta charset="utf-8"><main class="bg-slate-50 min-h-screen"><p class="text-xs text-amber-800 bg-amber-50 border-b border-amber-200 px-4 py-2 text-center">SYNTHETIC LOCAL UI VERIFICATION â€” MOCKED COURSE AUTHORING API</p><div id="studio"></div></main>',
        });
      }

      if (url.pathname === "/api/v1/courses/distributed-systems" && route.request().method() === "GET") {
        return route.fulfill({
          status: 200,
          json: {
            success: true,
            data: {
              id: "course-1",
              title: "Distributed Systems in Practice",
              slug: "distributed-systems",
              subtitle: null,
              description: "Production architecture course.",
              level: "intermediate",
              pricePaise: 199900,
              requiresVerifiedStudent: true,
              status: courseStatus,
              instructorId: "inst-1",
              createdAt: "2026-12-01T00:00:00.000Z",
              updatedAt: "2026-12-01T00:00:00.000Z",
              modules,
            },
          },
        });
      }

      if (url.pathname === "/api/v1/courses/course-1" && route.request().method() === "PATCH") {
        const body = route.request().postDataJSON() as { status?: string };
        if (body.status) courseStatus = body.status;
        return route.fulfill({
          status: 200,
          json: {
            success: true,
            data: {
              id: "course-1",
              title: "Distributed Systems in Practice",
              slug: "distributed-systems",
              subtitle: null,
              description: "Production architecture course.",
              level: "intermediate",
              pricePaise: 199900,
              requiresVerifiedStudent: true,
              status: courseStatus,
              instructorId: "inst-1",
              createdAt: "2026-12-01T00:00:00.000Z",
              updatedAt: "2026-12-26T10:00:00.000Z",
            },
          },
        });
      }

      if (url.pathname === "/api/v1/courses/course-1/modules" && route.request().method() === "POST") {
        const body = route.request().postDataJSON() as { title: string; sortOrder: number };
        const mod = {
          id: `mod-${modules.length + 1}`,
          courseId: "course-1",
          title: body.title,
          sortOrder: body.sortOrder,
          lessons: [],
        };
        modules.push(mod);
        return route.fulfill({ status: 201, json: { success: true, data: mod } });
      }

      if (url.pathname.includes("/modules/") && url.pathname.endsWith("/lessons") && route.request().method() === "POST") {
        const moduleId = url.pathname.split("/modules/")[1]!.split("/lessons")[0]!;
        const body = route.request().postDataJSON() as {
          title: string;
          contentType: "video" | "article" | "resource";
          markdownContent: string | null;
          muxPlaybackId: string | null;
          isFreePreview: boolean;
          durationSeconds: number;
          sortOrder: number;
        };
        const target = modules.find((m) => m.id === moduleId)!;
        const lesson = {
          id: `les-${target.lessons.length + 1}`,
          moduleId,
          ...body,
          playbackUrl: null,
          isLocked: false,
        };
        target.lessons.push(lesson);
        return route.fulfill({ status: 201, json: { success: true, data: lesson } });
      }

      return route.abort();
    });

    await page.goto("/course-authoring-fixture");
    for (const file of readdirSync(".next/static/chunks").filter((f) => f.endsWith(".css"))) {
      await page.addStyleTag({ path: ".next/static/chunks/" + file });
    }
    await page.evaluate(bundle);

    // Open curriculum panel (starts empty)
    await page.getByTestId("manage-curriculum-course-1").click();
    await expect(page.getByTestId("empty-curriculum")).toBeVisible();

    // Module validation rejects whitespace title
    await page.getByTestId("toggle-add-module-button").click();
    await page.getByTestId("module-title-input").fill("   ");
    await page.getByTestId("submit-create-module").click();
    await expect(page.getByTestId("create-module-error")).toContainText("at least 2 characters");

    // Create valid module
    await page.getByTestId("module-title-input").fill("Module 1: Reliability Foundations");
    await page.getByTestId("submit-create-module").click();
    await expect(page.getByTestId("curriculum-notice")).toContainText("Module 1: Reliability Foundations");

    // Video lesson rejects signed URL
    await page.getByTestId("add-lesson-button-mod-1").click();
    await page.getByTestId("lesson-title-input").fill("Atomic Settlement Walkthrough");
    await page.getByTestId("lesson-playback-id-input").fill("https://stream.mux.com/abc.m3u8?token=bad");
    await page.getByTestId("submit-create-lesson").click();
    await expect(page.getByTestId("create-lesson-error")).toContainText("not a URL or temporary signed token");

    // Save valid protected video lesson
    await page.getByTestId("lesson-playback-id-input").fill("mux-play-001");
    await page.getByTestId("lesson-duration-input").fill("360");
    await page.getByTestId("submit-create-lesson").click();
    await expect(page.getByTestId("lesson-row-les-1")).toContainText("Atomic Settlement Walkthrough");
    await expect(page.getByTestId("lesson-row-les-1")).toContainText("Protected");

    // Publish course
    await page.getByTestId("publish-course-button").click();
    await expect(page.getByTestId("course-publication-badge")).toContainText("published");

    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.screenshot({
      path: `docs/remediation/phase-2/evidence/P2-T04/course-authoring-${width}.png`,
      fullPage: true,
    });
  });
}
