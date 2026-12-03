import { isSupabaseConfigured } from "@/shared/lib/env";
import { JsonLd } from "@/shared/components/seo/JsonLd";
import { buildBreadcrumbSchema } from "@/shared/lib/seo/json-ld";
import { buildPageMetadata } from "@/shared/lib/seo/metadata";
import { listPublishedCourses } from "@/modules/courses/services/courses.service";
import { CourseCatalogView } from "@/modules/courses/components/CourseCatalogView";

export const dynamic = "force-dynamic";

export const metadata = buildPageMetadata({
  title: "Courses Catalog — Industry Skills & Verified Certificates",
  description:
    "Browse free and paid industry-aligned technology courses on Nexorium Ed Tech with mentored projects and verifiable certificates.",
  path: "/courses",
});

export default async function PublicCoursesPage() {
  let items: Awaited<ReturnType<typeof listPublishedCourses>>["items"] = [];
  try {
    if (isSupabaseConfigured()) {
      const res = await listPublishedCourses({ page: 1, limit: 20 });
      items = res.items;
    }
  } catch {
    items = [];
  }

  return (
    <>
      <JsonLd
        data={buildBreadcrumbSchema([
          { name: "Home", path: "/" },
          { name: "Courses", path: "/courses" },
        ])}
      />
      <CourseCatalogView initialCourses={items} />
    </>
  );
}
