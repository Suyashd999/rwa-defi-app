"use client";

import { useChainNowTicking } from "@/hooks/use-chain-time";
import { formatDate, formatDuration } from "@/lib/format";
import { cn } from "@/lib/utils";

/** "in 6d 23h" / "2h 10m ago" against chain time (display only; guards use useChainTime().now). */
export function ChainCountdown({ target, className, showDate = false }: { target: bigint; className?: string; showDate?: boolean }) {
  const now = useChainNowTicking();
  if (now === undefined) return <span className={cn("text-muted-foreground", className)}>Loading chain time</span>;
  const text = now >= target ? `${formatDuration(now - target)} ago` : `in ${formatDuration(target - now)}`;
  return (
    <span className={className} title={`${formatDate(target, { time: true })} (chain time)`}>
      {showDate ? `${formatDate(target, { time: true })} (${text})` : text}
    </span>
  );
}
