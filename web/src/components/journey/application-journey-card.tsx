"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  AddressLabel,
  AppStageBadge,
  AppStateBadge,
  ApplicationTimeline,
  ChainCountdown,
  DebtorStatusBadge,
  JourneyStepper,
  PastDueChip,
} from "@/components/onboarding-shared";
import { useChainTime } from "@/hooks/use-chain-time";
import { useApplicationTimeline } from "@/hooks/use-onboarding-events";
import { formatDate, formatUsdc } from "@/lib/format";
import { displayStage, isExpirable, issuerLabel, tokenSymbolOf, type Application } from "@/lib/onboarding";
import { allTransitions, type GuardCtx } from "@/lib/onboarding-guards";
import { cn } from "@/lib/utils";

import { actorSummary } from "./journey-logic";

/** One application as a visual state timeline: stage, stepper with branches, who did what and who can move it next. */
export function ApplicationJourneyCard({ app, ctx }: { app: Application; ctx: GuardCtx | undefined }) {
  const { now } = useChainTime();
  const { entries, isLoading, error } = useApplicationTimeline(app.id);
  const stage = now === undefined ? undefined : displayStage(app, ctx?.token?.status, now);
  const transitions = ctx ? allTransitions(app, ctx) : [];
  const next = actorSummary(transitions);
  const mine = new Set(transitions.filter((t) => t.guard.ok).map((t) => t.label));

  return (
    <Card data-testid={`app-${app.id}`}>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <CardTitle className="flex flex-wrap items-center gap-2">
              <Link href={`/journey/${app.id}`} className="hover:underline">
                #{app.id.toString()} {app.workOrderRef}
              </Link>
              {app.token && <span className="text-xs font-normal text-muted-foreground">{tokenSymbolOf(app.id)}</span>}
            </CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">
              {issuerLabel(ctx?.issuer, app.issuer)} → owed by {app.debtorName} · {formatUsdc(app.faceAmount)} · due{" "}
              {formatDate(app.dueDate, { time: true })} (<ChainCountdown target={app.dueDate} />)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {stage && <AppStageBadge stage={stage} />}
            <AppStateBadge state={app.state} />
            <DebtorStatusBadge status={app.debtorStatus} revision={app.revision} />
            {isExpirable(app, now) && <PastDueChip />}
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1">Issuer <AddressLabel address={app.issuer} /></span>
          <span className="inline-flex items-center gap-1">Debtor <AddressLabel address={app.debtor} /></span>
          {(app.validator ?? app.approvedBy) && (
            <span className="inline-flex items-center gap-1">Validator <AddressLabel address={app.validator ?? app.approvedBy} /></span>
          )}
        </div>

        {error ? (
          <p className="text-xs text-red-400" role="alert">Could not load events: {error.message.split("\n")[0]}</p>
        ) : isLoading ? (
          <p className="text-xs text-muted-foreground">Loading journey events…</p>
        ) : (
          <JourneyStepper app={app} entries={entries} className="overflow-x-auto" />
        )}

        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Latest events</h3>
            {!isLoading && !error && <ApplicationTimeline entries={entries} compact />}
          </div>
          <div className="space-y-2">
            <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Who can move it next</h3>
            {next.length === 0 ? (
              <p className="text-xs text-muted-foreground">Final state: no further transitions.</p>
            ) : (
              <ul className="grid gap-1 text-xs">
                {next.map((n) => (
                  <li key={n.actor}>
                    <span className="font-medium">{n.label}:</span>{" "}
                    {n.actions.map((a, i) => (
                      <span key={a}>
                        <span className={cn(mine.has(a) ? "text-emerald-400" : "text-muted-foreground")}>
                          {a}
                          {mine.has(a) && " (you)"}
                        </span>
                        {i < n.actions.length - 1 && " / "}
                      </span>
                    ))}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <Link href={`/journey/${app.id}`} className="inline-flex items-center gap-1 text-sm text-emerald-400 hover:underline">
          Full timeline and branch map <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      </CardContent>
    </Card>
  );
}
