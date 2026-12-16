"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ExternalLink } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useActivity, type ActivityItem } from "@/hooks/use-activity";
import { useDeployment } from "@/hooks/use-deployment";
import { ASSET_LABELS } from "@/lib/assets";
import { explorerTxUrl } from "@/lib/explorer";
import { formatDate, shortHash } from "@/lib/format";

import { collapseActivity } from "./compute";
import { TABLE_EDGE } from "./metric";

const PAGE = 10;

function contextLabel(item: ActivityItem): string {
  if (item.asset) return ASSET_LABELS[item.asset];
  return item.contract === "INV_ACME" || item.contract === "GOLD_1G" ? ASSET_LABELS[item.contract] : item.contract;
}

function TxLink({ chainId, hash }: { chainId: number; hash: string }) {
  const url = explorerTxUrl(chainId, hash);
  if (!url) {
    // Local chain: no explorer, show the hash (full value on hover / selectable).
    return (
      <span className="font-mono text-[13px] text-muted-foreground" title={hash}>
        {shortHash(hash)}
      </span>
    );
  }
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 font-mono text-[13px] underline-offset-4 hover:underline"
    >
      {shortHash(hash)}
      <ExternalLink className="size-3" aria-hidden />
    </a>
  );
}

export function ActivitySection() {
  const { items: raw, isLoading, isFetching, error } = useActivity();
  const { chainId } = useDeployment();
  const items = useMemo(() => collapseActivity(raw), [raw]);
  const [shown, setShown] = useState(PAGE);
  const visible = items.slice(0, shown);

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>Activity</CardTitle>
        <CardDescription>Your on-chain history, newest first (reconstructed from contract logs).</CardDescription>
        <CardAction>
          {isFetching && !isLoading && <span className="text-[13px] text-muted-foreground">Refreshing…</span>}
        </CardAction>
      </CardHeader>
      <CardContent className={TABLE_EDGE}>
        {isLoading ? (
          <div className="space-y-2 px-(--card-spacing)">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
          </div>
        ) : error ? (
          <p className="px-(--card-spacing) text-sm text-negative">Could not load activity: {error.message.split("\n")[0]}</p>
        ) : items.length === 0 ? (
          <p className="max-w-[70ch] px-(--card-spacing) text-sm text-muted-foreground">
            No activity yet. Claim USDC from the faucet and verify your identity on the{" "}
            <Link href="/onboarding" className="text-primary underline-offset-4 hover:underline">
              Onboarding tab
            </Link>{" "}
            to get started.
          </p>
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="min-w-[16rem]">Event</TableHead>
                  <TableHead>Asset</TableHead>
                  <TableHead>Time</TableHead>
                  <TableHead className="text-right">Block</TableHead>
                  <TableHead className="text-right">Tx</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="min-w-[16rem] whitespace-normal">{item.label}</TableCell>
                    <TableCell>
                      <Badge variant="neutral">{contextLabel(item)}</Badge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">
                      {item.timestamp === undefined ? "—" : formatDate(item.timestamp, { time: true })}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground">
                      {item.blockNumber.toString()}
                    </TableCell>
                    <TableCell className="text-right">
                      <TxLink chainId={chainId} hash={item.txHash} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {items.length > shown && (
              <div className="mt-3 flex justify-center px-(--card-spacing)">
                <Button variant="outline" size="sm" onClick={() => setShown((n) => n + PAGE)}>
                  Show more ({items.length - shown} older)
                </Button>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
