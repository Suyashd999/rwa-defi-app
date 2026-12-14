"use client";

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ShieldAlert, TriangleAlert } from "lucide-react";
import { useAccount } from "wagmi";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState, NotDeployedNotice, RoleChip } from "@/components/onboarding-shared";
import { useChainTime } from "@/hooks/use-chain-time";
import { useApplications, useGuardCtxMap, useOnboardingConfig, useOnboardingRoles } from "@/hooks/use-onboarding";
import { useOnboardingActions } from "@/hooks/use-onboarding-actions";
import { APP_STATES, APP_STATE_LABELS, type AppState } from "@/lib/onboarding";
import { MSG } from "@/lib/onboarding-guards";

import { claimsOf, countByState, filterForTab, parseAppParam, tabCounts, type ReviewTab } from "./review-logic";
import { ReviewDetail } from "./review-detail";
import { ReviewTable } from "./review-table";

const TAB_LABELS: Record<ReviewTab, string> = { queue: "Queue", mine: "Mine", all: "All" };
const TAB_EMPTY: Record<ReviewTab, string> = {
  queue: "No submitted applications are waiting for a reviewer.",
  mine: "You have no claimed applications in review.",
  all: "No applications match this filter.",
};

/** Validator review desk (spec 6.4). Must be rendered inside <Suspense> (useSearchParams). */
export function ReviewDesk() {
  const searchParams = useSearchParams();
  const selectedId = parseAppParam(searchParams.get("app"));
  const { address } = useAccount();
  const { now } = useChainTime();
  const roles = useOnboardingRoles();
  const { config, isDeployed } = useOnboardingConfig();
  const { applications, isLoading, error } = useApplications();
  const ctxById = useGuardCtxMap(applications);
  const actions = useOnboardingActions();

  const [tab, setTab] = useState<ReviewTab>("queue");
  const [stateFilter, setStateFilter] = useState<AppState | undefined>(undefined);

  const counts = useMemo(() => tabCounts(applications, address), [applications, address]);
  const stateCounts = useMemo(() => countByState(applications, APP_STATES), [applications]);
  const myClaims = useMemo(() => claimsOf(applications, address), [applications, address]);

  if (!isDeployed) return <NotDeployedNotice />;

  const revoked = !roles.isLoading && !roles.isValidator && myClaims.length > 0;
  const readOnlyViewer = !roles.isLoading && !roles.isValidator && !roles.isOnboardingAdmin && myClaims.length === 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">Acting as:</span>
        {roles.isLoading ? (
          <RoleChip label="Loading roles…" />
        ) : (
          <>
            {roles.isValidator && <RoleChip label="Validator" tone="emerald" />}
            {roles.isOnboardingAdmin && <RoleChip label="Platform admin (read-only here; release and cancel)" tone="amber" />}
            {!roles.isValidator && !roles.isOnboardingAdmin && <RoleChip label="No review role" tone="muted" />}
          </>
        )}
      </div>

      {revoked && (
        <Alert variant="destructive" data-testid="revoked-banner">
          <ShieldAlert />
          <AlertTitle>
            Your VALIDATOR_ROLE was revoked or renounced; an admin must release your {myClaims.length} claim{myClaims.length === 1 ? "" : "s"}
          </AlertTitle>
          <AlertDescription>{MSG.revokedValidator}</AlertDescription>
        </Alert>
      )}
      {readOnlyViewer && (
        <Alert>
          <TriangleAlert />
          <AlertTitle>Read-only</AlertTitle>
          <AlertDescription>
            This wallet holds neither VALIDATOR_ROLE nor the onboarding admin role. Reviews are done by the Platform validation desk wallet; the
            platform admin grants the role (and can never hold it itself: four-eyes rule).
          </AlertDescription>
        </Alert>
      )}
      {config?.paused && (
        <Alert className="border-amber-500/40 text-amber-400">
          <TriangleAlert />
          <AlertTitle>{MSG.paused}</AlertTitle>
          <AlertDescription>Claim, request changes, approve and reject are blocked until the admin unpauses.</AlertDescription>
        </Alert>
      )}

      {selectedId !== undefined && <ReviewDetail id={selectedId} allApps={applications} now={now} />}

      <Tabs value={tab} onValueChange={(v) => setTab(v as ReviewTab)}>
        <TabsList aria-label="Review lists">
          {(Object.keys(TAB_LABELS) as ReviewTab[]).map((t) => (
            <TabsTrigger key={t} value={t} data-testid={`review-tab-${t}`}>
              {TAB_LABELS[t]} <span className="ml-1 rounded bg-muted px-1.5 text-xs tabular-nums">{counts[t]}</span>
            </TabsTrigger>
          ))}
        </TabsList>

        {(Object.keys(TAB_LABELS) as ReviewTab[]).map((t) => {
          const rows = filterForTab(applications, t, address, t === "all" ? stateFilter : undefined);
          return (
            <TabsContent key={t} value={t} className="space-y-3 pt-2">
              {t === "all" && (
                <div role="group" aria-label="Filter by state" className="flex flex-wrap gap-1.5">
                  <Button size="xs" variant={stateFilter === undefined ? "secondary" : "outline"} aria-pressed={stateFilter === undefined} onClick={() => setStateFilter(undefined)}>
                    All states ({applications.length})
                  </Button>
                  {stateCounts.map(({ state, count }) => (
                    <Button
                      key={state}
                      size="xs"
                      variant={stateFilter === state ? "secondary" : "outline"}
                      aria-pressed={stateFilter === state}
                      onClick={() => setStateFilter(state)}
                    >
                      {APP_STATE_LABELS[state]} ({count})
                    </Button>
                  ))}
                </div>
              )}
              {t === "all" && <p className="text-xs text-muted-foreground">All applications in every state. Open one to see its detail; actions follow its state.</p>}
              {error ? (
                <p className="text-sm text-red-400">Could not read applications: {error.message.split("\n")[0]}</p>
              ) : isLoading && applications.length === 0 ? (
                <Skeleton className="h-40 w-full" />
              ) : rows.length === 0 ? (
                <EmptyState title={TAB_EMPTY[t]} description={t === "queue" ? "New and resubmitted work orders appear here as soon as an issuer submits them." : undefined} />
              ) : (
                <ReviewTable
                  apps={rows}
                  ctxById={ctxById}
                  now={now}
                  account={address}
                  selectedId={selectedId}
                  showClaim={t === "queue"}
                  onClaim={actions.claimReview}
                  isPending={actions.isPending}
                />
              )}
            </TabsContent>
          );
        })}
      </Tabs>
    </div>
  );
}
