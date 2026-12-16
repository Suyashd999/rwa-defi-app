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
    <div className="space-y-4 py-5 first:pt-0 last:pb-0">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-semibold text-foreground">{loan.symbol} loan</p>
          <p className="text-[13px] leading-[18px] text-muted-foreground">
            Max LTV {formatBps(loan.maxLtvBps, 0)} · liquidation threshold {formatBps(loan.liqThresholdBps, 0)}
          </p>
        </div>
        <Link href="/vault" className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
          Manage
          <ArrowRight data-icon="inline-end" />
        </Link>
      </div>

      <div className="grid gap-x-6 gap-y-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2.2fr)] lg:items-center">
        <div className="space-y-2 rounded-lg bg-muted p-4">
          <p className="text-xs font-medium text-muted-foreground">Health factor</p>
          <HfGauge hf={loan.healthFactor} />
        </div>

        <div className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-3">
          <Metric label="Collateral" hint={loan.collateralValue === undefined ? <StalePrice /> : formatUsdc(loan.collateralValue)}>
            {formatToken(loan.collateral)} {loan.symbol}
          </Metric>
          <Metric label="Debt" hint="incl. accrued interest">
            {formatUsdc(loan.debt)}
          </Metric>
          <Metric
            label="LTV"
            hint={`limit ${formatBps(loan.maxLtvBps, 0)}`}
            danger={loan.ltvBps !== undefined && loan.ltvBps > loan.maxLtvBps}
          >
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
    </div>
  );
}

export function LoansSection({ summary, loading }: { summary: PortfolioSummary; loading: boolean }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Loans</CardTitle>
        <CardDescription className="max-w-[70ch]">
          Open borrows against your collateral. Liquidation price = debt ÷ (collateral × threshold).
        </CardDescription>
      </CardHeader>
      <CardContent>
        {loading ? (
          <Skeleton className="h-40 w-full" />
        ) : summary.loans.length === 0 ? (
          <div className="flex flex-col items-start gap-3 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
            <p className="max-w-[70ch]">No open loans. Deposit an RWA token as collateral in the vault to borrow USDC.</p>
            <Link href="/vault" className={cn(buttonVariants({ variant: "outline", size: "sm" }), "w-full sm:w-auto")}>
              Borrow in the vault
            </Link>
          </div>
        ) : (
          <div className="divide-y">
            {summary.loans.map((l) => (
              <LoanCard key={l.holding.info.address} loan={l} />
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
