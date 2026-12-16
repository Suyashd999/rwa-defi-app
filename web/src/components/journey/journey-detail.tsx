"use client";

import Link from "next/link";
import { Suspense, useMemo, type ReactNode } from "react";
import { ArrowLeft } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
import { StateMachine } from "./state-machine";
import { useTabParam } from "./use-tab-param";

const TABS = ["state-machine", "timeline", "next-steps", "provenance"] as const;
type DetailTab = (typeof TABS)[number];
const DEFAULT_TAB: DetailTab = "state-machine";
const TAB_CLASS = "group-data-horizontal/tabs:after:bottom-0";

/**
 * /journey/[id]: summary (title, status, parties) above four tabs: State machine (default), Timeline (stepper and full
 * events), Next steps (branch map) and Provenance (spec 6.6). The tab lives in `?tab=`.
 */
export function JourneyDetail({ idText }: { idText: string }) {
  const id = /^[1-9][0-9]{0,18}$/.test(idText) ? BigInt(idText) : undefined;
  const { isDeployed } = useOnboardingAddresses();
  if (!isDeployed) return <NotDeployedNotice />;
  if (id === undefined) return <EmptyState title="Application not found." description={<BackLink />} />;
  return <Detail id={id} />;
}

function BackLink() {
  return (
    <Link href="/journey" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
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
    <div className="space-y-6">
      <BackLink />
      <Card data-testid={`app-${app.id}`} className="@container">
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
            <div className="min-w-0 space-y-1">
              <CardTitle className="text-lg leading-7">
                {app.workOrderRef} · <span className="tabular-nums">{formatUsdc(app.faceAmount)}</span>
              </CardTitle>
              <CardDescription>
                Due {formatDate(app.dueDate, { time: true })} (chain time, <ChainCountdown target={app.dueDate} />) · revision {app.revision}
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {stage && <AppStageBadge stage={stage} />}
              <AppStateBadge state={app.state} stage={stage} />
              <DebtorStatusBadge status={app.debtorStatus} revision={app.revision} />
              {isExpirable(app, now) && <PastDueChip />}
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-x-6 gap-y-3 text-sm @lg:grid-cols-2 @3xl:grid-cols-4">
            <Row label="Issuer">
              {issuerLabel(ctx.issuer, app.issuer)} <AddressLabel address={app.issuer} />
            </Row>
            <Row label="Debtor">
              {app.debtorName} <AddressLabel address={app.debtor} />
            </Row>
            <Row label="Claimed by">{app.validator ? <AddressLabel address={app.validator} /> : <span className="text-muted-foreground">Unclaimed</span>}</Row>
            <Row label="Token">
              {app.token ? (
                <Link href={`/market?asset=${app.token}`} className="rounded-sm text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                  {tokenSymbolOf(app.id)} on Market
                </Link>
              ) : (
                <span className="text-muted-foreground">Not tokenized</span>
              )}
            </Row>
          </dl>
        </CardContent>
      </Card>

      {/* useSearchParams (the ?tab= URL sync) needs a Suspense boundary. */}
      <Suspense fallback={<Skeleton className="h-64 w-full" />}>
        <DetailTabs app={app} ctx={ctx} now={now} entries={entries} isLoading={isLoading} error={error} />
      </Suspense>
    </div>
  );
}

