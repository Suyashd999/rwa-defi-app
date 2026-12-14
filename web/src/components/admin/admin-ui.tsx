"use client";

import type { ReactNode } from "react";
import { Check, Lock, X } from "lucide-react";

import { Notice } from "@/components/app/notice";
import { Panel } from "@/components/app/panel";
import { FormPanel } from "@/components/app/form-panel";
import { KeyValue } from "@/components/app/key-value";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type RoleReq = { label: string; held: boolean };

/** Top-right chips: which role a card needs and whether the connected wallet holds it (icon plus text, never colour alone). */
function RoleChips({ roles }: { roles: RoleReq[] }) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {roles.map((r) => (
        <Badge key={r.label} variant={r.held ? "success" : "neutral"}>
          {r.held ? <Check aria-hidden /> : <X aria-hidden />}
          {r.label}
          <span className="sr-only">{r.held ? " (you hold this role)" : " (you lack this role)"}</span>
        </Badge>
      ))}
    </div>
  );
}

/** Card shell for one admin section: shows the role it needs and locks its controls with a reason. */
export function AdminCard({
  id,
  title,
  description,
  roles,
  allowed,
  lockedReason,
  children,
  className,
}: {
  /** DOM id for runbook anchors */
  id: string;
  title: string;
  description: ReactNode;
  /** roles shown as chips (success when held by the connected wallet) */
  roles: RoleReq[];
  allowed: boolean;
  /** shown when !allowed */
  lockedReason?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <FormPanel id={id} title={title} description={description} role={<RoleChips roles={roles} />} className={className}>
      {!allowed && (
        <Notice tone="info" icon={Lock}>
          {lockedReason ?? `Requires ${roles.map((r) => r.label).join(" or ")}. Connected wallet lacks it.`}
        </Notice>
      )}
      <fieldset disabled={!allowed} className="m-0 flex min-w-0 flex-col gap-4 border-0 p-0">
        {children}
      </fieldset>
    </FormPanel>
  );
}

/** A titled block inside a card, closed off from the previous one by a hairline when `divided`. */
export function Subsection({ title, divided, children }: { title: ReactNode; divided?: boolean; children: ReactNode }) {
  return (
    <div className={cn("flex flex-col gap-4", divided && "border-t border-border pt-6")}>
      <p className="text-base font-medium text-foreground">{title}</p>
      {children}
    </div>
  );
}

const TONE_CLASS = { good: "text-success", warn: "text-warning", bad: "text-danger" } as const;

/** Key / value row for previews and summaries: the label element is immediately followed by the value element. */
export function KV({
  label,
  value,
  tone,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  tone?: "good" | "warn" | "bad";
  className?: string;
}) {
  return <KeyValue label={label} value={value} className={className} valueClassName={tone ? TONE_CLASS[tone] : undefined} />;
}

/** The inset that groups previews. */
export function PreviewBox({ children, className }: { children: ReactNode; className?: string }) {
  return <Panel className={className}>{children}</Panel>;
}

/** Action button; when it is disabled for a known reason, the reason is printed beneath it (or beside it when `inline`). */
export function ActionButton({
  children,
  onClick,
  disabled,
  reason,
  pending,
  variant = "default",
  size,
  inline,
}: {
  children: ReactNode;
  onClick: () => void;
  /** true to disable regardless of reason (e.g. pending) */
  disabled?: boolean;
  /** why the action is unavailable; implies disabled */
  reason?: string | false;
  pending?: boolean;
  variant?: "default" | "outline" | "secondary" | "destructive";
  size?: "default" | "sm";
  /** reason sits beside the button from 640 up instead of under it */
  inline?: boolean;
}) {
  return (
    <div className={cn("flex max-w-full flex-col gap-2", inline && "sm:flex-row sm:items-center sm:gap-4")}>
      <Button variant={variant} size={size} className={inline ? "sm:w-48 sm:shrink-0" : undefined} onClick={onClick} disabled={!!reason || disabled || pending}>
        {pending ? "Waiting…" : children}
      </Button>
      {reason && <p className="text-sm text-muted-foreground">{reason}</p>}
    </div>
  );
}

/** Pre-flight problem that would make the tx revert (warning), a hard error (bad) or a plain note (info). */
export function Warn({ children, tone = "warn" }: { children: ReactNode; tone?: "warn" | "bad" | "info" }) {
  return <Notice tone={tone === "bad" ? "danger" : tone === "info" ? "info" : "warning"}>{children}</Notice>;
}
