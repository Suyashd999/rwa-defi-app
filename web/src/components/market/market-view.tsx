"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { isAddress } from "viem";

import { UnsupportedNetwork } from "@/components/unsupported-network";
import { ConnectGate } from "@/components/connect-gate";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAccountData } from "@/hooks/use-account-data";
import { useAccountAssets, useAllAssets } from "@/hooks/use-all-assets";
import { useAssets } from "@/hooks/use-assets";
import { useDeployment } from "@/hooks/use-deployment";

import { AssetsTable } from "./assets-table";
import { CreateListingForm } from "./create-listing-form";
import { MyListings } from "./my-listings";
import { listingAvailability, type MarketAsset } from "./onboarded";
import { OrderBook } from "./order-book";
import { useListings, type Listing } from "./use-listings";
import { useNowSeconds } from "./use-now";

const TABS = ["order-book", "assets", "sell"] as const;
type MarketTab = (typeof TABS)[number];

function parseTab(raw: string | null): MarketTab | undefined {
  return TABS.find((t) => t === raw);
}

function TabCount({ n }: { n: number }) {
  return <span className="rounded-md bg-muted px-1.5 text-xs tabular-nums text-muted-foreground">{n}</span>;
}

/**
 * Market as three tabs (Order book, Assets, Sell), one full-width panel at a time. The selected tab lives in
 * `?tab=` (router.replace, no scroll). Absent or invalid `?tab=` means Order book, except that an `?asset=<address>`
 * deep link opens Assets (where that asset's row is highlighted and expanded). `?asset=` also reorders the order book
 * and preselects the asset in the listing form. `useSearchParams` lives inside a Suspense boundary here because
 * `app/market/page.tsx` is static. Inactive panels are unmounted (base-ui default).
 */
export function MarketView() {
  return (
    <Suspense fallback={<MarketBody focusAsset={undefined} rawTab={null} paramsString="" />}>
      <MarketWithParams />
    </Suspense>
  );
}

function MarketWithParams() {
  const params = useSearchParams();
  const raw = params.get("asset");
  const focusAsset = raw && isAddress(raw, { strict: false }) ? raw.toLowerCase() : undefined;
  return <MarketBody focusAsset={focusAsset} rawTab={params.get("tab")} paramsString={params.toString()} />;
}

function MarketBody({
  focusAsset,
  rawTab,
  paramsString,
}: {
  focusAsset: string | undefined;
  rawTab: string | null;
  paramsString: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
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

  const urlTab: MarketTab = parseTab(rawTab) ?? (focusAsset ? "assets" : "order-book");
  const [tab, setTab] = useState<MarketTab>(urlTab);
  // Follow the URL when it changes from outside (header link, back/forward, the nav link).
  useEffect(() => {
    setTab(urlTab);
  }, [urlTab]);

  const hrefForTab = (next: MarketTab) => {
    const p = new URLSearchParams(paramsString);
    p.set("tab", next);
    return `${pathname}?${p.toString()}`;
  };
  const select = (next: MarketTab) => {
    setTab(next);
    router.replace(hrefForTab(next), { scroll: false });
  };

  const assetOf = useCallback(
    (l: Listing): MarketAsset | undefined => (l.assetKey ? byKey[l.assetKey] : all.byAddress[l.asset.toLowerCase()]),
    [byKey, all.byAddress],
  );

  const focusLoaded = !!focusAsset && [...assets, ...onboarded].some((a) => a.address.toLowerCase() === focusAsset);
  useEffect(() => {
    // The row only exists while the Assets tab is mounted.
    if (!focusLoaded || !focusAsset || tab !== "assets") return;
    document.getElementById(`asset-${focusAsset}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [focusLoaded, focusAsset, tab]);

  // Same visibility rule as the order book's default view (seed: funded; onboarded: not stale).
  const orderBookCount = listings.listings.filter((l) =>
    l.assetKey !== null ? l.funded : listingAvailability(l, assetOf(l), l.fundingKnown).kind !== "stale",
  ).length;
  const myListingCount = listings.listings.filter(
    (l) => account.address !== undefined && l.seller.toLowerCase() === account.address.toLowerCase(),
  ).length;
  const assetCount = assets.length + onboarded.length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Market"
        description="Tokenized real-world assets with transparent pricing. Trading is limited to KYC-verified wallets."
        actions={
          <Button variant="outline" nativeButton={false} render={<Link href={hrefForTab("sell")} scroll={false} />}>
            Sell tokens
          </Button>
        }
      />

      {!isSupported ? (
        <UnsupportedNetwork />
      ) : (
        <Tabs value={tab} onValueChange={(v) => select(parseTab(String(v)) ?? "order-book")}>
          <TabsList
            variant="line"
            aria-label="Market sections"
            className="overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            <TabsTrigger value="order-book" className="group-data-horizontal/tabs:after:bottom-0">
              Order book
              {!listings.isLoading && <TabCount n={orderBookCount} />}
            </TabsTrigger>
            <TabsTrigger value="assets" className="group-data-horizontal/tabs:after:bottom-0">
              Assets
              {assetCount > 0 && <TabCount n={assetCount} />}
            </TabsTrigger>
            <TabsTrigger value="sell" className="group-data-horizontal/tabs:after:bottom-0">
              Sell
              {myListingCount > 0 && <TabCount n={myListingCount} />}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="order-book" className="pt-4">
            <OrderBook
              listings={listings.listings}
              isLoading={listings.isLoading}
              error={listings.error}
              assetOf={assetOf}
              account={account}
              focusAsset={focusAsset}
            />
          </TabsContent>

          <TabsContent value="assets" className="space-y-3 pt-4">
            <p className="max-w-[70ch] text-[13px] leading-[18px] text-muted-foreground">
              What each token is worth, at a glance. Select a row for terms, supply, the pricing formula and provenance.
            </p>
            {assetsLoading && assets.length === 0 ? (
              <Skeleton className="h-48 w-full" />
            ) : assets.length === 0 ? (
              <p className="text-sm text-negative">
                Could not read assets from the chain{assetsError ? `: ${assetsError.message.split("\n")[0]}` : "."}
              </p>
            ) : (
              <AssetsTable assets={[...assets, ...onboarded]} now={now} focusAsset={focusAsset} />
            )}
            {all.error && onboarded.length === 0 && assets.length > 0 && (
              <p className="text-[13px] text-muted-foreground">
                Onboarded work-order tokens could not be loaded: {all.error.message.split("\n")[0]}
              </p>
            )}
          </TabsContent>

          <TabsContent value="sell" className="space-y-3 pt-4">
            <p className="max-w-[70ch] text-[13px] leading-[18px] text-muted-foreground">
              List tokens from your wallet at a fixed price and manage your open listings.
            </p>
            <ConnectGate message="Connect your wallet to create or manage listings.">
              <div className="grid items-start gap-4 lg:grid-cols-2">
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
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}
