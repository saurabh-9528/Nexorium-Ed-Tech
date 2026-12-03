import type { MetadataRoute } from "next";
import { isSupabaseConfigured } from "@/shared/lib/env";
import { buildCanonicalUrl } from "@/shared/lib/seo/seo.config";
import { listPublishedCourses } from "@/modules/courses/services/courses.service";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();

  const staticRoutes: MetadataRoute.Sitemap = [
    {
      url: buildCanonicalUrl("/"),
      lastModified: now,
      changeFrequency: "weekly",
      priority: 1.0,
    },
    {
      url: buildCanonicalUrl("/courses"),
      lastModified: now,
      changeFrequency: "daily",
      priority: 0.9,
    },
    {
      url: buildCanonicalUrl("/colleges"),
      lastModified: now,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    {
      url: buildCanonicalUrl("/careers"),
      lastModified: now,
      changeFrequency: "daily",
      priority: 0.8,
    },
  ];

  let courseRoutes: MetadataRoute.Sitemap = [];
  try {
    if (isSupabaseConfigured()) {
      const { items } = await listPublishedCourses({ page: 1, limit: 50 });
      courseRoutes = items.map((course) => ({
        url: buildCanonicalUrl(`/courses/${course.slug}`),
        lastModified: new Date(course.updatedAt),
        changeFrequency: "weekly" as const,
        priority: 0.85,
      }));
    }
  } catch {
    // Graceful fallback when DB is unreachable during build or offline environments.
    courseRoutes = [];
  }

  return [...staticRoutes, ...courseRoutes];
}
