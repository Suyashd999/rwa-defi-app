import { Coins, Landmark, PiggyBank, ShieldCheck, Wallet } from "lucide-react";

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
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
      <StatCard
        label="Net worth"
        icon={<Wallet />}
        loading={loading}
        value={formatUsdc(summary.netWorth)}
        sub={
          unpriced > 0 ? (
            <span className="text-amber-400">
              Excludes {summary.unpriced.map((h) => h.symbol).join(", ")} (price stale)
            </span>
          ) : (
            "Wallet + collateral + lending + dividends − debt"
          )
        }
        className="lg:col-span-1"
      />
      <StatCard
        label="Total collateral"
        icon={<ShieldCheck />}
        loading={loading}
        value={formatUsdc(summary.collateralValue)}
        sub={positions === 0 ? "Nothing locked in the vault" : `${positions} position${positions > 1 ? "s" : ""} in the vault`}
      />
      <StatCard
        label="Total debt"
        icon={<Landmark />}
        loading={loading}
        tone={debtTone(summary)}
        value={formatUsdc(summary.debt)}
        sub={summary.debt === 0n ? "No open loans" : `Lowest health factor ${formatHf(summary.lowestHf)}`}
      />
      <StatCard
        label="Claimable dividends"
        icon={<Coins />}
        loading={loading}
        tone={summary.claimable > 0n ? "good" : "default"}
        value={formatUsdc(summary.claimable)}
        sub="Token + vault dividends"
      />
      <StatCard
        label="Lending position"
        icon={<PiggyBank />}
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
