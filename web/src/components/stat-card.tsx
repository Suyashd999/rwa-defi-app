import type { ReactNode } from "react";

import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export type StatTone = "default" | "good" | "warn" | "bad";

const TONE: Record<StatTone, string> = {
  default: "text-foreground",
  good: "text-emerald-400",
  warn: "text-amber-400",
  bad: "text-red-400",
};

export type StatCardProps = {
  label: string;
  value: ReactNode;
  /** small line under the value (e.g. "of $5,000 cap") */
  sub?: ReactNode;
  /** optional icon rendered top-right */
  icon?: ReactNode;
  tone?: StatTone;
  loading?: boolean;
  className?: string;
};

/** Label + big number tile used for dashboard summaries. */
export function StatCard({ label, value, sub, icon, tone = "default", loading, className }: StatCardProps) {
  return (
    <Card className={cn("gap-1 py-4", className)}>
      <CardContent className="flex items-start justify-between gap-3 px-4">
        <div className="min-w-0 space-y-1">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
          {loading ? (
            <Skeleton className="h-7 w-24" />
          ) : (
            <p className={cn("truncate text-2xl font-semibold tabular-nums", TONE[tone])}>{value}</p>
          )}
          {sub !== undefined && <div className="text-xs text-muted-foreground">{sub}</div>}
        </div>
        {icon && <div className="text-muted-foreground [&_svg]:size-5">{icon}</div>}
      </CardContent>
    </Card>
  );
}
