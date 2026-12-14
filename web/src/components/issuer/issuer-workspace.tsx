"use client";

import { Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { PauseCircle } from "lucide-react";
import { useAccount } from "wagmi";

import { ConnectGate } from "@/components/connect-gate";
import { EmptyState, NotDeployedNotice } from "@/components/onboarding-shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useApplications, useBaseGuardCtx, useGuardCtxMap, useOnboardingAddresses } from "@/hooks/use-onboarding";
import { useSellerListings } from "@/hooks/use-market-actions";
import { displayStage, type Application, type DisplayStage } from "@/lib/onboarding";
import type { GuardCtx } from "@/lib/onboarding-guards";
import { cn } from "@/lib/utils";

import { ApplicationCard } from "./application-card";
import { IssuerProfileCard } from "./issuer-profile-card";
import { MyTokens } from "./my-tokens";
import { WorkOrderForm, type WorkOrderPrefill } from "./work-order-form";

/** /issuer: issuer profile, new work order, my applications, my tokens (ONBOARDING-SPEC 6.3). */
export function IssuerWorkspace() {
  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Issuer</h1>
        <p className="text-sm text-muted-foreground">
          Turn a work order another company owes you into tokens: submit it, get it confirmed by the debtor and approved
          by the Platform validation desk, tokenize, then sell part of it on the marketplace.
        </p>
      </header>
      <ConnectGate message="Connect your company wallet to apply as an issuer and submit work orders.">
        <Suspense fallback={<Skeleton className="h-40 w-full" />}>
          <IssuerContent />
        </Suspense>
      </ConnectGate>
    </div>
  );
}

