import type { ReactNode } from "react";

import { AssetStatusBadge } from "@/components/asset-status-badge";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { formatBps, formatDate, formatDuration, formatToken, formatUsdc } from "@/lib/format";
import { cn } from "@/lib/utils";

import { CopyHash } from "./copy-hash";
import type { MarketAsset } from "./onboarded";
import { PricingExplainer } from "./pricing-explainer";
import { ProvenanceBlock } from "./provenance-block";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 truncate font-medium tabular-nums">{children}</dd>
    </div>
  );
}

function maturityText(maturity: bigint, now: bigint): { date: string; remaining: string } {
  const date = formatDate(maturity);
  if (date === "Never") return { date: "No maturity", remaining: "open-ended commodity" };
  // useNowSeconds returns 0n until the first block arrives (chain time, never the browser clock).
  if (now === 0n) return { date: formatDate(maturity, { time: true }), remaining: "Loading chain time" };
  if (maturity <= now) return { date, remaining: `matured ${formatDuration(now - maturity)} ago` };
  return { date: formatDate(maturity, { time: true }), remaining: `${formatDuration(maturity - now)} remaining` };
}

export function AssetCard({ asset, now, highlighted }: { asset: MarketAsset; now: bigint; highlighted?: boolean }) {
  const { config } = asset;
  const isCashFlow = config.kind === 0;
  const m = maturityText(asset.maturity, now);
  const supplyPct = asset.maxSupply === 0n ? 0 : Number((asset.totalSupply * 10_000n) / asset.maxSupply) / 100;

  return (
    <Card
      id={`asset-${asset.address.toLowerCase()}`}
      data-testid={`asset-card-${asset.symbol}`}
      className={cn(highlighted && "ring-2 ring-emerald-500/60")}
    >
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          <span className="text-lg">{asset.symbol}</span>
          <span className="font-normal text-muted-foreground">{asset.name}</span>
          <span className="ml-auto flex items-center gap-1.5">
            <Badge variant="outline">{config.kindLabel}</Badge>
            <AssetStatusBadge status={asset.status} />
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3">
          <Field label="Face value">{isCashFlow ? formatUsdc(asset.faceValuePerToken, 4) : "n/a (spot-priced)"}</Field>
          <Field label="Fair value">
            {asset.fairValue !== undefined ? (
              formatUsdc(asset.fairValue, 4)
            ) : asset.isStale ? (
              <Tooltip>
                <TooltipTrigger render={<span />}>
                  <Badge className="bg-amber-500/15 text-amber-400">Stale</Badge>
                </TooltipTrigger>
                <TooltipContent>Spot price is older than maxPriceAge ({formatDuration(config.maxPriceAge)})</TooltipContent>
              </Tooltip>
            ) : (
              "—"
            )}
          </Field>
          <Field label="Discount to face">
            {asset.discountToFaceBps !== undefined ? formatBps(asset.discountToFaceBps) : "—"}
          </Field>
          <Field label="PD">{isCashFlow ? formatBps(config.pdBps) : "—"}</Field>
          <Field label="LGD">{isCashFlow ? formatBps(config.lgdBps) : "—"}</Field>
          <Field label="Discount rate">{isCashFlow ? `${formatBps(config.discountRateBps)} / yr` : "—"}</Field>
          <Field label="Maturity">
            <span title={m.remaining}>{m.date}</span>
            <span className="block text-xs font-normal text-muted-foreground">{m.remaining}</span>
          </Field>
          <Field label="Max LTV / liq. threshold">
            {formatBps(config.maxLtvBps, 0)} / {formatBps(config.liqThresholdBps, 0)}
          </Field>
          <Field label="Liquidation bonus">{formatBps(config.liqBonusBps, 0)}</Field>
        </dl>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Supply</span>
            <span className="tabular-nums">
              {formatToken(asset.totalSupply, 0)} / {formatToken(asset.maxSupply, 0)} {asset.symbol}
            </span>
          </div>
          <Progress value={supplyPct} aria-label={`${asset.symbol} supply minted`} />
        </div>

        {asset.provenance ? (
          <ProvenanceBlock provenance={asset.provenance} tokenStatus={asset.status} now={now} />
        ) : (
          <div className="space-y-1">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Legal document hash (IPFS pack)</p>
            <CopyHash value={asset.documentHash} />
          </div>
        )}

        <PricingExplainer asset={asset} now={now} />
      </CardContent>
    </Card>
  );
}
