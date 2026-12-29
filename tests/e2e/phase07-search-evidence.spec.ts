import { test, expect } from "@playwright/test";
import { buildSync } from "esbuild";
import { mkdirSync, readdirSync } from "node:fs";
import path from "node:path";

function collectCssFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectCssFiles(full));
    else if (entry.name.endsWith(".css")) out.push(full);
  }
  return out;
}

/**
 * Phase 07 evidence closure: synthetic route-intercepted UI verification and
 * desktop/mobile screenshots for the public college directory and the
 * authenticated student onboarding search flow.
 *
 * The API payloads below mirror rows from the deterministic synthetic dataset
 * used by scripts/qa/phase07-college-search-verify.mjs (bench dataset shape).
 * No Supabase Cloud data is used.
 */

const EVIDENCE_DIR = "docs/qa/screenshots/phase-07-advanced-search";
mkdirSync(EVIDENCE_DIR, { recursive: true });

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

interface SyntheticCollege {
  id: string;
  name: string;
  normalizedName: string;
  aisheCode: string;
  universityName: string | null;
  state: string;
  district: string;
  city: string;
  isPartner: boolean;
  allowedEmailDomains: string[];
  isActive: boolean;
  institutionCategory: "college" | "university" | "standalone";
}

function makeSyntheticCollege(
  g: number,
  category: SyntheticCollege["institutionCategory"]
): SyntheticCollege {
  const pad = (n: number, len: number) => String(n).padStart(len, "0");
  const name = `Synthetic Institute of Technology ${pad(g, 6)}`;
  return {
    id: `00000000-0000-4000-9000-${pad(g, 12)}`,
    name,
    normalizedName: name.toLowerCase(),
    aisheCode: `C-${pad(g, 7)}`,
    universityName: `Synthetic University ${pad(((g - 1) % 20) + 1, 2)}`,
    state: `Synthetic State ${pad(((g - 1) % 10) + 1, 2)}`,
    district: `District ${pad(((g - 1) % 50) + 1, 2)}`,
    city: `City ${pad(((g - 1) % 100) + 1, 3)}`,
    isPartner: g % 4 === 0,
    allowedEmailDomains: [],
    isActive: true,
    institutionCategory: category,
  };
}

const SYNTHETIC_COLLEGES: SyntheticCollege[] = [
  makeSyntheticCollege(45, "college"),
  makeSyntheticCollege(46, "college"),
  makeSyntheticCollege(47, "college"),
  makeSyntheticCollege(48, "college"),
  makeSyntheticCollege(49, "college"),
  makeSyntheticCollege(50, "university"),
  makeSyntheticCollege(52, "standalone"),
].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

function filterColleges(url: URL): SyntheticCollege[] {
  const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
  const category = url.searchParams.get("institutionCategory") ?? "";
  const partner = url.searchParams.get("isPartner");
  return SYNTHETIC_COLLEGES.filter((c) => {
    if (q && !c.name.toLowerCase().includes(q) && !c.normalizedName.includes(q)) {
      return false;
    }
    if (category && c.institutionCategory !== category) return false;
    if (partner === "true" && !c.isPartner) return false;
    if (partner === "false" && c.isPartner) return false;
    return true;
  });
}

function apiPayload(items: SyntheticCollege[], url: URL) {
  const page = Number(url.searchParams.get("page") ?? "1");
  const limit = Number(url.searchParams.get("limit") ?? "24");
  return {
    success: true,
    data: items,
    meta: { pagination: { page, limit, total: items.length } },
  };
}

