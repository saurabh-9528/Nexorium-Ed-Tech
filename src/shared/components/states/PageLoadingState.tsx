import { cn } from "@/shared/lib/utils";

export interface PageLoadingStateProps {
  label?: string;
  cardCount?: number;
  className?: string;
}

export function PageLoadingState({
  label = "Loading content...",
  cardCount = 4,
  className,
}: PageLoadingStateProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={cn("mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6", className)}
    >
      <span className="sr-only">{label}</span>

      <div className="space-y-2.5" aria-hidden="true">
        <div className="h-7 w-52 max-w-full animate-pulse rounded-lg bg-[#E7E5E4]/80 motion-reduce:animate-none" />
        <div className="h-4 w-72 max-w-full animate-pulse rounded-md bg-[#E7E5E4]/60 motion-reduce:animate-none" />
      </div>

      <div
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
        aria-hidden="true"
      >
        {Array.from({ length: cardCount }).map((_, index) => (
          <div
            key={index}
            className="rounded-xl border border-[#E7E5E4] bg-white p-5 shadow-[0_1px_2px_rgba(28,25,23,0.04)] sm:p-6"
          >
            <div className="h-3.5 w-24 animate-pulse rounded bg-[#E7E5E4]/70 motion-reduce:animate-none" />
            <div className="mt-3 h-7 w-16 animate-pulse rounded-md bg-[#E7E5E4]/90 motion-reduce:animate-none" />
          </div>
        ))}
      </div>

      <div
        className="rounded-xl border border-[#E7E5E4] bg-white p-5 shadow-[0_1px_2px_rgba(28,25,23,0.04)] sm:p-6"
        aria-hidden="true"
      >
        <div className="h-5 w-40 animate-pulse rounded bg-[#E7E5E4]/75 motion-reduce:animate-none" />
        <div className="mt-4 space-y-2.5">
          <div className="h-3.5 w-full animate-pulse rounded bg-[#E7E5E4]/55 motion-reduce:animate-none" />
          <div className="h-3.5 w-5/6 animate-pulse rounded bg-[#E7E5E4]/55 motion-reduce:animate-none" />
          <div className="h-3.5 w-2/3 animate-pulse rounded bg-[#E7E5E4]/55 motion-reduce:animate-none" />
        </div>
      </div>
    </div>
  );
}
