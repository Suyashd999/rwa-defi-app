"use client";

import { ConnectGate } from "@/components/connect-gate";
import { Card, CardContent } from "@/components/ui/card";
import { UnsupportedNetwork } from "@/components/unsupported-network";
import { useAccountData } from "@/hooks/use-account-data";
import { useAssets } from "@/hooks/use-assets";
import { useDeployment } from "@/hooks/use-deployment";
import { Suspense } from "react";

import { BorrowPanel } from "./borrow-panel";
import { LendPanel } from "./lend-panel";
import { LiquidationQueue } from "./liquidation-queue";
import { PoolStats } from "./pool-stats";
import { PositionCard } from "./position-card";
import { useDividendInputs } from "./use-dividend-preview";
import { useVaultAssets } from "./use-vault-assets";

export function VaultView() {
  const { isSupported } = useDeployment();
  const account = useAccountData();
  const assets = useAssets();
  const dividends = useDividendInputs();
  const vaultAssets = useVaultAssets(assets, account);

  if (!isSupported) return <UnsupportedNetwork />;

  // Seed assets first (unchanged), then onboarded work-order tokens (spec 6.8).
  const positions = vaultAssets.entries.flatMap(({ id, asset, acct }) => {
    if (!acct) return [];
    if (acct.collateral === 0n && acct.debt === 0n && acct.divClaimable === 0n) return [];
    return [{ id, asset, acct }];
  });

  return (
    <div className="space-y-8">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Vault</h1>
        <p className="text-sm text-muted-foreground">
          Lend USDC, borrow against tokenised real-world assets, and let asset dividends repay your loan automatically.
        </p>
      </header>

      <PoolStats vault={account.vault} />

      <ConnectGate message="Connect your wallet to lend, borrow and manage positions.">
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <LendPanel account={account} />
          {/* BorrowPanel reads ?asset= (useSearchParams), which needs a Suspense boundary on this static page. */}
          <Suspense fallback={null}>
            <BorrowPanel account={account} vaultAssets={vaultAssets} />
          </Suspense>
        </div>

        <section className="space-y-4">
          <h2 className="text-lg font-semibold tracking-tight">Your positions</h2>
          {positions.length === 0 ? (
            <Card>
              <CardContent className="py-6 text-sm text-muted-foreground">
                No collateral or debt yet. Deposit an asset above to open a position.
              </CardContent>
            </Card>
          ) : (
            positions.map(({ id, asset, acct }) => (
              <PositionCard
                key={id}
                asset={asset}
                acct={acct}
                account={account}
                dividends={asset.key ? dividends[asset.key] : undefined}
              />
            ))
          )}
        </section>
      </ConnectGate>

      <LiquidationQueue account={account} vaultAssets={vaultAssets} />
    </div>
  );
}
