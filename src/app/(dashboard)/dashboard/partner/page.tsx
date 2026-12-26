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

  const isAdmin =
    actor.activeRoles.includes("platform_admin") ||
    actor.activeRoles.includes("super_admin");

  let opportunities: Awaited<
    ReturnType<typeof defaultOpportunitiesRepository.listPartnerOpportunities>
  > = [];
  try {
    if (isAdmin) {
      const [internships, placements] = await Promise.all([
        defaultOpportunitiesRepository.listOpenOpportunities("internship"),
        defaultOpportunitiesRepository.listOpenOpportunities("placement"),
      ]);
      opportunities = [...internships, ...placements];
    } else {
      opportunities =
        await defaultOpportunitiesRepository.listPartnerOpportunities(actor.userId);
    }
  } catch (err) {
    console.error("[PARTNER_DASHBOARD_LOAD_FAILED]", err);
    return (
      <div className="mx-auto max-w-2xl px-6 py-16 text-center text-sm text-rose-700">
        Unable to load opportunities right now. Please try again shortly.
      </div>
    );
  }

  return <PartnerWorkspace initialOpportunities={opportunities} />;
}
