"use client";

import { ShieldCheck } from "lucide-react";
import { useState } from "react";

import { DataTable } from "@/components/app/data-table";
import { EmptyState } from "@/components/app/empty-state";
import { Notice } from "@/components/app/notice";
import { HfGauge } from "@/components/hf-gauge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { UseAccountData } from "@/hooks/use-account-data";
import type { UseAssets } from "@/hooks/use-assets";
import { ASSET_LABELS } from "@/lib/assets";
import { formatToken, formatUsdc, shortAddr } from "@/lib/format";

import { LiquidateDialog } from "./liquidate-dialog";
import { useBorrowers, type BorrowerRow } from "./use-borrowers";
import { HF_ONE, NEAR_RISK_HF } from "./vault-math";

/** Liquidation queue: borrowers found via `Borrowed` events with HF < 1 (liquidatable) or < 1.1 (near risk). */
export function LiquidationQueue({ account, assets }: { account: UseAccountData; assets: UseAssets }) {
  const { rows, isLoading, error } = useBorrowers();
  const [selected, setSelected] = useState<BorrowerRow | undefined>();

  const liquidatable = rows.filter((r) => r.hf !== undefined && r.hf < HF_ONE);
  const nearRisk = rows.filter((r) => r.hf !== undefined && r.hf >= HF_ONE && r.hf < NEAR_RISK_HF);
  const unpriced = rows.filter((r) => r.hf === undefined);
  const shown = [...liquidatable, ...nearRisk];
  // Re-resolve the selected row from the latest poll so the dialog always shows fresh numbers.
  const live = selected && rows.find((r) => r.asset === selected.asset && r.user === selected.user);

  return (
    <Card className="gap-6 overflow-hidden pb-0">
      <CardHeader>
        <CardTitle>Liquidation queue</CardTitle>
        <CardDescription>
          Any verified wallet can liquidate a position below health factor 1.0 and earn the bonus. Positions under 1.1
          are marked near risk.
        </CardDescription>
      </CardHeader>
      {isLoading ? (
        <CardContent className="pb-(--card-spacing)">
          <Skeleton className="h-24 w-full" />
        </CardContent>
      ) : error ? (
        <CardContent className="pb-(--card-spacing)">
          <Notice tone="danger">Could not load borrowers: {error.message.split("\n")[0]}</Notice>
        </CardContent>
      ) : shown.length === 0 ? (
        <CardContent className="pb-(--card-spacing)">
          <EmptyState
            icon={ShieldCheck}
            title="No positions at risk"
            description={`${rows.length} active loan${rows.length === 1 ? "" : "s"} tracked, all healthy (HF ≥ 1.10).`}
          />
        </CardContent>
      ) : (
        <DataTable bare aria-label="Liquidation queue" className="border-t border-border">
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
                <TableRow key={`${r.asset}-${r.user}`}>
                  <TableCell className="type-mono">
                    {shortAddr(r.user)}
                    {account.address?.toLowerCase() === r.user.toLowerCase() && (
                      <Badge variant="neutral" className="ml-2">You</Badge>
                    )}
                  </TableCell>
                  <TableCell>{ASSET_LABELS[r.key]}</TableCell>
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
                      <Badge variant="neutral">Near risk</Badge>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </DataTable>
      )}
      {unpriced.length > 0 && (
        <CardContent className="pb-(--card-spacing)">
          <Notice tone="warning">
            {unpriced.length} loan{unpriced.length === 1 ? "" : "s"} cannot be evaluated because the asset price is
            stale ({[...new Set(unpriced.map((r) => ASSET_LABELS[r.key]))].join(", ")}). Liquidation is paused until a
            fresh price is pushed.
          </Notice>
        </CardContent>
      )}

      <LiquidateDialog
        row={live}
        asset={live ? assets.byKey[live.key] : undefined}
        account={account}
        onClose={() => setSelected(undefined)}
      />
    </Card>
  );
}
