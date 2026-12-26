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
      import { InstructorAssignmentsPanel } from "./src/modules/assessments/components/InstructorAssignmentsPanel";
      createRoot(document.querySelector("#instructor-assignments")).render(
        <InstructorAssignmentsPanel courseId="course-1" courseTitle="Full-Stack System Design" />
      );`,
  },
  bundle: true,
  write: false,
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
}).outputFiles[0]!.text;

for (const width of [360, 375, 768, 1024, 1440]) {
  test(`instructor assignment management UI at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1100 });

    const assignments: Array<{
      id: string;
      courseId: string;
      moduleId: string | null;
      title: string;
      instructions: string;
      dueAt: string | null;
      maxScore: number;
      allowFileUpload: boolean;
      createdBy: string;
      createdAt: string;
      updatedAt: string;
    }> = [
      {
        id: "asg-1",
        courseId: "course-1",
        moduleId: null,
        title: "API Architecture Essay",
        instructions: "Submit a concise REST API design memo.",
        dueAt: "2099-12-31T18:30:00.000Z",
        maxScore: 100,
        allowFileUpload: true,
        createdBy: "inst-1",
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
      },
    ];

    const submissions: Array<{
      id: string;
      assignmentId: string;
      studentId: string;
      submissionText: string;
      fileStoragePath: string | null;
      status: string;
      score: number | null;
      feedback: string | null;
      gradedBy: string | null;
      submittedAt: string;
      gradedAt: string | null;
    }> = [
      {
        id: "sub-1",
        assignmentId: "asg-1",
        studentId: "11111111-2222-3333-4444-555555555555",
        submissionText: "https://example.com/pr/42 â€” REST API design memo.",
        fileStoragePath: "11111111-2222-3333-4444-555555555555/design-memo.pdf",
        status: "submitted",
        score: null,
        feedback: null,
        gradedBy: null,
        submittedAt: "2026-12-20T10:00:00.000Z",
        gradedAt: null,
      },
    ];

    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== "http://127.0.0.1:3000") return route.abort();

      if (url.pathname === "/instructor-assignments-fixture") {
        return route.fulfill({
          contentType: "text/html",
          body: '<meta charset="utf-8"><main class="p-4 sm:p-6 max-w-3xl mx-auto space-y-4"><p class="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-2">SYNTHETIC LOCAL UI VERIFICATION â€” MOCKED INSTRUCTOR ASSIGNMENT API</p><h1 class="text-lg font-semibold">Instructor Course Studio</h1><div id="instructor-assignments"></div></main>',
        });
      }

      if (url.pathname === "/api/v1/courses/course-1/assignments" && route.request().method() === "GET") {
        return route.fulfill({ status: 200, json: { success: true, data: assignments } });
      }

      if (url.pathname === "/api/v1/courses/course-1/assignments" && route.request().method() === "POST") {
        const body = route.request().postDataJSON() as Record<string, unknown>;
        const created = {
          id: "asg-2",
          courseId: "course-1",
          moduleId: null,
          title: String(body.title ?? ""),
          instructions: String(body.instructions ?? ""),
          dueAt: (body.dueAt as string | null) ?? null,
          maxScore: Number(body.maxScore ?? 100),
          allowFileUpload: Boolean(body.allowFileUpload),
          createdBy: "inst-1",
          createdAt: "2026-12-26T10:00:00.000Z",
          updatedAt: "2026-12-26T10:00:00.000Z",
        };
        assignments.push(created);
        return route.fulfill({ status: 201, json: { success: true, data: created } });
      }

      if (url.pathname === "/api/v1/assessments/asg-1/submissions" && route.request().method() === "GET") {
        return route.fulfill({ status: 200, json: { success: true, data: submissions } });
      }

      if (url.pathname === "/api/v1/assessments/submissions/sub-1/file") {
        return route.fulfill({
          status: 404,
          json: { success: false, error: { code: "NOT_FOUND", message: "Submitted file is unavailable." } },
        });
      }

      if (url.pathname === "/api/v1/assessments/submissions/sub-1/grade" && route.request().method() === "PATCH") {
        const body = route.request().postDataJSON() as Record<string, unknown>;
        const updated = {
          ...submissions[0]!,
          status: String(body.status ?? "graded"),
          score: body.score === null ? null : Number(body.score),
          feedback: String(body.feedback ?? ""),
          gradedBy: "inst-1",
          gradedAt: "2026-12-26T10:30:00.000Z",
        };
        submissions[0] = updated;
        return route.fulfill({ status: 200, json: { success: true, data: updated } });
      }

      return route.abort();
    });

    await page.goto("/instructor-assignments-fixture");
    for (const file of readdirSync(".next/static/chunks").filter((f) => f.endsWith(".css"))) {
      await page.addStyleTag({ path: ".next/static/chunks/" + file });
    }
    await page.evaluate(bundle);

    await expect(page.getByTestId("instructor-assignment-row-asg-1")).toContainText("API Architecture Essay");

    // Inline validation on empty creation form
    await page.getByTestId("toggle-create-assignment-button").click();
    await page.getByTestId("submit-create-assignment").click();
    await expect(page.getByTestId("create-assignment-error")).toContainText("at least 3 characters");

    // Successful assignment creation
    await page.getByTestId("assignment-title-input").fill("Module 2 Design Review");
    await page.getByTestId("assignment-instructions-input").fill("Document schema tradeoffs clearly.");
    await page.getByTestId("assignment-max-score-input").fill("50");
    await page.getByTestId("submit-create-assignment").click();
    await expect(page.getByTestId("instructor-assignment-notice")).toContainText("Module 2 Design Review");
    await expect(page.getByTestId("instructor-assignment-row-asg-2")).toContainText("Max 50 pts");

    // Review submission & exercise missing file error gracefully
    await page.getByTestId("instructor-assignment-row-asg-1").getByTestId("review-submissions-button").click();
    await expect(page.getByTestId("submission-review-panel")).toContainText("API Architecture Essay");
    await page.getByTestId("instructor-view-file-button").click();
    await expect(page.getByTestId("submission-row-sub-1")).toContainText("unavailable");

    // Grade with legitimate zero score + Hindi feedback
    await page.getByTestId("grade-score-input").fill("0");
    await page.getByTestId("grade-feedback-input").fill("à¤…à¤šà¥à¤›à¤¾ à¤ªà¥à¤°à¤¯à¤¾à¤¸! à¤•à¥ƒà¤ªà¤¯à¤¾ à¤ªà¥‚à¤°à¤¾ à¤¸à¤®à¤¾à¤§à¤¾à¤¨ à¤…à¤ªà¤²à¥‹à¤¡ à¤•à¤°à¥‡à¤‚à¥¤");
    await page.getByTestId("save-grade-button").click();
    await expect(page.getByTestId("instructor-assignment-notice")).toContainText("Grade and feedback saved.");
    await expect(page.getByTestId("submission-row-sub-1")).toContainText("graded");

    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.screenshot({
      path: `docs/remediation/phase-2/evidence/P2-T03/instructor-assignments-${width}.png`,
      fullPage: true,
    });
  });
}
