import { StatGrid } from "@/components/app/stat-grid";
import { StatCard } from "@/components/stat-card";
import type { VaultStats } from "@/hooks/use-account-data";
import { formatBps, formatUsdc } from "@/lib/format";

/** Pool-level stats (work without a wallet): four figures, then the three rates and the reserve. */
export function PoolStats({ vault }: { vault: VaultStats | undefined }) {
  const loading = !vault;
  const util = vault?.utilisationBps ?? 0n;
  return (
    <div role="group" aria-label="Pool statistics" className="flex flex-col gap-3 sm:gap-6">
      <StatGrid columns={4}>
        <StatCard label="TVL" value={formatUsdc(vault?.lenderAssets)} sub="Lender assets" loading={loading} />
        <StatCard label="Cash available" value={formatUsdc(vault?.cash)} sub="Withdrawable / borrowable now" loading={loading} />
        <StatCard label="Total debt" value={formatUsdc(vault?.totalDebt)} sub="Outstanding loans" loading={loading} />
        <StatCard
          label="Utilisation"
          value={formatBps(vault?.utilisationBps)}
          sub="Debt / (cash + debt)"
          tone={util > 9_000n ? "bad" : util > 8_000n ? "warn" : "default"}
          loading={loading}
        />
      </StatGrid>
      <StatGrid columns={3} className="[&>*:last-child]:col-span-2 lg:[&>*:last-child]:col-span-1">
        <StatCard label="Borrow APR" value={formatBps(vault?.borrowRateBps)} sub="Variable, kinked at 80%" loading={loading} />
        <StatCard label="Supply APR" value={formatBps(vault?.supplyAprBps)} sub="After 10% reserve factor" tone="good" loading={loading} />
        <StatCard label="First-loss reserve" value={formatUsdc(vault?.reserves)} sub="Absorbs bad debt first" loading={loading} />
      </StatGrid>
    </div>
  );
}
