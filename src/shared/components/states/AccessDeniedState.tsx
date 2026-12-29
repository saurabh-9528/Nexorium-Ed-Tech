import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { buttonVariants } from "@/shared/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/shared/components/ui/card";
import { cn } from "@/shared/lib/utils";

export interface AccessDeniedStateProps {
  title?: string;
  description?: string;
  primaryHref?: string;
  primaryLabel?: string;
  secondaryHref?: string;
  secondaryLabel?: string;
  className?: string;
}

export function AccessDeniedState({
  title = "Access denied",
  description = "You don't have permission to view this page.",
  primaryHref = "/dashboard",
  primaryLabel = "Return to Dashboard",
  secondaryHref = "/",
  secondaryLabel = "Go Home",
  className,
}: AccessDeniedStateProps) {
  return (
    <div
      className={cn(
        "mx-auto flex min-h-[50vh] max-w-xl items-center justify-center px-4 py-12 sm:px-6",
        className
      )}
    >
      <Card role="alert" className="w-full border-amber-200/80">
        <CardHeader className="items-start gap-3">
          <span
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-[#FFF7ED] text-[#C2410C]"
            aria-hidden="true"
          >
            <ShieldAlert className="h-5 w-5" />
          </span>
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