function DetailTabs({
  app,
  ctx,
  now,
  entries,
  isLoading,
  error,
}: {
  app: Application;
  ctx: GuardCtx;
  now: bigint | undefined;
  entries: ReturnType<typeof useApplicationTimeline>["entries"];
  isLoading: boolean;
  error: Error | null;
}) {
  const [tab, select] = useTabParam<DetailTab>(TABS, DEFAULT_TAB);

  return (
    <Tabs value={tab} onValueChange={(v) => select(String(v))}>
      <TabsList
        variant="line"
        aria-label="Journey sections"
        className="overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        <TabsTrigger value="state-machine" className={TAB_CLASS}>
          State machine
        </TabsTrigger>
        <TabsTrigger value="timeline" className={TAB_CLASS}>
          Timeline
        </TabsTrigger>
        <TabsTrigger value="next-steps" className={TAB_CLASS}>
          Next steps
        </TabsTrigger>
        <TabsTrigger value="provenance" className={TAB_CLASS}>
          Provenance
        </TabsTrigger>
      </TabsList>

      <TabsContent value="state-machine" className="pt-4">
        <Card id="state-machine" data-testid="state-machine-panel" className="scroll-mt-24">
          <CardHeader>
            <CardTitle>State machine</CardTitle>
            <CardDescription>
              Every state and branch of the work order lifecycle, where this one is now and which steps can come next. It updates by itself when the state changes.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <StateMachine app={app} ctx={ctx} now={now} history={{ entries, isLoading, error }} />
          </CardContent>
        </Card>
      </TabsContent>

      <TabsContent value="timeline" className="space-y-4 pt-4">
        <div className="rounded-lg bg-muted/50 px-3 py-3">
          {error ? (
            <p className="text-[13px] text-negative" role="alert">Could not load events: {error.message.split("\n")[0]}</p>
          ) : isLoading ? (
            <p className="text-[13px] text-muted-foreground">Loading journey events…</p>
          ) : (
            <JourneyStepper app={app} entries={entries} className="grid grid-cols-3 gap-x-3 gap-y-3 sm:grid-cols-5" />
          )}
        </div>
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
      </TabsContent>

      <TabsContent value="next-steps" className="pt-4">
        <BranchMap app={app} ctx={ctx} />
      </TabsContent>

      <TabsContent value="provenance" className="pt-4">
        <Provenance app={app} approvedAt={entries.find((e) => e.kind === "ApplicationApproved")?.timestamp} />
      </TabsContent>
    </Tabs>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-0.5">
      <dt className="text-xs leading-4 font-medium text-muted-foreground">{label}</dt>
      <dd className="flex flex-wrap items-center gap-1.5 text-sm">{children}</dd>
    </div>
  );
}

function Provenance({ app, approvedAt }: { app: Application; approvedAt: bigint | undefined }) {
  const r = app.risk;
  const riskRows: { label: string; value: string }[] = r
    ? [
        { label: "PD", value: formatBps(r.pdBps) },
        { label: "LGD", value: formatBps(r.lgdBps) },
        { label: "Discount rate", value: formatBps(r.discountRateBps) },
        { label: "Max LTV", value: formatBps(r.maxLtvBps) },
        { label: "Liquidation threshold", value: formatBps(r.liqThresholdBps) },
        { label: "Liquidation bonus", value: formatBps(r.liqBonusBps) },
      ]
    : [];
  return (
    <Card data-testid="provenance">
      <CardHeader>
        <CardTitle>Provenance</CardTitle>
        <CardDescription>Who vouched for this work order, with what evidence.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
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
          <div className="space-y-2 border-t pt-4">
            <p className="text-xs leading-4 font-medium text-muted-foreground">Approved risk parameters</p>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-[13px] sm:grid-cols-3">
              {riskRows.map((row) => (
                <div key={row.label} className="flex items-baseline justify-between gap-2">
                  <dt className="text-muted-foreground">{row.label}</dt>
                  <dd className="font-medium tabular-nums">{row.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
        {app.debtorCheck && (
          <div className="space-y-2 border-t pt-4">
            <p className="text-xs leading-4 font-medium text-muted-foreground">Debtor identity check (validator note, public on chain)</p>
            <p className="rounded-lg bg-muted px-3 py-2 text-[13px] leading-[18px] whitespace-pre-wrap">{app.debtorCheck}</p>
          </div>
        )}
        <div className="space-y-2 border-t pt-4">
          <p className="text-xs leading-4 font-medium text-muted-foreground">Prior applications with the same document or reference</p>
          <ApplicationHistory app={app} />
        </div>
      </CardContent>
    </Card>
  );
}
