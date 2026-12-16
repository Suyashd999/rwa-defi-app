"use client";

import type { ComponentProps, ReactNode } from "react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Primary action button that explains why it is disabled (reason shown beneath). */
export function ActionButton({
  reason,
  pending,
  children,
  className,
  ...props
}: ComponentProps<typeof Button> & { reason?: ReactNode; pending?: boolean }) {
  return (
    <div className={cn("space-y-1", className)}>
      <Button {...props} disabled={props.disabled || pending || !!reason} className="w-full">
        {pending ? "Waiting for transaction…" : children}
      </Button>
      {reason && !pending && <div className="text-[13px] leading-[18px] text-muted-foreground">{reason}</div>}
    </div>
  );
}

/** Label / value line for previews. */
export function PreviewRow({
  label,
  children,
  tone,
}: {
  label: string;
  children: ReactNode;
  tone?: "good" | "warn" | "bad";
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span
        className={cn(
          "text-right font-medium tabular-nums",
          tone === "good" && "text-positive",
          tone === "warn" && "text-caution",
          tone === "bad" && "text-negative",
        )}
      >
        {children}
      </span>
    </div>
  );
}

export function KycReason() {
  return (
    <>
      KYC required.{" "}
      <Link href="/onboarding" className="underline underline-offset-2">
        Verify on Onboarding
      </Link>
    </>
  );
}

export const STALE_MESSAGE = (symbol: string) =>
  `${symbol} price is stale: the oracle has not been updated within its max age, so borrowing, collateral withdrawals and liquidations are paused until a fresh price is pushed.`;
