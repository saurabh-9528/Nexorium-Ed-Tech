import { isSupabaseConfigured } from "@/shared/lib/env";
import { JsonLd } from "@/shared/components/seo/JsonLd";
import { buildBreadcrumbSchema } from "@/shared/lib/seo/json-ld";
import { buildPageMetadata } from "@/shared/lib/seo/metadata";
import { defaultOpportunitiesRepository } from "@/modules/internships/repositories/opportunities.repository";
import { PublicCareersDirectory } from "@/modules/internships/components/PublicCareersDirectory";
import type { OpportunityDTO } from "@/modules/internships/types/internships.types";

export const dynamic = "force-dynamic";

export const metadata = buildPageMetadata({
  title: "Internships & Campus Placements Across India",
  description:
    "Discover verified internships and placement drives for college students across India on Nexorium Ed Tech.",
  path: "/careers",
});

export default async function PublicCareersPage() {
  let opportunities: OpportunityDTO[] = [];
  try {
    if (isSupabaseConfigured()) {
      const [internships, placements] = await Promise.all([
        defaultOpportunitiesRepository.listOpenOpportunities("internship"),
        defaultOpportunitiesRepository.listOpenOpportunities("placement"),
      ]);
      opportunities = [...internships, ...placements];
    }
  } catch {
    opportunities = [];
  }

  return (
    <>
      <JsonLd
        data={buildBreadcrumbSchema([
          { name: "Home", path: "/" },
          { name: "Internships & Careers", path: "/careers" },
        ])}
      />
      <PublicCareersDirectory opportunities={opportunities} />
    </>
  );
}
