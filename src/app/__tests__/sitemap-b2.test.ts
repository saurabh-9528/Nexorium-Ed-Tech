import { afterEach, describe, expect, it, vi } from "vitest";
import sitemap, { revalidate } from "@/app/sitemap";
import * as env from "@/shared/lib/env";
import * as coursesService from "@/modules/courses/services/courses.service";
import type { CourseDTO } from "@/modules/courses/types/courses.types";

function makeCourse(idx: number): CourseDTO {
  return {
    id: `c-${idx}`,
    instructorId: "inst-1",
    slug: `course-${idx}`,
    title: `Course ${idx}`,
    subtitle: null,
    description: "Description",
    level: "beginner",
    pricePaise: 0,
    requiresVerifiedStudent: false,
    status: "published",
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-10T12:00:00.000Z",
  };
}

describe("BUG-010 and BUG-011 sitemap pagination and caching", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("exports ISR revalidate and stable static lastModified timestamps", async () => {
    expect(revalidate).toBe(3600);
    vi.spyOn(env, "isSupabaseConfigured").mockReturnValue(false);
    const first = await sitemap();
    const second = await sitemap();
    expect(first[0]?.lastModified).toEqual(second[0]?.lastModified);
  });

  it("paginates beyond 50 published courses", async () => {
    vi.spyOn(env, "isSupabaseConfigured").mockReturnValue(true);
    const page1 = Array.from({ length: 100 }, (_, i) => makeCourse(i + 1));
    const page2 = Array.from({ length: 25 }, (_, i) => makeCourse(i + 101));

    const spy = vi
      .spyOn(coursesService, "listPublishedCourses")
      .mockResolvedValueOnce({ items: page1, total: 125 })
      .mockResolvedValueOnce({ items: page2, total: 125 });

    const entries = await sitemap();
    expect(spy).toHaveBeenCalledTimes(2);
    expect(entries.length).toBe(4 + 125);
    expect(entries.some((e) => e.url.endsWith("/courses/course-125"))).toBe(true);
  });
});
