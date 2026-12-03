import { redirect } from "next/navigation";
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

  const analytics = await getAnalyticsForActor(ctx);
  return <AnalyticsDashboardView analytics={analytics} />;
}
