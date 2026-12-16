"use client";

import type { ReactNode } from "react";
import { Check, Info, Lock, TriangleAlert, X } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export type RoleReq = { label: string; held: boolean };

/**
 * Panel shell for one admin section: one header layout everywhere (title + helper text left, required roles right),
 * and the controls lock with a visible reason when the connected wallet lacks the role.
 */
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
  /** roles shown as chips (green when held by the connected wallet) */
  roles: RoleReq[];
  allowed: boolean;
  /** shown when !allowed */
  lockedReason?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Card id={id} className={cn("scroll-mt-24", className)}>
      <CardHeader>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
          <div className="min-w-0 space-y-1">
            <h3 className="text-base leading-6 font-semibold">{title}</h3>
            <CardDescription className="max-w-[70ch]">{description}</CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 sm:max-w-[45%] sm:shrink-0 sm:justify-end">
            {roles.map((r) => (
              <Badge key={r.label} variant={r.held ? "positive" : "neutral"}>
                {r.held ? <Check aria-hidden /> : <X aria-hidden />}
                {r.label}
                <span className="sr-only">{r.held ? " (held)" : " (not held)"}</span>
              </Badge>
            ))}
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        {!allowed && (
          <Alert>
            <Lock />
            <AlertDescription>{lockedReason ?? `Requires ${roles.map((r) => r.label).join(" or ")}. Connected wallet lacks it.`}</AlertDescription>
          </Alert>
        )}
        <fieldset disabled={!allowed} className="m-0 min-w-0 space-y-5 border-0 p-0">
          {children}
        </fieldset>
      </CardContent>
    </Card>
  );
}

/** Two-column body at lg (form | preview or routine | follow-up); one column below. */
export function TwoCol({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("grid items-start gap-x-8 gap-y-5 lg:grid-cols-2", className)}>{children}</div>;
}

/** One column of a TwoCol (or a standalone stack of controls). */
export function Col({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("min-w-0 space-y-4", className)}>{children}</div>;
}

/** Titled block inside a panel (hairline-separated by the caller's layout, never a nested panel). */
export function Subsection({ title, description, children, className }: { title: string; description?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cn("space-y-3", className)}>
      <div className="space-y-0.5">
        <h4 className="text-sm font-medium">{title}</h4>
        {description && <p className="max-w-[70ch] text-[13px] leading-[18px] text-muted-foreground">{description}</p>}
      </div>
      {children}
    </div>
  );
}

/** Destructive or hard-to-undo actions, kept apart from the routine controls above them by a hairline and a label. */
export function DangerZone({
  title = "Destructive actions",
  description,
  children,
}: {
  title?: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="space-y-3 border-t border-border pt-4">
      <div className="space-y-0.5">
        <h4 className="flex items-center gap-1.5 text-sm font-medium">
          <TriangleAlert className="size-3.5 text-negative" aria-hidden />
          {title}
        </h4>
        {description && <p className="max-w-[70ch] text-[13px] leading-[18px] text-muted-foreground">{description}</p>}
      </div>
      <div className="flex flex-wrap items-start gap-3">{children}</div>
    </div>
  );
}

/** Key / value row for previews and summaries. */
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
  const color = tone === "good" ? "text-positive" : tone === "warn" ? "text-caution" : tone === "bad" ? "text-negative" : "";
  return (
    <div className={cn("flex items-baseline justify-between gap-3 text-sm", className)}>
      <span className="text-muted-foreground">{label}</span>
      <span className={cn("text-right font-medium tabular-nums", color)}>{value}</span>
    </div>
  );
}

/** Muted well grouping previews (no border, no nested panel). */
export function PreviewBox({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("space-y-1.5 rounded-lg bg-muted/60 p-3", className)}>{children}</div>;
}

/** Action button; when it is disabled for a known reason, the reason is printed beneath it. */
export function ActionButton({
  children,
  onClick,
  disabled,
  reason,
  pending,
  variant = "default",
  size,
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
}) {
  return (
    <div className="w-full space-y-1 sm:w-auto sm:max-w-sm">
      <Button className="w-full sm:w-auto" variant={variant} size={size} onClick={onClick} disabled={!!reason || disabled || pending}>
        {pending ? "Waiting…" : children}
      </Button>
      {reason && <p className="text-[13px] leading-[18px] text-muted-foreground">{reason}</p>}
    </div>
  );
}

/** Warning line used for pre-flight problems that would make the tx revert. */
export function Warn({ children, tone = "warn" }: { children: ReactNode; tone?: "warn" | "bad" | "info" }) {
  if (tone === "info") {
    // Informational notes are quiet muted text with an icon, not a coloured warning.
    return (
      <p className="flex max-w-[70ch] items-start gap-1.5 text-[13px] leading-[18px] text-muted-foreground">
        <Info className="mt-px size-3.5 shrink-0" aria-hidden />
        <span>{children}</span>
      </p>
    );
  }
  const color = tone === "bad" ? "text-negative" : "text-caution";
  return <p className={cn("text-[13px] leading-[18px]", color)}>{children}</p>;
}
