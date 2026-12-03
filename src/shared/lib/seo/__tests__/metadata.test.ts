import { describe, expect, it } from "vitest";
import { buildPageMetadata } from "@/shared/lib/seo/metadata";

describe("seo/metadata: buildPageMetadata", () => {
  it("generates canonical URL, Open Graph, Twitter cards, and indexable robots by default", () => {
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
    expect(meta.twitter?.title).toBe("Full-Stack TypeScript");
  });

  it("sets noindex, nofollow when noIndex is true", () => {
    const meta = buildPageMetadata({
      title: "Private Route",
      description: "Should not be indexed",
      path: "/verify/invalid",
      noIndex: true,
    });

    expect(meta.robots).toEqual({ index: false, follow: false });
  });
});
