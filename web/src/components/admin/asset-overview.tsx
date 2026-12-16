"use client";

import { AssetStatusBadge } from "@/components/asset-status-badge";
import { StatCard } from "@/components/stat-card";
import type { AssetInfo } from "@/hooks/use-assets";
import { formatBps, formatDate, formatDuration, formatToken, formatUsdc, shortAddr } from "@/lib/format";
import { cn } from "@/lib/utils";

import { settlementRequired } from "./logic";

const NEVER = 4_102_444_800n;

/** Live snapshot of the selected asset. */
export function AssetOverview({ asset, now }: { asset: AssetInfo; now: bigint }) {
  const { config } = asset;
  const isCash = config.kind === 0;
  const graceLeft = asset.graceEndsAt > now ? asset.graceEndsAt - now : 0n;
  const required = settlementRequired(asset.totalSupply, asset.faceValuePerToken);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="Status"
          value={<AssetStatusBadge status={asset.status} className="h-6 text-sm" />}
          sub={`${asset.config.kindLabel} · ${shortAddr(asset.address)}`}
        />
        <StatCard
          label="Fair value"
          value={asset.fairValue !== undefined ? formatUsdc(asset.fairValue, 4) : asset.isStale ? "Stale" : "n/a"}
          tone={asset.fairValue === undefined ? "bad" : "default"}
          sub={
            asset.fairValue === undefined
              ? "price older than max age"
              : asset.discountToFaceBps !== undefined
                ? `${formatBps(asset.discountToFaceBps)} below face ${formatUsdc(asset.faceValuePerToken, 2)}`
                : "spot price per token"
          }
        />
        <StatCard
          label={isCash ? "PD / LGD" : "Price age limit"}
          value={isCash ? `${formatBps(config.pdBps)} / ${formatBps(config.lgdBps)}` : formatDuration(config.maxPriceAge)}
          sub={`LTV ${formatBps(config.maxLtvBps)} · liq ${formatBps(config.liqThresholdBps)}`}
          tone={isCash && config.pdBps >= 5000n ? "bad" : "default"}
        />
        <StatCard
          label="Total supply"
          value={formatToken(asset.totalSupply, 2)}
          sub={`cap ${formatToken(asset.maxSupply, 0)}`}
        />
      </div>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 rounded-lg bg-muted/60 p-4 lg:grid-cols-4">
        <Detail
          label="Grace ends"
          value={asset.status === 1 ? (graceLeft > 0n ? formatDuration(graceLeft) : "Elapsed") : "—"}
          sub={asset.status === 1 ? formatDate(asset.graceEndsAt, { time: true }) : "not in grace"}
          tone={asset.status === 1 ? (graceLeft > 0n ? "text-caution" : "text-negative") : undefined}
        />
        <Detail
          label="Settlement pool"
          value={formatUsdc(asset.settlementPool)}
          sub={asset.faceValuePerToken > 0n ? `of ${formatUsdc(required)} owed at par` : "no face value"}
        />
        <Detail
          label="Maturity"
          value={asset.maturity >= NEVER ? "Never" : formatDate(asset.maturity, { time: true })}
          sub={
            asset.maturity >= NEVER
              ? "open-ended commodity"
              : asset.maturity > now
                ? `in ${formatDuration(asset.maturity - now)}`
                : "reached"
          }
        />
        <Detail
          label={isCash ? "Discount rate" : "Spot price"}
          value={isCash ? formatBps(config.discountRateBps) : formatUsdc(asset.spot.usdPerToken, 4)}
          sub={isCash ? "annual" : "per gram (last push)"}
        />
      </dl>
    </div>
  );
}

/** One secondary metric in the details well: label, value, origin line. */
function Detail({ label, value, sub, tone }: { label: string; value: string; sub: string; tone?: string }) {
  return (
    <div className="min-w-0 space-y-0.5">
      <dt className="text-xs leading-4 font-medium text-muted-foreground">{label}</dt>
      <dd className={cn("text-sm leading-5 font-medium tabular-nums", tone)}>{value}</dd>
      <dd className="text-[13px] leading-[18px] text-muted-foreground">{sub}</dd>
    </div>
  );
}
