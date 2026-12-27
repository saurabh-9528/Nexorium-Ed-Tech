import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/shared/lib/utils";

const alertVariants = cva(
  "relative w-full rounded-xl border p-4 text-sm leading-relaxed",
  {
    variants: {
      variant: {
        default: "border-[#E7E5E4] bg-stone-50 text-[#1C1917]",
        destructive: "border-red-200 bg-red-50 text-[#991B1B]",
        warning: "border-amber-200 bg-[#FFF7ED] text-[#92400E]",
        success: "border-emerald-200 bg-[#ECFDF5] text-[#065F46]",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface AlertProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof alertVariants> {}

export function Alert({ className, variant, ...props }: AlertProps) {
  return (
    <div
      role="alert"
      className={cn(alertVariants({ variant }), className)}
      {...props}
    />
  );
}

export function AlertTitle({
  as: Tag = "p",
  className,
  ...props
}: React.HTMLAttributes<HTMLElement> & { as?: "p" | "h1" | "h2" | "h3" }) {
  return (
    <Tag className={cn("mb-1 font-semibold leading-snug tracking-tight", className)} {...props} />
  );
}

export function AlertDescription({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>) {
  return <div className={cn("text-sm opacity-95", className)} {...props} />;
}
