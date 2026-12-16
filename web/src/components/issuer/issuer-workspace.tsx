"use client";

import { Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CircleCheck, FilePlus2, Info, MessageSquareWarning, PauseCircle, TriangleAlert } from "lucide-react";
import { useAccount } from "wagmi";

import { ConnectGate } from "@/components/connect-gate";
import { EmptyState, IssuerStatusBadge, NotDeployedNotice } from "@/components/onboarding-shared";
import { PageHeader } from "@/components/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ExpandableTable } from "@/components/ui/expandable-table";
import { Skeleton } from "@/components/ui/skeleton";
import { TableCell, TableHead } from "@/components/ui/table";
import { useApplications, useBaseGuardCtx, useGuardCtxMap, useOnboardingAddresses } from "@/hooks/use-onboarding";
import { useSellerListings } from "@/hooks/use-market-actions";
import { displayStage, type Application, type DisplayStage } from "@/lib/onboarding";
import type { GuardCtx } from "@/lib/onboarding-guards";
import { cn } from "@/lib/utils";

import { APPLICATION_COLUMNS, ApplicationRow } from "./application-card";
import { IssuerProfileCard } from "./issuer-profile-card";
import { MyTokens } from "./my-tokens";
import { WorkOrderForm, type WorkOrderPrefill } from "./work-order-form";

/** Tables sit flush in a panel; the first and last cell align with the panel padding. */
const TABLE_EDGE =
  "px-0 [&_td:first-child]:pl-(--card-spacing) [&_td:last-child]:pr-(--card-spacing) [&_th:first-child]:pl-(--card-spacing) [&_th:last-child]:pr-(--card-spacing)";

/** /issuer: issuer profile, new work order, my applications, my tokens (ONBOARDING-SPEC 6.3). */
export function IssuerWorkspace() {
  return (
    <div className="space-y-8">
      <PageHeader
        title="Issuer"
        description="Submit work orders owed to you, tokenize the approved ones and sell them on the marketplace."
        actions={<IssuerHeaderStatus />}
      />
      <ConnectGate message="Connect your company wallet to apply as an issuer and submit work orders.">
        <Suspense fallback={<Skeleton className="h-40 w-full" />}>
          <IssuerContent />
        </Suspense>
      </ConnectGate>
    </div>
  );
}

/** Issuer status chip in the page header (the only `issuer-status` element on the page). */
function IssuerHeaderStatus() {
  const { isConnected } = useAccount();
  if (!isConnected) return null;
  return <IssuerHeaderStatusChip />;
}

function IssuerHeaderStatusChip() {
  const ctx = useBaseGuardCtx();
  if (!ctx.isDeployed || (ctx.loading && !ctx.me)) return null;
  return <IssuerStatusBadge status={ctx.me?.status ?? "None"} />;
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

  const showForm = status === "Approved" || status === "Suspended";
  const showApplications = status !== "None";

  return (
    <div className="space-y-8">
      <NextStep status={status} paused={ctx.paused} apps={mine} isLoading={isLoading} />

      <div
        className={cn(
          "grid items-start gap-8",
          showApplications && "lg:grid-cols-[minmax(0,1fr)_minmax(22rem,26rem)]",
        )}
      >
        {showApplications && (
          <ApplicationsSection
            apps={mine}
            ctxById={ctxById}
            isLoading={isLoading}
            error={error}
            selectedId={selectedId}
            onSubmitAgain={submitAgain}
          />
        )}

        <div className={cn("space-y-6", !showApplications && "max-w-2xl")}>
          <IssuerProfileCard ctx={ctx} />
          {showForm ? (
            <div ref={formRef} className="scroll-mt-20">
              <Card>
                <CardHeader>
                  <CardTitle>New work order</CardTitle>
                </CardHeader>
                <CardContent>
                  <WorkOrderForm key={prefill?.key ?? 0} mode="new" ctx={ctx} prefill={prefill?.value} />
                </CardContent>
              </Card>
            </div>
          ) : null}
        </div>
      </div>

      {status !== "None" && listingsError && (
        <p className="text-sm text-negative" role="alert">
          Could not load your marketplace listings: {listingsError.message.split("\n")[0]}
        </p>
      )}

      {status !== "None" && (
        <MyTokens apps={tokenApps} ctxById={ctxById} listings={listings} listingsLoading={listingsLoading} selectedId={selectedId} />
      )}
    </div>
  );
}

