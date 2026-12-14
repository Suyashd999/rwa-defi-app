"use client";

import { DataTable } from "@/components/app/data-table";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { defiLendingVaultAbi, rWAAssetTokenAbi } from "@/abi";
import { useTx } from "@/hooks/use-tx";
import { useDeployment } from "@/hooks/use-deployment";
import { formatUsdc } from "@/lib/format";
import { cn } from "@/lib/utils";

import { BlockCard, TABLE_EDGE } from "./block-card";
import type { DividendRow, PortfolioSummary } from "./compute";

function ClaimCell({
  amount,
  label,
  pending,
  onClaim,
  className,
}: {
  amount: bigint;
  label: string;
  pending: boolean;
  onClaim: () => void;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center justify-end gap-3", className)}>
      <span className={amount > 0n ? "font-medium tabular-nums text-success" : "tabular-nums text-muted-foreground"}>
        {formatUsdc(amount)}
      </span>
      <Button size="sm" variant={amount > 0n ? "default" : "secondary"} disabled={amount === 0n || pending} onClick={onClaim} aria-label={label}>
        Claim
      </Button>
    </div>
  );
}

export function DividendsSection({ summary, loading }: { summary: PortfolioSummary; loading: boolean }) {
  const { send, isPending } = useTx();
  const { deployment } = useDeployment();

  const claimToken = (d: DividendRow) =>
    send({
      label: `Claim ${d.symbol} dividends`,
      address: d.address,
      abi: rWAAssetTokenAbi,
      functionName: "claimDividends",
    });
  const claimVault = (d: DividendRow) =>
    send({
      label: `Claim ${d.symbol} collateral dividends`,
      address: deployment.DefiLendingVault,
      abi: defiLendingVaultAbi,
      functionName: "claimDividends",
      args: [d.address],
    });

  return (
    <BlockCard
      flush
      className="h-full"
      title="Dividends"
      description="Wallet dividends are paid by the token. Dividends earned on collateral first repay your loan; the remainder is claimable from the vault."
    >
      {loading ? (
        <Skeleton className="mx-(--card-spacing) h-24" />
      ) : (
        <>
        <div className="hidden md:block">
        <DataTable bare aria-label="Dividends" className={TABLE_EDGE}>
          <TableHeader>
            <TableRow>
              <TableHead>Asset</TableHead>
              <TableHead className="text-right">Wallet tokens</TableHead>
              <TableHead className="text-right">Locked collateral (vault)</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {summary.dividends.map((d) => (
              <TableRow key={d.key}>
                <TableCell className="font-medium">{d.symbol}</TableCell>
                <TableCell>
                  <ClaimCell
                    amount={d.tokenClaimable}
                    label={`Claim ${d.symbol} wallet dividends`}
                    pending={isPending}
                    onClaim={() => void claimToken(d)}
                  />
                </TableCell>
                <TableCell>
                  <ClaimCell
                    amount={d.vaultClaimable}
                    label={`Claim ${d.symbol} vault dividends`}
                    pending={isPending}
                    onClaim={() => void claimVault(d)}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </DataTable>
        </div>
        <ul aria-label="Dividends" className="md:hidden">
          {summary.dividends.map((d) => (
            <li key={d.key} className="space-y-3 border-b border-border px-(--card-spacing) py-4 last:border-0">
              <div className="font-medium">{d.symbol}</div>
              <div className="space-y-1">
                <p className="type-label">Wallet tokens</p>
                <ClaimCell
                  className="justify-between"
                  amount={d.tokenClaimable}
                  label={`Claim ${d.symbol} wallet dividends`}
                  pending={isPending}
                  onClaim={() => void claimToken(d)}
                />
              </div>
              <div className="space-y-1">
                <p className="type-label">Locked collateral (vault)</p>
                <ClaimCell
                  className="justify-between"
                  amount={d.vaultClaimable}
                  label={`Claim ${d.symbol} vault dividends`}
                  pending={isPending}
                  onClaim={() => void claimVault(d)}
                />
              </div>
            </li>
          ))}
        </ul>
        </>
      )}
    </BlockCard>
  );
}
