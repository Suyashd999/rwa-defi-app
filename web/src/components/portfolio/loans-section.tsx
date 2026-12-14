import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { HfGauge } from "@/components/hf-gauge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatBps, formatToken, formatUsdc } from "@/lib/format";
import { cn } from "@/lib/utils";

import type { LoanRow, PortfolioSummary } from "./compute";
import { Metric, StalePrice } from "./metric";

function LoanCard({ loan }: { loan: LoanRow }) {
  const fv = loan.holding.fairValue;
  // distance from the current price down to the HF = 1 price
  const buffer =
    fv !== undefined && fv > 0n && loan.liquidationPrice !== undefined
      ? ((fv - loan.liquidationPrice) * 10_000n) / fv
      : undefined;
  return (
    <div className="space-y-4 rounded-lg border p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-semibold">{loan.symbol} loan</p>
          <p className="text-xs text-muted-foreground">
            Max LTV {formatBps(loan.maxLtvBps, 0)} · liquidation threshold {formatBps(loan.liqThresholdBps, 0)}
          </p>
        </div>
        <Link href="/vault" className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
          Manage
          <ArrowRight data-icon="inline-end" />
        </Link>
      </div>

      <HfGauge hf={loan.healthFactor} />

      <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3 lg:grid-cols-5">
        <Metric label="Collateral" hint={loan.collateralValue === undefined ? <StalePrice /> : formatUsdc(loan.collateralValue)}>
          {formatToken(loan.collateral)} {loan.symbol}
        </Metric>
        <Metric label="Debt" hint="incl. accrued interest">
          {formatUsdc(loan.debt)}
        </Metric>
        <Metric label="LTV" hint={`limit ${formatBps(loan.maxLtvBps, 0)}`}>
          {loan.ltvBps === undefined ? "—" : formatBps(loan.ltvBps, 1)}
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
        <Metric label="Borrow headroom" hint="more you can borrow">
          {loan.headroom === undefined ? <StalePrice /> : formatUsdc(loan.headroom)}
        </Metric>
      </div>
    </div>
  );
}

export function LoansSection({ summary, loading }: { summary: PortfolioSummary; loading: boolean }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Loans</CardTitle>
        <CardDescription>Open borrows against your collateral. Liquidation price = debt ÷ (collateral × threshold).</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {loading ? <Skeleton className="h-40 w-full" /> : summary.loans.length === 0 ? (
          <div className="flex flex-col items-start gap-3 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
            <p>No open loans. Deposit an RWA token as collateral in the vault to borrow USDC.</p>
            <Link href="/vault" className={cn(buttonVariants({ size: "sm" }))}>
              Borrow in the vault
            </Link>
          </div>
        ) : (
          summary.loans.map((l) => <LoanCard key={l.holding.info.address} loan={l} />)
        )}
      </CardContent>
    </Card>
  );
}
