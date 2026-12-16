"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { TriangleAlert } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAccountData, type VaultStats } from "@/hooks/use-account-data";
import { useAccountAssets, useAllAssets } from "@/hooks/use-all-assets";
import { useAssets } from "@/hooks/use-assets";
import { hfLevel } from "@/lib/risk";

import { ActivitySection } from "./activity-section";
import { computePortfolio, type PortfolioAccount, type PortfolioAsset, type PortfolioSummary } from "./compute";
import { DividendsSection } from "./dividends-section";
import { HoldingsTable } from "./holdings-table";
import { LendingSection } from "./lending-section";
import { LoansSection } from "./loans-section";
import { NextAction } from "./next-action";
import { SummaryStats } from "./summary-stats";

const TABS = ["holdings", "loans", "dividends", "lending", "activity"] as const;
type PortfolioTab = (typeof TABS)[number];
const DEFAULT_TAB: PortfolioTab = "holdings";

function parseTab(raw: string | null): PortfolioTab {
  return TABS.find((t) => t === raw) ?? DEFAULT_TAB;
}

/** Small state dot + screen-reader text shown after a tab label. */
function TabDot({ tone, label }: { tone: "negative" | "caution" | "positive"; label: string }) {
  const bg = tone === "negative" ? "bg-negative" : tone === "caution" ? "bg-caution" : "bg-positive";
  return (
    <>
      <span aria-hidden className={`size-1.5 rounded-full ${bg}`} />
      <span className="sr-only">{label}</span>
    </>
  );
}

function TabCount({ n }: { n: number }) {
  return <span className="rounded-md bg-muted px-1.5 text-xs tabular-nums text-muted-foreground">{n}</span>;
}

/**
 * The five sections as tabs, one full-width panel at a time. The selected tab lives in `?tab=` (router.replace,
 * no scroll) so deep links work; inactive panels are unmounted (base-ui default).
 */
function PortfolioTabs({
  summary,
  vault,
  shares,
  lenderValue,
  loading,
}: {
  summary: PortfolioSummary;
  vault: VaultStats | undefined;
  shares: bigint;
  lenderValue: bigint;
  loading: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const urlTab = parseTab(searchParams.get("tab"));
  const [tab, setTab] = useState<PortfolioTab>(urlTab);

  // Follow the URL when it changes from outside (in-page links such as ?tab=loans, back/forward, the nav link).
  useEffect(() => {
    setTab(urlTab);
  }, [urlTab]);

  const select = (next: PortfolioTab) => {
    setTab(next);
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", next);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  const level = summary.lowestHf === undefined ? undefined : hfLevel(summary.lowestHf);

  return (
    <Tabs value={tab} onValueChange={(v) => select(parseTab(String(v)))}>
      <TabsList
        variant="line"
        aria-label="Portfolio sections"
        className="overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        <TabsTrigger value="holdings" className="group-data-horizontal/tabs:after:bottom-0">
          Holdings
          {!loading && <TabCount n={summary.holdings.length} />}
        </TabsTrigger>
        <TabsTrigger value="loans" className="group-data-horizontal/tabs:after:bottom-0">
          Loans
          {!loading && summary.loans.length > 0 && <TabCount n={summary.loans.length} />}
          {!loading && level === "danger" && <TabDot tone="negative" label="at risk" />}
          {!loading && level === "caution" && <TabDot tone="caution" label="health getting thin" />}
        </TabsTrigger>
        <TabsTrigger value="dividends" className="group-data-horizontal/tabs:after:bottom-0">
          Dividends
          {!loading && summary.claimable > 0n && <TabDot tone="positive" label="claimable" />}
        </TabsTrigger>
        <TabsTrigger value="lending" className="group-data-horizontal/tabs:after:bottom-0">
          Lending
        </TabsTrigger>
        <TabsTrigger value="activity" className="group-data-horizontal/tabs:after:bottom-0">
          Activity
        </TabsTrigger>
      </TabsList>

      <TabsContent value="holdings" className="pt-4">
        <HoldingsTable summary={summary} loading={loading} />
      </TabsContent>
      <TabsContent value="loans" className="pt-4">
        <LoansSection summary={summary} loading={loading} />
      </TabsContent>
      <TabsContent value="dividends" className="pt-4">
        <DividendsSection summary={summary} loading={loading} />
      </TabsContent>
      <TabsContent value="lending" className="pt-4">
        <LendingSection shares={shares} value={lenderValue} vault={vault} loading={loading} />
      </TabsContent>
      <TabsContent value="activity" className="pt-4">
        <ActivitySection />
      </TabsContent>
    </Tabs>
  );
}

/** Everything on the Portfolio tab. Render inside <ConnectGate>. */
export function PortfolioView() {
  const account = useAccountData();
  const { assets, isLoading: assetsLoading, error: assetsError } = useAssets();
  // Onboarded work-order tokens (spec 6.8) the wallet holds or has locked in the vault; seed assets stay as before.
  const all = useAllAssets();
  const held = useAccountAssets();
  const onboarded = useMemo(() => {
    const out: { assets: PortfolioAsset[]; accounts: PortfolioAccount[] } = { assets: [], accounts: [] };
    for (const a of all.assets) {
      if (a.source !== "onboarding") continue;
      const acct = held.byAddress[a.address.toLowerCase()];
      if (!acct || acct.walletBalance + acct.collateral + acct.debt + acct.earned + acct.divClaimable === 0n) continue;
      out.assets.push({ ...a, key: null });
      out.accounts.push({ ...acct, key: null });
    }
    return out;
  }, [all.assets, held.byAddress]);

  const loading = account.isLoading || assetsLoading || (assets.length === 0 && !assetsError);

  const summary = useMemo(
    () =>
      computePortfolio({
        usdcBalance: account.usdc.balance,
        assets: [...assets, ...onboarded.assets],
        accounts: [...account.assets, ...onboarded.accounts],
        lenderValue: account.lender.value,
      }),
    [account.usdc.balance, account.assets, account.lender.value, assets, onboarded],
  );

  return (
    <div className="space-y-6">
      <div className="space-y-4">
        {assetsError && (
          <Alert variant="destructive">
            <TriangleAlert />
            <AlertTitle>Could not read asset data</AlertTitle>
            <AlertDescription>
              {assetsError.message.split("\n")[0]}. Check that your RPC / network is reachable.
            </AlertDescription>
          </Alert>
        )}

        {summary.unpriced.length > 0 && (
          <Alert variant="caution">
            <TriangleAlert />
            <AlertTitle>Price stale</AlertTitle>
            <AlertDescription>
              {summary.unpriced.map((h) => h.symbol).join(", ")} has no fresh price, so its value, collateral value,
              loan health and borrow headroom are hidden and excluded from your totals until a new price is pushed.
            </AlertDescription>
          </Alert>
        )}

        <NextAction summary={summary} loading={loading} />

        <SummaryStats summary={summary} vault={account.vault} shares={account.lender.shares} loading={loading} />
      </div>

      {/* useSearchParams needs a Suspense boundary because app/portfolio/page.tsx is static. */}
      <Suspense fallback={<Skeleton className="h-64 w-full" />}>
        <PortfolioTabs
          summary={summary}
          vault={account.vault}
          shares={account.lender.shares}
          lenderValue={account.lender.value}
          loading={loading}
        />
      </Suspense>
    </div>
  );
}
