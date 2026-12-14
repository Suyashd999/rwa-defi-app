"use client";

import { useMemo } from "react";

import { Notice } from "@/components/app/notice";
import { useAccountData } from "@/hooks/use-account-data";
import { useAssets } from "@/hooks/use-assets";

import { ActivitySection } from "./activity-section";
import { computePortfolio } from "./compute";
import { DividendsSection } from "./dividends-section";
import { HoldingsTable } from "./holdings-table";
import { LendingSection } from "./lending-section";
import { LoansSection } from "./loans-section";
import { SummaryStats } from "./summary-stats";

/** Everything on the Portfolio tab. Render inside <ConnectGate>. */
export function PortfolioView() {
  const account = useAccountData();
  const { assets, isLoading: assetsLoading, error: assetsError } = useAssets();

  const loading = account.isLoading || assetsLoading || (assets.length === 0 && !assetsError);

  const summary = useMemo(
    () =>
      computePortfolio({
        usdcBalance: account.usdc.balance,
        assets,
        accounts: account.assets,
        lenderValue: account.lender.value,
      }),
    [account.usdc.balance, account.assets, account.lender.value, assets],
  );

  return (
    <div className="flex flex-col gap-12">
      <div className="flex flex-col gap-6">
        {assetsError && (
          <Notice tone="danger" title="Could not read asset data">
            {assetsError.message.split("\n")[0]}. Check that your RPC / network is reachable.
          </Notice>
        )}

        {summary.unpriced.length > 0 && (
          <Notice tone="warning" title="Price stale">
            {summary.unpriced.map((h) => h.symbol).join(", ")} has no fresh price, so its value, collateral value, loan
            health and borrow headroom are hidden and excluded from your totals until a new price is pushed.
          </Notice>
        )}

        <SummaryStats summary={summary} vault={account.vault} shares={account.lender.shares} loading={loading} />
      </div>

      <div className="flex flex-col gap-6">
        <HoldingsTable summary={summary} loading={loading} />
        <LoansSection summary={summary} loading={loading} />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-7">
            <DividendsSection summary={summary} loading={loading} />
          </div>
          <div className="min-w-0 lg:col-span-5">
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
    </div>
  );
}
