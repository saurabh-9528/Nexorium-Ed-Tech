import { expect, test } from "@playwright/test";

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1366, height: 768 },
  { width: 1024, height: 768 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
  { width: 360, height: 800 },
];

test.describe("P05C-04F Account Lifecycle UI", () => {
  test("login links to /recover-account and recovery request shows enumeration-safe confirmation", async ({ page }) => {
    await page.route("**/api/v1/account/deletion/recovery-request", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true, data: { sent: true } }),
      });
    });

    await page.goto("/login", { waitUntil: "networkidle" });
    await page.getByRole("link", { name: /Recover it within 30 days/i }).click();
    await expect(page).toHaveURL(/\/recover-account$/);
    await expect(page.getByRole("heading", { name: /Recover a deactivated account/i })).toBeVisible();

    await page.getByLabel(/Email address/i).fill("student@example.test");
    await page.getByTestId("request-recovery-email-btn").click();
    await expect(page.getByText(/Check your inbox/i)).toBeVisible();
    await expect(page.getByText(/If a deactivated account eligible for recovery/i)).toBeVisible();
  });

  test("recovery token page does NOT auto-consume token and restores only on explicit click", async ({ page }) => {
    let recoverCalls = 0;
    await page.route("**/api/v1/account/deletion/recover", async (route) => {
      recoverCalls += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true, data: { status: "recovered" } }),
      });
    });

    const dummyToken = "a".repeat(64);
    await page.goto(`/recover-account?token=${dummyToken}`, { waitUntil: "networkidle" });
    await expect(page.getByTestId("restore-account-btn")).toBeVisible();
    expect(recoverCalls).toBe(0);

    await page.getByTestId("restore-account-btn").click();
    await expect(page.getByText(/Account restored/i)).toBeVisible();
    await expect(page.getByRole("link", { name: /Continue to sign in/i })).toBeVisible();
    expect(recoverCalls).toBe(1);
  });

  test("recovery token page displays distinct error states (expired, used, suspended, invalid)", async ({ page }) => {
    const cases = [
      { msg: "Recovery token has expired.", heading: /expired/i },
      { msg: "Recovery token has already been consumed.", heading: /already used/i },
      { msg: "Account is under administrative suspension.", heading: /Administrative restriction/i },
      { msg: "Invalid recovery token.", heading: /Invalid recovery link/i },
    ];

    for (const c of cases) {
      await page.unrouteAll({ behavior: "ignoreErrors" });
      await page.route("**/api/v1/account/deletion/recover", async (route) => {
        await route.fulfill({
          status: 400,
          contentType: "application/json",
          body: JSON.stringify({ success: false, error: { message: c.msg } }),
        });
      });

      await page.goto(`/recover-account?token=${"b".repeat(64)}`, { waitUntil: "networkidle" });
      await page.getByTestId("restore-account-btn").click();
      await expect(page.getByText(c.heading).first()).toBeVisible();
      await expect(page.getByRole("link", { name: /Request a new recovery link/i })).toBeVisible();
    }
  });

  test("protected settings and admin deletion routes redirect unauthenticated users to /login", async ({ page }) => {
    for (const path of [
      "/dashboard/settings",
      "/dashboard/admin/account-deletions",
      "/dashboard/admin/account-deletions/00000000-0000-0000-0000-000000000001",
    ]) {
      await page.goto(path, { waitUntil: "networkidle" });
      await expect(page).toHaveURL(/\/login/);
    }
  });

  test("recovery UI has zero horizontal overflow across all 6 target viewports", async ({ page }) => {
    for (const vp of VIEWPORTS) {
      await page.setViewportSize(vp);
      await page.goto("/recover-account", { waitUntil: "networkidle" });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1
      );
      expect(overflow, `overflow at ${vp.width}x${vp.height}`).toBe(false);
    }
  });
});
