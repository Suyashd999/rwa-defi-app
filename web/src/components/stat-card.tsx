import type { ReactNode } from "react";

import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export type StatTone = "default" | "good" | "warn" | "bad";

const TONE: Record<StatTone, string> = {
  default: "text-foreground",
  good: "text-positive",
  warn: "text-caution",
  bad: "text-negative",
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

/** Stat tile: muted label above a 24px tabular value, optional sub-line; the tone colours only the value. */
export function StatCard({ label, value, sub, icon, tone = "default", loading, className }: StatCardProps) {
  return (
    <Card className={cn("gap-0 py-4", className)}>
      <CardContent className="flex items-start justify-between gap-3 px-4 sm:px-5">
        <div className="min-w-0 space-y-1">
          <p className="text-xs leading-4 font-medium text-muted-foreground">{label}</p>
          {loading ? (
            <Skeleton className="h-8 w-24" />
          ) : (
            <p className={cn("truncate text-2xl leading-8 font-semibold tabular-nums", TONE[tone])}>{value}</p>
          )}
          {sub !== undefined && <div className="text-[13px] leading-[18px] text-muted-foreground">{sub}</div>}
        </div>
        {icon && <div className="text-muted-foreground [&_svg]:size-5">{icon}</div>}
      </CardContent>
    </Card>
  );
}
