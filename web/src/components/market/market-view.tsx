"use client";

import { UnsupportedNetwork } from "@/components/unsupported-network";
import { ConnectGate } from "@/components/connect-gate";
import { Skeleton } from "@/components/ui/skeleton";
import { useAccountData } from "@/hooks/use-account-data";
import { useAssets } from "@/hooks/use-assets";
import { useDeployment } from "@/hooks/use-deployment";

import { AssetCard } from "./asset-card";
import { CreateListingForm } from "./create-listing-form";
import { MyListings } from "./my-listings";
import { OrderBook } from "./order-book";
import { useListings } from "./use-listings";
import { useNowSeconds } from "./use-now";

export function MarketView() {
  const { isSupported } = useDeployment();
  const { assets, byKey, isLoading: assetsLoading, error: assetsError } = useAssets();
  const listings = useListings();
  const account = useAccountData();
  const now = useNowSeconds();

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
              assets.map((a) => <AssetCard key={a.key} asset={a} now={now} />)
            )}
          </section>

          <section aria-label="Order book">
            <OrderBook
              listings={listings.listings}
              isLoading={listings.isLoading}
              error={listings.error}
              byKey={byKey}
              account={account}
            />
          </section>

          <section aria-label="Sell">
            <ConnectGate message="Connect your wallet to create or manage listings.">
              <div className="grid gap-4 lg:grid-cols-2">
                <CreateListingForm byKey={byKey} account={account} listings={listings.listings} />
                <MyListings listings={listings.listings} byKey={byKey} address={account.address} />
              </div>
            </ConnectGate>
          </section>
        </>
      )}
    </div>
  );
}
