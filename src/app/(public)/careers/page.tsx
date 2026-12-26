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
  let internships: OpportunityDTO[] = [];
  let placements: OpportunityDTO[] = [];
  let internshipsError = false;
  let placementsError = false;

  if (isSupabaseConfigured()) {
    const [internResult, placementResult] = await Promise.allSettled([
      defaultOpportunitiesRepository.listOpenOpportunities("internship"),
      defaultOpportunitiesRepository.listOpenOpportunities("placement"),
    ]);

    if (internResult.status === "fulfilled") {
      internships = internResult.value;
    } else {
      console.error("[PUBLIC_CAREERS_INTERNSHIPS_LOAD_FAILED]", internResult.reason);
      internshipsError = true;
    }

    if (placementResult.status === "fulfilled") {
      placements = placementResult.value;
    } else {
      console.error("[PUBLIC_CAREERS_PLACEMENTS_LOAD_FAILED]", placementResult.reason);
      placementsError = true;
    }
  } else {
    internshipsError = true;
    placementsError = true;
  }

  return (
    <>
      <JsonLd
        data={buildBreadcrumbSchema([
          { name: "Home", path: "/" },
          { name: "Internships & Careers", path: "/careers" },
        ])}
      />
      <PublicCareersDirectory
        internships={internships}
        placements={placements}
        internshipsError={internshipsError}
        placementsError={placementsError}
      />
    </>
  );
}
