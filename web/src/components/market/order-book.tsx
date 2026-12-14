"use client";

import { useState } from "react";

import { DataTable } from "@/components/app/data-table";
import { EmptyState } from "@/components/app/empty-state";
import { Notice } from "@/components/app/notice";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { UseAccountData } from "@/hooks/use-account-data";
import type { AssetInfo } from "@/hooks/use-assets";
import type { AssetKey } from "@/lib/assets";
import { formatToken, formatUsdc, shortAddr } from "@/lib/format";
import { premiumToFairBps } from "@/lib/risk";

import { BuyDialog } from "./buy-dialog";
import { buyCost, signedBps } from "./math";
import type { Listing } from "./use-listings";

export type OrderBookProps = {
  listings: Listing[];
  isLoading: boolean;
  error: Error | null;
  byKey: Partial<Record<AssetKey, AssetInfo>>;
  account: UseAccountData;
};

/** Live order book: funded listings only (seller balance and allowance cover `remaining`), cheapest first per asset. */
export function OrderBook({ listings, isLoading, error, byKey, account }: OrderBookProps) {
  const [buyingId, setBuyingId] = useState<bigint | null>(null);
  const visible = listings
    .filter((l) => l.funded)
    .sort((a, b) => (a.assetKey === b.assetKey ? (a.pricePerToken < b.pricePerToken ? -1 : 1) : a.assetKey < b.assetKey ? 1 : -1));
  const buying = visible.find((l) => l.id === buyingId) ?? null;
  const me = account.address?.toLowerCase();

  /** One view-model per listing, shared by the stacked mobile list and the md+ table. */
  function rowFor(l: Listing) {
    const asset = byKey[l.assetKey];
    const fair = asset?.fairValue;
    const premium = fair !== undefined ? premiumToFairBps(l.pricePerToken, fair) : undefined;
    const premiumNode =
      premium === undefined ? (
        signedBps(premium)
      ) : (
        <Badge variant={premium < 0n ? "success" : premium > 0n ? "danger" : "neutral"}>{signedBps(premium)}</Badge>
      );
    return {
      symbol: asset?.symbol || l.assetKey,
      fair,
      own: me !== undefined && l.seller.toLowerCase() === me,
      premiumNode,
    };
  }

  return (
    <Card className="gap-0 overflow-hidden p-0">
      <CardHeader className="pt-(--card-spacing) pb-4">
        <CardTitle>Order book</CardTitle>
        <CardDescription>
          Peer-to-peer listings, settled in USDC in one transaction. Both sides must be KYC-verified. Listings the
          seller can no longer fill are hidden.
        </CardDescription>
      </CardHeader>
      {isLoading && visible.length === 0 ? (
        <CardContent className="pb-(--card-spacing)">
          <Skeleton className="h-28 w-full" />
        </CardContent>
      ) : error && visible.length === 0 ? (
        <CardContent className="pb-(--card-spacing)">
          <Notice tone="danger">Could not load listings: {error.message.split("\n")[0]}</Notice>
        </CardContent>
      ) : visible.length === 0 ? (
        <CardContent className="pb-(--card-spacing)">
          <EmptyState title="No open listings. Create one below." />
        </CardContent>
      ) : (
        <>
          <ul aria-label="Open listings" className="divide-y divide-border border-t border-border md:hidden">
            {visible.map((l) => {
              const row = rowFor(l);
              return (
                <li key={l.id.toString()} className="flex flex-col gap-4 p-4">
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-medium">
                      {row.symbol} <span className="text-muted-foreground tabular-nums">#{l.id.toString()}</span>
                    </span>
                    {row.own ? (
                      <Badge variant="neutral">You</Badge>
                    ) : (
                      <span className="type-mono" title={l.seller}>
                        {shortAddr(l.seller)}
                      </span>
                    )}
                  </div>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                    <div className="min-w-0">
                      <dt className="type-label">Remaining</dt>
                      <dd className="tabular-nums">{formatToken(l.remaining, 2)}</dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="type-label">Price</dt>
                      <dd className="tabular-nums">{formatUsdc(l.pricePerToken, 4)}</dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="type-label">vs fair value</dt>
                      <dd className="tabular-nums">{row.premiumNode}</dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="type-label">Total</dt>
                      <dd className="tabular-nums">{formatUsdc(buyCost(l.remaining, l.pricePerToken))}</dd>
                    </div>
                  </dl>
                  <Button
                    className="w-full"
                    disabled={row.own || !account.isConnected}
                    title={row.own ? "Your own listing" : !account.isConnected ? "Connect a wallet to buy" : undefined}
                    onClick={() => setBuyingId(l.id)}
                  >
                    Buy
                  </Button>
                </li>
              );
            })}
          </ul>
          <DataTable bare className="max-md:hidden" aria-label="Open listings">
            <TableHeader>
              <TableRow>
                <TableHead>#</TableHead>
                <TableHead>Asset</TableHead>
                <TableHead>Seller</TableHead>
                <TableHead className="text-right">Remaining</TableHead>
                <TableHead className="text-right">Price</TableHead>
                <TableHead className="text-right">vs fair value</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead>
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((l) => {
                const { symbol, fair, own, premiumNode } = rowFor(l);
                return (
                  <TableRow key={l.id.toString()}>
                    <TableCell className="text-muted-foreground tabular-nums">{l.id.toString()}</TableCell>
                    <TableCell className="font-medium">{symbol}</TableCell>
                    <TableCell>
                      {own ? (
                        <Badge variant="neutral">You</Badge>
                      ) : (
                        <span className="type-mono" title={l.seller}>
                          {shortAddr(l.seller)}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatToken(l.remaining, 2)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatUsdc(l.pricePerToken, 4)}</TableCell>
                    <TableCell
                      className="text-right tabular-nums"
                      title={fair === undefined ? "Fair value unavailable (stale price)" : undefined}
                    >
                      {premiumNode}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatUsdc(buyCost(l.remaining, l.pricePerToken))}</TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="sm"
                        disabled={own || !account.isConnected}
                        title={own ? "Your own listing" : !account.isConnected ? "Connect a wallet to buy" : undefined}
                        onClick={() => setBuyingId(l.id)}
                      >
                        Buy
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </DataTable>
        </>
      )}
      <BuyDialog
        listing={buying}
        asset={buying ? byKey[buying.assetKey] : undefined}
        onClose={() => setBuyingId(null)}
        isConnected={account.isConnected}
        isOwn={buying !== null && me !== undefined && buying.seller.toLowerCase() === me}
        kyc={account.kyc}
        usdcBalance={account.usdc.balance}
      />
    </Card>
  );
}
