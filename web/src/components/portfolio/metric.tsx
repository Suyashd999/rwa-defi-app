import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/** Tables sit flush in a panel; the first and last cell align with the panel padding. */
export const TABLE_EDGE =
  "px-0 [&_td:first-child]:pl-(--card-spacing) [&_td:last-child]:pr-(--card-spacing) [&_th:first-child]:pl-(--card-spacing) [&_th:last-child]:pr-(--card-spacing)";

/** Small label-over-value pair used inside portfolio cards. */
export function Metric({
  label,
  children,
  hint,
  danger,
  className,
}: {
  label: string;
  children: ReactNode;
  hint?: ReactNode;
  /** value is past its limit: red value on a soft red tint */
  danger?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("min-w-0 space-y-0.5", danger && "-mx-2 -my-1 rounded-md bg-negative-soft px-2 py-1", className)}>
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <div className={cn("truncate text-sm font-semibold tabular-nums", danger && "text-negative")}>{children}</div>
      {hint !== undefined && <div className="truncate text-[13px] leading-[18px] text-muted-foreground">{hint}</div>}
    </div>
  );
}

/** Caution "price stale" pill shown wherever a value cannot be computed. */
export function StalePrice({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md bg-caution-soft px-1.5 py-0.5 text-xs font-medium text-caution",
        className,
      )}
    >
      price stale
    </span>
  );
}
