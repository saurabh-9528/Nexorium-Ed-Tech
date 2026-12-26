import { expect, test } from "@playwright/test";

test.describe("Batch 02 public navigation, mobile menu & error states", () => {
  test("mobile nav toggle opens, closes on Escape, and has no horizontal overflow at 360px", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto("/");

    const toggle = page.getByTestId("mobile-nav-toggle");
    await expect(toggle).toBeVisible();
    await toggle.click();
    await expect(page.getByTestId("mobile-nav-panel")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("mobile-nav-panel")).toBeHidden();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(overflow).toBe(false);
    await page.screenshot({
      path: "docs/delivery/evidence/batch-02/home-mobile-360.png",
      fullPage: false,
    });
  });

  test("public catalog, colleges, and careers show distinct unavailable states when DB is unconfigured (never fake empty)", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.goto("/courses");
    await expect(page.getByTestId("catalog-error-alert")).toBeVisible();
    await page.screenshot({
      path: "docs/delivery/evidence/batch-02/courses-1440.png",
      fullPage: false,
    });

    await page.goto("/colleges");
    await expect(page.getByTestId("colleges-error-alert")).toBeVisible();

    await page.goto("/careers");
    await expect(page.getByTestId("careers-internships-error")).toBeVisible();
    await expect(page.getByTestId("careers-placements-error")).toBeVisible();
    await page.screenshot({
      path: "docs/delivery/evidence/batch-02/careers-1440.png",
      fullPage: false,
    });
  });
});
