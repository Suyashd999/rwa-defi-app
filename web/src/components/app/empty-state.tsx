import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Panel } from "@/components/app/panel";
import { cn } from "@/lib/utils";

export type EmptyStateProps = {
  /** a lucide icon component, rendered at 20px muted */
  icon?: LucideIcon;
  /** a noun phrase, 16/500 */
  title: ReactNode;
  /** one line, 14px */
  description?: ReactNode;
  /** at most one secondary Button or link-button */
  action?: ReactNode;
  /** draw inside a `Panel` (default). Pass false when already inside a Panel. Dashed borders are retired. */
  panel?: boolean;
  className?: string;
};

/** Honest empty state: left-aligned icon, title, one helper line, one action. */
export function EmptyState({ icon: Icon, title, description, action, panel = true, className }: EmptyStateProps) {
  const content = (
    <div className={cn("flex flex-col gap-4 sm:flex-row sm:items-start", className)}>
      {Icon && (
        <span className="flex h-6 shrink-0 items-center">
          <Icon className="size-5 text-muted-foreground" aria-hidden />
        </span>
      )}
      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-base font-medium text-foreground">{title}</p>
        {description && <p className="text-sm text-foreground">{description}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
  return panel ? <Panel>{content}</Panel> : content;
}
