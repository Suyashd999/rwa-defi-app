"use client";

import { useMemo } from "react";
import Link from "next/link";
import { TriangleAlert } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { useApplicationHistory } from "@/hooks/use-onboarding";
import { usePriorOutcomes, type PriorOutcome } from "@/hooks/use-onboarding-events";
import { shortAddr } from "@/lib/format";
import { APP_STATE_LABELS, type Application } from "@/lib/onboarding";

const OUTCOME: Record<string, string> = {
  ApplicationRejected: "Rejected",
  ApplicationWithdrawn: "Withdrawn",
  ApplicationCancelled: "Cancelled",
  ApplicationExpired: "Expired",
};

/** "Same document as #3: Rejected by 0x9965…: Debtor signature missing" (spec 2.2 / 6.4). */
export function priorText(kind: "document" | "reference", prior: Application, o: PriorOutcome | undefined): string {
  const head = `Same ${kind} as #${prior.id}`;
  const ev = o?.eventName ? OUTCOME[o.eventName] : undefined;
  if (!ev) return `${head}: ${APP_STATE_LABELS[prior.state]}`;
  if (ev === "Withdrawn") return `${head}: Withdrawn while ${o?.stateBefore ?? "Submitted"}`;
  const by = o?.actor ? ` by ${shortAddr(o.actor)}` : "";
  return `${head}: ${ev}${by}${o?.reason ? `: ${o.reason}` : ""}`;
}

/** True for outcomes that suggest re-shopping: Rejected, Withdrawn while InReview, Cancelled. */
export function isReshoppingSignal(prior: Application, o: PriorOutcome | undefined): boolean {
  if (prior.state === "Rejected" || prior.state === "Cancelled") return true;
  return prior.state === "Withdrawn" && o?.stateBefore === "InReview";
}

/** Prior applications that used the same document or reference, with their outcome and a re-shopping banner. */
export function ApplicationHistory({ app }: { app: Application }) {
  const { docHistory, refHistory, isLoading } = useApplicationHistory(app);
  const ids = useMemo(() => [...new Set([...docHistory, ...refHistory].map((a) => a.id))], [docHistory, refHistory]);
  const { outcomes, isLoading: oLoading } = usePriorOutcomes(ids);

  if (isLoading || oLoading) return <p className="text-sm text-muted-foreground">Loading document and reference history…</p>;
  const rows = [
    ...docHistory.map((p) => ({ kind: "document" as const, p })),
    ...refHistory.map((p) => ({ kind: "reference" as const, p })),
  ];
  if (rows.length === 0) return <p className="text-sm text-muted-foreground" data-testid="history-empty">No prior applications used this document or reference.</p>;
  const reshopping = rows.some((r) => isReshoppingSignal(r.p, outcomes.get(r.p.id)));

  return (
    <div className="grid gap-2" data-testid="application-history">
      {reshopping && (
        <Alert className="border-amber-500/40 text-amber-400">
          <TriangleAlert />
          <AlertTitle>Possible re-shopping</AlertTitle>
          <AlertDescription>This document or reference was rejected, cancelled or withdrawn during review before. Review the history below.</AlertDescription>
        </Alert>
      )}
      <ul className="grid gap-1 text-sm">
        {rows.map((r) => (
          <li key={`${r.kind}-${r.p.id}`}>
            <Link href={`/journey/${r.p.id}`} className="hover:underline">
              {priorText(r.kind, r.p, outcomes.get(r.p.id))}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
