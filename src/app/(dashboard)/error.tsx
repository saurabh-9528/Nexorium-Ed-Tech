"use client";

import { useEffect } from "react";
import { PageErrorState } from "@/shared/components/states/PageErrorState";

export default function DashboardError({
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
      title="We couldn't load your dashboard"
      description="Something went wrong while loading this workspace view. Please try again."
      onRetry={reset}
      primaryHref="/dashboard"
      primaryLabel="Return to Dashboard"
      secondaryHref="/"
      secondaryLabel="Go Home"
    />
  );
}
