export function AnalyticsSkeleton() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6"
    >
      <span className="sr-only">Loading analytics and reports...</span>

      <div className="space-y-2" aria-hidden="true">
        <div className="flex items-center gap-2">
          <div className="h-6 w-6 animate-pulse rounded-md bg-[#E7E5E4]/80 motion-reduce:animate-none" />
          <div className="h-7 w-52 max-w-full animate-pulse rounded-lg bg-[#E7E5E4]/80 motion-reduce:animate-none" />
        </div>
        <div className="h-4 w-44 max-w-full animate-pulse rounded bg-[#E7E5E4]/60 motion-reduce:animate-none" />
      </div>

      <div
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
        aria-hidden="true"
      >
        {Array.from({ length: 4 }).map((_, index) => (
          <div
            key={index}
            className="rounded-xl border border-[#E7E5E4] bg-white p-5 shadow-[0_1px_2px_rgba(28,25,23,0.04)] sm:p-6"
          >
            <div className="h-4 w-28 animate-pulse rounded bg-[#E7E5E4]/70 motion-reduce:animate-none" />
            <div className="mt-2.5 h-8 w-20 animate-pulse rounded-md bg-[#E7E5E4]/90 motion-reduce:animate-none" />
          </div>
        ))}
      </div>
    </div>
  );
}
