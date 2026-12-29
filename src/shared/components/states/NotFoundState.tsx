import Link from "next/link";
import { FileQuestion } from "lucide-react";
import { buttonVariants } from "@/shared/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/shared/components/ui/card";
import { cn } from "@/shared/lib/utils";

export interface NotFoundStateProps {
  title?: string;
  description?: string;
  primaryHref?: string;
  primaryLabel?: string;
  secondaryHref?: string;
  secondaryLabel?: string;
  className?: string;
}

export function NotFoundState({
  title = "Page not found",
  description = "The page you're looking for could not be found or may have been moved.",
  primaryHref = "/",
  primaryLabel = "Return Home",
  secondaryHref = "/courses",
  secondaryLabel = "Browse Courses",
  className,
}: NotFoundStateProps) {
  return (
    <div
      className={cn(
        "mx-auto flex min-h-[60vh] max-w-xl items-center justify-center px-4 py-12 sm:px-6",
        className
      )}
    >
      <Card className="w-full">
        <CardHeader className="items-start gap-3">
          <div className="flex items-center gap-2.5">
            <span
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-[#ECFDF5] text-[#047857]"
              aria-hidden="true"
            >
              <FileQuestion className="h-5 w-5" />
            </span>
            <span className="rounded-md border border-[#E7E5E4] bg-[#FAFAF9] px-2.5 py-0.5 text-xs font-semibold tracking-wide text-[#57534E]">
              404
            </span>
          </div>
          <div className="space-y-1">
            <CardTitle as="h1" className="text-xl text-[#1C1917]">
              {title}
            </CardTitle>
            <CardDescription>{description}</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-3">
          <Link href={primaryHref} className={buttonVariants({ variant: "default" })}>
            {primaryLabel}
          </Link>
          {secondaryHref && secondaryHref !== primaryHref && (
            <Link
              href={secondaryHref}
              className={buttonVariants({ variant: "outline" })}
            >
              {secondaryLabel}
            </Link>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
