import { Coins, Landmark, PiggyBank, ShieldCheck, Wallet } from "lucide-react";

import { StatGrid } from "@/components/app/stat-grid";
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
 * Net worth leads on a row of its own at every width, so a seven-digit figure never shares a cramped tile. The four
 * supporting figures sit 2 by 2 from 640 (one column on phones) and four across from 1280, at the 24px figure size so
 * a value like $1,064,800.00 stays on one line in the narrowest tile.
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
    <StatGrid
      columns={2}
      className="max-sm:grid-cols-1 xl:grid-cols-4 [&>*:first-child]:col-span-full [&_.type-stat]:text-2xl [&_.type-stat]:leading-7"
    >
      <StatCard
        size="lg"
        label="Net worth"
        icon={<Wallet />}
        loading={loading}
        value={formatUsdc(summary.netWorth)}
        sub={
          unpriced > 0 ? (
            <span className="text-warning">
              Excludes {summary.unpriced.map((h) => h.symbol).join(", ")} (price stale)
            </span>
          ) : (
            "Wallet + collateral + lending + dividends − debt"
          )
        }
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
    </StatGrid>
  );
}
