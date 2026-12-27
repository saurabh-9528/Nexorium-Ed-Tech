import { expect, test } from "@playwright/test";

test.describe("Nexorium Ed Tech — E2E Public, SEO & Auth Security Smoke Suite", () => {
  test("1. Public SEO pages return 200 with title, meta description, canonical, and JSON-LD", async ({
    page,
    request,
  }) => {
    for (const path of ["/", "/courses", "/colleges", "/careers"]) {
      const response = await page.goto(path);
      expect(response?.status()).toBe(200);

      const title = await page.title();
      expect(title.length).toBeGreaterThan(10);

      const metaDesc = await page
        .locator('meta[name="description"]')
        .getAttribute("content");
      expect(metaDesc?.length).toBeGreaterThan(20);

      const canonical = await page
        .locator('link[rel="canonical"]')
        .getAttribute("href");
      expect(canonical).toBeTruthy();

      const jsonLdCount = await page
        .locator('script[type="application/ld+json"]')
        .count();
      expect(jsonLdCount).toBeGreaterThan(0);
    }

    const robotsRes = await request.get("/robots.txt");
    expect(robotsRes.status()).toBe(200);
    const robotsText = await robotsRes.text();
    expect(robotsText).toContain("Disallow: /dashboard/");
    expect(robotsText).toContain("Disallow: /api/");

    const sitemapRes = await request.get("/sitemap.xml");
    expect(sitemapRes.status()).toBe(200);
    const sitemapXml = await sitemapRes.text();
    expect(sitemapXml).toContain("<urlset");
  });

  test("2. Unauthenticated access to protected dashboard routes redirects to /login", async ({
    page,
  }) => {
    for (const protectedPath of [
      "/dashboard",
      "/dashboard/onboarding",
      "/dashboard/admin/verifications",
      "/dashboard/analytics",
    ]) {
      await page.goto(protectedPath);
      await expect(page).toHaveURL(/\/login/);
      expect(new URL(page.url()).searchParams.get("next")).toBe(protectedPath);
    }
  });

  test("3. Unauthenticated requests to protected API routes return 401 UNAUTHORIZED without stack traces", async ({
    request,
  }) => {
    const endpoints: Array<{ method: "GET" | "POST"; url: string; data?: unknown }> = [
      { method: "GET", url: "/api/v1/students/me" },
      { method: "GET", url: "/api/v1/admin/audit-logs" },
      {
        method: "POST",
        url: "/api/v1/payments/orders",
        data: { courseId: "11111111-1111-4111-8111-111111111111", idempotencyKey: "idem-12345678" },
      },
    ];

    for (const ep of endpoints) {
      const res =
        ep.method === "GET"
          ? await request.get(ep.url)
          : await request.post(ep.url, { data: ep.data });

      expect(res.status()).toBe(401);
      const body = (await res.json()) as {
        success: boolean;
        error: { code: string; message: string };
      };
      expect(body.success).toBe(false);
      expect(body.error.code).toBe("UNAUTHORIZED");
      expect(JSON.stringify(body)).not.toContain("Error:");
    }
  });

  test("4. Invalid payloads on auth endpoints return structured 400 Zod validation errors", async ({
    request,
  }) => {
    const loginRes = await request.post("/api/v1/auth/login", {
      data: { email: "not-an-email", password: "" },
    });
    expect(loginRes.status()).toBe(400);
    const loginBody = (await loginRes.json()) as {
      success: boolean;
      error: { code: string };
    };
    expect(loginBody.success).toBe(false);
    expect(loginBody.error.code).toBe("VALIDATION_ERROR");

    const regRes = await request.post("/api/v1/auth/register", {
      data: {
        fullName: "A",
        email: "bad",
        mobile: "123",
        password: "weak",
        role: "super_admin",
      },
    });
    expect(regRes.status()).toBe(400);
    const regBody = (await regRes.json()) as {
      success: boolean;
      error: { code: string };
    };
    expect(regBody.success).toBe(false);
    expect(regBody.error.code).toBe("VALIDATION_ERROR");
  });

  test("5. Non-existent certificate verification page renders safely with noindex", async ({
    page,
  }) => {
    const res = await page.goto("/verify/non-existent-code-999999");
    expect(res?.status()).toBe(200);
    // Shows "Certificate Not Found" when DB confirms missing code, or
    // "Verification Temporarily Unavailable" when DB is unconfigured/unreachable (BUG-019).
    await expect(
      page.getByText(/Certificate Not Found|Verification Temporarily Unavailable/)
    ).toBeVisible();

    const robotsMeta = await page
      .locator('meta[name="robots"]')
      .getAttribute("content");
    expect(robotsMeta).toContain("noindex");
  });
});
