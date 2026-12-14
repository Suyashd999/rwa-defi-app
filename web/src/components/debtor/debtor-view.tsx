"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { TriangleAlert } from "lucide-react";
import { useAccount } from "wagmi";

import { ConnectGate } from "@/components/connect-gate";
import { AddressLabel, EmptyState, NotDeployedNotice } from "@/components/onboarding-shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useChainNowTicking } from "@/hooks/use-chain-time";
import { useApplications, useBaseGuardCtx, useGuardCtxMap, useOnboardingAddresses } from "@/hooks/use-onboarding";
import { formatDate, formatUsdc } from "@/lib/format";

import { needsDebtorAction } from "./logic";
import { WorkOrderCard } from "./work-order-card";

const PAGE_TITLE = "Debtor";

/**
 * /debtor (spec 6.5): every work order whose debtor is the connected wallet, newest first. `?app=<id>` focuses
 * one card. `useSearchParams` is inside a Suspense boundary (Next 15 static rendering).
 */
export function DebtorView() {
  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{PAGE_TITLE}</h1>
        <p className="text-sm text-muted-foreground">
          Work orders that name your wallet as the company that owes the money. Confirm or dispute the exact terms,
          then pay the face amount on or after the due date. All dates use chain time.
        </p>
      </header>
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

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          <span className="flex items-center gap-2">
            <span className="text-muted-foreground">Acting as</span>
            <AddressLabel address={address} />
          </span>
          <span>
            <span className="text-muted-foreground">KYC </span>
            {anyCtx === undefined ? (
              <span className="text-muted-foreground">—</span>
            ) : anyCtx.kycVerified ? (
              <Badge className="bg-emerald-500/15 text-emerald-400">Verified</Badge>
            ) : (
              <Badge className="bg-amber-500/15 text-amber-400">Not verified</Badge>
            )}
          </span>
          <span>
            <span className="text-muted-foreground">USDC </span>
            <span className="tabular-nums">{formatUsdc(anyCtx?.usdcBalance)}</span>
          </span>
          <span>
            <span className="text-muted-foreground">Chain time </span>
            <span className="tabular-nums">{ticking !== undefined ? formatDate(ticking, { time: true }) : "Loading chain time"}</span>
          </span>
        </CardContent>
      </Card>

      {anyCtx && !anyCtx.kycVerified && (
        <p className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-300" role="status">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            Confirming a work order requires a verified wallet.{" "}
            <Link href="/onboarding" className="underline underline-offset-2">
              Verify on the Onboarding tab
            </Link>
            . Disputing and paying do not.
          </span>
        </p>
      )}
      {anyCtx?.paused && (
        <p className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-300" role="status">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          Onboarding is paused by the platform admin. Confirming is blocked; disputing and paying still work.
        </p>
      )}

      {isLoading && mine.length === 0 ? (
        <Skeleton className="h-64 w-full" />
      ) : error && mine.length === 0 ? (
        <p className="text-sm text-red-400" role="alert">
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
            <Link href="/journey" className="text-sm text-emerald-400 hover:underline">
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
            <div className="space-y-4">
              {shown.map((app) => {
                const ctx = ctxById.get(app.id);
                if (!ctx) return <Skeleton key={app.id.toString()} className="h-64 w-full" />;
                return (
                  <WorkOrderCard
                    key={app.id.toString()}
                    app={app}
                    ctx={ctx}
                    highlighted={focusId === app.id}
                    onChanged={refetch}
                  />
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