/** The one next-step callout: what the issuer should do now, from the issuer status and the applications already loaded. */
function NextStep({
  status, paused, apps, isLoading,
}: { status: string; paused: boolean; apps: Application[]; isLoading: boolean }) {
  const changes = apps.filter((a) => a.state === "ChangesRequested").length;
  const approved = apps.filter((a) => a.state === "Approved").length;

  if (status === "None")
    return (
      <Alert variant="info">
        <Info />
        <AlertTitle>Apply as an issuer to submit work orders</AlertTitle>
      </Alert>
    );
  if (status === "Rejected")
    return (
      <Alert variant="destructive">
        <TriangleAlert />
        <AlertTitle>Apply again to submit work orders</AlertTitle>
        <AlertDescription>Review the reason below, then re-apply.</AlertDescription>
      </Alert>
    );
  if (status === "Pending")
    return (
      <Alert variant="caution">
        <Info />
        <AlertTitle>Waiting for platform admin approval.</AlertTitle>
      </Alert>
    );
  if (status === "Suspended")
    return (
      <Alert variant="destructive">
        <TriangleAlert />
        <AlertTitle>Work orders are blocked while you are suspended</AlertTitle>
        <AlertDescription>Withdrawing applications and managing existing tokens still work.</AlertDescription>
      </Alert>
    );
  if (paused)
    return (
      <Alert variant="caution">
        <PauseCircle />
        <AlertTitle>Onboarding is paused by the platform admin.</AlertTitle>
        <AlertDescription>Submitting, resubmitting and tokenizing are blocked.</AlertDescription>
      </Alert>
    );
  if (changes > 0)
    return (
      <Alert variant="caution">
        <MessageSquareWarning />
        <AlertTitle>
          {changes === 1 ? "1 application needs your response" : `${changes} applications need your response`}
        </AlertTitle>
        <AlertDescription>Use Respond to changes on the application.</AlertDescription>
      </Alert>
    );
  if (approved > 0)
    return (
      <Alert variant="positive">
        <CircleCheck />
        <AlertTitle>{approved === 1 ? "1 application is approved" : `${approved} applications are approved`}</AlertTitle>
        <AlertDescription>Tokenize it to mint its tokens to your wallet.</AlertDescription>
      </Alert>
    );
  if (apps.length === 0 && !isLoading)
    return (
      <Alert variant="info">
        <FilePlus2 />
        <AlertTitle>Submit your first work order</AlertTitle>
      </Alert>
    );
  return null;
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
    <Card className="min-w-0 gap-4">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>Your applications</CardTitle>
          {selectedId !== undefined && (
            <Link href="/issuer" scroll={false} className="text-[13px] text-primary hover:underline">
              Clear selection
            </Link>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-4 px-0">
        {apps.length > 0 && (
          <div className="flex flex-wrap gap-2 px-(--card-spacing)" role="group" aria-label="Filter applications by stage">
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
          <p className="px-(--card-spacing) text-[13px] text-caution" role="status">
            Application #{selectedId.toString()} is not one of yours.{" "}
            <Link href={`/journey/${selectedId}`} className="underline underline-offset-2">Open its journey</Link>.
          </p>
        )}

        {error ? (
          <p className="px-(--card-spacing) text-sm text-negative" role="alert">Could not load applications: {error.message}</p>
        ) : isLoading ? (
          <div className="px-(--card-spacing)"><Skeleton className="h-32 w-full" /></div>
        ) : apps.length === 0 ? (
          <div className="px-(--card-spacing)">
            <EmptyState
              title="No applications yet"
              description="Submitted work orders appear here."
            />
          </div>
        ) : (
          <div className={TABLE_EDGE}>
            <ExpandableTable
              aria-label="Your applications"
              header={
                <>
                  <TableHead>Work order</TableHead>
                  <TableHead className="text-right">Face amount</TableHead>
                  <TableHead>Due</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right"><span className="sr-only">Actions</span></TableHead>
                </>
              }
            >
              {visible.map((a) => {
                const c = ctxById.get(a.id);
                return c ? (
                  <ApplicationRow key={a.id.toString()} app={a} ctx={c} detailed={a.id === selectedId} onSubmitAgain={onSubmitAgain} />
                ) : (
                  <tbody key={a.id.toString()}>
                    <tr>
                      <TableCell colSpan={APPLICATION_COLUMNS + 1}>
                        <Skeleton className="h-8 w-full" />
                      </TableCell>
                    </tr>
                  </tbody>
                );
              })}
            </ExpandableTable>
          </div>
        )}
      </CardContent>
    </Card>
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
      className={cn("rounded-md border border-border", active && "border-primary/40 bg-primary/10 text-primary")}
    >
      {children}
    </Button>
  );
}
