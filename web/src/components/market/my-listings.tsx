"use client";

import { rWAMarketplaceAbi } from "@/abi";
import { DataTable } from "@/components/app/data-table";
import { EmptyState } from "@/components/app/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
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
    <Card className="gap-0 overflow-hidden p-0">
      <CardHeader className="pt-(--card-spacing) pb-4">
        <CardTitle>Your listings</CardTitle>
        <CardDescription>Cancelling deletes the listing; your tokens never left your wallet.</CardDescription>
      </CardHeader>
      {mine.length === 0 ? (
        <CardContent className="pb-(--card-spacing)">
          <EmptyState title="You have no open listings." />
        </CardContent>
      ) : (
        <DataTable bare aria-label="Your listings">
          <TableHeader>
            <TableRow>
              <TableHead>#</TableHead>
              <TableHead>Asset</TableHead>
              <TableHead className="text-right">Remaining</TableHead>
              <TableHead className="text-right">Price</TableHead>
              <TableHead>Visibility</TableHead>
              <TableHead>
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {mine.map((l) => (
              <TableRow key={l.id.toString()}>
                <TableCell className="text-muted-foreground tabular-nums">{l.id.toString()}</TableCell>
                <TableCell className="font-medium">{byKey[l.assetKey]?.symbol || l.assetKey}</TableCell>
                <TableCell className="text-right tabular-nums">{formatToken(l.remaining, 2)}</TableCell>
                <TableCell className="text-right tabular-nums">{formatUsdc(l.pricePerToken, 4)}</TableCell>
                <TableCell>
                  {l.funded ? (
                    <Badge variant="success">Live</Badge>
                  ) : (
                    <Badge variant="warning" title="Hidden from the order book">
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
        </DataTable>
      )}
    </Card>
  );
}
