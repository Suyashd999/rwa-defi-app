"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { Card } from "@/components/ui/card";
import { AppStageBadge, AppStateBadge, DebtorStatusBadge } from "@/components/onboarding-shared";
import { useChainTime } from "@/hooks/use-chain-time";
import { formatDate, formatUsdc } from "@/lib/format";
import { OPEN_STATES, displayStage, issuerLabel, tokenSymbolOf, type Application } from "@/lib/onboarding";
import type { GuardCtx } from "@/lib/onboarding-guards";

/**
 * One application as a compact row: id, work order, token, parties, amount, due date and the latest status only.
 * The stepper, events, next actors and state machine live on the detail page (/journey/<id>), opened from this row.
 */
export function ApplicationJourneyCard({ app, ctx }: { app: Application; ctx: GuardCtx | undefined }) {
  const { now } = useChainTime();
  const stage = now === undefined ? undefined : displayStage(app, ctx?.token?.status, now);
  // The debtor chip appears only when the debtor's answer is outstanding or disputed.
  const debtorNeedsAttention = app.debtorStatus === "Disputed" || (app.debtorStatus === "Pending" && OPEN_STATES.includes(app.state));

  return (
    <Card
      data-testid={`app-${app.id}`}
      className="relative gap-0 py-0 transition-colors duration-150 focus-within:ring-2 focus-within:ring-ring hover:bg-muted/40"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-4 py-3.5 sm:px-5">
        <div className="min-w-0 space-y-0.5">
          <h3 className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-base leading-6 font-semibold">
            <Link
              href={`/journey/${app.id}`}
              className="rounded-sm outline-none after:absolute after:inset-0 after:content-[''] hover:underline"
              aria-label={`Open application #${app.id.toString()} ${app.workOrderRef}`}
            >
              #{app.id.toString()} {app.workOrderRef}
            </Link>
            {app.token && <span className="text-[13px] font-normal text-muted-foreground">{tokenSymbolOf(app.id)}</span>}
          </h3>
          <p className="text-[13px] leading-[18px] text-muted-foreground">
            {issuerLabel(ctx?.issuer, app.issuer)} → {app.debtorName}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <div className="text-[13px] leading-[18px] sm:text-right">
            <p className="font-medium text-foreground tabular-nums">{formatUsdc(app.faceAmount)}</p>
            <p className="text-muted-foreground">due {formatDate(app.dueDate)}</p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {stage && <AppStageBadge stage={stage} />}
            {/* Raw on-chain state: the single visible chip is the stage; the state stays in the DOM (test hook, screen readers) and shows only while chain time loads. */}
            <AppStateBadge state={app.state} stage={stage} className={stage ? "sr-only" : undefined} />
            {debtorNeedsAttention && <DebtorStatusBadge status={app.debtorStatus} revision={app.revision} />}
          </div>
          <span className="inline-flex items-center gap-1 text-sm font-medium text-primary" aria-hidden>
            Open <ArrowRight className="size-3.5" />
          </span>
        </div>
      </div>
    </Card>
  );
}
