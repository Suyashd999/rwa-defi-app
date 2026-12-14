"use client";

import { useMemo, useState } from "react";
import { useAccount } from "wagmi";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ConnectGate } from "@/components/connect-gate";
import { EmptyState, NotDeployedNotice } from "@/components/onboarding-shared";
import { useApplications, useGuardCtxMap, useOnboardingAddresses } from "@/hooks/use-onboarding";
import { OPEN_STATES, TERMINAL_STATES, type Application } from "@/lib/onboarding";
import { cn } from "@/lib/utils";

import { ActingAsPanel } from "./acting-as-panel";
import { ApplicationJourneyCard } from "./application-journey-card";
import { DemoWalletDirectory } from "./demo-wallet-directory";
import { JourneyLegend } from "./journey-legend";
import { involves } from "./journey-logic";
import { TimeMachine } from "./time-machine";

const PAGE = 10;
type Filter = "mine" | "all" | "open" | "tokenized" | "closed";
const FILTERS: { id: Filter; label: string; test: (a: Application, me?: string) => boolean }[] = [
  { id: "mine", label: "Mine", test: (a, me) => involves(a, me as `0x${string}` | undefined) },
  { id: "all", label: "All", test: () => true },
  { id: "open", label: "Open", test: (a) => OPEN_STATES.includes(a.state) },
  { id: "tokenized", label: "Tokenized", test: (a) => a.state === "Tokenized" },
  { id: "closed", label: "Closed", test: (a) => TERMINAL_STATES.includes(a.state) },
];

/** /journey: Acting-as panel, every application as a state timeline, time machine, demo wallets and the legend. */
export function JourneyView() {
  return (
    <section className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Journey</h1>
        <p className="text-sm text-muted-foreground">
          Every work order from submission to repayment: who did what and when, what can happen next and who can do it.
          Switch wallets to act as another participant.
        </p>
      </header>
      <ConnectGate message="Connect a wallet to see your role and next actions in the asset onboarding journey.">
        <JourneyBody />
      </ConnectGate>
      <JourneyLegend />
    </section>
  );
}

function JourneyBody() {
  const { isDeployed } = useOnboardingAddresses();
  if (!isDeployed) return <NotDeployedNotice />;
  return <JourneyBodyDeployed />;
}

function JourneyBodyDeployed() {
  const { address } = useAccount();
  const { applications, isLoading, error } = useApplications();
  const ctxById = useGuardCtxMap(applications);
  const [filter, setFilter] = useState<Filter | null>(null);
  const [shown, setShown] = useState(PAGE);

  const counts = useMemo(() => {
    const m = new Map<Filter, number>();
    for (const f of FILTERS) m.set(f.id, applications.filter((a) => f.test(a, address)).length);
    return m;
  }, [applications, address]);
  // Default: "Mine" when the wallet is party to any application, else "All".
  const active: Filter = filter ?? ((counts.get("mine") ?? 0) > 0 ? "mine" : "all");
  const list = useMemo(() => {
    const f = FILTERS.find((x) => x.id === active) ?? FILTERS[1];
    return applications.filter((a) => f.test(a, address));
  }, [applications, active, address]);

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[22rem_minmax(0,1fr)]">
      <aside className="space-y-4 lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto">
        <ActingAsPanel applications={applications} ctxById={ctxById} />
        <TimeMachine applications={applications} />
      </aside>

      <div className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-2 text-lg font-semibold">Applications</h2>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter applications">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={active === f.id}
              onClick={() => {
                setFilter(f.id);
                setShown(PAGE);
              }}
              className={cn(
                "rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors",
                active === f.id
                  ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-400"
                  : "border-border text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {f.label} ({counts.get(f.id) ?? 0})
            </button>
          ))}
          </div>
        </div>

        {error && (
          <Alert variant="destructive">
            <AlertDescription>Could not read applications: {error.message.split("\n")[0]}</AlertDescription>
          </Alert>
        )}

        {isLoading ? (
          <Skeleton className="h-48 w-full" />
        ) : list.length === 0 ? (
          <EmptyState
            title={applications.length === 0 ? "No work orders yet" : "No applications match this filter"}
            description={
              applications.length === 0
                ? "An approved issuer submits the first work order on the Issuer tab. Use the legend below to see every path."
                : "Pick another filter above."
            }
          />
        ) : (
          <div className="space-y-4">
            {list.slice(0, shown).map((app) => (
              <ApplicationJourneyCard key={app.id.toString()} app={app} ctx={ctxById.get(app.id)} />
            ))}
            {list.length > shown && (
              <Button variant="outline" onClick={() => setShown((n) => n + PAGE)}>
                Show more ({list.length - shown} left)
              </Button>
            )}
          </div>
        )}

        <DemoWalletDirectory />
      </div>
    </div>
  );
}
