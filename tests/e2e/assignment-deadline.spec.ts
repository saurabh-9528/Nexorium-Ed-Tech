import { test, expect } from "@playwright/test";
import { buildSync } from "esbuild";
import { readdirSync } from "node:fs";

// Exercise the actual AssignmentSubmissionCard component with synthetic fixtures.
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
        instructions: "Submit repository URL or PDF document.",
        maxScore: 100,
        allowFileUpload: true,
        createdBy: "inst-1",
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
      };

      const assignments = [
        { ...base, id: "asg-open", title: "Open Assignment", dueAt: "2099-12-31T18:30:00.000Z" },
        { ...base, id: "asg-expired", title: "Expired Assignment", dueAt: "2020-01-01T00:00:00.000Z" },
        { ...base, id: "asg-none", title: "No-Deadline Assignment", dueAt: null },
        { ...base, id: "asg-live-expire", title: "Live Expiring Assignment", dueAt: new Date(Date.now() + 300).toISOString() },
      ];

      function App() {
        const [texts, setTexts] = React.useState({});
        return (
          <div className="space-y-4">
            {assignments.map((a) => (
              <AssignmentSubmissionCard
                key={a.id}
                assignment={a}
                submissionText={texts[a.id] ?? ""}
                onSubmissionTextChange={(v) => setTexts((p) => ({ ...p, [a.id]: v }))}
                onFileChange={() => {}}
                onSubmit={() => {}}
              />
            ))}
          </div>
        );
      }

      createRoot(document.querySelector("#assignments")).render(<App />);`,
  },
  bundle: true,
  write: false,
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
}).outputFiles[0]!.text;

for (const width of [360, 375, 768, 1024, 1440]) {
  test(`assignment deadline states at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });

    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== "http://127.0.0.1:3000") return route.abort();
      if (url.pathname === "/assignment-fixture") {
        return route.fulfill({
          contentType: "text/html",
          body: '<meta charset="utf-8"><main class="p-4 sm:p-6 max-w-2xl mx-auto space-y-4"><p class="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-2">SYNTHETIC LOCAL UI VERIFICATION â€” MOCKED ASSIGNMENT DATA</p><h1 class="text-lg font-semibold">Course Assignments</h1><div id="assignments"></div></main>',
        });
      }
      return route.abort();
    });

    await page.goto("/assignment-fixture");
    for (const file of readdirSync(".next/static/chunks").filter((f) => f.endsWith(".css"))) {
      await page.addStyleTag({ path: ".next/static/chunks/" + file });
    }
    await page.evaluate(bundle);

    // TC-025: open, expired, and no-deadline display
    await expect(page.getByTestId("assignment-card-asg-open").getByTestId("assignment-submit-button")).toBeEnabled();
    await expect(page.getByTestId("assignment-card-asg-none").getByTestId("assignment-deadline-badge")).toHaveText("No deadline");

    // TC-026/TC-028: expired controls disabled + accessible message
    const expiredCard = page.getByTestId("assignment-card-asg-expired");
    await expect(expiredCard.getByTestId("assignment-submit-button")).toBeDisabled();
    await expect(expiredCard.getByTestId("assignment-text-input")).toBeDisabled();
    await expect(expiredCard.getByTestId("assignment-file-input")).toBeDisabled();
    await expect(expiredCard.getByRole("status")).toContainText("The submission deadline for this assignment has passed.");

    // TC-027: deadline passes while page remains open
    const liveCard = page.getByTestId("assignment-card-asg-live-expire");
    await expect(liveCard.getByTestId("assignment-submit-button")).toBeDisabled({ timeout: 3000 });
    await expect(liveCard.getByRole("status")).toContainText("The submission deadline for this assignment has passed.");

    // Responsive check (zero horizontal overflow)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.screenshot({
      path: `docs/remediation/phase-2/evidence/P2-T01/assignments-${width}.png`,
      fullPage: true,
    });
  });
}
