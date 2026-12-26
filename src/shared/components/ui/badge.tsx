import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/shared/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors",
  {
    variants: {
      variant: {
        default: "border-transparent bg-[#047857] text-white",
        secondary: "border-transparent bg-[#ECFDF5] text-[#065F46]",
        accent: "border-transparent bg-[#FFF7ED] text-[#C2410C]",
        outline: "border-[#E7E5E4] bg-white text-[#57534E]",
        success: "border-emerald-200 bg-[#ECFDF5] text-[#15803D]",
        warning: "border-amber-200 bg-[#FFF7ED] text-[#92400E]",
        destructive: "border-red-200 bg-red-50 text-[#B91C1C]",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />;
}
