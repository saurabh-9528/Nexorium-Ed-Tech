import { redirect } from "next/navigation";
import { requireAuth } from "@/modules/auth/services/auth-guard.service";
import { defaultOpportunitiesRepository } from "@/modules/internships/repositories/opportunities.repository";
import { listOpportunitiesForViewer } from "@/modules/internships/services/internships.service";
import { getCollegePlacementSummary } from "@/modules/placements/services/placements.service";
import { OpportunitiesBoard } from "@/modules/internships/components/OpportunitiesBoard";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/shared/components/ui/card";

export default async function DashboardPlacementsPage() {
  let ctx;
  try {
    ctx = await requireAuth();
  } catch {
    redirect("/login");
  }

  const [opportunities, applications] = await Promise.all([
    listOpportunitiesForViewer(ctx, "placement"),
    ctx.activeRoles.includes("student")
      ? defaultOpportunitiesRepository.listStudentApplications(ctx.userId)
      : Promise.resolve([]),
  ]);

  const isCollegeAdmin =
    ctx.activeRoles.includes("college_admin") && Boolean(ctx.partnerCollegeId);
  const collegeSummary = isCollegeAdmin
    ? await getCollegePlacementSummary(ctx)
    : null;

  return (
    <div>
      {collegeSummary && (
        <div className="mx-auto max-w-5xl px-6 pt-8">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Partner College Placement Summary
              </CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
              <div>
                <p className="text-xs text-slate-500">Total Applications</p>
                <p className="text-lg font-bold">{collegeSummary.totalApplications}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Shortlisted</p>
                <p className="text-lg font-bold">{collegeSummary.shortlistedCount}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Interviewing</p>
                <p className="text-lg font-bold">{collegeSummary.interviewingCount}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Offered</p>
                <p className="text-lg font-bold">{collegeSummary.offeredCount}</p>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      <OpportunitiesBoard
        title="Placements &amp; Campus Drives"
        subtitle="Pan-India and campus-exclusive full-time placement opportunities."
        opportunityType="placement"
        initialOpportunities={opportunities}
        initialApplications={applications}
      />
    </div>
  );
}
