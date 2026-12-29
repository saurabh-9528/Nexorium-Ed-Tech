"use client";

import * as React from "react";
import Link from "next/link";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { Button, buttonVariants } from "@/shared/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/shared/components/ui/card";
import { cn } from "@/shared/lib/utils";

export interface PageErrorStateProps {
  title?: string;
  description?: string;
  onRetry?: () => void;
  primaryHref?: string;
  primaryLabel?: string;
  secondaryHref?: string;
  secondaryLabel?: string;
  className?: string;
}

export function PageErrorState({
  title = "Something went wrong",
  description = "We couldn't load this page right now. Please try again.",
  onRetry,
  primaryHref = "/dashboard",
  primaryLabel = "Return to Dashboard",
  secondaryHref = "/",
  secondaryLabel = "Go Home",
  className,
}: PageErrorStateProps) {
  const [retrying, setRetrying] = React.useState(false);

  const handleRetry = React.useCallback(() => {
    if (!onRetry || retrying) return;
    setRetrying(true);
    try {
      onRetry();
    } finally {
      window.setTimeout(() => setRetrying(false), 400);
    }
  }, [onRetry, retrying]);

  return (
    <div
      className={cn(
        "mx-auto flex min-h-[50vh] max-w-xl items-center justify-center px-4 py-12 sm:px-6",
        className
      )}
    >
      <Card role="alert" className="w-full border-red-200/80">
        <CardHeader className="items-start gap-3">
          <span
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-red-50 text-[#B91C1C]"
            aria-hidden="true"
          >
            <AlertTriangle className="h-5 w-5" />
          </span>
          <div className="space-y-1">
            <CardTitle as="h1" className="text-xl text-[#1C1917]">
              {title}
            </CardTitle>
            <CardDescription>{description}</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-3">
          {onRetry && (
            <Button
              type="button"
              onClick={handleRetry}
              disabled={retrying}
              className="gap-2"
            >
              <RefreshCw
                className={cn("h-4 w-4", retrying && "animate-spin motion-reduce:animate-none")}
                aria-hidden="true"
              />
              {retrying ? "Retrying..." : "Try again"}
            </Button>
          )}
          <Link
            href={primaryHref}
            className={buttonVariants({
              variant: onRetry ? "outline" : "default",
            })}
          >
            {primaryLabel}
          </Link>
          {secondaryHref && secondaryHref !== primaryHref && (
            <Link
              href={secondaryHref}
              className={buttonVariants({ variant: "ghost" })}
            >
              {secondaryLabel}
            </Link>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
