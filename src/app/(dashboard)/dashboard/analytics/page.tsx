import { redirect } from "next/navigation";
import { ApiError } from "@/shared/lib/api-response";
import { AccessDeniedState } from "@/shared/components/states/AccessDeniedState";
import { requireAuth } from "@/modules/auth/services/auth-guard.service";
import { getAnalyticsForActor } from "@/modules/analytics/services/analytics.service";
import { AnalyticsDashboardView } from "@/modules/analytics/components/AnalyticsDashboardView";

export default async function DashboardAnalyticsPage() {
  let ctx;
  try {
    ctx = await requireAuth();
  } catch {
    redirect("/login");
  }

  let analytics;
  try {
    analytics = await getAnalyticsForActor(ctx);
  } catch (err) {
    if (err instanceof ApiError && err.statusCode === 403) {
      return (
        <AccessDeniedState
          title="Analytics access denied"
          description="You don't have permission to view role-scoped analytics for this account."
          primaryHref="/dashboard"
          primaryLabel="Return to Dashboard"
          secondaryHref="/"
          secondaryLabel="Go Home"
        />
      );
    }
    throw err;
  }

  return <AnalyticsDashboardView analytics={analytics} />;
}
