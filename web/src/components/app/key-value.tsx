import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export type KeyValueProps = {
  label: ReactNode;
  value: ReactNode;
  /** "row": label left, value right, hairline under (a list). "stacked": 13/500 label over a 16 value (a definition grid cell). */
  layout?: "row" | "stacked";
  /** mono 13/20 for addresses and hashes */
  mono?: boolean;
  className?: string;
  valueClassName?: string;
};

/**
 * One label and one value. The label element is immediately followed by the value element (siblings): the e2e reads
 * `label -> following-sibling::*[1]`, so do not insert anything between them.
 */
export function KeyValue({ label, value, layout = "row", mono, className, valueClassName }: KeyValueProps) {
  if (layout === "stacked") {
    return (
      <div data-slot="key-value" className={cn("min-w-0 space-y-1", className)}>
        <p className="type-label">{label}</p>
        <p className={cn("text-base tabular-nums text-foreground", mono && "type-mono", valueClassName)}>{value}</p>
      </div>
    );
  }
  return (
    <div
      data-slot="key-value"
      className={cn(
        "flex items-baseline justify-between gap-4 border-b border-border py-3 first:pt-0 last:border-0 last:pb-0",
        className,
      )}
    >
      <span className="type-label">{label}</span>
      <span className={cn("text-right text-sm tabular-nums text-foreground", mono && "type-mono", valueClassName)}>{value}</span>
    </div>
  );
}

const COLS = { 2: "grid-cols-2", 3: "grid-cols-2 sm:grid-cols-3", 4: "grid-cols-2 lg:grid-cols-4" } as const;

/** Grid of stacked `KeyValue`s (the Market asset card's definition grid). 2 columns on phones. */
export function KeyValueGrid({
  columns = 3,
  children,
  className,
}: {
  columns?: keyof typeof COLS;
  children: ReactNode;
  className?: string;
}) {
  return <div className={cn("grid gap-x-4 gap-y-4", COLS[columns], className)}>{children}</div>;
}
