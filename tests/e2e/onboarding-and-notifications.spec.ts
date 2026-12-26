import { test, expect } from "@playwright/test";
import { buildSync } from "esbuild";
import { readdirSync } from "node:fs";

const onboardingBundle = buildSync({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `
      import * as React from "react";
      import { createRoot } from "react-dom/client";
      import { StudentOnboardingWizard } from "./src/modules/students/components/StudentOnboardingWizard";
      createRoot(document.querySelector("#onboarding")).render(
        <StudentOnboardingWizard initialProfile={null} />
      );`,
  },
  bundle: true,
  write: false,
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
}).outputFiles[0]!.text;

const notificationsBundle = buildSync({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `
      import * as React from "react";
      import { createRoot } from "react-dom/client";
      import { NotificationsCenter } from "./src/modules/notifications/components/NotificationsCenter";
      createRoot(document.querySelector("#notifications")).render(
        <NotificationsCenter
          canAnnounce={false}
          initialNotifications={[
            {
              id: "n-1",
              recipientId: "u-1",
              type: "assessment",
              title: "Assignment Graded",
              message: "API Architecture Essay graded: 88 / 100.",
              actionUrl: "/dashboard/courses",
              isRead: false,
              readAt: null,
              createdAt: new Date(Date.now() - 120_000).toISOString(),
            },
            {
              id: "n-2",
              recipientId: "u-1",
              type: "verification",
              title: "Verification Submitted",
              message: "Your academic profile is queued for review.",
              actionUrl: "/dashboard/onboarding",
              isRead: true,
              readAt: new Date().toISOString(),
              createdAt: new Date(Date.now() - 3_600_000).toISOString(),
            },
          ]}
        />
      );`,
  },
  bundle: true,
  write: false,
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
}).outputFiles[0]!.text;

for (const width of [360, 1440]) {
  test(`P2-T06 college onboarding validation at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1100 });

    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== "http://127.0.0.1:3000") return route.abort();
      if (url.pathname === "/onboarding-fixture") {
        return route.fulfill({
          contentType: "text/html",
          body: '<meta charset="utf-8"><main class="bg-slate-50 min-h-screen"><p class="text-xs text-amber-800 bg-amber-50 border-b border-amber-200 px-4 py-2 text-center">SYNTHETIC LOCAL UI VERIFICATION â€” COLLEGE ONBOARDING</p><div id="onboarding"></div></main>',
        });
      }
      if (url.pathname === "/api/v1/colleges/requests" && route.request().method() === "POST") {
        return route.fulfill({
          status: 201,
          json: { success: true, data: { id: "req-college-1" } },
        });
      }
      return route.abort();
    });

    await page.goto("/onboarding-fixture");
    for (const file of readdirSync(".next/static/chunks").filter((f) => f.endsWith(".css"))) {
      await page.addStyleTag({ path: ".next/static/chunks/" + file });
    }
    await page.evaluate(onboardingBundle);

    // Switch to Path C (Unlisted College)
    await page.getByTestId("path-button-unlisted_college").click();
    await expect(page.getByTestId("submit-unlisted-college-button")).toBeDisabled();

    // Fill valid required fields
    await page.getByTestId("unlisted-college-name-input").fill("Institute of Engineering Lucknow");
    await page.getByTestId("unlisted-university-input").fill("AKTU");
    await page.getByTestId("unlisted-state-input").fill("Uttar Pradesh");
    await page.getByTestId("unlisted-district-input").fill("Lucknow");
    await expect(page.getByTestId("submit-unlisted-college-button")).toBeEnabled();

    // Submit unlisted request -> locked against duplicates
    await page.getByTestId("submit-unlisted-college-button").click();
    await expect(page.getByTestId("submit-unlisted-college-button")).toContainText("Pending Review");
    await expect(page.getByTestId("submit-unlisted-college-button")).toBeDisabled();

    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.screenshot({
      path: `docs/remediation/phase-2/evidence/P2-T06/onboarding-${width}.png`,
      fullPage: true,
    });
  });

  test(`P2-T07 notifications center at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });

    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== "http://127.0.0.1:3000") return route.abort();
      if (url.pathname === "/notifications-fixture") {
        return route.fulfill({
          contentType: "text/html",
          body: '<meta charset="utf-8"><main class="bg-slate-50 min-h-screen"><p class="text-xs text-amber-800 bg-amber-50 border-b border-amber-200 px-4 py-2 text-center">SYNTHETIC LOCAL UI VERIFICATION â€” NOTIFICATIONS CENTER</p><div id="notifications"></div></main>',
        });
      }
      if (url.pathname === "/api/v1/notifications/read" && route.request().method() === "PATCH") {
        return route.fulfill({ status: 200, json: { success: true, data: { updatedCount: 1 } } });
      }
      return route.abort();
    });

    await page.goto("/notifications-fixture");
    for (const file of readdirSync(".next/static/chunks").filter((f) => f.endsWith(".css"))) {
      await page.addStyleTag({ path: ".next/static/chunks/" + file });
    }
    await page.evaluate(notificationsBundle);

    await expect(page.getByTestId("unread-count-badge")).toContainText("1 unread");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.screenshot({
      path: `docs/remediation/phase-2/evidence/P2-T07/notifications-${width}.png`,
      fullPage: true,
    });

    await page.getByTestId("mark-read-n-1").click();
    await expect(page.getByTestId("unread-count-badge")).toContainText("0 unread");

    await page.getByTestId("toggle-unread-only").click();
    await expect(page.getByTestId("empty-notifications")).toBeVisible();
  });
}
