import type { ReactNode } from "react";

import { Card, CardAction, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/**
 * Pads the first and last table cell to the card's own gutter, so a table that runs edge to edge in a `BlockCard`
 * lines up with the title above it.
 */
export const TABLE_EDGE = "[&_tr>:first-child]:pl-(--card-spacing) [&_tr>:last-child]:pr-(--card-spacing)";

/**
 * One Portfolio block: a card with an h2 title (set at the card-title size), one description line, an optional action
 * top right, then the content. `flush` lets a `DataTable` run edge to edge. The e2e finds blocks by the text they hold
 * ("Loans", "Total owned", "Your on-chain history"), so the title and description live inside the card.
 */
export function BlockCard({
  title,
  description,
  action,
  flush,
  className,
  children,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  flush?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Card className={className}>
      <CardHeader>
        <h2 data-slot="card-title" className="type-h3">
          {title}
        </h2>
        {description && <CardDescription>{description}</CardDescription>}
        {action && <CardAction>{action}</CardAction>}
      </CardHeader>
      <CardContent className={cn(flush && "px-0")}>{children}</CardContent>
    </Card>
  );
}
