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
      import { AssignmentSubmissionCard } from "./src/modules/assessments/components/AssignmentSubmissionCard";

      const base = {
        courseId: "course-1",
        moduleId: null,
        instructions: "Submit your solution as text or PDF.",
        maxScore: 100,
        allowFileUpload: true,
        createdBy: "inst-1",
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
      };

      const cards = [
        {
          assignment: { ...base, id: "asg-none", title: "Not Submitted Assignment", dueAt: "2099-12-31T18:30:00.000Z" },
          submission: null,
        },
        {
          assignment: { ...base, id: "asg-pending", title: "Pending Review Assignment", dueAt: "2099-12-31T18:30:00.000Z" },
          submission: {
            id: "sub-p", assignmentId: "asg-pending", assignmentTitle: "Pending Review Assignment",
            assignmentInstructions: base.instructions, dueAt: "2099-12-31T18:30:00.000Z", maxScore: 100,
            status: "submitted", submissionText: "https://example.com/pr/42", hasFile: true,
            submittedFileName: "very-long-submission-filename-for-responsive-wrapping-verification-2026.pdf",
            score: null, percentage: null, feedback: null, submittedAt: "2026-12-20T10:00:00.000Z",
            gradedAt: null, canResubmit: true,
          },
        },
        {
          assignment: { ...base, id: "asg-graded", title: "Graded With Hindi Feedback", dueAt: "2020-01-01T00:00:00.000Z" },
          submission: {
            id: "sub-g", assignmentId: "asg-graded", assignmentTitle: "Graded With Hindi Feedback",
            assignmentInstructions: base.instructions, dueAt: "2020-01-01T00:00:00.000Z", maxScore: 100,
            status: "graded", submissionText: "Final submission attached.", hasFile: false, submittedFileName: null,
            score: 88, percentage: 88,
            feedback: "à¤…à¤šà¥à¤›à¤¾ à¤ªà¥à¤°à¤¯à¤¾à¤¸! Clear API design.\\nConsider documenting edge cases for rate limits.",
            submittedAt: "2019-12-28T10:00:00.000Z", gradedAt: "2020-01-05T14:30:00.000Z", canResubmit: false,
          },
        },
        {
          assignment: { ...base, id: "asg-zero", title: "Legitimate Zero Score", dueAt: "2020-01-01T00:00:00.000Z" },
          submission: {
            id: "sub-z", assignmentId: "asg-zero", assignmentTitle: "Legitimate Zero Score",
            assignmentInstructions: base.instructions, dueAt: "2020-01-01T00:00:00.000Z", maxScore: 100,
            status: "graded", submissionText: "Blank template uploaded.", hasFile: false, submittedFileName: null,
            score: 0, percentage: 0, feedback: "No solution content found.",
            submittedAt: "2019-12-29T10:00:00.000Z", gradedAt: "2020-01-06T09:00:00.000Z", canResubmit: false,
          },
        },
      ];

      function App() {
        const [texts, setTexts] = React.useState({});
        return (
          <div className="space-y-4">
            {cards.map(({ assignment, submission }) => (
              <AssignmentSubmissionCard
                key={assignment.id}
                assignment={assignment}
                submission={submission}
                submissionText={texts[assignment.id] ?? ""}
                onSubmissionTextChange={(v) => setTexts((p) => ({ ...p, [assignment.id]: v }))}
                onFileChange={() => {}}
                onSubmit={() => {}}
              />
            ))}
          </div>
        );
      }
      createRoot(document.querySelector("#grades")).render(<App />);`,
  },
  bundle: true,
  write: false,
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
}).outputFiles[0]!.text;

for (const width of [360, 375, 768, 1024, 1440]) {
  test(`student grades and feedback UI at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1100 });

    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== "http://127.0.0.1:3000") return route.abort();
      if (url.pathname === "/grades-fixture") {
        return route.fulfill({
          contentType: "text/html",
          body: '<meta charset="utf-8"><main class="p-4 sm:p-6 max-w-2xl mx-auto space-y-4"><p class="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-2">SYNTHETIC LOCAL UI VERIFICATION â€” MOCKED GRADES & FEEDBACK</p><h1 class="text-lg font-semibold">My Learning â€” Grades & Feedback</h1><div id="grades"></div></main>',
        });
      }
      if (url.pathname.endsWith("/submission/me/file")) {
        return route.fulfill({
          status: 404,
          json: { success: false, error: { code: "NOT_FOUND", message: "Submitted file is unavailable." } },
        });
      }
      return route.abort();
    });

    await page.goto("/grades-fixture");
    for (const file of readdirSync(".next/static/chunks").filter((f) => f.endsWith(".css"))) {
      await page.addStyleTag({ path: ".next/static/chunks/" + file });
    }
    await page.evaluate(bundle);

    await expect(page.getByTestId("assignment-card-asg-pending").getByTestId("pending-review-panel")).toContainText("awaiting review");
    await expect(page.getByTestId("assignment-card-asg-graded").getByTestId("awarded-score-display")).toContainText("88 / 100");
    await expect(page.getByTestId("assignment-card-asg-graded").getByTestId("instructor-feedback-display")).toContainText("à¤…à¤šà¥à¤›à¤¾ à¤ªà¥à¤°à¤¯à¤¾à¤¸!");
    await expect(page.getByTestId("assignment-card-asg-zero").getByTestId("awarded-score-display")).toContainText("0 / 100");
    await expect(page.getByTestId("assignment-card-asg-zero").getByTestId("score-percentage-display")).toContainText("0%");

    // Exercise missing file alert gracefully
    await page.getByTestId("assignment-card-asg-pending").getByTestId("view-submitted-file-button").click();
    await expect(page.getByTestId("assignment-card-asg-pending").getByTestId("submission-file-error")).toContainText("unavailable");

    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.screenshot({
      path: `docs/remediation/phase-2/evidence/P2-T02/grades-${width}.png`,
      fullPage: true,
    });
  });
}
