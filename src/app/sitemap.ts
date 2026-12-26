import type { MetadataRoute } from "next";
import { isSupabaseConfigured } from "@/shared/lib/env";
import { buildCanonicalUrl } from "@/shared/lib/seo/seo.config";
import { listPublishedCourses } from "@/modules/courses/services/courses.service";

// Cache sitemap output with ISR instead of forcing dynamic generation on every crawl (BUG-011).
export const revalidate = 3600;

// Stable baseline modification timestamp for static routes (updated on meaningful releases).
const STATIC_LAST_MODIFIED = new Date("2026-12-27T00:00:00.000Z");
const SITEMAP_PAGE_SIZE = 100;
const SITEMAP_MAX_PAGES = 20;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const staticRoutes: MetadataRoute.Sitemap = [
    {
      url: buildCanonicalUrl("/"),
      lastModified: STATIC_LAST_MODIFIED,
      changeFrequency: "weekly",
      priority: 1.0,
    },
    {
      url: buildCanonicalUrl("/courses"),
      lastModified: STATIC_LAST_MODIFIED,
      changeFrequency: "daily",
      priority: 0.9,
    },
    {
      url: buildCanonicalUrl("/colleges"),
      lastModified: STATIC_LAST_MODIFIED,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    {
      url: buildCanonicalUrl("/careers"),
      lastModified: STATIC_LAST_MODIFIED,
      changeFrequency: "daily",
      priority: 0.8,
    },
  ];

  const courseRoutes: MetadataRoute.Sitemap = [];
  try {
    if (isSupabaseConfigured()) {
      for (let page = 1; page <= SITEMAP_MAX_PAGES; page++) {
        const { items, total } = await listPublishedCourses({
          page,
          limit: SITEMAP_PAGE_SIZE,
        });
        for (const course of items) {
          courseRoutes.push({
            url: buildCanonicalUrl(`/courses/${course.slug}`),
            lastModified: new Date(course.updatedAt),
            changeFrequency: "weekly" as const,
            priority: 0.85,
          });
        }
        if (items.length < SITEMAP_PAGE_SIZE || courseRoutes.length >= total) {
          break;
        }
      }
    }
  } catch (err) {
    // Graceful fallback when DB is unreachable during build or offline environments.
    console.error("[SITEMAP_COURSE_FETCH_FAILED]", err);
  }

  return [...staticRoutes, ...courseRoutes];
}
