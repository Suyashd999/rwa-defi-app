"use client";

import type { ReactNode } from "react";
import { Lock } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export type RoleReq = { label: string; held: boolean };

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
  /** roles shown as badges (green when held by the connected wallet) */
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
        <div className="flex flex-wrap items-start justify-between gap-2">
          <CardTitle>{title}</CardTitle>
          <div className="flex flex-wrap items-center gap-1.5">
            {roles.map((r) => (
              <Badge
                key={r.label}
                variant="outline"
                className={r.held ? "border-emerald-500/40 text-emerald-400" : "border-red-500/30 text-red-400"}
              >
                {r.held ? "✓" : "✕"} {r.label}
              </Badge>
            ))}
          </div>
        </div>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!allowed && (
          <Alert>
            <Lock />
            <AlertDescription>{lockedReason ?? `Requires ${roles.map((r) => r.label).join(" or ")}. Connected wallet lacks it.`}</AlertDescription>
          </Alert>
        )}
        <fieldset disabled={!allowed} className="m-0 min-w-0 space-y-4 border-0 p-0">
          {children}
        </fieldset>
      </CardContent>
    </Card>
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
  const color = tone === "good" ? "text-emerald-400" : tone === "warn" ? "text-amber-400" : tone === "bad" ? "text-red-400" : "";
  return (
    <div className={cn("flex items-baseline justify-between gap-3 text-sm", className)}>
      <span className="text-muted-foreground">{label}</span>
      <span className={cn("text-right font-medium tabular-nums", color)}>{value}</span>
    </div>
  );
}

/** Bordered box grouping previews. */
export function PreviewBox({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("space-y-1.5 rounded-lg border border-border/60 bg-muted/30 p-3", className)}>{children}</div>;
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
    <div className="space-y-1">
      <Button variant={variant} size={size} onClick={onClick} disabled={!!reason || disabled || pending}>
        {pending ? "Waiting…" : children}
      </Button>
      {reason && <p className="text-xs text-muted-foreground">{reason}</p>}
    </div>
  );
}

/** Warning line (amber) used for pre-flight problems that would make the tx revert. */
export function Warn({ children, tone = "warn" }: { children: ReactNode; tone?: "warn" | "bad" | "info" }) {
  const color =
    tone === "bad" ? "text-red-400" : tone === "info" ? "text-sky-300" : "text-amber-400";
  return <p className={cn("text-xs", color)}>{children}</p>;
}
