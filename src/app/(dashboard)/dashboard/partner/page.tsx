import { redirect } from "next/navigation";
import { requireRole } from "@/modules/auth/services/auth-guard.service";
import { defaultOpportunitiesRepository } from "@/modules/internships/repositories/opportunities.repository";
import { PartnerWorkspace } from "@/modules/placements/components/PartnerWorkspace";

export default async function DashboardPartnerPage() {
  let actor;
  try {
    actor = await requireRole(["partner", "platform_admin", "super_admin"]);
  } catch {
    redirect("/dashboard");
  }

  const opportunities =
    await defaultOpportunitiesRepository.listPartnerOpportunities(actor.userId);

  return <PartnerWorkspace initialOpportunities={opportunities} />;
}
