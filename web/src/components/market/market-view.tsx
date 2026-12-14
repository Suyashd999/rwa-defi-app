"use client";

import { useChainNow } from "@/components/admin/use-admin-chain";
import { PageHeader, PageShell } from "@/components/app/page-header";
import { Notice } from "@/components/app/notice";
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
import { PricingPanel } from "./pricing-explainer";
import { useListings } from "./use-listings";

export function MarketView() {
  const { isSupported } = useDeployment();
  const { assets, byKey, isLoading: assetsLoading, error: assetsError } = useAssets();
  const listings = useListings();
  const account = useAccountData();
  // Chain time (anvil can be warped), not the browser clock: maturity and spot-price age are judged against it.
  const now = useChainNow();

  return (
    <PageShell>
      <PageHeader
        title="Market"
        description="Tokenized real-world assets with a pricing formula you can read. Only KYC-verified wallets can trade."
      />

      {!isSupported ? (
        <UnsupportedNetwork />
      ) : (
        <>
          <section aria-label="Assets" className="flex flex-col gap-3 sm:gap-6">
            {assetsLoading && assets.length === 0 ? (
              <div className="grid gap-3 sm:gap-6 lg:grid-cols-2">
                <Skeleton className="h-96 w-full" />
                <Skeleton className="h-96 w-full" />
              </div>
            ) : assets.length === 0 ? (
              <Notice tone="danger">
                Could not read assets from the chain{assetsError ? `: ${assetsError.message.split("\n")[0]}` : "."}
              </Notice>
            ) : (
              <>
                <div className="grid gap-3 sm:gap-6 lg:grid-cols-2">
                  {assets.map((a) => (
                    <AssetCard key={a.key} asset={a} now={now} />
                  ))}
                </div>
                <PricingPanel assets={assets} now={now} />
              </>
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
              <div className="grid items-start gap-3 sm:gap-6 lg:grid-cols-2">
                <CreateListingForm byKey={byKey} account={account} listings={listings.listings} />
                <MyListings listings={listings.listings} byKey={byKey} address={account.address} />
              </div>
            </ConnectGate>
          </section>
        </>
      )}
    </PageShell>
  );
}
