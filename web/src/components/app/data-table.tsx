"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { Card } from "@/components/ui/card";
import { Table } from "@/components/ui/table";
import { cn } from "@/lib/utils";

export type DataTableProps = {
  /** `TableHeader`, `TableBody` and optionally `TableFooter` from ui/table */
  children: ReactNode;
  /** accessible name of the table */
  "aria-label"?: string;
  /** render without the Card (when the table already sits in a card body) */
  bare?: boolean;
  /** first column sticks while the table scrolls sideways under 768 (default true) */
  stickyFirstColumn?: boolean;
  className?: string;
};

/**
 * A `Table` in the card recipe with zero padding. Under 768 it scrolls sideways inside its own box (never the page),
 * the first column stays put and a 24px fade marks the cut edge. Keep column order and cell count per table, keep every
 * body cell a `<td>` (no `th scope="row"`), right-align numeric columns with `text-right tabular-nums`, set addresses
 * and hashes with `type-mono`.
 */
export function DataTable({ children, bare, stickyFirstColumn = true, className, ...props }: DataTableProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [canScroll, setCanScroll] = useState(false);

  useEffect(() => {
    const scroller = rootRef.current?.querySelector<HTMLElement>("[data-slot=table-container]");
    if (!scroller) return;
    const update = () => setCanScroll(scroller.scrollWidth - scroller.clientWidth - scroller.scrollLeft > 2);
    update();
    scroller.addEventListener("scroll", update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(scroller);
    const table = scroller.querySelector("table");
    if (table) ro.observe(table);
    return () => {
      scroller.removeEventListener("scroll", update);
      ro.disconnect();
    };
  }, []);

  const sticky = stickyFirstColumn
    ? "max-md:[&_tr>:first-child]:sticky max-md:[&_tr>:first-child]:left-0 max-md:[&_tr>:first-child]:z-1 max-md:[&_tr>:first-child]:bg-card max-md:[&_tbody_tr:hover>:first-child]:bg-[color-mix(in_oklab,var(--card),var(--foreground)_4%)]"
    : "";

  const body = (
    <div
      ref={rootRef}
      data-slot="data-table"
      data-can-scroll={canScroll}
      className={cn("relative w-full", sticky, bare && className)}
    >
      <Table {...props}>{children}</Table>
      <div className="table-fade md:hidden" aria-hidden />
    </div>
  );

  if (bare) return body;
  return <Card className={cn("gap-0 overflow-hidden p-0", className)}>{body}</Card>;
}