test("Phase 07 evidence: public directory search desktop/mobile screenshots and empty state", async ({
  page,
}) => {
  const requested: string[] = [];
  await page.route("**/api/v1/colleges**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname !== "/api/v1/colleges") {
      await route.abort();
      return;
    }
    requested.push(url.toString());
    const items = filterColleges(url);
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(apiPayload(items, url)),
    });
  });

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/colleges", { waitUntil: "networkidle" });

  await page.getByLabel(/Search colleges/i).fill("Synthetic Institute");
  await page.getByLabel(/Institution category/i).selectOption("college");

  await expect(
    page.getByText("Synthetic Institute of Technology 000048")
  ).toBeVisible();
  await expect(page.getByText("Showing 5 of 5 institutions")).toBeVisible();
  await expect(page.getByText("Search: Synthetic Institute")).toBeVisible();
  await expect(page.getByText("Category: college")).toBeVisible();
  expect(
    requested.some(
      (u) =>
        u.includes("q=Synthetic+Institute") &&
        u.includes("institutionCategory=college")
    )
  ).toBe(true);

  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1
    )
  ).toBe(true);
  await page.screenshot({
    path: `${EVIDENCE_DIR}/public-colleges-desktop-1440.png`,
    fullPage: true,
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    page.getByText("Synthetic Institute of Technology 000048")
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1
    )
  ).toBe(true);
  await page.screenshot({
    path: `${EVIDENCE_DIR}/public-colleges-mobile-390.png`,
    fullPage: true,
  });

  // Empty search result state guides users to clear filters / unlisted request.
  await page.getByLabel(/Search colleges/i).fill("NoSuchSyntheticCollege");
  await expect(
    page.getByText(
      "No institutions matched your filters. Try clearing filters or submit an unlisted college request during registration."
    )
  ).toBeVisible();
});

test("Phase 07 evidence: authenticated onboarding search keyboard flow and desktop/mobile screenshots", async ({
  page,
}) => {
  const requested: string[] = [];
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== "http://127.0.0.1:3000") {
      await route.abort();
      return;
    }
    if (url.pathname === "/onboarding-phase07-fixture") {
      await route.fulfill({
        contentType: "text/html",
        body: '<meta charset="utf-8"><main class="bg-slate-50 min-h-screen"><p class="text-xs text-amber-800 bg-amber-50 border-b border-amber-200 px-4 py-2 text-center">SYNTHETIC LOCAL UI VERIFICATION — PHASE 07 ONBOARDING SEARCH</p><div id="onboarding"></div></main>',
      });
      return;
    }
    if (url.pathname === "/api/v1/colleges") {
      requested.push(url.toString());
      const items = filterColleges(url);
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(apiPayload(items, url)),
      });
      return;
    }
    await route.abort();
  });

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/onboarding-phase07-fixture");
  for (const file of collectCssFiles(".next/static")) {
    await page.addStyleTag({ path: file });
  }
  await page.evaluate(onboardingBundle);

  const input = page.getByLabel("Search institution");
  await input.fill("Synthetic Institute");

  const listbox = page.getByRole("listbox", { name: "Matching institutions" });
  await expect(listbox).toBeVisible();
  await expect(
    listbox.getByRole("option").filter({ hasText: "Synthetic Institute of Technology 000048" })
  ).toBeVisible();

  // Default Path A (Partner College) request must be scoped to isPartner=true.
  expect(requested.length).toBeGreaterThan(0);
  const lastRequest = new URL(requested[requested.length - 1]!);
  expect(lastRequest.searchParams.get("q")).toBe("Synthetic Institute");
  expect(lastRequest.searchParams.get("isPartner")).toBe("true");
  // Partner results only: g=48 and g=52.
  await expect(listbox.getByRole("option")).toHaveCount(2);

  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1
    )
  ).toBe(true);
  await page.screenshot({
    path: `${EVIDENCE_DIR}/onboarding-search-desktop-1440.png`,
    fullPage: true,
  });

  // Keyboard select the first (g=48) partner college and verify auto-fill.
  await input.press("ArrowDown");
  await input.press("Enter");
  await expect(
    page.getByText(
      "Synthetic University 08 · District 48, Synthetic State 08"
    )
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Change" })).toBeVisible();

  // Mobile empty-search state must guide to Path C (College Not Listed).
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Change" }).click();
  await input.fill("zzzz nonexistent college");
  const noResults = page
    .locator("div")
    .filter({ hasText: /No matching institutions found/i })
    .filter({ has: page.getByRole("button", { name: "Path C: College Not Listed" }) })
    .last();
  await expect(noResults).toBeVisible();
  await expect(
    noResults.getByRole("button", { name: "Path C: College Not Listed" })
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1
    )
  ).toBe(true);
  await page.screenshot({
    path: `${EVIDENCE_DIR}/onboarding-search-mobile-390.png`,
    fullPage: true,
  });
});
