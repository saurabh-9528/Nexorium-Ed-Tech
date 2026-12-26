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
      createRoot(document.querySelector("#grading-consistency")).render(
        <InstructorAssignmentsPanel courseId="course-1" courseTitle="Full-Stack System Design" />
      );`,
  },
  bundle: true,
  write: false,
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
}).outputFiles[0]!.text;

for (const width of [360, 1440]) {
  test(`grading stale submission conflict UX at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1100 });

    let submissionVersion = 1;
    let currentSubmission = {
      id: "sub-1",
      assignmentId: "asg-1",
      studentId: "11111111-2222-3333-4444-555555555555",
      submissionText: "Version 1: initial API memo draft.",
      fileStoragePath: null as string | null,
      status: "submitted",
      score: null as number | null,
      feedback: null as string | null,
      gradedBy: null as string | null,
      submittedAt: "2026-12-20T10:00:00.000Z",
      gradedAt: null as string | null,
    };

    const assignment = {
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
    };

    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== "http://127.0.0.1:3000") return route.abort();

      if (url.pathname === "/grading-consistency-fixture") {
        return route.fulfill({
          contentType: "text/html",
          body: '<meta charset="utf-8"><main class="p-4 sm:p-6 max-w-3xl mx-auto space-y-4"><p class="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-2">SYNTHETIC LOCAL UI VERIFICATION â€” MOCKED STALE SUBMISSION CONFLICT</p><h1 class="text-lg font-semibold">Instructor Grading Consistency</h1><div id="grading-consistency"></div></main>',
        });
      }

      if (url.pathname === "/api/v1/courses/course-1/assignments") {
        return route.fulfill({ status: 200, json: { success: true, data: [assignment] } });
      }

      if (url.pathname === "/api/v1/assessments/asg-1/submissions") {
        return route.fulfill({ status: 200, json: { success: true, data: [currentSubmission] } });
      }

      if (url.pathname === "/api/v1/assessments/submissions/sub-1/grade" && route.request().method() === "PATCH") {
        const body = route.request().postDataJSON() as {
          expectedSubmittedAt?: string;
          status: string;
          score: number | null;
          feedback: string;
        };

        // Simulate student submitting v2 before instructor's v1 save lands
        if (submissionVersion === 1) {
          submissionVersion = 2;
          currentSubmission = {
            ...currentSubmission,
            submissionText: "Version 2: updated API memo with rate-limiting section.",
            submittedAt: "2026-12-20T11:00:00.000Z",
          };
          return route.fulfill({
            status: 409,
            json: {
              success: false,
              error: {
                code: "CONFLICT",
                message:
                  "This submission has changed since you opened it. Please review the latest submission before grading.",
              },
            },
          });
        }

        if (body.expectedSubmittedAt !== currentSubmission.submittedAt) {
          return route.fulfill({
            status: 409,
            json: {
              success: false,
              error: {
                code: "CONFLICT",
                message:
                  "This submission has changed since you opened it. Please review the latest submission before grading.",
              },
            },
          });
        }

        currentSubmission = {
          ...currentSubmission,
          status: body.status,
          score: body.score,
          feedback: body.feedback,
          gradedBy: "inst-1",
          gradedAt: "2026-12-20T11:30:00.000Z",
        };
        return route.fulfill({ status: 200, json: { success: true, data: currentSubmission } });
      }

      return route.abort();
    });

    await page.goto("/grading-consistency-fixture");
    for (const file of readdirSync(".next/static/chunks").filter((f) => f.endsWith(".css"))) {
      await page.addStyleTag({ path: ".next/static/chunks/" + file });
    }
    await page.evaluate(bundle);

    await page.getByTestId("review-submissions-button").click();
    await expect(page.getByTestId("submission-row-sub-1")).toContainText("Version 1: initial API memo draft.");

    // Instructor enters feedback and score against v1
    const draftFeedback = "à¤…à¤šà¥à¤›à¤¾ à¤¡à¥à¤°à¤¾à¤«à¥à¤Ÿ! Rate-limit section verify à¤•à¤°à¤¨à¥‡ à¤•à¥‡ à¤¬à¤¾à¤¦ à¤«à¤¿à¤° à¤¦à¥‡à¤–à¥‡à¤‚à¥¤";
    await page.getByTestId("grade-score-input").fill("0");
    await page.getByTestId("grade-feedback-input").fill(draftFeedback);
    await page.getByTestId("save-grade-button").click();

    // Conflict banner appears, unsaved feedback & score are preserved
    await expect(page.getByTestId("grading-conflict-alert")).toContainText(
      "This submission has changed since you opened it."
    );
    await expect(page.getByTestId("grade-feedback-input")).toHaveValue(draftFeedback);
    await expect(page.getByTestId("grade-score-input")).toHaveValue("0");

    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.screenshot({
      path: `docs/remediation/phase-2/evidence/P2-T03-C1/conflict-${width}.png`,
      fullPage: true,
    });

    // Reload latest submission (v2 loaded, unsaved draft feedback still preserved)
    await page.getByTestId("reload-submission-button").click();
    await expect(page.getByTestId("submission-row-sub-1")).toContainText(
      "Version 2: updated API memo with rate-limiting section."
    );
    await expect(page.getByTestId("conflict-reloaded-notice")).toContainText("Latest submission loaded.");
    await expect(page.getByTestId("grade-feedback-input")).toHaveValue(draftFeedback);

    // Save now succeeds against v2 with legitimate zero score
    await page.getByTestId("save-grade-button").click();
    await expect(page.getByTestId("instructor-assignment-notice")).toContainText("Grade and feedback saved.");
    await expect(page.getByTestId("submission-row-sub-1")).toContainText("graded");
  });
}
