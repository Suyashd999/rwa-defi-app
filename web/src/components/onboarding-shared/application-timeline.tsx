"use client";

import { Check } from "lucide-react";

import { useChainTime } from "@/hooks/use-chain-time";
import { useDeployment } from "@/hooks/use-deployment";
import type { TimelineEntry } from "@/hooks/use-onboarding-events";
import { explorerTxUrl } from "@/lib/explorer";
import { formatDate, shortAddr, shortHash } from "@/lib/format";
import type { Application } from "@/lib/onboarding";
import { cn } from "@/lib/utils";

const DOT: Record<TimelineEntry["tone"], string> = {
  neutral: "bg-muted-foreground",
  good: "bg-emerald-400",
  warn: "bg-amber-400",
  bad: "bg-red-400",
};

/** Chronological journey entries: action, actor persona, note, chain time, tx link. `compact` shows the last 3. */
export function ApplicationTimeline({ entries, compact, className }: { entries: TimelineEntry[]; compact?: boolean; className?: string }) {
  const { chainId } = useDeployment();
  const list = compact ? entries.slice(-3) : entries;
  if (list.length === 0) return <p className={cn("text-sm text-muted-foreground", className)}>No events yet.</p>;
  return (
    <ol className={cn("grid gap-3", className)} data-testid="timeline">
      {list.map((e) => {
        const url = explorerTxUrl(chainId, e.txHash);
        return (
          <li key={e.key} className="flex gap-3">
            <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", DOT[e.tone])} aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="text-sm">{e.label}</p>
              {e.note && <p className="mt-0.5 rounded bg-muted/50 px-2 py-1 text-xs whitespace-pre-wrap">{e.note}</p>}
              <p className="mt-0.5 text-xs text-muted-foreground">
                {e.actorPersona ?? shortAddr(e.actor)}
                {e.actorPersona && <span className="font-mono"> ({shortAddr(e.actor)})</span>}
                {" · "}
                {e.timestamp ? `${formatDate(e.timestamp, { time: true })} (chain time)` : `block ${e.blockNumber}`}
                {" · "}
                {url ? (
                  <a href={url} target="_blank" rel="noopener noreferrer" className="font-mono hover:underline">{shortHash(e.txHash)}</a>
                ) : (
                  <span className="font-mono" title={e.txHash}>tx {shortHash(e.txHash)}</span>
                )}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

const STEPS = ["Submitted", "Debtor confirmed", "In review", "Approved", "Tokenized", "Listed", "Sold", "Borrowed against", "Due", "Repaid"] as const;
type Step = (typeof STEPS)[number];

const STEP_OF: Partial<Record<string, Step>> = {
  ApplicationSubmitted: "Submitted",
  DebtorConfirmed: "Debtor confirmed",
  ReviewClaimed: "In review",
  ApplicationApproved: "Approved",
  ApplicationTokenized: "Tokenized",
  Listed: "Listed",
  Filled: "Sold",
  Borrowed: "Borrowed against",
  OrderPaid: "Repaid",
  OrderSettledExternally: "Repaid",
};

/** Branch outcomes shown off the step where they happened. */
function branchOf(e: TimelineEntry): { label: string; tone: "warn" | "bad" } | undefined {
  switch (e.kind) {
    case "ChangesRequested": return { label: "Changes requested", tone: "warn" };
    case "DebtorDisputed": return { label: "Disputed", tone: "bad" };
    case "ApplicationRejected": return { label: "Rejected", tone: "bad" };
    case "ApplicationWithdrawn": return { label: "Withdrawn", tone: "warn" };
    case "ApplicationCancelled": return { label: "Cancelled", tone: "bad" };
    case "ApplicationExpired": return { label: "Expired", tone: "warn" };
    case "ApplicationWrittenOff": return { label: "Written off", tone: "bad" };
    case "Liquidated": return { label: "Liquidated", tone: "bad" };
    case "StatusChanged":
      if (e.label.startsWith("Entered grace")) return { label: "Grace", tone: "warn" };
      if (e.label === "Defaulted") return { label: "Defaulted", tone: "bad" };
      return undefined;
    default: return undefined;
  }
}

const TERMINAL = new Set(["Rejected", "Withdrawn", "Cancelled", "Expired", "Repaid", "WrittenOff"]);

/**
 * Horizontal stepper Submitted -> ... -> Repaid. Reached steps are emerald with chain time, the current step
 * pulses, branch outcomes (Changes requested, Disputed, Rejected, ..., Liquidated) hang off the step where they
 * happened. "Due" is reached from chain time once the due date passes.
 */
export function JourneyStepper({ app, entries, className }: { app: Application; entries: TimelineEntry[]; className?: string }) {
  const { now } = useChainTime();
  const reached = new Map<Step, bigint | undefined>();
  const branches = new Map<number, { label: string; tone: "warn" | "bad"; key: string }[]>();
  let last = -1;
  for (const e of entries) {
    const step = STEP_OF[e.kind];
    if (step && !reached.has(step)) {
      reached.set(step, e.timestamp);
      last = Math.max(last, STEPS.indexOf(step));
    }
    // A resubmission restarts debtor confirmation and review.
    if (e.kind === "ApplicationResubmitted") {
      reached.delete("Debtor confirmed");
      reached.delete("In review");
    }
    const b = branchOf(e);
    if (b) {
      const at = Math.max(last, 0);
      branches.set(at, [...(branches.get(at) ?? []), { ...b, key: e.key }]);
    }
  }
  const tokenized = app.state === "Tokenized" || app.state === "Repaid" || app.state === "WrittenOff";
  if (tokenized && now !== undefined && now >= app.dueDate) reached.set("Due", app.dueDate);
  const terminal = TERMINAL.has(app.state);
  const currentIdx = terminal ? -1 : STEPS.findIndex((s) => !reached.has(s));

  return (
    <ol className={cn("flex flex-wrap items-start gap-x-1 gap-y-3", className)} aria-label="Journey" data-testid="journey-stepper">
      {STEPS.map((s, i) => {
        const done = reached.has(s);
        const ts = reached.get(s);
        const current = i === currentIdx;
        return (
          <li key={s} className="flex min-w-24 flex-col items-start gap-1">
            <div className="flex items-center gap-1">
              <span
                className={cn(
                  "flex size-5 items-center justify-center rounded-full border text-[10px]",
                  done ? "border-emerald-400 bg-emerald-500/20 text-emerald-400" : "border-border text-muted-foreground",
                  current && "animate-pulse border-emerald-400",
                )}
                aria-current={current ? "step" : undefined}
              >
                {done ? <Check className="size-3" /> : i + 1}
              </span>
              <span className={cn("text-xs", done ? "text-foreground" : "text-muted-foreground")}>{s}</span>
            </div>
            {ts !== undefined && <span className="pl-6 text-[10px] text-muted-foreground">{formatDate(ts, { time: true })}</span>}
            {(branches.get(i) ?? []).map((b) => (
              <span key={b.key} className={cn("ml-6 rounded px-1.5 text-[10px]", b.tone === "bad" ? "bg-red-500/15 text-red-400" : "bg-amber-500/15 text-amber-400")}>
                {b.label}
              </span>
            ))}
          </li>
        );
      })}
    </ol>
  );
}
