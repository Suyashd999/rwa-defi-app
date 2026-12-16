"use client";

import { useState } from "react";

import { DisabledReason } from "@/components/onboarding-shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { UseAccountData } from "@/hooks/use-account-data";
import { formatToken, formatUsdc, shortAddr } from "@/lib/format";
import { premiumToFairBps } from "@/lib/risk";
import { cn } from "@/lib/utils";

import { BuyDialog } from "./buy-dialog";
import { buyCost, signedBps } from "./math";
import { listingAvailability, type ListingAvailability, type MarketAsset } from "./onboarded";
import type { Listing } from "./use-listings";

export type OrderBookProps = {
  listings: Listing[];
  isLoading: boolean;
  error: Error | null;
  /** resolves a listing's asset: seed assets by key, onboarded work-order tokens by address */
  assetOf: (l: Listing) => MarketAsset | undefined;
  account: UseAccountData;
  /** lowercase asset address to show first (from `?asset=`) */
  focusAsset?: string;
};

type Row = { listing: Listing; asset: MarketAsset | undefined; availability: ListingAvailability };

/**
 * Live order book. Seed assets (INV-ACME, GOLD-1G): funded listings only, cheapest first per asset, exactly as
 * before. Onboarded work-order tokens (spec 6.8): unfillable listings are greyed with the reason and sorted last;
 * listings on Settled / Defaulted tokens are hidden behind "Show stale listings (n)".
 */
