import { expect, test } from "@playwright/test";

test.describe("Batch 04-C1 auth polish, password toggle & public screenshots", () => {
  test("login and register password visibility toggles work and capture auth screenshots", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/login");
    const pwInput = page.locator("#password");
    await expect(pwInput).toHaveAttribute("type", "password");
    await page.getByRole("button", { name: "Show password" }).click();
    await expect(pwInput).toHaveAttribute("type", "text");
    await page.getByRole("button", { name: "Hide password" }).click();
    await expect(pwInput).toHaveAttribute("type", "password");
    await page.screenshot({
      path: "docs/delivery/evidence/batch-04-c1/auth/login-1440.png",
      fullPage: false,
    });

    await page.goto("/register");
    await expect(page.getByRole("button", { name: "Show password" })).toBeVisible();
    await page.screenshot({
      path: "docs/delivery/evidence/batch-04-c1/auth/register-1440.png",
      fullPage: false,
    });

    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto("/login");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth
      )
    ).toBe(false);
    await page.screenshot({
      path: "docs/delivery/evidence/batch-04-c1/mobile/login-360.png",
      fullPage: false,
    });

    await page.goto("/forgot-password");
    await page.screenshot({
      path: "docs/delivery/evidence/batch-04-c1/auth/forgot-password-360.png",
      fullPage: false,
    });
  });

  test("public colleges and verify routes render cleanly at 360px and 1440px", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/colleges");
    await page.screenshot({
      path: "docs/delivery/evidence/batch-04-c1/public/colleges-1440.png",
      fullPage: false,
    });

    await page.goto("/verify/synthetic-code-check");
    await page.screenshot({
      path: "docs/delivery/evidence/batch-04-c1/error-states/verify-unavailable-1440.png",
      fullPage: false,
    });

    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto("/colleges");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth
      )
    ).toBe(false);
    await page.screenshot({
      path: "docs/delivery/evidence/batch-04-c1/mobile/colleges-360.png",
      fullPage: false,
    });
  });
});
