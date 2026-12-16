"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { ShieldAlertIcon, TriangleAlertIcon } from "lucide-react";

import { ConnectGate } from "@/components/connect-gate";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { UnsupportedNetwork } from "@/components/unsupported-network";
import { useAccountData } from "@/hooks/use-account-data";
import { useAssets } from "@/hooks/use-assets";
import { useDeployment } from "@/hooks/use-deployment";
import { formatHf } from "@/lib/format";
import { hfLevel } from "@/lib/risk";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { UseAccountData } from "@/hooks/use-account-data";

import { BorrowPanel } from "./borrow-panel";
import { LendPanel } from "./lend-panel";
import { LiquidationQueue } from "./liquidation-queue";
import { PoolStats } from "./pool-stats";
import { PositionCard } from "./position-card";
import { useDividendInputs } from "./use-dividend-preview";
import { useVaultAssets, vaultAssetLabel, type UseVaultAssets, type VaultAsset } from "./use-vault-assets";

const TABS = ["lend", "borrow", "positions", "liquidations"] as const;
type VaultTab = (typeof TABS)[number];
const DEFAULT_TAB: VaultTab = "lend";

/**
 * Invalid or absent `?tab=` falls back to Lend; except a deep link carrying `?asset=` (from onboarding) with no tab,
 * which opens Borrow because that is where the asset is preselected.
 */
function parseTab(raw: string | null, hasAsset: boolean): VaultTab {
  return TABS.find((t) => t === raw) ?? (hasAsset ? "borrow" : DEFAULT_TAB);
}

/** Small state dot + screen-reader text shown after a tab label. */
function TabDot({ tone, label }: { tone: "negative" | "caution"; label: string }) {
  return (
    <>
      <span aria-hidden className={`size-1.5 rounded-full ${tone === "negative" ? "bg-negative" : "bg-caution"}`} />
      <span className="sr-only">{label}</span>
    </>
  );
}

function TabCount({ n }: { n: number }) {
  return <span className="rounded-md bg-muted px-1.5 text-xs tabular-nums text-muted-foreground">{n}</span>;
}

type Position = { id: string; asset: VaultAsset; acct: NonNullable<UseVaultAssets["entries"][number]["acct"]> };

/**
 * Lend / Borrow / Your positions / Liquidations as tabs, one panel at a time. The selected tab lives in `?tab=`
 * (router.replace, no scroll) so deep links work; inactive panels are unmounted.
 */
