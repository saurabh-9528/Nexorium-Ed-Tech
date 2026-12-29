import { PageLoadingState } from "@/shared/components/states/PageLoadingState";

export default function DashboardLoading() {
  return <PageLoadingState label="Loading your dashboard..." cardCount={4} />;
}
