import { NotFoundState } from "@/shared/components/states/NotFoundState";

export default function DashboardNotFound() {
  return (
    <NotFoundState
      title="Page not found"
      description="We couldn't find that dashboard page. Return to your workspace overview."
      primaryHref="/dashboard"
      primaryLabel="Return to Dashboard"
      secondaryHref="/"
      secondaryLabel="Go Home"
    />
  );
}
