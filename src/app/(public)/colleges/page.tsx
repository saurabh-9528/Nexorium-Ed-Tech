import { isSupabaseConfigured } from "@/shared/lib/env";
import { JsonLd } from "@/shared/components/seo/JsonLd";
import { buildBreadcrumbSchema } from "@/shared/lib/seo/json-ld";
import { buildPageMetadata } from "@/shared/lib/seo/metadata";
import { searchColleges } from "@/modules/colleges/services/colleges.service";
import { PublicCollegesDirectory } from "@/modules/colleges/components/PublicCollegesDirectory";

export const dynamic = "force-dynamic";

export const metadata = buildPageMetadata({
  title: "Indian Colleges & Universities Directory",
  description:
    "Explore partner and non-partner Indian colleges connected to Nexorium Ed Tech for verified student onboarding, internships, and placements.",
  path: "/colleges",
});

export default async function PublicCollegesPage() {
  let items: Awaited<ReturnType<typeof searchColleges>>["items"] = [];
  try {
    if (isSupabaseConfigured()) {
      const res = await searchColleges({ page: 1, limit: 30 });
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
          { name: "Colleges", path: "/colleges" },
        ])}
      />
      <PublicCollegesDirectory initialColleges={items} />
    </>
  );
}
