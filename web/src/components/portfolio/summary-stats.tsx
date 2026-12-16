import { StatCard, type StatTone } from "@/components/stat-card";
import type { VaultStats } from "@/hooks/use-account-data";
import { formatBps, formatFixed, formatHf, formatUsdc } from "@/lib/format";
import { hfLevel } from "@/lib/risk";

import type { PortfolioSummary } from "./compute";

function debtTone(s: PortfolioSummary): StatTone {
  if (s.debt === 0n) return "default";
  if (s.lowestHf === undefined) return "warn";
  const level = hfLevel(s.lowestHf);
  return level === "danger" ? "bad" : level === "caution" ? "warn" : "default";
}

/**
 * Four tiles, net worth leading (the page's one hero figure). Claimable dividends live in the Dividends panel
 * and the next-action callout instead of a fifth tile.
 */
export function SummaryStats({
  summary,
  vault,
  shares,
  loading,
}: {
  summary: PortfolioSummary;
  vault: VaultStats | undefined;
  shares: bigint;
  loading: boolean;
}) {
  const positions = summary.holdings.filter((h) => h.locked > 0n).length;
  const unpriced = summary.unpriced.length;
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))]">
      <StatCard
        label="Net worth"
        loading={loading}
        value={formatUsdc(summary.netWorth)}
        sub={
          unpriced > 0 ? (
            <span className="text-caution">
              Excludes {summary.unpriced.map((h) => h.symbol).join(", ")} (price stale)
            </span>
          ) : (
            "Wallet + collateral + lending + dividends − debt"
          )
        }
        className="lg:[&_p.tabular-nums]:text-[30px] lg:[&_p.tabular-nums]:leading-9"
      />
      <StatCard
        label="Total collateral"
        loading={loading}
        value={formatUsdc(summary.collateralValue)}
        sub={positions === 0 ? "Nothing locked in the vault" : `${positions} position${positions > 1 ? "s" : ""} in the vault`}
      />
      <StatCard
        label="Total debt"
        loading={loading}
        tone={debtTone(summary)}
        value={formatUsdc(summary.debt)}
        sub={summary.debt === 0n ? "No open loans" : `Lowest health factor ${formatHf(summary.lowestHf)}`}
      />
      <StatCard
        label="Lending position"
        loading={loading}
        value={formatUsdc(summary.lenderValue)}
        sub={
          shares === 0n
            ? "Not supplying"
            : `${formatBps(vault?.supplyAprBps)} supply APR · ${formatFixed(shares, 6, 2)} shares`
        }
      />
    </div>
  );
}
