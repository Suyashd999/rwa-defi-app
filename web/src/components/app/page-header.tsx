import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export type PageHeaderProps = {
  /** the page's single <h1> (32/40 from 1024, 28/36 under) */
  title: ReactNode;
  /** one line, at most 62ch, running text colour */
  description?: ReactNode;
  /** right-side actions; wraps under the title below 768 */
  actions?: ReactNode;
  /** small element beside the title, e.g. a Badge */
  status?: ReactNode;
  className?: string;
};

/** Every tab starts with this. It renders the page's only <h1>. Not a <header>: the site header is the only one (e2e scopes to `header`). */
export function PageHeader({ title, description, actions, status, className }: PageHeaderProps) {
  return (
    <div
      data-slot="page-header"
      className={cn("flex flex-col gap-4 md:flex-row md:items-end md:justify-between", className)}
    >
      <div className="min-w-0 space-y-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h1 className="type-h1 text-foreground">{title}</h1>
          {status}
        </div>
        {description && <p className="max-w-[62ch] text-base text-foreground-soft">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-3">{actions}</div>}
    </div>
  );
}

/** Vertical rhythm of a tab: 32 under the PageHeader, then blocks 48 apart. Wrap the whole page in it. */
export function PageShell({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("flex flex-col gap-12 [&>[data-slot=page-header]]:-mb-4", className)}>{children}</div>;
}
