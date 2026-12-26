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
  let total = 0;
  let loadError = false;
  const pageSize = 24;

  try {
    if (isSupabaseConfigured()) {
      const res = await searchColleges({ page: 1, limit: pageSize });
      items = res.items;
      total = res.total;
    } else {
      loadError = true;
    }
  } catch (err) {
    console.error("[PUBLIC_COLLEGES_LOAD_FAILED]", err);
    items = [];
    total = 0;
    loadError = true;
  }

  return (
    <>
      <JsonLd
        data={buildBreadcrumbSchema([
          { name: "Home", path: "/" },
          { name: "Colleges", path: "/colleges" },
        ])}
      />
      <PublicCollegesDirectory
        initialColleges={items}
        initialTotal={total}
        pageSize={pageSize}
        initialLoadError={loadError}
      />
    </>
  );
}
