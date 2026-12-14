import Link from "next/link";
import { PiggyBank } from "lucide-react";

import { EmptyState } from "@/components/app/empty-state";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { VaultStats } from "@/hooks/use-account-data";
import { formatBps, formatFixed, formatUsdc } from "@/lib/format";

import { BlockCard } from "./block-card";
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
    <BlockCard
      className="h-full"
      title="Lending"
      description="Your USDC supplied to the lending pool."
      action={
        <Link href="/vault" className={buttonVariants({ variant: "secondary", size: "sm" })}>
          Open vault
        </Link>
      }
    >
      {loading ? (
        <Skeleton className="h-20 w-full" />
      ) : shares === 0n ? (
        <EmptyState
          className="sm:flex-col"
          icon={PiggyBank}
          title="You are not supplying USDC"
          description={vault ? `The pool currently pays ${formatBps(vault.supplyAprBps)} APR to lenders.` : undefined}
          action={
            <Link href="/vault" className={buttonVariants({ size: "sm" })}>
              Supply USDC
            </Link>
          }
        />
      ) : (
        <div className="grid grid-cols-2 gap-x-4 gap-y-4">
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
    </BlockCard>
  );
}
