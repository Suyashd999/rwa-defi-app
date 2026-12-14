import type { ReactNode } from "react";

import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export type StatTone = "default" | "good" | "warn" | "bad";

/** Tone is text colour from the state tokens only. */
const TONE: Record<StatTone, string> = {
  default: "text-foreground",
  good: "text-success",
  warn: "text-warning",
  bad: "text-danger",
};

export type StatCardProps = {
  label: string;
  value: ReactNode;
  /** small line under the value (e.g. "of $5,000 cap") */
  sub?: ReactNode;
  /** optional icon rendered top-right (16px, muted) */
  icon?: ReactNode;
  tone?: StatTone;
  loading?: boolean;
  /** "lg" takes the h1 size (32/40 from 1024): the Portfolio net worth */
  size?: "default" | "lg";
  className?: string;
};

/**
 * Label + figure tile. The label element is immediately followed by the value element (the e2e reads
 * `label -> following-sibling`), so keep the two as siblings.
 */
export function StatCard({ label, value, sub, icon, tone = "default", loading, size = "default", className }: StatCardProps) {
  return (
    <Card size="sm" className={cn("gap-0", className)}>
      <CardContent className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="type-label">{label}</p>
          {loading ? (
            <Skeleton className={size === "lg" ? "h-10 w-32" : "h-8 w-24"} />
          ) : (
            <p className={cn(size === "lg" ? "type-stat-lg" : "type-stat", "break-words", TONE[tone])}>{value}</p>
          )}
          {sub !== undefined && <div className="type-helper">{sub}</div>}
        </div>
        {icon && <div className="text-muted-foreground [&_svg]:size-4">{icon}</div>}
      </CardContent>
    </Card>
  );
}
