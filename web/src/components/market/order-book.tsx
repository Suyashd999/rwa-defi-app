"use client";

import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import type { UseAccountData } from "@/hooks/use-account-data";
import type { AssetInfo } from "@/hooks/use-assets";
import type { AssetKey } from "@/lib/assets";
import { formatToken, formatUsdc, shortAddr } from "@/lib/format";
import { premiumToFairBps } from "@/lib/risk";
import { cn } from "@/lib/utils";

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

  return (
    <Card>
      <CardHeader>
        <CardTitle>Order book</CardTitle>
        <CardDescription>
          Peer-to-peer listings, settled atomically in USDC. Both sides must be KYC-verified. Listings whose seller no
          longer holds or has approved enough tokens are hidden.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {isLoading && visible.length === 0 ? (
          <Skeleton className="h-28 w-full" />
        ) : error && visible.length === 0 ? (
          <p className="text-sm text-red-400">Could not load listings: {error.message.split("\n")[0]}</p>
        ) : visible.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">No open listings. Create one below.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>#</TableHead>
                <TableHead>Asset</TableHead>
                <TableHead>Seller</TableHead>
                <TableHead className="text-right">Remaining</TableHead>
                <TableHead className="text-right">Price</TableHead>
                <TableHead className="text-right">vs fair value</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((l) => {
                const asset = byKey[l.assetKey];
                const fair = asset?.fairValue;
                const premium = fair !== undefined ? premiumToFairBps(l.pricePerToken, fair) : undefined;
                const own = me !== undefined && l.seller.toLowerCase() === me;
                return (
                  <TableRow key={l.id.toString()}>
                    <TableCell className="text-muted-foreground">{l.id.toString()}</TableCell>
                    <TableCell className="font-medium">{asset?.symbol || l.assetKey}</TableCell>
                    <TableCell>
                      {own ? <Badge variant="secondary">You</Badge> : <span title={l.seller}>{shortAddr(l.seller)}</span>}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatToken(l.remaining, 2)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatUsdc(l.pricePerToken, 4)}</TableCell>
                    <TableCell
                      className={cn(
                        "text-right tabular-nums",
                        premium !== undefined && premium < 0n && "text-emerald-400",
                        premium !== undefined && premium > 0n && "text-amber-400",
                      )}
                      title={fair === undefined ? "Fair value unavailable (stale price)" : undefined}
                    >
                      {signedBps(premium)}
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
          </Table>
        )}
      </CardContent>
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
