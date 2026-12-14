"use client";

import { useState } from "react";

import { HfGauge } from "@/components/hf-gauge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { UseAccountData } from "@/hooks/use-account-data";
import { formatToken, formatUsdc, shortAddr } from "@/lib/format";
import { cn } from "@/lib/utils";

import { LiquidateDialog } from "./liquidate-dialog";
import { useBorrowers, type BorrowerRow } from "./use-borrowers";
import { HF_ONE, NEAR_RISK_HF } from "./vault-math";
import { vaultAssetLabel, type UseVaultAssets } from "./use-vault-assets";

/** Liquidation queue: borrowers found via `Borrowed` events with HF < 1 (liquidatable) or < 1.1 (near risk, greyed). */
export function LiquidationQueue({ account, vaultAssets }: { account: UseAccountData; vaultAssets: UseVaultAssets }) {
  const { rows, isLoading, error } = useBorrowers();
  const labelOf = (r: BorrowerRow) => {
    const e = vaultAssets.byAddress[r.asset.toLowerCase()];
    return e ? vaultAssetLabel(e.asset) : shortAddr(r.asset);
  };
  const [selected, setSelected] = useState<BorrowerRow | undefined>();

  const liquidatable = rows.filter((r) => r.hf !== undefined && r.hf < HF_ONE);
  const nearRisk = rows.filter((r) => r.hf !== undefined && r.hf >= HF_ONE && r.hf < NEAR_RISK_HF);
  const unpriced = rows.filter((r) => r.hf === undefined);
  const shown = [...liquidatable, ...nearRisk];
  // Re-resolve the selected row from the latest poll so the dialog always shows fresh numbers.
  const live = selected && rows.find((r) => r.asset === selected.asset && r.user === selected.user);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Liquidation queue</CardTitle>
        <CardDescription>
          Positions with health factor below 1.0 can be liquidated by any verified wallet for a bonus. Positions under
          1.1 are shown greyed as near risk.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {isLoading ? (
          <Skeleton className="h-24 w-full" />
        ) : error ? (
          <p className="text-sm text-red-400">Could not load borrowers: {error.message.split("\n")[0]}</p>
        ) : shown.length === 0 ? (
          <p className="rounded-lg bg-muted/40 p-4 text-sm text-muted-foreground">
            No positions at risk. {rows.length} active loan{rows.length === 1 ? "" : "s"} tracked, all healthy (HF ≥ 1.10).
          </p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Borrower</TableHead>
                  <TableHead>Asset</TableHead>
                  <TableHead className="text-right">Collateral</TableHead>
                  <TableHead className="text-right">Debt</TableHead>
                  <TableHead className="min-w-32">Health factor</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((r) => {
                  const risky = r.hf !== undefined && r.hf < HF_ONE;
                  return (
                    <TableRow key={`${r.asset}-${r.user}`} className={cn(!risky && "opacity-50")}>
                      <TableCell className="font-mono text-xs">
                        {shortAddr(r.user)}
                        {account.address?.toLowerCase() === r.user.toLowerCase() && (
                          <Badge variant="outline" className="ml-2">You</Badge>
                        )}
                      </TableCell>
                      <TableCell>{labelOf(r)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatToken(r.collateral)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatUsdc(r.debt)}</TableCell>
                      <TableCell>
                        <HfGauge hf={r.hf} compact />
                      </TableCell>
                      <TableCell className="text-right">
                        {risky ? (
                          <Button size="sm" variant="destructive" onClick={() => setSelected(r)}>
                            Liquidate
                          </Button>
                        ) : (
                          <Badge variant="secondary">Near risk</Badge>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
        {unpriced.length > 0 && (
          <p className="text-xs text-amber-400">
            {unpriced.length} loan{unpriced.length === 1 ? "" : "s"} cannot be evaluated because the asset price is
            stale ({[...new Set(unpriced.map(labelOf))].join(", ")}). Liquidation is paused until a
            fresh price is pushed.
          </p>
        )}
      </CardContent>

      <LiquidateDialog
        row={live}
        asset={live ? vaultAssets.byAddress[live.asset.toLowerCase()]?.asset : undefined}
        account={account}
        onClose={() => setSelected(undefined)}
      />
    </Card>
  );
}
