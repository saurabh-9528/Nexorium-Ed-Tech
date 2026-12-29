import { expect, test } from "@playwright/test";

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1366, height: 768 },
  { width: 1024, height: 768 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
  { width: 360, height: 800 },
];

test.describe("Phase 07 Advanced College Search UI", () => {
  test("supports search, category/partner filters, active chips, clear filters, and zero overflow across 6 viewports", async ({ page }) => {
    const requestedUrls: string[] = [];
    await page.route("**/api/v1/colleges**", async (route) => {
      requestedUrls.push(route.request().url());
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: [
            {
              id: "11111111-1111-1111-1111-111111111111",
              name: "Alpha Institute of Engineering",
              normalizedName: "alpha institute of engineering",
              aisheCode: "C-90001",
              universityName: "State Tech University",
              state: "Delhi",
              district: "New Delhi",
              city: "New Delhi",
              isPartner: false,
              allowedEmailDomains: [],
              isActive: true,
              institutionCategory: "college",
            },
          ],
          meta: { pagination: { page: 1, limit: 24, total: 1 } },
        }),
      });
    });

    await page.goto("/colleges", { waitUntil: "networkidle" });
    await page.getByLabel(/Search colleges/i).fill("Alpha");
    await page.getByLabel(/Institution category/i).selectOption("college");
    await page.getByLabel(/Partner status/i).selectOption("false");

    await expect(page.getByText("Alpha Institute of Engineering")).toBeVisible();
    await expect(page.getByText("Search: Alpha")).toBeVisible();
    await expect(page.getByText("Category: college")).toBeVisible();
    await expect(page.getByRole("button", { name: "Non-partner" })).toBeVisible();
    expect(requestedUrls.some((u) => u.includes("institutionCategory=college"))).toBe(true);
    expect(requestedUrls.some((u) => u.includes("isPartner=false"))).toBe(true);

    // Clear all filters
    await page.getByRole("button", { name: /Clear all filters/i }).click();
    await expect(page.getByText("Search: Alpha")).toBeHidden();

    // 6-viewport responsive check
    for (const vp of VIEWPORTS) {
      await page.setViewportSize(vp);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1
      );
      expect(overflow, `overflow at ${vp.width}x${vp.height}`).toBe(false);
    }
  });
});
