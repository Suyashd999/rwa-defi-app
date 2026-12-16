"use client";

import { Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { TriangleAlert } from "lucide-react";
import { useAccount } from "wagmi";

import { ConnectGate } from "@/components/connect-gate";
import { AddressLabel, EmptyState, NotDeployedNotice } from "@/components/onboarding-shared";
import { PageHeader } from "@/components/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ExpandableTable } from "@/components/ui/expandable-table";
import { Skeleton } from "@/components/ui/skeleton";
import { TableHead } from "@/components/ui/table";
import { useChainNowTicking } from "@/hooks/use-chain-time";
import { useApplications, useBaseGuardCtx, useGuardCtxMap, useOnboardingAddresses } from "@/hooks/use-onboarding";
import { formatDate, formatUsdc } from "@/lib/format";
import type { Application } from "@/lib/onboarding";
import { cn } from "@/lib/utils";

import { needsDebtorAction } from "./logic";
import { WorkOrderRow, WorkOrderRowSkeleton } from "./work-order-card";

const PAGE_TITLE = "Debtor";

/**
 * /debtor (spec 6.5): every work order whose debtor is the connected wallet, newest first. `?app=<id>` focuses
 * one row. `useSearchParams` is inside a Suspense boundary (Next 15 static rendering).
 */
export function DebtorView() {
  return (
    <div className="space-y-8">
      <PageHeader
        title={PAGE_TITLE}
        description="Work orders that name your wallet as the company that owes the money. Confirm or dispute the exact terms, then pay the face amount on or after the due date. All dates use chain time."
        actions={
          // Plain in-page anchor, shown only while the "Needs your response" group is rendered (pure CSS, no state).
          <a
            href="#needs-response"
            className={cn(buttonVariants({ size: "sm" }), "hidden [body:has(#needs-response)_&]:inline-flex")}
          >
            Respond
          </a>
        }
      />
      <ConnectGate message="Connect the debtor company's wallet to see the work orders that name it.">
        <Suspense fallback={<Skeleton className="h-64 w-full" />}>
          <DebtorWithParams />
        </Suspense>
      </ConnectGate>
    </div>
  );
}

function DebtorWithParams() {
  const params = useSearchParams();
  const raw = params.get("app");
  const focusId = raw && /^\d{1,30}$/.test(raw) ? BigInt(raw) : undefined;
  return <DebtorBody focusId={focusId} />;
}

function DebtorBody({ focusId }: { focusId: bigint | undefined }) {
  const { address } = useAccount();
  const { isDeployed } = useOnboardingAddresses();
  const { applications, isLoading, error, refetch } = useApplications(address ? { debtor: address } : undefined);
  // useApplications without a filter would return everything: only use it once the wallet is known.
  const mine = useMemo(() => (address ? applications : []), [address, applications]);
  const ctxById = useGuardCtxMap(mine);
  const ticking = useChainNowTicking();
  const [filter, setFilter] = useState<"all" | "action">("all");

  const base = useBaseGuardCtx();
  const anyCtx = base.loading ? undefined : base;
  const actionIds = new Set(
    mine.filter((a) => needsDebtorAction(a, ctxById.get(a.id)?.token, ctxById.get(a.id)?.now)).map((a) => a.id),
  );
  const shown = filter === "action" ? mine.filter((a) => actionIds.has(a.id)) : mine;

  const focusLoaded = focusId !== undefined && mine.some((a) => a.id === focusId);
  useEffect(() => {
    if (!focusLoaded || focusId === undefined) return;
    document.getElementById(`app-${focusId.toString()}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [focusLoaded, focusId]);

  if (!isDeployed) return <NotDeployedNotice />;

  // Rank the work orders by what the debtor has to do: respond (confirm / dispute / reconcile), pay, wait, or nothing (closed).
  const sectionOf = (app: Application): Section => {
    const c = ctxById.get(app.id);
    const open = app.state === "Submitted" || app.state === "InReview";
    if (open && app.debtorStatus === "Pending") return "respond";
    if (app.state === "Tokenized") {
      if (c?.token?.status === 3) return "respond";
      return c?.token?.status === 2 ? "closed" : "pay";
    }
    if (open || app.state === "ChangesRequested" || app.state === "Approved") return "review";
    return "closed";
  };
  const grouped: Record<Section, Application[]> = { respond: [], pay: [], review: [], closed: [] };
  for (const app of shown) grouped[sectionOf(app)].push(app);
  const respondCount = mine.filter((a) => actionIds.has(a.id) && sectionOf(a) === "respond").length;
  const payCount = mine.filter((a) => actionIds.has(a.id) && sectionOf(a) === "pay").length;

  const kycBlocked = !!anyCtx && !anyCtx.kycVerified;
  const paused = !!anyCtx?.paused;

  const renderRow = (app: Application) => {
    const ctx = ctxById.get(app.id);
    if (!ctx) return <WorkOrderRowSkeleton key={app.id.toString()} />;
    return (
      <WorkOrderRow
        key={app.id.toString()}
        app={app}
        ctx={ctx}
        highlighted={focusId === app.id}
        onChanged={refetch}
      />
    );
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-lg bg-muted px-4 py-2.5 text-sm">
        <span className="flex items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">Acting as</span>
          <AddressLabel address={address} />
        </span>
        <span className="flex items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">KYC</span>
          {anyCtx === undefined ? (
            <span className="text-muted-foreground">—</span>
          ) : anyCtx.kycVerified ? (
            <Badge variant="positive">Verified</Badge>
          ) : (
            <Badge variant="caution">Not verified</Badge>
          )}
        </span>
        <span className="flex items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">USDC</span>
          <span className="tabular-nums">{formatUsdc(anyCtx?.usdcBalance)}</span>
        </span>
        <span className="flex items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">Chain time</span>
          <span className="tabular-nums">{ticking !== undefined ? formatDate(ticking, { time: true }) : "Loading chain time"}</span>
        </span>
      </div>

      {(respondCount > 0 || payCount > 0 || kycBlocked || paused) && (
        <Alert variant="caution">
          <TriangleAlert />
          <AlertTitle>
            {respondCount > 0 || payCount > 0
              ? [
                  respondCount > 0 ? `${respondCount} ${respondCount === 1 ? "work order needs" : "work orders need"} your response` : null,
                  payCount > 0 ? `${payCount} ${payCount === 1 ? "payment is" : "payments are"} due` : null,
                ]
                  .filter(Boolean)
                  .join(" and ")
              : "Confirming is currently blocked"}
          </AlertTitle>
          <AlertDescription>
              {(respondCount > 0 || payCount > 0) && (
                <p>
                  {respondCount > 0 && "Confirm or dispute the exact terms below. "}
                  {payCount > 0 && "Pay the face amount to settle the token."}
                </p>
              )}
              {kycBlocked && (
                <p>
                  Confirming a work order requires a verified wallet.{" "}
                  <Link href="/onboarding" className="underline underline-offset-2">
                    Verify on the Onboarding tab
                  </Link>
                  . Disputing and paying do not.
                </p>
              )}
              {paused && <p>Onboarding is paused by the platform admin. Confirming is blocked; disputing and paying still work.</p>}
          </AlertDescription>
        </Alert>
      )}

      {isLoading && mine.length === 0 ? (
        <Skeleton className="h-64 w-full" />
      ) : error && mine.length === 0 ? (
        <p className="text-sm text-negative" role="alert">
          Could not load work orders: {error.message.split("\n")[0]}{" "}
          <Button size="xs" variant="outline" onClick={refetch}>
            Retry
          </Button>
        </p>
      ) : mine.length === 0 ? (
        <EmptyState
          title="No work orders name this wallet as debtor"
          description="When an issuer submits a work order that your company owes, it appears here for you to confirm or dispute, and later to pay. Switch to the debtor company's wallet if you expected one."
          action={
            <Link href="/journey" className="text-sm text-primary hover:underline">
              Open the journey overview
            </Link>
          }
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter work orders">
            <Button size="sm" variant={filter === "all" ? "secondary" : "ghost"} aria-pressed={filter === "all"} onClick={() => setFilter("all")}>
              All ({mine.length})
            </Button>
            <Button size="sm" variant={filter === "action" ? "secondary" : "ghost"} aria-pressed={filter === "action"} onClick={() => setFilter("action")}>
              Action needed ({actionIds.size})
            </Button>
          </div>
          {shown.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Nothing needs your action right now.</p>
          ) : (
            <div className="space-y-8">
              <WorkOrderGroup id="needs-response" title="Needs your response" hint="Confirm or dispute the exact terms of the current revision." apps={grouped.respond} render={renderRow} />
              <WorkOrderGroup id="upcoming-payments" title="Upcoming payments" hint="Tokenized work orders you pay on or after the due date." apps={grouped.pay} render={renderRow} />
              <WorkOrderGroup id="in-review" title="In review" hint="Waiting on the validation desk or the issuer." apps={grouped.review} render={renderRow} />
              <WorkOrderGroup id="closed-history" title="Closed" hint="Paid, rejected, withdrawn, expired or defaulted." apps={grouped.closed} render={renderRow} quiet />
            </div>
          )}
        </>
      )}
    </div>
  );
}

type Section = "respond" | "pay" | "review" | "closed";

function WorkOrderGroup({
  id, title, hint, apps, render, quiet,
}: {
  id: string;
  title: string;
  hint: string;
  apps: Application[];
  render: (app: Application) => ReactNode;
  quiet?: boolean;
}) {
  if (apps.length === 0) return null;
  return (
    <section className="space-y-3" aria-labelledby={id}>
      <div className="space-y-0.5">
        <h2 id={id} className={quiet ? "text-sm leading-5 font-semibold text-muted-foreground" : "text-base leading-6 font-semibold"}>
          {title} <span className="font-normal text-muted-foreground tabular-nums">({apps.length})</span>
        </h2>
        <p className="text-[13px] leading-[18px] text-muted-foreground">{hint}</p>
      </div>
      <Card size="sm" className="gap-0 py-0">
        <CardContent className="px-0 [&_td:first-child]:pl-(--card-spacing) [&_td:last-child]:pr-(--card-spacing) [&_th:first-child]:pl-(--card-spacing) [&_th:last-child]:pr-(--card-spacing)">
          <ExpandableTable
            aria-label={title}
            header={
              <>
                <TableHead>Work order</TableHead>
                <TableHead>Issuer</TableHead>
                <TableHead className="text-right">Amount owed</TableHead>
                <TableHead>Due (chain time)</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right"><span className="sr-only">Actions</span></TableHead>
              </>
            }
          >
            {apps.map((a) => render(a))}
          </ExpandableTable>
        </CardContent>
      </Card>
    </section>
  );
}
