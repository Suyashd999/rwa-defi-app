"use client";

import { Suspense, useCallback, useEffect, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { isAddress } from "viem";

import { UnsupportedNetwork } from "@/components/unsupported-network";
import { ConnectGate } from "@/components/connect-gate";
import { Skeleton } from "@/components/ui/skeleton";
import { useAccountData } from "@/hooks/use-account-data";
import { useAccountAssets, useAllAssets } from "@/hooks/use-all-assets";
import { useAssets } from "@/hooks/use-assets";
import { useDeployment } from "@/hooks/use-deployment";

import { AssetCard } from "./asset-card";
import { CreateListingForm } from "./create-listing-form";
import { MyListings } from "./my-listings";
import type { MarketAsset } from "./onboarded";
import { OrderBook } from "./order-book";
import { useListings, type Listing } from "./use-listings";
import { useNowSeconds } from "./use-now";

/**
 * Market. `?asset=<address>` highlights that asset, lists its order-book rows first and preselects it in the
 * listing form. `useSearchParams` lives inside a Suspense boundary here because `app/market/page.tsx` is static.
 */
export function MarketView() {
  return (
    <Suspense fallback={<MarketBody focusAsset={undefined} />}>
      <MarketWithParams />
    </Suspense>
  );
}

function MarketWithParams() {
  const params = useSearchParams();
  const raw = params.get("asset");
  const focusAsset = raw && isAddress(raw, { strict: false }) ? raw.toLowerCase() : undefined;
  return <MarketBody focusAsset={focusAsset} />;
}

function MarketBody({ focusAsset }: { focusAsset: string | undefined }) {
  const { isSupported } = useDeployment();
  // Seed assets keep their original source and order (the demo asserts on them).
  const { assets, byKey, isLoading: assetsLoading, error: assetsError } = useAssets();
  // Onboarded work-order tokens appear automatically once tokenized (factory + applicationIdByToken).
  const all = useAllAssets();
  const accountAssets = useAccountAssets();
  const onboarded = useMemo<MarketAsset[]>(() => all.assets.filter((a) => a.source === "onboarding"), [all.assets]);
  const listings = useListings(all.byAddress);
  const account = useAccountData();
  const now = useNowSeconds();

  const assetOf = useCallback(
    (l: Listing): MarketAsset | undefined => (l.assetKey ? byKey[l.assetKey] : all.byAddress[l.asset.toLowerCase()]),
    [byKey, all.byAddress],
  );

  const focusLoaded = !!focusAsset && [...assets, ...onboarded].some((a) => a.address.toLowerCase() === focusAsset);
  useEffect(() => {
    if (!focusLoaded || !focusAsset) return;
    document.getElementById(`asset-${focusAsset}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [focusLoaded, focusAsset]);

  return (
    <div className="space-y-8">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Market</h1>
        <p className="text-sm text-muted-foreground">
          Tokenized real-world assets with transparent pricing. Trading is limited to KYC-verified wallets.
        </p>
      </header>

      {!isSupported ? (
        <UnsupportedNetwork />
      ) : (
        <>
          <section aria-label="Assets" className="grid gap-4 lg:grid-cols-2">
            {assetsLoading && assets.length === 0 ? (
              <>
                <Skeleton className="h-96 w-full" />
                <Skeleton className="h-96 w-full" />
              </>
            ) : assets.length === 0 ? (
              <p className="text-sm text-red-400 lg:col-span-2">
                Could not read assets from the chain{assetsError ? `: ${assetsError.message.split("\n")[0]}` : "."}
              </p>
            ) : (
              <>
                {assets.map((a) => (
                  <AssetCard key={a.key} asset={a} now={now} highlighted={focusAsset === a.address.toLowerCase()} />
                ))}
                {onboarded.map((a) => (
                  <AssetCard key={a.address} asset={a} now={now} highlighted={focusAsset === a.address.toLowerCase()} />
                ))}
              </>
            )}
            {all.error && onboarded.length === 0 && assets.length > 0 && (
              <p className="text-xs text-muted-foreground lg:col-span-2">
                Onboarded work-order tokens could not be loaded: {all.error.message.split("\n")[0]}
              </p>
            )}
          </section>

          <section aria-label="Order book">
            <OrderBook
              listings={listings.listings}
              isLoading={listings.isLoading}
              error={listings.error}
              assetOf={assetOf}
              account={account}
              focusAsset={focusAsset}
            />
          </section>

          <section aria-label="Sell">
            <ConnectGate message="Connect your wallet to create or manage listings.">
              <div className="grid gap-4 lg:grid-cols-2">
                <CreateListingForm
                  byKey={byKey}
                  account={account}
                  listings={listings.listings}
                  onboardedAssets={onboarded}
                  onboardedAccounts={accountAssets.byAddress}
                  preselect={focusAsset}
                />
                <MyListings listings={listings.listings} assetOf={assetOf} address={account.address} />
              </div>
            </ConnectGate>
          </section>
        </>
      )}
    </div>
  );
}
