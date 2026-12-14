"use client";

import { Landmark } from "lucide-react";

import { EmptyState } from "@/components/app/empty-state";
import { PageHeader, PageShell } from "@/components/app/page-header";
import { Section } from "@/components/app/section";
import { ConnectGate } from "@/components/connect-gate";
import { UnsupportedNetwork } from "@/components/unsupported-network";
import { useAccountData } from "@/hooks/use-account-data";
import { useAssets } from "@/hooks/use-assets";
import { useDeployment } from "@/hooks/use-deployment";
import { ASSET_KEYS } from "@/lib/assets";

import { BorrowPanel } from "./borrow-panel";
import { LendPanel } from "./lend-panel";
import { LiquidationQueue } from "./liquidation-queue";
import { PoolStats } from "./pool-stats";
import { PositionCard } from "./position-card";
import { useDividendInputs } from "./use-dividend-preview";

export function VaultView() {
  const { isSupported } = useDeployment();
  const account = useAccountData();
  const assets = useAssets();
  const dividends = useDividendInputs();

  if (!isSupported) return <UnsupportedNetwork />;

  const positions = ASSET_KEYS.flatMap((key) => {
    const asset = assets.byKey[key];
    const acct = account.byKey[key];
    if (!asset || !acct) return [];
    if (acct.collateral === 0n && acct.debt === 0n && acct.divClaimable === 0n) return [];
    return [{ key, asset, acct }];
  });

  return (
    <PageShell>
      <PageHeader
        title="Vault"
        description="Lend USDC, borrow against tokenized real-world assets, and let asset dividends repay your loan."
      />

      <PoolStats vault={account.vault} />

      <ConnectGate message="Connect your wallet to lend, borrow and manage positions.">
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="lg:col-span-5 [&>[data-slot=card]]:h-full">
            <LendPanel account={account} />
          </div>
          <div className="lg:col-span-7">
            <BorrowPanel account={account} assets={assets} />
          </div>
        </div>

        <Section title="Your positions">
          {positions.length === 0 ? (
            <EmptyState
              icon={Landmark}
              title="No positions yet"
              description="Lock an asset in Borrow against RWA to open one."
            />
          ) : (
            <div className="flex flex-col gap-6">
              {positions.map(({ key, asset, acct }) => (
                <PositionCard key={key} asset={asset} acct={acct} account={account} dividends={dividends[key]} />
              ))}
            </div>
          )}
        </Section>
      </ConnectGate>

      <LiquidationQueue account={account} assets={assets} />
    </PageShell>
  );
}
