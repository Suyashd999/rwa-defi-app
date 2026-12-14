import Link from "next/link";
import { ArrowRight, Landmark } from "lucide-react";

import { EmptyState } from "@/components/app/empty-state";
import { HfGauge } from "@/components/hf-gauge";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatBps, formatToken, formatUsdc } from "@/lib/format";

import { BlockCard } from "./block-card";
import type { LoanRow, PortfolioSummary } from "./compute";
import { Metric, StalePrice } from "./metric";

/** One loan: title and Manage on top, the numbers on the left, the health factor on the right (under the numbers below 1024). */
function LoanBlock({ loan }: { loan: LoanRow }) {
  const fv = loan.holding.fairValue;
  // distance from the current price down to the HF = 1 price
  const buffer =
    fv !== undefined && fv > 0n && loan.liquidationPrice !== undefined
      ? ((fv - loan.liquidationPrice) * 10_000n) / fv
      : undefined;
  return (
    <div className="flex flex-col gap-6 py-6 first:pt-0 last:pb-0">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <h3 className="type-h3">{loan.symbol} loan</h3>
          <p className="type-helper">
            Max LTV {formatBps(loan.maxLtvBps, 0)} · liquidation threshold {formatBps(loan.liqThresholdBps, 0)}
          </p>
        </div>
        <Link href="/vault" className={buttonVariants({ variant: "secondary", size: "sm" })}>
          Manage
          <ArrowRight data-icon="inline-end" />
        </Link>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2 xl:grid-cols-3 lg:col-span-8">
          <Metric
            label="Collateral"
            hint={loan.collateralValue === undefined ? <StalePrice /> : formatUsdc(loan.collateralValue)}
          >
            {formatToken(loan.collateral)}&nbsp;{loan.symbol}
          </Metric>
          <Metric label="Debt" hint="incl. accrued interest">
            {formatUsdc(loan.debt)}
          </Metric>
          <Metric
            label="Liquidation price"
            hint={
              buffer === undefined
                ? fv === undefined
                  ? "current price unavailable"
                  : undefined
                : buffer <= 0n
                  ? `now ${formatUsdc(fv, 4)} — at risk`
                  : `now ${formatUsdc(fv, 4)} · ${formatBps(buffer, 1)} buffer`
            }
          >
            {loan.liquidationPrice === undefined ? "—" : formatUsdc(loan.liquidationPrice, 4)}
          </Metric>
          <Metric label="LTV" hint={`limit ${formatBps(loan.maxLtvBps, 0)}`}>
            {loan.ltvBps === undefined ? "—" : formatBps(loan.ltvBps, 1)}
          </Metric>
          <Metric label="Borrow headroom" hint="more you can borrow">
            {loan.headroom === undefined ? <StalePrice /> : formatUsdc(loan.headroom)}
          </Metric>
        </div>
        <div className="space-y-2 lg:col-span-4">
          <p className="type-label">Health factor</p>
          <HfGauge hf={loan.healthFactor} />
        </div>
      </div>
    </div>
  );
}

export function LoansSection({ summary, loading }: { summary: PortfolioSummary; loading: boolean }) {
  return (
    <BlockCard
      title="Loans"
      description="Open borrows against your collateral. Liquidation price is debt ÷ (collateral × threshold)."
    >
      {loading ? (
        <Skeleton className="h-40 w-full" />
      ) : summary.loans.length === 0 ? (
        <EmptyState
          icon={Landmark}
          title="No open loans"
          description="Lock an RWA token in the Vault to borrow USDC."
          action={
            <Link href="/vault" className={buttonVariants({ variant: "secondary", size: "sm" })}>
              Open the Vault
            </Link>
          }
        />
      ) : (
        <div className="divide-y divide-border">
          {summary.loans.map((l) => (
            <LoanBlock key={l.key} loan={l} />
          ))}
        </div>
      )}
    </BlockCard>
  );
}
