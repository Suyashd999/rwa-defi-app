"use client";

import type { ComponentProps, ReactNode } from "react";
import { TriangleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { GuardResult } from "@/lib/onboarding-guards";
import { cn } from "@/lib/utils";

/** Inline reason under a disabled control (13px, muted). */
export function DisabledReason({ reason, className }: { reason: string | undefined; className?: string }) {
  if (!reason) return null;
  return <p className={cn("text-[13px] leading-[18px] text-muted-foreground", className)} data-testid="disabled-reason">{reason}</p>;
}

/** Caution warning above a confirm button (buy / borrow guards may allow the action with a warning). */
export function GuardWarning({ warning, className }: { warning: string | undefined; className?: string }) {
  if (!warning) return null;
  return (
    <p className={cn("flex items-start gap-1.5 text-[13px] leading-[18px] text-caution", className)} role="note">
      <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden />
      {warning}
    </p>
  );
}

export type GuardedButtonProps = {
  guard: GuardResult;
  isPending?: boolean;
  onClick: () => void;
  children: ReactNode;
  variant?: ComponentProps<typeof Button>["variant"];
  size?: ComponentProps<typeof Button>["size"];
  className?: string;
  /** render the reason text under the button when disabled (default true) */
  showReason?: boolean;
  type?: "button" | "submit";
};

/**
 * Action button that is disabled whenever its guard fails, with the reason both in a tooltip and as
 * text under the button. Disabled while the tx is pending.
 */
export function GuardedButton({
  guard, isPending, onClick, children, variant, size, className, showReason = true, type = "button",
}: GuardedButtonProps) {
  const reason = guard.ok ? undefined : guard.reason;
  const disabled = !guard.ok || !!isPending;
  const button = (
    <Button type={type} variant={variant} size={size} disabled={disabled} onClick={onClick} className={className} aria-busy={isPending || undefined}>
      {children}
    </Button>
  );
  return (
    <div className="inline-flex flex-col items-start gap-1">
      {reason ? (
        <Tooltip>
          <TooltipTrigger render={<span tabIndex={0} className="inline-flex" aria-label={reason} />}>{button}</TooltipTrigger>
          <TooltipContent>{reason}</TooltipContent>
        </Tooltip>
      ) : (
        button
      )}
      {showReason && <DisabledReason reason={reason} />}
      {guard.ok && <GuardWarning warning={guard.warning} />}
    </div>
  );
}
