"use client";

import { rWAMarketplaceAbi } from "@/abi";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import type { AssetInfo } from "@/hooks/use-assets";
import { useDeployment } from "@/hooks/use-deployment";
import { useTx } from "@/hooks/use-tx";
import type { AssetKey } from "@/lib/assets";
import { formatToken, formatUsdc } from "@/lib/format";

import type { Listing } from "./use-listings";

/** The connected wallet's own live listings, with Cancel and a visibility reason. */
export function MyListings({
  listings,
  byKey,
  address,
}: {
  listings: Listing[];
  byKey: Partial<Record<AssetKey, AssetInfo>>;
  address: string | undefined;
}) {
  const { deployment } = useDeployment();
  const { send, isPending } = useTx();
  const mine = listings.filter((l) => address !== undefined && l.seller.toLowerCase() === address.toLowerCase());

  function cancel(l: Listing) {
    void send({
      label: `Cancel listing #${l.id}`,
      address: deployment.RWAMarketplace,
      abi: rWAMarketplaceAbi,
      functionName: "cancel",
      args: [l.id],
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Your listings</CardTitle>
        <CardDescription>Cancelling deletes the listing; your tokens never left your wallet.</CardDescription>
      </CardHeader>
      <CardContent>
        {mine.length === 0 ? (
          <p className="py-4 text-center text-sm text-muted-foreground">You have no open listings.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>#</TableHead>
                <TableHead>Asset</TableHead>
                <TableHead className="text-right">Remaining</TableHead>
                <TableHead className="text-right">Price</TableHead>
                <TableHead>Visibility</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {mine.map((l) => (
                <TableRow key={l.id.toString()}>
                  <TableCell className="text-muted-foreground">{l.id.toString()}</TableCell>
                  <TableCell className="font-medium">{byKey[l.assetKey]?.symbol || l.assetKey}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatToken(l.remaining, 2)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatUsdc(l.pricePerToken, 4)}</TableCell>
                  <TableCell>
                    {l.funded ? (
                      <Badge className="bg-emerald-500/15 text-emerald-400">Live</Badge>
                    ) : (
                      <Badge className="bg-amber-500/15 text-amber-400" title="Hidden from the order book">
                        Hidden: {l.sellerBalance < l.remaining ? "balance too low" : "allowance too low"}
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button size="sm" variant="outline" disabled={isPending} onClick={() => cancel(l)}>
                      Cancel
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