function IssuerContent() {
  const { address } = useAccount();
  const { isDeployed } = useOnboardingAddresses();
  const params = useSearchParams();
  const selectedRaw = params.get("app");
  const selectedId = selectedRaw && /^\d+$/.test(selectedRaw) ? BigInt(selectedRaw) : undefined;

  const ctx = useBaseGuardCtx();
  const { applications, isLoading, error } = useApplications(address ? { issuer: address } : undefined);
  const mine = useMemo(() => (address ? applications : []), [address, applications]);
  const ctxById = useGuardCtxMap(mine);
  const { listings, isLoading: listingsLoading, error: listingsError } = useSellerListings(address);

  const [prefill, setPrefill] = useState<{ key: number; value: WorkOrderPrefill } | undefined>();
  const formRef = useRef<HTMLDivElement>(null);

  if (!isDeployed) return <NotDeployedNotice />;

  const status = ctx.me?.status ?? "None";
  const tokenApps = mine.filter((a) => a.token && (a.state === "Tokenized" || a.state === "Repaid" || a.state === "WrittenOff"));

  function submitAgain(value: WorkOrderPrefill) {
    setPrefill((p) => ({ key: (p?.key ?? 0) + 1, value }));
    requestAnimationFrame(() => formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  return (
    <div className="space-y-6">
      {ctx.paused && (
        <p role="alert" className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-300">
          <PauseCircle className="size-4 shrink-0" aria-hidden />
          Onboarding is paused by the platform admin. Submitting, resubmitting and tokenizing are blocked; withdrawing
          still works.
        </p>
      )}

      <IssuerProfileCard ctx={ctx} />

      {status === "Approved" || status === "Suspended" ? (
        <div ref={formRef} className="scroll-mt-20">
          <Card>
            <CardHeader>
              <CardTitle>New work order</CardTitle>
              <CardDescription>
                Submit a work order owed to you. The debtor confirms the exact terms, then the validation desk reviews
                it. Due dates are measured in chain time.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <WorkOrderForm key={prefill?.key ?? 0} mode="new" ctx={ctx} prefill={prefill?.value} />
            </CardContent>
          </Card>
        </div>
      ) : null}

      {status !== "None" && (
        <ApplicationsSection
          apps={mine}
          ctxById={ctxById}
          isLoading={isLoading}
          error={error}
          selectedId={selectedId}
          onSubmitAgain={submitAgain}
        />
      )}

      {status !== "None" && listingsError && (
        <p className="text-sm text-red-400" role="alert">
          Could not load your marketplace listings: {listingsError.message.split("\n")[0]}
        </p>
      )}

      {status !== "None" && (
        <MyTokens apps={tokenApps} ctxById={ctxById} listings={listings} listingsLoading={listingsLoading} />
      )}
    </div>
  );
}

function ApplicationsSection({
  apps, ctxById, isLoading, error, selectedId, onSubmitAgain,
}: {
  apps: Application[];
  ctxById: Map<bigint, GuardCtx>;
  isLoading: boolean;
  error: Error | null;
  selectedId: bigint | undefined;
  onSubmitAgain: (p: WorkOrderPrefill) => void;
}) {
  const [filter, setFilter] = useState<DisplayStage | "All">("All");
  const stageOf = (a: Application): DisplayStage | undefined => {
    const c = ctxById.get(a.id);
    return c?.now !== undefined ? displayStage(a, c.token?.status, c.now) : undefined;
  };
  const counts = new Map<DisplayStage, number>();
  for (const a of apps) {
    const s = stageOf(a);
    if (s) counts.set(s, (counts.get(s) ?? 0) + 1);
  }
  const visible = apps.filter((a) => filter === "All" || stageOf(a) === filter || a.id === selectedId);
  const selectedMissing = selectedId !== undefined && !isLoading && !apps.some((a) => a.id === selectedId);

  // Bring the selected application (?app=<id>) into view once it is rendered.
  const scrolled = useRef<bigint | undefined>(undefined);
  useEffect(() => {
    if (selectedId === undefined || scrolled.current === selectedId) return;
    const el = document.getElementById(`app-${selectedId}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      scrolled.current = selectedId;
    }
  });

  return (
    <section className="space-y-3" aria-labelledby="my-applications">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="my-applications" className="text-lg font-semibold">My applications</h2>
        {selectedId !== undefined && (
          <Link href="/issuer" scroll={false} className="text-xs text-emerald-400 hover:underline">
            Clear selection
          </Link>
        )}
      </div>

      {apps.length > 0 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter applications by stage">
          <FilterChip active={filter === "All"} onClick={() => setFilter("All")}>
            All ({apps.length})
          </FilterChip>
          {[...counts.entries()].map(([s, n]) => (
            <FilterChip key={s} active={filter === s} onClick={() => setFilter(s)}>
              {s} ({n})
            </FilterChip>
          ))}
        </div>
      )}

      {selectedMissing && (
        <p className="text-sm text-amber-400" role="status">
          Application #{selectedId.toString()} is not one of yours.{" "}
          <Link href={`/journey/${selectedId}`} className="underline underline-offset-2">Open its journey</Link>.
        </p>
      )}

      {error ? (
        <p className="text-sm text-red-400" role="alert">Could not load applications: {error.message}</p>
      ) : isLoading ? (
        <Skeleton className="h-32 w-full" />
      ) : apps.length === 0 ? (
        <EmptyState
          title="No applications yet"
          description="Once you are an approved issuer, submit your first work order above."
        />
      ) : (
        <div className="grid gap-4">
          {visible.map((a) => {
            const c = ctxById.get(a.id);
            return c ? (
              <ApplicationCard key={a.id.toString()} app={a} ctx={c} detailed={a.id === selectedId} onSubmitAgain={onSubmitAgain} />
            ) : (
              <Skeleton key={a.id.toString()} className="h-40 w-full" />
            );
          })}
        </div>
      )}
    </section>
  );
}

function FilterChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Button
      type="button"
      size="xs"
      variant={active ? "secondary" : "ghost"}
      aria-pressed={active}
      onClick={onClick}
      className={cn("rounded-full border border-border/60", active && "border-emerald-500/40")}
    >
      {children}
    </Button>
  );
}
