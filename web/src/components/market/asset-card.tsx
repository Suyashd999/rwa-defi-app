import { KeyValue, KeyValueGrid } from "@/components/app/key-value";
import { AssetStatusBadge } from "@/components/asset-status-badge";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { AssetInfo } from "@/hooks/use-assets";
import { formatBps, formatDate, formatDuration, formatToken, formatUsdc } from "@/lib/format";

import { CopyHash } from "./copy-hash";

/** `now` is chain time (latest block), not the browser clock. A non-Active asset (Grace, Defaulted, Settled) is never "remaining". */
function maturityText(maturity: bigint, now: bigint, status: number): { date: string; remaining: string } {
  const date = formatDate(maturity);
  if (date === "Never") return { date: "No maturity", remaining: "open-ended commodity" };
  if (status !== 0 || maturity <= now) return { date, remaining: "Matured" };
  return { date: formatDate(maturity, { time: true }), remaining: `${formatDuration(maturity - now)} remaining` };
}

/** One asset: title row, the nine-number definition grid, supply bar and legal-document hash. The pricing formula lives in `PricingPanel`. */
export function AssetCard({ asset, now }: { asset: AssetInfo; now: bigint }) {
  const { config } = asset;
  const isCashFlow = config.kind === 0;
  const m = maturityText(asset.maturity, now, asset.status);
  const supplyPct = asset.maxSupply === 0n ? 0 : Number((asset.totalSupply * 10_000n) / asset.maxSupply) / 100;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span>{asset.symbol}</span>
          <span className="font-normal text-muted-foreground">{asset.name}</span>
          <span className="ml-auto flex items-center gap-2">
            <Badge variant="neutral">{config.kindLabel}</Badge>
            <AssetStatusBadge status={asset.status} />
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <KeyValueGrid columns={3}>
          <KeyValue
            layout="stacked"
            label="Face value"
            value={isCashFlow ? formatUsdc(asset.faceValuePerToken, 4) : "n/a (spot-priced)"}
          />
          <KeyValue
            layout="stacked"
            label="Fair value"
            value={
              asset.fairValue !== undefined ? (
                formatUsdc(asset.fairValue, 4)
              ) : asset.isStale ? (
                <Tooltip>
                  <TooltipTrigger render={<span />}>
                    <Badge variant="warning">Stale</Badge>
                  </TooltipTrigger>
                  <TooltipContent>Spot price is older than maxPriceAge ({formatDuration(config.maxPriceAge)})</TooltipContent>
                </Tooltip>
              ) : (
                "—"
              )
            }
          />
          <KeyValue
            layout="stacked"
            label="Discount to face"
            value={asset.discountToFaceBps !== undefined ? formatBps(asset.discountToFaceBps) : "—"}
          />
          <KeyValue layout="stacked" label="PD" value={isCashFlow ? formatBps(config.pdBps) : "—"} />
          <KeyValue layout="stacked" label="LGD" value={isCashFlow ? formatBps(config.lgdBps) : "—"} />
          <KeyValue
            layout="stacked"
            label="Discount rate"
            value={isCashFlow ? `${formatBps(config.discountRateBps)} / yr` : "—"}
          />
          <KeyValue
            layout="stacked"
            label="Maturity"
            value={
              <>
                <span title={m.remaining}>{m.date}</span>
                <span className="block text-sm text-foreground-soft">{m.remaining}</span>
              </>
            }
          />
          <KeyValue
            layout="stacked"
            label="Max LTV / liq. threshold"
            value={`${formatBps(config.maxLtvBps, 0)} / ${formatBps(config.liqThresholdBps, 0)}`}
          />
          <KeyValue layout="stacked" label="Liquidation bonus" value={formatBps(config.liqBonusBps, 0)} />
        </KeyValueGrid>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-x-2">
              <span className="type-label">Supply</span>
              <span className="text-sm tabular-nums text-foreground">
                {formatToken(asset.totalSupply, 0)} / {formatToken(asset.maxSupply, 0)} {asset.symbol}
              </span>
            </div>
            <Progress value={supplyPct} aria-label={`${asset.symbol} supply minted`} />
          </div>
          <div className="min-w-0 space-y-1">
            <p className="type-label">Legal document hash (IPFS pack)</p>
            <CopyHash value={asset.documentHash} />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
