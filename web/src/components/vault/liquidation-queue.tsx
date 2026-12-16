"use client";

import { useState } from "react";

import { HfGauge } from "@/components/hf-gauge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DetailsField, DetailsGrid, DetailsList, DetailsSection, ExpandableRow, ExpandableTable,
} from "@/components/ui/expandable-table";
import { TableCell, TableHead } from "@/components/ui/table";
import type { UseAccountData } from "@/hooks/use-account-data";
import { formatBps, formatToken, formatUsdc, shortAddr } from "@/lib/format";
import { collateralValue, liquidationPrice, ltvBps } from "@/lib/risk";
import { cn } from "@/lib/utils";

import { LiquidateDialog } from "./liquidate-dialog";
import { useBorrowers, type BorrowerRow } from "./use-borrowers";
import { HF_ONE, NEAR_RISK_HF } from "./vault-math";
import { vaultAssetLabel, type UseVaultAssets, type VaultAsset } from "./use-vault-assets";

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
    <Card className="gap-4">
      <CardHeader>
        <CardTitle>Liquidation queue</CardTitle>
        <CardDescription className="max-w-[70ch]">
          Any verified wallet can liquidate a position with health factor below 1.0 for a bonus. Positions under 1.1 are
          near risk.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 px-0">
        {isLoading ? (
          <div className="px-(--card-spacing)"><Skeleton className="h-24 w-full" /></div>
        ) : error ? (
          <p className="px-(--card-spacing) text-sm text-negative">Could not load borrowers: {error.message.split("\n")[0]}</p>
        ) : shown.length === 0 ? (
          <p className="mx-(--card-spacing) rounded-lg bg-muted/50 p-4 text-sm text-muted-foreground">
            No positions at risk. {rows.length} active loan{rows.length === 1 ? "" : "s"} tracked, all healthy (HF ≥ 1.10).
          </p>
        ) : (
          <div className="overflow-x-auto [&_td:first-child]:pl-(--card-spacing) [&_td:last-child]:pr-(--card-spacing) [&_th:first-child]:pl-(--card-spacing) [&_th:last-child]:pr-(--card-spacing)">
            <ExpandableTable
              aria-label="Liquidation queue"
              header={
                <>
                  <TableHead>Borrower</TableHead>
                  <TableHead>Asset</TableHead>
                  <TableHead className="text-right">Collateral</TableHead>
                  <TableHead className="text-right">Debt</TableHead>
                  <TableHead className="min-w-32">Health factor</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </>
              }
            >
              {shown.map((r) => {
                const risky = r.hf !== undefined && r.hf < HF_ONE;
                const label = labelOf(r);
                const entry = vaultAssets.byAddress[r.asset.toLowerCase()];
                const isYou = account.address?.toLowerCase() === r.user.toLowerCase();
                return (
                  <ExpandableRow
                    key={`${r.asset}-${r.user}`}
                    id={`${r.asset}-${r.user}`}
                    label={`${shortAddr(r.user)} ${label} position`}
                    colSpan={6}
                    className={cn(!risky && "bg-muted/30 text-muted-foreground")}
                    cells={
                      <>
                        <TableCell className="font-mono text-xs">
                          {shortAddr(r.user)}
                          {isYou && <Badge variant="neutral" className="ml-2">You</Badge>}
                        </TableCell>
                        <TableCell>{label}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatToken(r.collateral)}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatUsdc(r.debt)}</TableCell>
                        <TableCell>
                          <HfGauge hf={r.hf} compact />
                        </TableCell>
                      </>
                    }
                    actions={
                      risky ? (
                        <Button size="sm" variant="destructive" onClick={() => setSelected(r)}>
                          Liquidate
                        </Button>
                      ) : (
                        <Badge variant="caution">Near risk</Badge>
                      )
                    }
                    details={<QueueDetails row={r} asset={entry?.asset} label={label} risky={risky} isYou={isYou} />}
                  />
                );
              })}
            </ExpandableTable>
          </div>
        )}
        {unpriced.length > 0 && (
          <p className="px-(--card-spacing) text-[13px] leading-[18px] text-caution">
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

function QueueDetails({
  row,
  asset,
  label,
  risky,
  isYou,
}: {
  row: BorrowerRow;
  asset: VaultAsset | undefined;
  label: string;
  risky: boolean;
  isYou: boolean;
}) {
  const fv = asset?.fairValue;
  const cfg = asset?.config;
  const value = fv === undefined ? undefined : collateralValue(row.collateral, fv);
  const ltv = fv === undefined ? undefined : ltvBps(row.collateral, fv, row.debt);
  const liq = cfg ? liquidationPrice(row.debt, row.collateral, cfg.liqThresholdBps) : undefined;
  return (
    <DetailsGrid>
      <DetailsSection title="Collateral">
        <DetailsList>
          <DetailsField label="Locked">
            {formatToken(row.collateral)} {label}
          </DetailsField>
          <DetailsField label="Fair value">{fv === undefined ? "Price unavailable" : `${formatUsdc(fv, 4)} per token`}</DetailsField>
          <DetailsField label="Collateral value">{formatUsdc(value)}</DetailsField>
          <DetailsField label="Debt">{formatUsdc(row.debt)}</DetailsField>
        </DetailsList>
      </DetailsSection>
      <DetailsSection title="Thresholds">
        <DetailsList>
          <DetailsField label="Current LTV">{formatBps(ltv)}</DetailsField>
          <DetailsField label="Max LTV">{cfg ? formatBps(cfg.maxLtvBps, 0) : "—"}</DetailsField>
          <DetailsField label="Liquidation threshold">{cfg ? formatBps(cfg.liqThresholdBps, 0) : "—"}</DetailsField>
          <DetailsField label="Liquidation price">{liq === undefined ? "—" : `${formatUsdc(liq, 4)} per token`}</DetailsField>
          <DetailsField label="Liquidator bonus">{cfg ? formatBps(cfg.liqBonusBps, 0) : "—"}</DetailsField>
        </DetailsList>
      </DetailsSection>
      <DetailsSection title="Why it is listed">
        <p className="text-[13px] leading-[18px] text-muted-foreground">
          {risky
            ? "Health factor is below 1.0: the debt exceeds the liquidation threshold value of the collateral. A verified wallet can repay part of the debt and receive that value in collateral plus the bonus."
            : "Health factor is under 1.1. The position is not liquidatable yet; it is listed so it can be watched."}
        </p>
        <p className="text-[13px] leading-[18px] text-muted-foreground">
          Borrower {isYou ? "(you) " : ""}
          <span className="font-mono break-all">{row.user}</span>
        </p>
      </DetailsSection>
    </DetailsGrid>
  );
}
