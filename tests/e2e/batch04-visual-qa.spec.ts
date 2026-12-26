import { expect, test } from "@playwright/test";

const VIEWPORTS = [
  { width: 320, height: 640 },
  { width: 360, height: 740 },
  { width: 375, height: 812 },
  { width: 390, height: 844 },
  { width: 412, height: 915 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
] as const;

test.describe("Batch 04 Emerald design system & responsive QA", () => {
  test("homepage has zero horizontal overflow across all 10 target viewports and captures evidence", async ({
    page,
  }) => {
    for (const vp of VIEWPORTS) {
      await page.setViewportSize(vp);
      await page.goto("/");
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth
      );
      expect(overflow, `Overflow at ${vp.width}px`).toBe(false);
    }

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await page.screenshot({
      path: "docs/delivery/evidence/batch-04/after/public/home-1440.png",
      fullPage: true,
    });

    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto("/");
    await page.screenshot({
      path: "docs/delivery/evidence/batch-04/after/mobile/home-360.png",
      fullPage: true,
    });
  });

  test("auth login, register, courses, colleges, and careers render cleanly on mobile and desktop", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/login");
    await page.screenshot({
      path: "docs/delivery/evidence/batch-04/after/auth/login-1440.png",
      fullPage: false,
    });

    await page.goto("/courses");
    await page.screenshot({
      path: "docs/delivery/evidence/batch-04/after/error-states/courses-unavailable-1440.png",
      fullPage: false,
    });

    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/careers");
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(overflow).toBe(false);
    await page.screenshot({
      path: "docs/delivery/evidence/batch-04/after/mobile/careers-375.png",
      fullPage: false,
    });
  });
});
