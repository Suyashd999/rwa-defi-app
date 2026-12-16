import type { ReactNode } from "react";

/** The console's tabs, in order. `value` is the `?tab=` URL value; `label` is the tab text. */
export const ADMIN_TABS = [
  { value: "onboarding", label: "Onboarding" },
  { value: "assets", label: "Assets" },
  { value: "risk", label: "Risk" },
  { value: "treasury", label: "Treasury" },
  { value: "runbook", label: "Runbook" },
] as const;

export type AdminTab = (typeof ADMIN_TABS)[number]["value"];
export const DEFAULT_ADMIN_TAB: AdminTab = "onboarding";

export function parseAdminTab(raw: string | null): AdminTab {
  return ADMIN_TABS.find((t) => t.value === raw)?.value ?? DEFAULT_ADMIN_TAB;
}

/** A titled group of panels: h2 + one line of helper text, then the panels at a steady 16px rhythm. Id is a deep-link anchor. */
export function AdminGroup({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description: ReactNode;
  children: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="scroll-mt-24 space-y-4">
      <div className="space-y-1">
        <h2 id={`${id}-heading`} className="text-lg leading-7 font-semibold">
          {title}
        </h2>
        <p className="max-w-[70ch] text-[13px] leading-[18px] text-muted-foreground">{description}</p>
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  );
}
