import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/** Small label-over-value pair used inside portfolio cards. */
export function Metric({
  label,
  children,
  hint,
  className,
}: {
  label: string;
  children: ReactNode;
  hint?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("min-w-0 space-y-0.5", className)}>
      <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <div className="truncate text-sm font-semibold tabular-nums">{children}</div>
      {hint !== undefined && <div className="truncate text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}

/** Amber "price stale" pill shown wherever a value cannot be computed. */
export function StalePrice({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md bg-amber-500/15 px-1.5 py-0.5 text-xs font-medium text-amber-400",
        className,
      )}
    >
      price stale
    </span>
  );
}
