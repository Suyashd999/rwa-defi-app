"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ExternalLink, History } from "lucide-react";

import { DataTable } from "@/components/app/data-table";
import { EmptyState } from "@/components/app/empty-state";
import { Notice } from "@/components/app/notice";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useActivity, type ActivityItem } from "@/hooks/use-activity";
import { useDeployment } from "@/hooks/use-deployment";
import { ASSET_LABELS } from "@/lib/assets";
import { explorerTxUrl } from "@/lib/explorer";
import { formatDate, shortHash } from "@/lib/format";

import { BlockCard, TABLE_EDGE } from "./block-card";
import { collapseActivity } from "./compute";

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
      <span className="type-mono text-muted-foreground" title={hash}>
        {shortHash(hash)}
      </span>
    );
  }
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="link type-mono inline-flex items-center gap-1"
    >
      {shortHash(hash)}
      <ExternalLink className="size-4" aria-hidden />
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
    <BlockCard
      flush
      title="Activity"
      description="Your on-chain history, newest first, rebuilt from contract logs."
      action={isFetching && !isLoading ? <span className="type-label">Refreshing…</span> : undefined}
    >
      {isLoading ? (
        <div className="space-y-2 px-(--card-spacing)">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : error ? (
        <div className="px-(--card-spacing)">
          <Notice tone="danger" title="Could not load activity">
            {error.message.split("\n")[0]}
          </Notice>
        </div>
      ) : items.length === 0 ? (
        <div className="px-(--card-spacing)">
          <EmptyState
            icon={History}
            title="No activity yet"
            description="Verify your wallet and take test USDC on the Onboarding tab to begin."
            action={
              <Link href="/onboarding" className={buttonVariants({ variant: "secondary", size: "sm" })}>
                Open Onboarding
              </Link>
            }
          />
        </div>
      ) : (
        <>
          <div className="hidden md:block">
          <DataTable bare aria-label="Activity" className={TABLE_EDGE}>
            <TableHeader>
              <TableRow>
                <TableHead>Event</TableHead>
                <TableHead>Asset</TableHead>
                <TableHead>Time</TableHead>
                <TableHead className="text-right">Block</TableHead>
                <TableHead className="text-right">Tx</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((item) => (
                <TableRow key={item.id}>
                  <TableCell className="whitespace-normal">{item.label}</TableCell>
                  <TableCell>
                    <Badge variant="neutral">{contextLabel(item)}</Badge>
                  </TableCell>
                  <TableCell className="whitespace-nowrap tabular-nums text-muted-foreground">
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
          </DataTable>
          </div>
          <ul aria-label="Activity" className="md:hidden">
            {visible.map((item) => (
              <li key={item.id} className="space-y-1 border-b border-border px-(--card-spacing) py-3 last:border-0">
                <p className="text-sm">{item.label}</p>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <Badge variant="neutral">{contextLabel(item)}</Badge>
                  <span className="text-sm tabular-nums text-muted-foreground">
                    {item.timestamp === undefined ? "—" : formatDate(item.timestamp, { time: true })}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 text-sm text-muted-foreground">
                  <span className="tabular-nums">Block {item.blockNumber.toString()}</span>
                  <TxLink chainId={chainId} hash={item.txHash} />
                </div>
              </li>
            ))}
          </ul>
          {items.length > shown && (
            <div className="mt-4 flex justify-center px-(--card-spacing)">
              <Button variant="secondary" size="sm" onClick={() => setShown((n) => n + PAGE)}>
                Show more ({items.length - shown} older)
              </Button>
            </div>
          )}
        </>
      )}
    </BlockCard>
  );
}
