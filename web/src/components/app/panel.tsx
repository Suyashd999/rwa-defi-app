import type { ComponentProps, ReactNode } from "react";

import { cn } from "@/lib/utils";

export type PanelProps = Omit<ComponentProps<"div">, "title"> & {
  /** optional 13/500 muted label above the content */
  title?: ReactNode;
};

/**
 * The one inset: `--secondary` fill, radius 6, padding 16, no border. For previews ("Position after this transaction"),
 * formulas, runbook steps, grouped forms. Text inside is plain ink. Never a card inside a panel inside a card.
 */
export function Panel({ title, className, children, ...props }: PanelProps) {
  return (
    <div data-slot="panel" className={cn("rounded-md bg-secondary p-4 text-foreground", className)} {...props}>
      {title && <p className="type-label mb-3">{title}</p>}
      {children}
    </div>
  );
}
