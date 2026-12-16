"use client";

import { rWAMarketplaceAbi } from "@/abi";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DetailsField, DetailsGrid, DetailsList, DetailsSection, ExpandableRow, ExpandableTable,
} from "@/components/ui/expandable-table";
import { TableCell, TableHead } from "@/components/ui/table";
import { useDeployment } from "@/hooks/use-deployment";
import { useTx } from "@/hooks/use-tx";
import { formatToken, formatUsdc, shortAddr } from "@/lib/format";

import { buyCost } from "./math";
import { isOnboarded, listingAvailability, type MarketAsset } from "./onboarded";
import type { Listing } from "./use-listings";

/** The connected wallet's own live listings, with Cancel and a visibility reason. */
export function MyListings({
  listings,
  assetOf,
  address,
}: {
  listings: Listing[];
  assetOf: (l: Listing) => MarketAsset | undefined;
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
    <Card className="gap-4">
      <CardHeader>
        <CardTitle>Your listings</CardTitle>
        <CardDescription>Cancelling deletes the listing; your tokens never left your wallet.</CardDescription>
      </CardHeader>
      <CardContent className="px-0 [&_td:first-child]:pl-(--card-spacing) [&_td:last-child]:pr-(--card-spacing) [&_th:first-child]:pl-(--card-spacing) [&_th:last-child]:pr-(--card-spacing)">
        {mine.length === 0 ? (
          <p className="px-(--card-spacing) py-4 text-center text-sm text-muted-foreground">You have no open listings.</p>
        ) : (
          <ExpandableTable
            aria-label="Your listings"
            header={
              <>
                <TableHead>Asset</TableHead>
                <TableHead className="text-right">Remaining</TableHead>
                <TableHead className="text-right">Price</TableHead>
                <TableHead>Visibility</TableHead>
                <TableHead className="text-right"><span className="sr-only">Actions</span></TableHead>
              </>
            }
          >
            {mine.map((l) => {
              const asset = assetOf(l);
              const stale = isOnboarded(asset) ? listingAvailability(l, asset, l.fundingKnown) : undefined;
              const symbol = asset?.symbol || l.assetKey || shortAddr(l.asset);
              return (
                <ExpandableRow
                  key={l.id.toString()}
                  id={l.id.toString()}
                  label={`listing #${l.id}`}
                  colSpan={5}
                  cells={
                    <>
                      <TableCell className="font-medium">
                        {symbol}
                        <span className="block text-[13px] leading-[18px] font-normal text-muted-foreground">
                          Listing #{l.id.toString()}
                        </span>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{formatToken(l.remaining, 2)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatUsdc(l.pricePerToken, 4)}</TableCell>
                      <TableCell>
                        {stale?.kind === "stale" ? (
                          <Badge variant="negative" title={stale.reason}>
                            Stale: cancel this listing
                          </Badge>
                        ) : l.funded ? (
                          <Badge variant="positive">Live</Badge>
                        ) : (
                          <Badge
                            variant="caution"
                            title={stale ? "Greyed out in the order book: buyers cannot fill it" : "Hidden from the order book"}
                          >
                            {stale ? "Unfillable" : "Hidden"}: {l.sellerBalance < l.remaining ? "balance too low" : "allowance too low"}
                          </Badge>
                        )}
                      </TableCell>
                    </>
                  }
                  actions={
                    <Button size="sm" variant="outline" disabled={isPending} onClick={() => cancel(l)}>
                      Cancel
                    </Button>
                  }
                  details={
                    <DetailsGrid>
                      <DetailsSection title="Sale">
                        <DetailsList>
                          <DetailsField label="Listing">#{l.id.toString()}</DetailsField>
                          <DetailsField label="Total if filled">{formatUsdc(buyCost(l.remaining, l.pricePerToken))}</DetailsField>
                        </DetailsList>
                      </DetailsSection>
                      <DetailsSection title="Your wallet">
                        <DetailsList>
                          <DetailsField label="Token balance">{formatToken(l.sellerBalance, 2)}</DetailsField>
                          <DetailsField label="Marketplace approval">{formatToken(l.sellerAllowance, 2)}</DetailsField>
                        </DetailsList>
                      </DetailsSection>
                      <DetailsSection title="Token">
                        <p className="font-mono text-xs break-all" title={l.asset}>{l.asset}</p>
                      </DetailsSection>
                    </DetailsGrid>
                  }
                />
              );
            })}
          </ExpandableTable>
        )}
      </CardContent>
    </Card>
  );
}
