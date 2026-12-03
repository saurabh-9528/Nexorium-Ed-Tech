import { BarChart3 } from "lucide-react";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/shared/components/ui/card";
import type { RoleScopedAnalyticsDTO } from "@/modules/analytics/types/analytics.types";

function StatCard({ label, value }: { label: string; value: string | number }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardDescription>{label}</CardDescription>
        <CardTitle className="text-2xl">{value}</CardTitle>
      </CardHeader>
    </Card>
  );
}

export function AnalyticsDashboardView({
  analytics,
}: {
  analytics: RoleScopedAnalyticsDTO;
}) {
  return (
    <div className="mx-auto max-w-5xl space-y-6 px-6 py-8">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
          <BarChart3 className="h-6 w-6" />
          Analytics &amp; Reports
        </h1>
        <p className="text-sm text-slate-600">
          Role-scoped metrics ({analytics.scope}).
        </p>
      </div>

      {analytics.scope === "student" && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label="Enrolled Courses" value={analytics.enrolledCoursesCount} />
          <StatCard
            label="Avg Course Progress"
            value={`${analytics.averageProgressPercent}%`}
          />
          <StatCard
            label="Avg Graded Score"
            value={
              analytics.gradedAssignmentsAverageScore !== null
                ? analytics.gradedAssignmentsAverageScore
                : "N/A"
            }
          />
          <StatCard
            label="Certificates Earned"
            value={analytics.earnedCertificatesCount}
          />
        </div>
      )}

      {analytics.scope === "college_admin" && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label="Verified Students" value={analytics.verifiedStudentsCount} />
          <StatCard label="Pending Verifications" value={analytics.pendingStudentsCount} />
          <StatCard
            label="Completed Enrollments"
            value={analytics.completedEnrollmentsCount}
          />
          <StatCard label="Placement Offers" value={analytics.offeredCount} />
        </div>
      )}

      {analytics.scope === "platform" && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label="Total Users" value={analytics.totalUsersCount} />
          <StatCard label="Verified Students" value={analytics.verifiedStudentsCount} />
          <StatCard label="Partner Colleges" value={analytics.partnerCollegesCount} />
          <StatCard
            label="Non-Partner Colleges"
            value={analytics.nonPartnerCollegesCount}
          />
          <StatCard label="Active Enrollments" value={analytics.activeEnrollmentsCount} />
          <StatCard
            label="Gross Revenue (INR)"
            value={`₹${(analytics.grossCapturedRevenuePaise / 100).toFixed(2)}`}
          />
          <StatCard
            label="Issued Certificates"
            value={analytics.issuedCertificatesCount}
          />
          <StatCard label="Placement Offers" value={analytics.placementOffersCount} />
        </div>
      )}
    </div>
  );
}
