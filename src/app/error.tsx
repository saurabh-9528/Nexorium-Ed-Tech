"use client";

import { useEffect } from "react";
import { PageErrorState } from "@/shared/components/states/PageErrorState";

export default function RootError({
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
    <main id="main-content" className="min-h-screen bg-[#FAFAF9]">
      <PageErrorState
        title="Something went wrong"
        description="We couldn't load this page right now. Please try again."
        onRetry={reset}
        primaryHref="/"
        primaryLabel="Return Home"
        secondaryHref="/courses"
        secondaryLabel="Browse Courses"
      />
    </main>
  );
}
