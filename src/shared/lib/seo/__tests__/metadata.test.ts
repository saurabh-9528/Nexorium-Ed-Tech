import { afterEach, describe, expect, it, vi } from "vitest";
import { buildPageMetadata } from "@/shared/lib/seo/metadata";
import {
  buildCanonicalUrl,
  getCanonicalBaseUrl,
} from "@/shared/lib/seo/seo.config";

const PRODUCTION_APP_URL = "https://nexorium.in";
const INITIAL_APP_URL = process.env.NEXT_PUBLIC_APP_URL;
const INITIAL_HAS_APP_URL = Object.prototype.hasOwnProperty.call(
  process.env,
  "NEXT_PUBLIC_APP_URL"
);

interface AppUrlCase {
  label: string;
  env: string | undefined;
  expectedBase: string;
}

const APP_URL_CASES: readonly AppUrlCase[] = [
  {
    label: "default production fallback when unset",
    env: undefined,
    expectedBase: "https://nexorium.in",
  },
  {
    label: "empty value fallback",
    env: "",
    expectedBase: "https://nexorium.in",
  },
  {
    label: "whitespace-only fallback",
    env: "   \t  ",
    expectedBase: "https://nexorium.in",
  },
  {
    label: "CI localhost configuration",
    env: "http://localhost:3000",
    expectedBase: "http://localhost:3000",
  },
  {
    label: "explicit production domain",
    env: "https://nexorium.in",
    expectedBase: "https://nexorium.in",
  },
  {
    label: "custom staging domain",
    env: "https://staging.nexorium.in",
    expectedBase: "https://staging.nexorium.in",
  },
  {
    label: "custom production domain",
    env: "https://app.nexorium.in",
    expectedBase: "https://app.nexorium.in",
  },
  {
    label: "trailing slash normalization",
    env: "https://nexorium.in///",
    expectedBase: "https://nexorium.in",
  },
  {
    label: "surrounding whitespace and trailing slash normalization",
    env: "  https://staging.nexorium.in/  ",
    expectedBase: "https://staging.nexorium.in",
  },
];

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("seo/metadata: buildPageMetadata", () => {
  it("generates canonical URL, Open Graph, Twitter cards, and indexable robots by default", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", PRODUCTION_APP_URL);
    const meta = buildPageMetadata({
      title: "Full-Stack TypeScript",
      description: "Production TypeScript course",
      path: "/courses/full-stack-ts",
      ogImageUrl: "https://nexorium.in/courses/full-stack-ts/opengraph-image",
    });

    expect(meta.alternates?.canonical).toBe(
      "https://nexorium.in/courses/full-stack-ts"
    );
    expect(meta.robots).toEqual({ index: true, follow: true });
    expect(meta.openGraph?.url).toBe(
      "https://nexorium.in/courses/full-stack-ts"
    );
    expect(meta.openGraph?.title).toBe("Full-Stack TypeScript");
    expect(meta.openGraph?.description).toBe("Production TypeScript course");
    expect(meta.openGraph?.siteName).toBe("Nexorium Ed Tech");
    expect(meta.openGraph?.locale).toBe("en_IN");
    expect(meta.openGraph).toHaveProperty("type", "website");
    expect(meta.openGraph?.images).toEqual([
      {
        url: "https://nexorium.in/courses/full-stack-ts/opengraph-image",
        width: 1200,
        height: 630,
        alt: "Full-Stack TypeScript",
      },
    ]);
    expect(meta.twitter?.title).toBe("Full-Stack TypeScript");
    expect(meta.twitter?.description).toBe("Production TypeScript course");
    expect(meta.twitter).toHaveProperty("card", "summary_large_image");
    expect(meta.twitter?.creator).toBe("@nexorium_edtech");
    expect(meta.twitter?.images).toEqual([
      "https://nexorium.in/courses/full-stack-ts/opengraph-image",
    ]);
  });

  it("sets noindex, nofollow when noIndex is true", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", PRODUCTION_APP_URL);
    const meta = buildPageMetadata({
      title: "Private Route",
      description: "Should not be indexed",
      path: "/verify/invalid",
      noIndex: true,
    });

    expect(meta.robots).toEqual({ index: false, follow: false });
  });
});

describe("seo/canonical URL environment resolution", () => {
  it.each(APP_URL_CASES)(
    "resolves canonical, Open Graph, and Twitter metadata for $label",
    ({ env, expectedBase }) => {
      vi.stubEnv("NEXT_PUBLIC_APP_URL", env);
      const expectedUrl = `${expectedBase}/courses/full-stack-ts`;
      const ogImageUrl = `${expectedBase}/courses/full-stack-ts/opengraph-image`;

      expect(getCanonicalBaseUrl()).toBe(expectedBase);
      expect(buildCanonicalUrl("/courses/full-stack-ts")).toBe(expectedUrl);
      expect(buildCanonicalUrl("courses/full-stack-ts")).toBe(expectedUrl);
      expect(buildCanonicalUrl("/")).toBe(expectedBase);

      const meta = buildPageMetadata({
        title: "Full-Stack TypeScript",
        description: "Production TypeScript course",
        path: "/courses/full-stack-ts",
        ogImageUrl,
      });

      expect(meta.alternates?.canonical).toBe(expectedUrl);
      expect(meta.robots).toEqual({ index: true, follow: true });
      expect(meta.openGraph?.url).toBe(expectedUrl);
      expect(meta.openGraph?.title).toBe("Full-Stack TypeScript");
      expect(meta.openGraph?.description).toBe("Production TypeScript course");
      expect(meta.openGraph?.siteName).toBe("Nexorium Ed Tech");
      expect(meta.openGraph?.locale).toBe("en_IN");
      expect(meta.openGraph).toHaveProperty("type", "website");
      expect(meta.openGraph?.images).toEqual([
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: "Full-Stack TypeScript",
        },
      ]);
      expect(meta.twitter).toEqual({
        card: "summary_large_image",
        title: "Full-Stack TypeScript",
        description: "Production TypeScript course",
        creator: "@nexorium_edtech",
        images: [ogImageUrl],
      });
    }
  );
});

describe("seo environment isolation", () => {
  // Sequential tests: the second test verifies the afterEach cleanup from the first.
  it("stubs NEXT_PUBLIC_APP_URL without mutating the host environment", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://leak-check.nexorium.in");

    expect(process.env.NEXT_PUBLIC_APP_URL).toBe(
      "https://leak-check.nexorium.in"
    );
    expect(getCanonicalBaseUrl()).toBe("https://leak-check.nexorium.in");
  });

  it("restores NEXT_PUBLIC_APP_URL after each test via vi.unstubAllEnvs", () => {
    expect(process.env.NEXT_PUBLIC_APP_URL).toBe(INITIAL_APP_URL);
    expect(
      Object.prototype.hasOwnProperty.call(process.env, "NEXT_PUBLIC_APP_URL")
    ).toBe(INITIAL_HAS_APP_URL);
  });
});
