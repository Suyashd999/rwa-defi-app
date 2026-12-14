"use client";

import Link from "next/link";
import { useMemo, type ReactNode } from "react";
import { ArrowLeft } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AddressLabel,
  AppStageBadge,
  AppStateBadge,
  ApplicationHistory,
  ApplicationTimeline,
  ChainCountdown,
  DebtorStatusBadge,
  DocumentLink,
  EmptyState,
  JourneyStepper,
  KycSourceBadge,
  NotDeployedNotice,
  PastDueChip,
} from "@/components/onboarding-shared";
import { useChainTime } from "@/hooks/use-chain-time";
import { useApplication, useGuardCtx, useOnboardingAddresses } from "@/hooks/use-onboarding";
import { useApplicationTimeline, useDisputeReason } from "@/hooks/use-onboarding-events";
import { formatBps, formatDate, formatUsdc } from "@/lib/format";
import { displayStage, isExpirable, issuerLabel, tokenSymbolOf, type Application } from "@/lib/onboarding";
import type { GuardCtx } from "@/lib/onboarding-guards";

import { BranchMap } from "./branch-map";

/** /journey/[id]: header, stepper, full timeline, branch map and provenance (spec 6.6). */
export function JourneyDetail({ idText }: { idText: string }) {
  const id = /^[1-9][0-9]{0,18}$/.test(idText) ? BigInt(idText) : undefined;
  const { isDeployed } = useOnboardingAddresses();
  if (!isDeployed) return <NotDeployedNotice />;
  if (id === undefined) return <EmptyState title="Application not found." description={<BackLink />} />;
  return <Detail id={id} />;
}

function BackLink() {
  return (
    <Link href="/journey" className="inline-flex items-center gap-1 text-sm text-emerald-400 hover:underline">
      <ArrowLeft className="size-3.5" aria-hidden /> All applications
    </Link>
  );
}

function Detail({ id }: { id: bigint }) {
  const { application: app, isLoading, error } = useApplication(id);
  if (isLoading) return <Skeleton className="h-64 w-full" />;
  if (!app)
    return (
      <EmptyState
        title="Application not found."
        description={
          <>
            {error ? <p className="mb-2">{error.message.includes("unknown application") ? "No application with this id on this network." : error.message.split("\n")[0]}</p> : null}
            <BackLink />
          </>
        }
      />
    );
  return <Loaded app={app} />;
}

function Loaded({ app }: { app: Application }) {
  const { now } = useChainTime();
  const baseCtx = useGuardCtx(app);
  const disputeReason = useDisputeReason(app);
  const ctx = useMemo<GuardCtx>(() => ({ ...baseCtx, disputeReason }), [baseCtx, disputeReason]);
  const { entries, isLoading, error } = useApplicationTimeline(app.id);
  const stage = now === undefined ? undefined : displayStage(app, ctx.token?.status, now);

  return (
    <div className="space-y-4">
      <BackLink />
      <Card data-testid={`app-${app.id}`}>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 space-y-1">
              <CardTitle>
                {app.workOrderRef} · {formatUsdc(app.faceAmount)}
              </CardTitle>
              <CardDescription>
                Due {formatDate(app.dueDate, { time: true })} (chain time, <ChainCountdown target={app.dueDate} />) · revision {app.revision}
              </CardDescription>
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
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <Row label="Issuer">
              {issuerLabel(ctx.issuer, app.issuer)} <AddressLabel address={app.issuer} />
            </Row>
            <Row label="Debtor">
              {app.debtorName} <AddressLabel address={app.debtor} />
            </Row>
            <Row label="Claimed by">{app.validator ? <AddressLabel address={app.validator} /> : <span className="text-muted-foreground">Unclaimed</span>}</Row>
            <Row label="Token">
              {app.token ? (
                <Link href={`/market?asset=${app.token}`} className="text-emerald-400 hover:underline">
                  {tokenSymbolOf(app.id)} on Market
                </Link>
              ) : (
                <span className="text-muted-foreground">Not tokenized</span>
              )}
            </Row>
          </dl>
          {error ? (
            <p className="text-xs text-red-400" role="alert">Could not load events: {error.message.split("\n")[0]}</p>
          ) : isLoading ? (
            <p className="text-xs text-muted-foreground">Loading journey events…</p>
          ) : (
            <JourneyStepper app={app} entries={entries} className="overflow-x-auto" />
          )}
        </CardContent>
      </Card>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Full timeline</CardTitle>
            <CardDescription>Onboarding, token, market and vault events with actor, note and chain time.</CardDescription>
          </CardHeader>
          <CardContent>
            {error ? (
              <Alert variant="destructive">
                <AlertDescription>Could not load events: {error.message.split("\n")[0]}</AlertDescription>
              </Alert>
            ) : isLoading ? (
              <Skeleton className="h-40 w-full" />
            ) : (
              <ApplicationTimeline entries={entries} />
            )}
          </CardContent>
        </Card>
        <div className="space-y-4">
          <BranchMap app={app} ctx={ctx} />
          <Provenance app={app} approvedAt={entries.find((e) => e.kind === "ApplicationApproved")?.timestamp} />
        </div>
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="flex flex-wrap items-center gap-1.5">{children}</dd>
    </div>
  );
}

function Provenance({ app, approvedAt }: { app: Application; approvedAt: bigint | undefined }) {
  const r = app.risk;
  return (
    <Card data-testid="provenance">
      <CardHeader>
        <CardTitle>Provenance</CardTitle>
        <CardDescription>Who vouched for this work order, with what evidence.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <dl className="grid gap-2 sm:grid-cols-2">
          <Row label="Issuer"><AddressLabel address={app.issuer} /></Row>
          <Row label="Debtor"><AddressLabel address={app.debtor} /></Row>
          <Row label="Debtor KYC source"><KycSourceBadge address={app.debtor} /></Row>
          <Row label="Approving validator">
            {app.approvedBy ? <AddressLabel address={app.approvedBy} /> : <span className="text-muted-foreground">Not approved</span>}
          </Row>
          <Row label="Approval date">
            {approvedAt !== undefined ? `${formatDate(approvedAt, { time: true })} (chain time)` : <span className="text-muted-foreground">—</span>}
          </Row>
          <Row label="Document">
            <DocumentLink hash={app.documentHash} showVerify />
          </Row>
        </dl>
        {r && (
          <div className="space-y-1">
            <p className="text-xs text-muted-foreground">Approved risk parameters</p>
            <p className="text-xs tabular-nums">
              PD {formatBps(r.pdBps)} · LGD {formatBps(r.lgdBps)} · discount rate {formatBps(r.discountRateBps)} · max LTV{" "}
              {formatBps(r.maxLtvBps)} · liquidation threshold {formatBps(r.liqThresholdBps)} · bonus {formatBps(r.liqBonusBps)}
            </p>
          </div>
        )}
        {app.debtorCheck && (
          <div className="space-y-1">
            <p className="text-xs text-muted-foreground">Debtor identity check (validator note, public on chain)</p>
            <p className="rounded bg-muted/50 px-2 py-1 text-xs whitespace-pre-wrap">{app.debtorCheck}</p>
          </div>
        )}
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">Prior applications with the same document or reference</p>
          <ApplicationHistory app={app} />
        </div>
      </CardContent>
    </Card>
  );
}
