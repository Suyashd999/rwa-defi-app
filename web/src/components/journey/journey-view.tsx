"use client";

import { Suspense, useMemo, useState } from "react";
import { useAccount } from "wagmi";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ConnectGate } from "@/components/connect-gate";
import { PageHeader } from "@/components/page-header";
import { EmptyState, NotDeployedNotice } from "@/components/onboarding-shared";
import { useDeployment } from "@/hooks/use-deployment";
import { useTimeTravel } from "@/hooks/use-chain-time";
import { useApplications, useGuardCtxMap, useOnboardingAddresses } from "@/hooks/use-onboarding";
import { OPEN_STATES, TERMINAL_STATES, type Application } from "@/lib/onboarding";
import { cn } from "@/lib/utils";

import { ActingAsPanel } from "./acting-as-panel";
import { ApplicationJourneyCard } from "./application-journey-card";
import { DemoWalletDirectory } from "./demo-wallet-directory";
import { JourneyLegend } from "./journey-legend";
import { involves } from "./journey-logic";
import { TimeMachine } from "./time-machine";
import { useTabParam } from "./use-tab-param";

const PAGE = 10;
type Filter = "mine" | "all" | "open" | "tokenized" | "closed";
const FILTERS: { id: Filter; label: string; test: (a: Application, me?: string) => boolean }[] = [
  { id: "mine", label: "Mine", test: (a, me) => involves(a, me as `0x${string}` | undefined) },
  { id: "all", label: "All", test: () => true },
  { id: "open", label: "Open", test: (a) => OPEN_STATES.includes(a.state) },
  { id: "tokenized", label: "Tokenized", test: (a) => a.state === "Tokenized" },
  { id: "closed", label: "Closed", test: (a) => TERMINAL_STATES.includes(a.state) },
];

const TABS = ["applications", "time-machine", "demo-wallets", "how-it-works"] as const;
type JourneyTab = (typeof TABS)[number];
const DEFAULT_TAB: JourneyTab = "applications";
const TAB_CLASS = "group-data-horizontal/tabs:after:bottom-0";

/**
 * /journey: page header, then one panel at a time. Applications (default: filters, compact rows and the Acting-as rail),
 * Time machine and Demo wallets (local anvil only) and the static "How it works" legend. The tab lives in `?tab=`.
 */
export function JourneyView() {
  return (
    <section className="space-y-6">
      <PageHeader
        title="Journey"
        description="Every work order from submission to repayment. Open one for its timeline and next steps."
      />
      {/* useSearchParams (the ?tab= URL sync) needs a Suspense boundary because app/journey/page.tsx is static. */}
      <Suspense fallback={<Skeleton className="h-64 w-full" />}>
        <JourneyTabs />
      </Suspense>
    </section>
  );
}

function JourneyTabs() {
  const { chainId } = useDeployment();
  const { canTravel } = useTimeTravel();
  const showDemoWallets = chainId === 31337;
  const available = TABS.filter((t) => (t === "time-machine" ? canTravel : t === "demo-wallets" ? showDemoWallets : true));
  const [tab, select] = useTabParam<JourneyTab>(available, DEFAULT_TAB);

  return (
    <Tabs value={tab} onValueChange={(v) => select(String(v))}>
      <TabsList
        variant="line"
        aria-label="Journey sections"
        className="overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        <TabsTrigger value="applications" className={TAB_CLASS}>
          Applications
        </TabsTrigger>
        {canTravel && (
          <TabsTrigger value="time-machine" className={TAB_CLASS}>
            Time machine
          </TabsTrigger>
        )}
        {showDemoWallets && (
          <TabsTrigger value="demo-wallets" className={TAB_CLASS}>
            Demo wallets
          </TabsTrigger>
        )}
        <TabsTrigger value="how-it-works" className={TAB_CLASS}>
          How it works
        </TabsTrigger>
      </TabsList>

      <TabsContent value="applications" className="pt-4">
        <ConnectGate message="Connect a wallet to see your role and next actions in the asset onboarding journey.">
          <JourneyBody />
        </ConnectGate>
      </TabsContent>
      {canTravel && (
        <TabsContent value="time-machine" className="pt-4">
          <TimeMachinePanel />
        </TabsContent>
      )}
      {showDemoWallets && (
        <TabsContent value="demo-wallets" className="pt-4">
          <DemoWalletDirectory />
        </TabsContent>
      )}
      <TabsContent value="how-it-works" className="pt-4">
        <JourneyLegend />
      </TabsContent>
    </Tabs>
  );
}

/** Time machine tab: same application list the Applications tab reads (shared query cache). */
function TimeMachinePanel() {
  const { isDeployed } = useOnboardingAddresses();
  if (!isDeployed) return <NotDeployedNotice />;
  return <TimeMachinePanelDeployed />;
}

function TimeMachinePanelDeployed() {
  const { applications } = useApplications();
  return (
    <div className="max-w-xl">
      <TimeMachine applications={applications} />
    </div>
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
    <div className="grid items-start gap-6 lg:grid-cols-[20rem_minmax(0,1fr)]">
      <aside
        aria-label="Acting as"
        className="lg:sticky lg:top-20 lg:-mx-1 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto lg:px-1 lg:py-1"
      >
        <ActingAsPanel applications={applications} ctxById={ctxById} />
      </aside>

      <div className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <h2 className="text-base leading-6 font-semibold">Applications</h2>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter applications">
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
                  "inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-[13px] font-medium transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                  active === f.id
                    ? "border-primary/30 bg-primary/10 text-primary"
                    : "border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {f.label}
                <span className="tabular-nums opacity-80">({counts.get(f.id) ?? 0})</span>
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
                ? "An approved issuer submits the first work order on the Issuer tab."
                : "Pick another filter above."
            }
          />
        ) : (
          <div className="space-y-2">
            {list.slice(0, shown).map((app) => (
              <ApplicationJourneyCard key={app.id.toString()} app={app} ctx={ctxById.get(app.id)} />
            ))}
            {list.length > shown && (
              <Button variant="outline" className="w-full sm:w-auto" onClick={() => setShown((n) => n + PAGE)}>
                Show more ({list.length - shown} left)
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
