import type { ReactNode } from "react";

import { Panel } from "@/components/app/panel";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardAction } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export type FormPanelProps = {
  title: ReactNode;
  /** one line, at most 22 words */
  description?: ReactNode;
  /** top-right chip naming the role the card needs, e.g. <Badge>Operator</Badge> */
  role?: ReactNode;
  /** the fields */
  children: ReactNode;
  /** a Panel preview under the fields ("Position after this transaction") */
  preview?: ReactNode;
  /** action row: ONE primary Button per panel, secondaries beside it */
  actions?: ReactNode;
  /** one line under the buttons explaining why they are disabled (keep the existing reason strings) */
  reason?: ReactNode;
  id?: string;
  className?: string;
};

/**
 * A top-level Card for one form: title, description, fields, optional preview Panel, action row, disabled reason.
 * Never use it inside another card; inside a card use `Panel` or hairline groups.
 */
export function FormPanel({ title, description, role, children, preview, actions, reason, id, className }: FormPanelProps) {
  return (
    <Card id={id} className={className}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
        {role && <CardAction>{role}</CardAction>}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {children}
        {preview && <Panel>{preview}</Panel>}
        {actions && <div className={cn("flex flex-wrap items-center gap-3", reason && "mt-0")}>{actions}</div>}
        {reason && <p className="text-sm text-muted-foreground">{reason}</p>}
      </CardContent>
    </Card>
  );
}
