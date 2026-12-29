"use client";

import { useEffect } from "react";
import { PageErrorState } from "@/shared/components/states/PageErrorState";

export default function DashboardAnalyticsError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    void error;
  }, [error]);

  return (
    <PageErrorState
      title="We couldn't load your analytics"
      description="Something went wrong while loading analytics data. Please try again."
      onRetry={reset}
      primaryHref="/dashboard"
      primaryLabel="Return to Dashboard"
      secondaryHref="/"
      secondaryLabel="Go Home"
    />
  );
}
