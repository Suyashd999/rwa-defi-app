"use client";

import { useMemo } from "react";
import { TriangleAlert } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { useAccountData } from "@/hooks/use-account-data";
import { useAccountAssets, useAllAssets } from "@/hooks/use-all-assets";
import { useAssets } from "@/hooks/use-assets";

import { ActivitySection } from "./activity-section";
import { computePortfolio, type PortfolioAccount, type PortfolioAsset } from "./compute";
import { DividendsSection } from "./dividends-section";
import { HoldingsTable } from "./holdings-table";
import { LendingSection } from "./lending-section";
import { LoansSection } from "./loans-section";
import { SummaryStats } from "./summary-stats";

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
        <Alert className="border-amber-500/40">
          <TriangleAlert className="text-amber-400" />
          <AlertTitle>Price stale</AlertTitle>
          <AlertDescription>
            {summary.unpriced.map((h) => h.symbol).join(", ")} has no fresh price, so its value, collateral value, loan
            health and borrow headroom are hidden and excluded from your totals until a new price is pushed.
          </AlertDescription>
        </Alert>
      )}

      <SummaryStats summary={summary} vault={account.vault} shares={account.lender.shares} loading={loading} />
      <HoldingsTable summary={summary} loading={loading} />
      <LoansSection summary={summary} loading={loading} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
        <div className="min-w-0 lg:col-span-3">
          <DividendsSection summary={summary} loading={loading} />
        </div>
        <div className="min-w-0 lg:col-span-2">
          <LendingSection
            shares={account.lender.shares}
            value={account.lender.value}
            vault={account.vault}
            loading={loading}
          />
        </div>
      </div>
      <ActivitySection />
    </div>
  );
}
