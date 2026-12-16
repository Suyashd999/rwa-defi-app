"use client";

import { useEffect } from "react";

import { AssetStatusBadge } from "@/components/asset-status-badge";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  DetailsField, DetailsGrid, DetailsList, DetailsSection, ExpandableRow, ExpandableTable, useExpanded,
} from "@/components/ui/expandable-table";
import { Progress } from "@/components/ui/progress";
import { TableCell, TableHead } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { formatBps, formatDate, formatDuration, formatToken, formatUsdc } from "@/lib/format";

import { CopyHash } from "./copy-hash";
import type { MarketAsset } from "./onboarded";
import { PricingExplainer } from "./pricing-explainer";
import { ProvenanceBlock } from "./provenance-block";

const NUM = "text-right tabular-nums";
const DASH = <span className="text-muted-foreground">—</span>;
/** Tables sit flush in a panel; the first and last cell align with the panel padding. */
const TABLE_EDGE =
  "px-0 [&_td:first-child]:pl-(--card-spacing) [&_td:last-child]:pr-(--card-spacing) [&_th:first-child]:pl-(--card-spacing) [&_th:last-child]:pr-(--card-spacing)";
const COLUMNS = 7;

function maturityText(maturity: bigint, now: bigint): { date: string; remaining: string } {
  const date = formatDate(maturity);
  if (date === "Never") return { date: "No maturity", remaining: "open-ended commodity" };
  // useNowSeconds returns 0n until the first block arrives (chain time, never the browser clock).
  if (now === 0n) return { date: formatDate(maturity, { time: true }), remaining: "Loading chain time" };
  if (maturity <= now) return { date, remaining: `matured ${formatDuration(now - maturity)} ago` };
  return { date: formatDate(maturity, { time: true }), remaining: `${formatDuration(maturity - now)} remaining` };
}

