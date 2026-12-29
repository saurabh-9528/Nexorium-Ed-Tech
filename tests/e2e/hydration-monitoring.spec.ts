import { expect, test } from "@playwright/test";

const HYDRATION_PATTERN =
  /hydrat|did not match|didn't match|server rendered HTML|tree hydrated/i;

const CORE_ROUTES = [
  "/",
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/colleges",
  "/courses",
];

test.describe("DEFECT-P05C-03 hydration mismatch monitoring", () => {
  test("core routes emit no React hydration errors or warnings", async ({ page }) => {
    const hydrationMessages: string[] = [];

    page.on("console", (msg) => {
      const type = msg.type();
      if (type !== "error" && type !== "warning") return;
      const text = msg.text();
      if (HYDRATION_PATTERN.test(text)) {
        hydrationMessages.push(`[${type}] ${page.url()}: ${text}`);
      }
    });

    page.on("pageerror", (err) => {
      if (HYDRATION_PATTERN.test(err.message)) {
        hydrationMessages.push(`[pageerror] ${page.url()}: ${err.message}`);
      }
    });

    for (const route of CORE_ROUTES) {
      await page.goto(route, { waitUntil: "networkidle" });
      await page.reload({ waitUntil: "networkidle" });
    }

    expect(hydrationMessages).toEqual([]);
  });
});
