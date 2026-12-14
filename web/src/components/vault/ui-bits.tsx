"use client";

import type { ComponentProps, ReactNode } from "react";
import Link from "next/link";

import { KeyValue } from "@/components/app/key-value";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Action button that explains why it is disabled (reason in one muted line beneath).
 * Full width by default (it sits in a 2-up grid or a narrow card); `fit` shrinks it to its label from 640 up (`"end"` also right-aligns it, for dialogs).
 */
export function ActionButton({
  reason,
  pending,
  children,
  className,
  fit,
  ...props
}: ComponentProps<typeof Button> & { reason?: ReactNode; pending?: boolean; fit?: boolean | "end" }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-2", fit === true && "sm:items-start", fit === "end" && "sm:items-end", className)}>
      <Button {...props} disabled={props.disabled || pending || !!reason} className={cn("w-full", fit && "sm:w-auto")}>
        {pending ? "Waiting for transaction…" : children}
      </Button>
      {reason && !pending && <div className="text-sm text-muted-foreground">{reason}</div>}
    </div>
  );
}

/** Label / value line for previews (one hairline row; label is immediately followed by its value). */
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
    <KeyValue
      label={label}
      value={children}
      valueClassName={cn(
        "font-medium",
        tone === "good" && "text-success",
        tone === "warn" && "text-warning",
        tone === "bad" && "text-danger",
      )}
    />
  );
}

/**
 * Stacked label over a figure. The label element is immediately followed by the value element (the e2e reads
 * `label -> following-sibling`). `lg` is the stat figure (28/32), the default is 20/28 for dense rows of numbers.
 */
export function Figure({
  label,
  children,
  size = "default",
  className,
}: {
  label: string;
  children: ReactNode;
  size?: "default" | "lg";
  className?: string;
}) {
  return (
    <div className={cn("min-w-0 space-y-1", className)}>
      <p className="type-label">{label}</p>
      <p className={cn("tabular-nums text-foreground", size === "lg" ? "type-stat" : "text-xl leading-7 font-medium")}>{children}</p>
    </div>
  );
}

export function KycReason() {
  return (
    <>
      KYC required.{" "}
      <Link href="/onboarding" className="link">
        Verify on Onboarding
      </Link>
    </>
  );
}

export const STALE_MESSAGE = (symbol: string) =>
  `${symbol} price is stale: the oracle has not been updated within its max age, so borrowing, collateral withdrawals and liquidations are paused until a fresh price is pushed.`;