function AssetRow({
  asset, now, highlighted, expanded,
}: { asset: MarketAsset; now: bigint; highlighted: boolean; expanded: ReturnType<typeof useExpanded> }) {
  const { config } = asset;
  const isCashFlow = config.kind === 0;
  const m = maturityText(asset.maturity, now);
  const addr = asset.address.toLowerCase();
  const supplyPct = asset.maxSupply === 0n ? 0 : Number((asset.totalSupply * 10_000n) / asset.maxSupply) / 100;

  const cells = (
    <>
      <TableCell>
        <div className="font-medium text-foreground">{asset.symbol}</div>
        <div className="text-[13px] leading-[18px] text-muted-foreground">{asset.name}</div>
      </TableCell>
      <TableCell>
        <span className="inline-flex items-center gap-1.5">
          <Badge variant="neutral">{config.kindLabel}</Badge>
          <AssetStatusBadge status={asset.status} />
        </span>
      </TableCell>
      <TableCell className={`${NUM} font-semibold`}>
        {asset.fairValue !== undefined ? (
          formatUsdc(asset.fairValue, 4)
        ) : asset.isStale ? (
          <Tooltip>
            <TooltipTrigger render={<span className="inline-flex py-1" />}>
              <Badge variant="caution">Stale</Badge>
            </TooltipTrigger>
            <TooltipContent>Spot price is older than maxPriceAge ({formatDuration(config.maxPriceAge)})</TooltipContent>
          </Tooltip>
        ) : (
          DASH
        )}
      </TableCell>
      <TableCell className={NUM}>
        {isCashFlow ? formatUsdc(asset.faceValuePerToken, 4) : <span className="text-[13px] text-muted-foreground">Spot-priced</span>}
      </TableCell>
      <TableCell className={NUM}>
        {asset.discountToFaceBps !== undefined ? formatBps(asset.discountToFaceBps) : DASH}
      </TableCell>
      <TableCell>
        <div title={m.remaining}>{m.date}</div>
        <div className="text-[13px] leading-[18px] text-muted-foreground">{m.remaining}</div>
      </TableCell>
      <TableCell className={NUM}>
        {formatToken(asset.totalSupply, 0)} / {formatToken(asset.maxSupply, 0)}
      </TableCell>
    </>
  );

  const details = (
    <DetailsGrid>
      <DetailsSection title="Key terms">
        <DetailsList>
          <DetailsField label="Face value">{isCashFlow ? formatUsdc(asset.faceValuePerToken, 4) : "n/a (spot-priced)"}</DetailsField>
          <DetailsField label="Discount to face">
            {asset.discountToFaceBps !== undefined ? formatBps(asset.discountToFaceBps) : "—"}
          </DetailsField>
          <DetailsField label="PD">{isCashFlow ? formatBps(config.pdBps) : "—"}</DetailsField>
          <DetailsField label="LGD">{isCashFlow ? formatBps(config.lgdBps) : "—"}</DetailsField>
          <DetailsField label="Discount rate">{isCashFlow ? `${formatBps(config.discountRateBps)} / yr` : "—"}</DetailsField>
        </DetailsList>
      </DetailsSection>
      <DetailsSection title="Risk and maturity">
        <DetailsList>
          <DetailsField label="Maturity">
            {m.date}
            <span className="block text-[13px] text-muted-foreground">{m.remaining}</span>
          </DetailsField>
          <DetailsField label="Max LTV / threshold">
            {formatBps(config.maxLtvBps, 0)} / {formatBps(config.liqThresholdBps, 0)}
          </DetailsField>
          <DetailsField label="Liquidation bonus">{formatBps(config.liqBonusBps, 0)}</DetailsField>
        </DetailsList>
      </DetailsSection>
      <DetailsSection title="Supply">
        <p className="text-sm tabular-nums">
          {formatToken(asset.totalSupply, 0)} / {formatToken(asset.maxSupply, 0)} {asset.symbol} minted
        </p>
        <Progress
          value={supplyPct}
          aria-label={`${asset.symbol} supply minted`}
          className="[&_[data-slot=progress-indicator]]:bg-foreground/70"
        />
        {!asset.provenance && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <p className="text-[13px] leading-[18px] text-muted-foreground">Legal document hash (IPFS pack)</p>
            <CopyHash value={asset.documentHash} />
          </div>
        )}
      </DetailsSection>
      <div className="@2xl:col-span-2 @5xl:col-span-3">
        <PricingExplainer asset={asset} now={now} />
      </div>
      {asset.provenance && (
        <div className="@2xl:col-span-2 @5xl:col-span-3">
          <ProvenanceBlock provenance={asset.provenance} tokenStatus={asset.status} now={now} />
        </div>
      )}
    </DetailsGrid>
  );

  return (
    <ExpandableRow
      id={addr}
      label={asset.symbol}
      domId={`asset-${addr}`}
      testId={`asset-card-${asset.symbol}`}
      colSpan={COLUMNS}
      highlighted={highlighted}
      expanded={expanded}
      cells={cells}
      details={details}
    />
  );
}

/**
 * Assets: one compact row per token (fair value, terms at a glance); click a row for key terms, supply, the
 * pricing formula and provenance. `?asset=<address>` highlights and opens that asset.
 */
export function AssetsTable({
  assets, now, focusAsset,
}: { assets: MarketAsset[]; now: bigint; focusAsset: string | undefined }) {
  const expanded = useExpanded({ initial: focusAsset ? [focusAsset] : [] });
  const { setOpen } = expanded;
  useEffect(() => {
    if (focusAsset) setOpen(focusAsset, true);
  }, [focusAsset, setOpen]);

  return (
    <Card>
      <CardContent className={TABLE_EDGE}>
        <ExpandableTable
          aria-label="Tokenized assets"
          header={
            <>
              <TableHead>Asset</TableHead>
              <TableHead>Type · status</TableHead>
              <TableHead className="text-right">Fair value</TableHead>
              <TableHead className="text-right">Face value</TableHead>
              <TableHead className="text-right">Discount</TableHead>
              <TableHead>Maturity</TableHead>
              <TableHead className="text-right">Supply minted</TableHead>
            </>
          }
        >
          {assets.map((a) => (
            <AssetRow
              key={a.address}
              asset={a}
              now={now}
              highlighted={focusAsset === a.address.toLowerCase()}
              expanded={expanded}
            />
          ))}
        </ExpandableTable>
      </CardContent>
    </Card>
  );
}
