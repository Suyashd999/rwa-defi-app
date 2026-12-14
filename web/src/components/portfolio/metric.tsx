import type { ReactNode } from "react";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/**
 * Label over value, with an optional hint line. The label element is immediately followed by the value element
 * (siblings), as the e2e reads `label -> following-sibling`. Numbers keep their unit on one line.
 */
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
    <div className={cn("min-w-0 space-y-1", className)}>
      <p className="type-label">{label}</p>
      <div className="text-base font-medium whitespace-nowrap tabular-nums text-foreground">{children}</div>
      {hint !== undefined && <div className="text-sm text-foreground-soft">{hint}</div>}
    </div>
  );
}

/** Warning badge shown wherever a value cannot be computed because the on-chain price is stale. */
export function StalePrice({ className }: { className?: string }) {
  return (
    <Badge variant="warning" className={className}>
      Price stale
    </Badge>
  );
}
