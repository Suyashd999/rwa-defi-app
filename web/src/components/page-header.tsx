import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export type PageHeaderProps = {
  /** the page's single h1 */
  title: ReactNode;
  /** one-line description under the title */
  description?: ReactNode;
  /** primary page action(s), right-aligned on wide screens, stacked below on phones */
  actions?: ReactNode;
  /** extra content under the description (e.g. a chip row) */
  children?: ReactNode;
  className?: string;
};

/** Page title block shared by every route: the single `h1`, a muted description (max 70ch) and right-aligned actions. */
export function PageHeader({ title, description, actions, children, className }: PageHeaderProps) {
  return (
    <div className={cn("flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between", className)}>
      <div className="min-w-0 space-y-1">
        <h1 className="text-2xl leading-8 font-semibold tracking-[-0.015em] text-balance text-foreground">{title}</h1>
        {description && <p className="max-w-[70ch] text-sm text-pretty text-muted-foreground">{description}</p>}
        {children}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
