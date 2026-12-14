"use client";

import { AssetStatusBadge } from "@/components/asset-status-badge";
import { StatGrid } from "@/components/app/stat-grid";
import { StatCard } from "@/components/stat-card";
import type { AssetInfo } from "@/hooks/use-assets";
import { formatBps, formatDate, formatDuration, formatToken, formatUsdc, shortAddr } from "@/lib/format";

import { settlementRequired } from "./logic";

const NEVER = 4_102_444_800n;

/** Live snapshot of the selected asset. */
export function AssetOverview({ asset, now }: { asset: AssetInfo; now: bigint }) {
  const { config } = asset;
  const isCash = config.kind === 0;
  const graceLeft = asset.graceEndsAt > now ? asset.graceEndsAt - now : 0n;
  const required = settlementRequired(asset.totalSupply, asset.faceValuePerToken);

  return (
    <StatGrid columns={4}>
      <StatCard
        label="Status"
        value={<AssetStatusBadge status={asset.status} />}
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
        label="Grace ends"
        value={asset.status === 1 ? (graceLeft > 0n ? formatDuration(graceLeft) : "Elapsed") : "—"}
        sub={asset.status === 1 ? formatDate(asset.graceEndsAt, { time: true }) : "not in grace"}
        tone={asset.status === 1 ? (graceLeft > 0n ? "warn" : "bad") : "default"}
      />
      <StatCard
        label="Settlement pool"
        value={formatUsdc(asset.settlementPool)}
        sub={asset.faceValuePerToken > 0n ? `of ${formatUsdc(required)} owed at par` : "no face value"}
      />
      <StatCard
        label="Total supply"
        value={formatToken(asset.totalSupply, 2)}
        sub={`cap ${formatToken(asset.maxSupply, 0)}`}
      />
      <StatCard
        label="Maturity"
        value={
          asset.maturity >= NEVER ? (
            "Never"
          ) : (
            <span title={formatDate(asset.maturity, { time: true })}>{formatDate(asset.maturity)}</span>
          )
        }
        sub={
          asset.maturity >= NEVER
            ? "open-ended commodity"
            : asset.maturity > now
              ? `in ${formatDuration(asset.maturity - now)}`
              : "reached"
        }
      />
      <StatCard
        label={isCash ? "Discount rate" : "Spot price"}
        value={isCash ? formatBps(config.discountRateBps) : formatUsdc(asset.spot.usdPerToken, 4)}
        sub={isCash ? "annual" : "per gram (last push)"}
      />
    </StatGrid>
  );
}
