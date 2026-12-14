import { Info, OctagonX, TriangleAlert, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

const TONES: Record<"info" | "warning" | "danger", { variant: "info" | "warning" | "danger"; Icon: LucideIcon }> = {
  info: { variant: "info", Icon: Info },
  warning: { variant: "warning", Icon: TriangleAlert },
  danger: { variant: "danger", Icon: OctagonX },
};

export type NoticeProps = {
  tone?: keyof typeof TONES;
  title?: ReactNode;
  children?: ReactNode;
  /** buttons or a link under the text */
  action?: ReactNode;
  /** override the default state icon */
  icon?: LucideIcon;
  className?: string;
};

/** A strip for stale prices, RPC failures, the testnet shortcut and access notes: 16px icon in the state colour, ink text, `*-soft` fill. */
export function Notice({ tone = "info", title, children, action, icon, className }: NoticeProps) {
  const { variant, Icon: DefaultIcon } = TONES[tone];
  const Icon = icon ?? DefaultIcon;
  return (
    <Alert variant={variant} role={tone === "info" ? "status" : "alert"} className={className}>
      <Icon aria-hidden />
      {title && <AlertTitle>{title}</AlertTitle>}
      {children && <AlertDescription>{children}</AlertDescription>}
      {action && <div className="col-start-2 mt-2 flex flex-wrap gap-2">{action}</div>}
    </Alert>
  );
}
