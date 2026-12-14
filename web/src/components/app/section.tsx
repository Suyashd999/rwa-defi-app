import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export type SectionProps = {
  /** h2, 20/28; cards inside use h3 */
  title: ReactNode;
  description?: ReactNode;
  /** right of the head, wraps under below 768 */
  actions?: ReactNode;
  /** anchor target, e.g. "risk" */
  id?: string;
  children: ReactNode;
  className?: string;
};

/** A titled block of a tab: h2, optional one-line description and actions, 24 to the content. Sections sit 48 apart (use `PageShell` or `gap-12`). */
export function Section({ title, description, actions, id, children, className }: SectionProps) {
  return (
    <section id={id} data-slot="section" className={cn("flex flex-col gap-6", className)}>
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div className="min-w-0 space-y-1">
          <h2 className="type-h2 text-foreground">{title}</h2>
          {description && <p className="type-helper max-w-[62ch]">{description}</p>}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-3">{actions}</div>}
      </div>
      {children}
    </section>
  );
}
