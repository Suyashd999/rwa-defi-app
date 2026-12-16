import { StatCard } from "@/components/stat-card";
import type { VaultStats } from "@/hooks/use-account-data";
import { formatBps, formatUsdc } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Pool-level stats (works without a wallet): four headline tiles, the rest as a quiet secondary line. */
export function PoolStats({ vault }: { vault: VaultStats | undefined }) {
  const loading = !vault;
  const util = vault?.utilisationBps ?? 0n;
  return (
    <section aria-label="Pool stats" className="space-y-3">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="TVL" value={formatUsdc(vault?.lenderAssets)} sub="Lender assets" loading={loading} />
        <StatCard label="Cash available" value={formatUsdc(vault?.cash)} sub="Withdrawable / borrowable now" loading={loading} />
        <StatCard
          label="Utilisation"
          value={formatBps(vault?.utilisationBps)}
          sub="Debt / (cash + debt)"
          tone={util > 9_000n ? "bad" : util > 8_000n ? "warn" : "default"}
          loading={loading}
        />
        <StatCard label="Borrow APR" value={formatBps(vault?.borrowRateBps)} sub="Variable, kinked at 80%" loading={loading} />
      </div>
      <dl className="flex flex-wrap gap-x-8 gap-y-2 px-1 text-[13px] leading-[18px]">
        <SecondaryStat label="Total debt" hint="Outstanding loans">
          {formatUsdc(vault?.totalDebt)}
        </SecondaryStat>
        <SecondaryStat label="Supply APR" hint="After 10% reserve factor" valueClass="text-positive">
          {formatBps(vault?.supplyAprBps)}
        </SecondaryStat>
        <SecondaryStat label="First-loss reserve" hint="Absorbs bad debt first">
          {formatUsdc(vault?.reserves)}
        </SecondaryStat>
      </dl>
    </section>
  );
}

function SecondaryStat({
  label,
  hint,
  valueClass,
  children,
}: {
  label: string;
  hint: string;
  valueClass?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={cn("font-medium tabular-nums", valueClass)}>{children}</dd>
      <span className="text-muted-foreground">{hint}</span>
    </div>
  );
}
