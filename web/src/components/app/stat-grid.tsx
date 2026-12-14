import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

const COLUMNS = {
  2: "lg:grid-cols-2",
  3: "lg:grid-cols-3",
  4: "lg:grid-cols-4",
  5: "xl:grid-cols-5",
  6: "xl:grid-cols-6",
} as const;

/** `featured` puts the first child on a full row below the breakpoint, then the rest 2-up. */
const FEATURED = {
  2: "",
  3: "[&>*:first-child]:col-span-2 lg:[&>*:first-child]:col-span-1",
  4: "[&>*:first-child]:col-span-2 lg:[&>*:first-child]:col-span-1",
  5: "[&>*:first-child]:col-span-2 xl:[&>*:first-child]:col-span-1",
  6: "[&>*:first-child]:col-span-2 xl:[&>*:first-child]:col-span-1",
} as const;

export type StatGridProps = {
  /** equal columns from `lg` (from `xl` for 5 and 6); 2-up below */
  columns?: keyof typeof COLUMNS;
  /** first card spans the full row below the breakpoint (Portfolio net worth) */
  featured?: boolean;
  children: ReactNode;
  className?: string;
};

/** Grid of `StatCard`s: 24 gap (12 under 640), 2-up on phones and tablets. */
export function StatGrid({ columns = 4, featured = false, children, className }: StatGridProps) {
  return (
    <div
      data-slot="stat-grid"
      className={cn("grid grid-cols-2 gap-3 sm:gap-6", COLUMNS[columns], featured && FEATURED[columns], className)}
    >
      {children}
    </div>
  );
}