export function OrderBook({ listings, isLoading, error, assetOf, account, focusAsset }: OrderBookProps) {
  const [buyingId, setBuyingId] = useState<bigint | null>(null);
  const [showStale, setShowStale] = useState(false);

  const seedRows: Row[] = listings
    .filter((l) => l.assetKey !== null && l.funded)
    .sort((a, b) =>
      a.assetKey === b.assetKey ? (a.pricePerToken < b.pricePerToken ? -1 : 1) : (a.assetKey ?? "") < (b.assetKey ?? "") ? 1 : -1,
    )
    .map((l) => ({ listing: l, asset: assetOf(l), availability: { kind: "ok" } }));

  const onboardedAll: Row[] = listings
    .filter((l) => l.assetKey === null)
    .map((l) => {
      const asset = assetOf(l);
      return { listing: l, asset, availability: listingAvailability(l, asset, l.fundingKnown) };
    });
  const rank = (r: Row) => (r.availability.kind === "ok" ? 0 : r.availability.kind === "loading" ? 1 : 2);
  const focusFirst = (r: Row) => (focusAsset && r.listing.asset.toLowerCase() === focusAsset ? 0 : 1);
  const onboardedLive = onboardedAll
    .filter((r) => r.availability.kind !== "stale")
    .sort((a, b) => {
      const d = rank(a) - rank(b) || focusFirst(a) - focusFirst(b);
      if (d !== 0) return d;
      const sa = a.asset?.symbol ?? "";
      const sb = b.asset?.symbol ?? "";
      if (sa !== sb) return sa < sb ? -1 : 1;
      return a.listing.pricePerToken < b.listing.pricePerToken ? -1 : a.listing.pricePerToken > b.listing.pricePerToken ? 1 : 0;
    });
  const staleRows = onboardedAll.filter((r) => r.availability.kind === "stale");

  const visible: Row[] = [...seedRows, ...onboardedLive, ...(showStale ? staleRows : [])];
  const buying = visible.find((r) => r.listing.id === buyingId) ?? null;
  const me = account.address?.toLowerCase();

  return (
    <Card className="gap-4">
      <CardHeader>
        <CardTitle>Order book</CardTitle>
        <CardDescription className="max-w-[70ch]">
          Peer-to-peer listings, settled atomically in USDC. Both sides must be KYC-verified. Listings whose seller no
          longer holds or has approved enough tokens are hidden.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 px-0">
        {isLoading && visible.length === 0 ? (
          <div className="px-(--card-spacing)"><Skeleton className="h-28 w-full" /></div>
        ) : error && visible.length === 0 ? (
          <p className="px-(--card-spacing) text-sm text-negative">Could not load listings: {error.message.split("\n")[0]}</p>
        ) : visible.length === 0 ? (
          <p className="px-(--card-spacing) py-6 text-center text-sm text-muted-foreground">No open listings. Create one from the Sell tab.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-(--card-spacing)">Asset</TableHead>
                <TableHead className="hidden md:table-cell">Seller</TableHead>
                <TableHead className="text-right">Remaining</TableHead>
                <TableHead className="text-right">Price</TableHead>
                <TableHead className="text-right">vs fair value</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead className="sticky right-0 bg-muted pr-(--card-spacing) text-right border-l border-border shadow-[-8px_0_8px_-8px_rgb(16_24_40/0.12)]">Buy</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map(({ listing: l, asset, availability }) => {
                const fair = asset?.fairValue;
                const premium = fair !== undefined ? premiumToFairBps(l.pricePerToken, fair) : undefined;
                const own = me !== undefined && l.seller.toLowerCase() === me;
                const blocked = availability.kind !== "ok" ? availability.reason : undefined;
                const reason = blocked ?? (own ? "Your own listing" : !account.isConnected ? "Connect a wallet to buy" : undefined);
                return (
                  <TableRow
                    key={l.id.toString()}
                    data-testid={`listing-${l.id.toString()}`}
                    className={cn(blocked && "bg-muted/30 text-muted-foreground")}
                  >
                    <TableCell className="pl-(--card-spacing) font-medium">
                      {asset?.symbol || l.assetKey || shortAddr(l.asset)}
                      <span className="block text-xs font-normal text-muted-foreground">
                        Listing #{l.id.toString()}
                        {asset?.provenance && <> · {asset.provenance.workOrderRef}</>}
                      </span>
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      {own ? <Badge variant="neutral">You</Badge> : <span className="font-mono text-xs" title={l.seller}>{shortAddr(l.seller)}</span>}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatToken(l.remaining, 2)}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{formatUsdc(l.pricePerToken, 4)}</TableCell>
                    <TableCell
                      className={cn(
                        "text-right font-medium tabular-nums",
                        premium !== undefined && premium < 0n && "text-positive",
                        premium !== undefined && premium > 0n && "text-caution",
                      )}
                      title={fair === undefined ? "Fair value unavailable (stale price)" : undefined}
                    >
                      {signedBps(premium)}
                      <span className="block text-xs font-normal text-muted-foreground">
                        {fair === undefined ? "no fair value" : `fair ${formatUsdc(fair, 4)}`}
                      </span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatUsdc(buyCost(l.remaining, l.pricePerToken))}</TableCell>
                    <TableCell className="sticky right-0 bg-card pr-(--card-spacing) text-right border-l border-border shadow-[-8px_0_8px_-8px_rgb(16_24_40/0.12)]">
                      {blocked ? (
                        <div className="flex flex-col items-end gap-1">
                          <Tooltip>
                            <TooltipTrigger render={<span tabIndex={0} className="inline-flex" aria-label={blocked} />}>
                              <Button size="sm" disabled>
                                Buy
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>{blocked}</TooltipContent>
                          </Tooltip>
                          <DisabledReason reason={blocked} className="max-w-32 text-right whitespace-normal sm:max-w-56" />
                        </div>
                      ) : (
                        <div className="flex flex-col items-end gap-1">
                          <Button
                            size="sm"
                            disabled={own || !account.isConnected}
                            title={reason}
                            onClick={() => setBuyingId(l.id)}
                          >
                            Buy
                          </Button>
                          {reason && <DisabledReason reason={reason} className="max-w-28 text-right whitespace-normal sm:max-w-40" />}
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
        {staleRows.length > 0 && (
          <Button
            variant="ghost"
            size="sm"
            className="mx-(--card-spacing)"
            aria-expanded={showStale}
            onClick={() => setShowStale((v) => !v)}
          >
            {showStale ? "Hide stale listings" : `Show stale listings (${staleRows.length})`}
          </Button>
        )}
      </CardContent>
      <BuyDialog
        listing={buying?.listing ?? null}
        asset={buying?.asset}
        onClose={() => setBuyingId(null)}
        isConnected={account.isConnected}
        isOwn={buying !== null && me !== undefined && buying.listing.seller.toLowerCase() === me}
        kyc={account.kyc}
        usdcBalance={account.usdc.balance}
      />
    </Card>
  );
}
