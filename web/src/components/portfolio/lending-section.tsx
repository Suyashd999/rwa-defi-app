import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { VaultStats } from "@/hooks/use-account-data";
import { formatBps, formatFixed, formatUsdc } from "@/lib/format";
import { cn } from "@/lib/utils";

import { poolShareBps } from "./compute";
import { Metric } from "./metric";

export function LendingSection({
  shares,
  value,
  vault,
  loading,
}: {
  shares: bigint;
  value: bigint;
  vault: VaultStats | undefined;
  loading: boolean;
}) {
  const share = poolShareBps(shares, vault);
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>Lending</CardTitle>
        <CardDescription>Your USDC supplied to the lending pool.</CardDescription>
        <CardAction>
          <Link href="/vault" className={cn(buttonVariants({ variant: "ghost", size: "sm" }))}>
            Open vault
          </Link>
        </CardAction>
      </CardHeader>
      <CardContent>
        {loading ? (
          <Skeleton className="h-20 w-full" />
        ) : shares === 0n ? (
          <div className="flex flex-col items-start gap-3 text-sm text-muted-foreground">
            <p className="max-w-[70ch]">
              You are not supplying USDC.{" "}
              {vault ? `The pool currently pays ${formatBps(vault.supplyAprBps)} APR to lenders.` : ""}
            </p>
            <Link href="/vault" className={cn(buttonVariants({ variant: "outline", size: "sm" }), "w-full sm:w-auto")}>
              Supply USDC
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-x-4 gap-y-4 rounded-lg bg-muted p-4 lg:grid-cols-4">
            <Metric label="Shares">{formatFixed(shares, 6, 2)}</Metric>
            <Metric label="Value">{formatUsdc(value)}</Metric>
            <Metric label="Share of pool" hint={vault ? `pool ${formatUsdc(vault.lenderAssets)}` : undefined}>
              {share === undefined ? "—" : formatBps(share)}
            </Metric>
            <Metric label="Supply APR" hint={vault ? `utilisation ${formatBps(vault.utilisationBps, 1)}` : undefined}>
              {formatBps(vault?.supplyAprBps)}
            </Metric>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
