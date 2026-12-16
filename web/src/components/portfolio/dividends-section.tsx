"use client";

import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { defiLendingVaultAbi, rWAAssetTokenAbi } from "@/abi";
import { useTx } from "@/hooks/use-tx";
import { useDeployment } from "@/hooks/use-deployment";
import { formatUsdc } from "@/lib/format";

import type { DividendRow, PortfolioSummary } from "./compute";
import { TABLE_EDGE } from "./metric";

function ClaimCell({
  amount,
  label,
  pending,
  onClaim,
}: {
  amount: bigint;
  label: string;
  pending: boolean;
  onClaim: () => void;
}) {
  return (
    <div className="flex items-center justify-end gap-3">
      <span className={amount > 0n ? "font-semibold tabular-nums text-positive" : "tabular-nums text-muted-foreground"}>
        {formatUsdc(amount)}
      </span>
      <Button size="sm" variant={amount > 0n ? "default" : "outline"} disabled={amount === 0n || pending} onClick={onClaim} aria-label={label}>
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
    <Card size="sm">
      <CardHeader>
        <CardTitle>Dividends</CardTitle>
        <CardDescription className="max-w-[70ch]">
          Wallet dividends are paid by the token. Dividends earned on collateral first repay your loan; the remainder is
          claimable from the vault.
        </CardDescription>
        {!loading && (
          <CardAction>
            <span className="text-[13px] text-muted-foreground">
              Claimable now{" "}
              <span className={summary.claimable > 0n ? "font-semibold tabular-nums text-positive" : "tabular-nums"}>
                {formatUsdc(summary.claimable)}
              </span>
            </span>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className={TABLE_EDGE}>
        {loading ? (
          <Skeleton className="h-24 w-full" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Asset</TableHead>
                <TableHead className="text-right">Wallet tokens</TableHead>
                <TableHead className="text-right">Locked collateral (vault)</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {summary.dividends.map((d) => (
                <TableRow key={d.address}>
                  <TableCell className="font-medium text-foreground">{d.symbol}</TableCell>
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
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
