import { Info } from "lucide-react";

import type { AssetInfo } from "@/hooks/use-assets";
import { formatBps, formatDuration, formatUsdc } from "@/lib/format";

const YEAR_SECONDS = 365 * 86_400;

/** "How we price this": the RiskEngine formula with the asset's live parameters plugged in. */
export function PricingExplainer({ asset, now }: { asset: Omit<AssetInfo, "key">; now: bigint }) {
  const { config } = asset;

  if (config.kind === 1) {
    const age = asset.spot.updatedAt > 0n && now > asset.spot.updatedAt ? now - asset.spot.updatedAt : 0n;
    return (
      <Box>
        <p className="font-mono text-xs text-foreground">FairValue = spot price (≤ maxPriceAge old)</p>
        <p className="text-[13px] leading-[18px] text-muted-foreground">
          Spot price {formatUsdc(asset.spot.usdPerToken, 2)} per token
          {asset.spot.updatedAt > 0n && <>, pushed {formatDuration(age)} ago</>}. Valid for{" "}
          {formatDuration(config.maxPriceAge)} after each push; an older price is stale and the asset cannot be priced
          until a feeder updates it. Each push may move the price at most ±20% unless a risk admin overrides.
        </p>
      </Box>
    );
  }

  if (now === 0n) {
    // Chain time not loaded yet (useNowSeconds never falls back to the browser clock).
    return (
      <Box>
        <p className="font-mono text-xs text-foreground">FairValue = Face × (1 − PD × LGD) / (1 + r × t/365)</p>
        <p className="text-[13px] leading-[18px] text-muted-foreground">Loading chain time</p>
      </Box>
    );
  }

  const secs = asset.maturity > now ? Number(asset.maturity - now) : 0;
  const days = secs / 86_400;
  const defaulted = asset.status === 2;
  const settled = asset.status === 3;
  const face = Number(asset.faceValuePerToken) / 1e6;
  const pdBps = defaulted ? 10_000 : Number(config.pdBps);
  const pd = pdBps / 10_000;
  const lgd = Number(config.lgdBps) / 10_000;
  const r = Number(config.discountRateBps) / 10_000;
  const expectedLoss = pd * lgd;
  const survival = 1 - expectedLoss;
  const timeDiscount = 1 + (r * secs) / YEAR_SECONDS;
  const f4 = (n: number) => n.toFixed(4);

  return (
    <Box>
      <p className="font-mono text-xs text-foreground">FairValue = Face × (1 − PD × LGD) / (1 + r × t/365)</p>
      {settled ? (
        <p className="text-[13px] leading-[18px] text-muted-foreground">Settled: the asset redeems at face value ({formatUsdc(asset.faceValuePerToken, 4)}).</p>
      ) : (
        <>
          <p className="font-mono text-xs break-words text-muted-foreground">
            = ${f4(face)} × (1 − {formatBps(pdBps)} × {formatBps(config.lgdBps)}) / (1 + {formatBps(config.discountRateBps)} ×{" "}
            {days.toFixed(2)}/365)
          </p>
          <p className="font-mono text-xs break-words text-muted-foreground">
            = ${f4(face)} × {f4(survival)} / {f4(timeDiscount)} ={" "}
            <span className="font-semibold text-foreground">
              {asset.fairValue !== undefined ? formatUsdc(asset.fairValue, 4) : "—"}
            </span>
          </p>
          <p className="text-[13px] leading-[18px] text-muted-foreground">
            PD = probability of default, LGD = loss given default, r = annual discount rate, t = days to maturity
            {secs === 0 && " (matured: t = 0)"}.{defaulted && " Defaulted assets use PD = 100%."}
          </p>
        </>
      )}
    </Box>
  );
}

function Box({ children }: { children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <p className="flex items-center gap-1.5 text-[13px] leading-[18px] font-medium text-muted-foreground">
        <Info className="size-3.5" aria-hidden /> How we price this
      </p>
      {children}
    </div>
  );
}