function VaultTabs({
  account,
  vaultAssets,
  positions,
  positionLevel,
  dividends,
}: {
  account: UseAccountData;
  vaultAssets: UseVaultAssets;
  positions: Position[];
  positionLevel: "danger" | "caution" | undefined;
  dividends: ReturnType<typeof useDividendInputs>;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const urlTab = parseTab(searchParams.get("tab"), searchParams.has("asset"));
  const [tab, setTab] = useState<VaultTab>(urlTab);

  // Follow the URL when it changes from outside (the "Your positions" header link, back/forward, the nav link).
  useEffect(() => {
    setTab(urlTab);
  }, [urlTab]);

  const select = (next: VaultTab) => {
    setTab(next);
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", next);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  return (
    <Tabs value={tab} onValueChange={(v) => select(parseTab(String(v), false))}>
      <TabsList
        variant="line"
        aria-label="Vault sections"
        className="overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        <TabsTrigger value="lend" className="group-data-horizontal/tabs:after:bottom-0">
          Lend
        </TabsTrigger>
        <TabsTrigger value="borrow" className="group-data-horizontal/tabs:after:bottom-0">
          Borrow
        </TabsTrigger>
        <TabsTrigger value="positions" className="group-data-horizontal/tabs:after:bottom-0">
          Your positions
          {positions.length > 0 && <TabCount n={positions.length} />}
          {positionLevel === "danger" && <TabDot tone="negative" label="at risk" />}
          {positionLevel === "caution" && <TabDot tone="caution" label="health getting thin" />}
        </TabsTrigger>
        <TabsTrigger value="liquidations" className="group-data-horizontal/tabs:after:bottom-0">
          Liquidations
        </TabsTrigger>
      </TabsList>

      <TabsContent value="lend" className="pt-4">
        <ConnectGate message="Connect your wallet to lend, borrow and manage positions.">
          <div className="max-w-2xl">
            <LendPanel account={account} />
          </div>
        </ConnectGate>
      </TabsContent>
      <TabsContent value="borrow" className="pt-4">
        <ConnectGate message="Connect your wallet to lend, borrow and manage positions.">
          <div className="max-w-2xl">
            <BorrowPanel account={account} vaultAssets={vaultAssets} />
          </div>
        </ConnectGate>
      </TabsContent>
      <TabsContent value="positions" className="pt-4">
        <ConnectGate message="Connect your wallet to lend, borrow and manage positions.">
          <section aria-label="Your positions" className="space-y-3">
            {positions.length === 0 ? (
              <p className="rounded-xl bg-muted/50 px-5 py-6 text-sm text-muted-foreground">
                No collateral or debt yet. Deposit an asset in the Borrow tab to open a position.
              </p>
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
      </TabsContent>
      <TabsContent value="liquidations" className="pt-4">
        <LiquidationQueue account={account} vaultAssets={vaultAssets} />
      </TabsContent>
    </Tabs>
  );
}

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

  // Next-action callout (data already on this page): an at-risk or liquidatable position first, else a missing KYC.
  const atRisk = positions.find(({ acct }) => {
    if (acct.debt === 0n || acct.healthFactor === undefined) return false;
    const level = hfLevel(acct.healthFactor);
    return level === "danger" || level === "caution";
  });
  const atRiskDanger = atRisk?.acct.healthFactor !== undefined && hfLevel(atRisk.acct.healthFactor) === "danger";
  const positionLevel = atRisk ? (atRiskDanger ? "danger" : "caution") : undefined;
  const needsKyc = account.isConnected && account.kyc !== undefined && !account.kyc.isVerified;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Vault"
        description="Lend USDC, borrow against tokenised real-world assets, and let asset dividends repay your loan automatically."
        actions={
          positions.length > 0 ? (
            <Button variant="outline" nativeButton={false} render={<Link href="/vault?tab=positions" scroll={false} />}>
              Your positions
            </Button>
          ) : undefined
        }
      />

      {atRisk ? (
        <Alert variant={atRiskDanger ? "destructive" : "caution"}>
          <ShieldAlertIcon />
          <AlertTitle>
            {atRiskDanger
              ? `Your ${vaultAssetLabel(atRisk.asset)} loan is close to liquidation`
              : `Your ${vaultAssetLabel(atRisk.asset)} loan is getting tight`}
          </AlertTitle>
          <AlertDescription>
            Health factor {formatHf(atRisk.acct.healthFactor)}. Repay part of the debt or add collateral in Your positions.
          </AlertDescription>
        </Alert>
      ) : needsKyc ? (
        <Alert variant="caution">
          <TriangleAlertIcon />
          <AlertTitle>Identity verification needed</AlertTitle>
          <AlertDescription>
            Lending and borrowing require a verified wallet.{" "}
            <Link href="/onboarding" className="underline underline-offset-2">
              Verify on Onboarding
            </Link>
          </AlertDescription>
        </Alert>
      ) : null}

      <PoolStats vault={account.vault} />

      {/* useSearchParams needs a Suspense boundary because app/vault/page.tsx is static. */}
      <Suspense fallback={<Skeleton className="h-64 w-full" />}>
        <VaultTabs
          account={account}
          vaultAssets={vaultAssets}
          positions={positions}
          positionLevel={positionLevel}
          dividends={dividends}
        />
      </Suspense>
    </div>
  );
}
