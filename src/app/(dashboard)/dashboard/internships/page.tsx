import { redirect } from "next/navigation";
import { requireAuth } from "@/modules/auth/services/auth-guard.service";
import { defaultOpportunitiesRepository } from "@/modules/internships/repositories/opportunities.repository";
import { listOpportunitiesForViewer } from "@/modules/internships/services/internships.service";
import { OpportunitiesBoard } from "@/modules/internships/components/OpportunitiesBoard";

export default async function DashboardInternshipsPage() {
  let ctx;
  try {
    ctx = await requireAuth();
  } catch {
    redirect("/login");
  }

  const [opportunities, applications] = await Promise.all([
    listOpportunitiesForViewer(ctx, "internship"),
    ctx.activeRoles.includes("student")
      ? defaultOpportunitiesRepository.listStudentApplications(ctx.userId)
      : Promise.resolve([]),
  ]);

  return (
    <OpportunitiesBoard
      title="Internships Board"
      subtitle="Apply to verified internships with your PDF resume."
      opportunityType="internship"
      initialOpportunities={opportunities}
      initialApplications={applications}
    />
  );
}
