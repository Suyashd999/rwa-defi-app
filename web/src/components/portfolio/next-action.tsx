import Link from "next/link";
import { ArrowRight, CircleCheck, Coins, Info, ShieldAlert, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { formatHf, formatUsdc } from "@/lib/format";
import { hfLevel } from "@/lib/risk";

import type { LoanRow, PortfolioSummary } from "./compute";

type Action = {
  variant: "default" | "destructive" | "caution" | "info" | "positive";
  icon: ReactNode;
  title: string;
  body: string;
  href: string;
  cta: string;
};

/** The loan with the lowest health factor; loans whose price is unavailable (hf undefined) sort last. */
function weakestLoan(loans: readonly LoanRow[]): LoanRow | undefined {
  let best: LoanRow | undefined;
  for (const l of loans) {
    if (best === undefined) best = l;
    else if (l.healthFactor !== undefined && (best.healthFactor === undefined || l.healthFactor < best.healthFactor)) best = l;
  }
  return best;
}

/** Picks the one thing this wallet should do now, using only the already computed portfolio summary. */
export function pickNextAction(summary: PortfolioSummary): Action | null {
  const loan = weakestLoan(summary.loans);
  const hf = loan?.healthFactor;
  const level = hf === undefined ? undefined : hfLevel(hf);

  if (loan && hf !== undefined && (level === "danger" || level === "caution")) {
    const danger = level === "danger";
    return {
      variant: danger ? "destructive" : "caution",
      icon: <ShieldAlert />,
      title: danger ? `${loan.symbol} loan is close to liquidation` : `${loan.symbol} loan health is getting thin`,
      body: `Health factor ${formatHf(hf)}. Repay debt or add collateral in the Vault to restore a safe buffer.`,
      href: "/vault",
      cta: "Manage in the Vault",
    };
  }

  const settled = summary.holdings.find((h) => h.info.status === 3 && (h.wallet > 0n || h.locked > 0n));
  if (settled) {
    const inWallet = settled.wallet > 0n;
    const inVault = settled.locked > 0n;
    return {
      variant: "info",
      icon: <Info />,
      title: `${settled.symbol} has settled`,
      body:
        inWallet && inVault
          ? "Redeem the tokens in your wallet at par from Holdings, and settle the collateral in the Vault."
          : inWallet
            ? "Redeem the tokens in your wallet at par from the Holdings table."
            : "Settle your collateral at par in the Vault.",
      href: inVault ? "/vault" : "/portfolio?tab=holdings",
      cta: inVault ? "Open the Vault" : "Go to Holdings",
    };
  }

  if (summary.claimable > 0n) {
    return {
      variant: "positive",
      icon: <Coins />,
      title: `${formatUsdc(summary.claimable)} in dividends to claim`,
      body: "Claim wallet dividends from the token and collateral dividends from the vault.",
      href: "/portfolio?tab=dividends",
      cta: "Go to Dividends",
    };
  }

  if (loan) {
    if (hf === undefined) {
      return {
        variant: "caution",
        icon: <TriangleAlert />,
        title: `${loan.symbol} loan health is unavailable`,
        body: "The asset price is stale, so the health factor cannot be computed until a new price is pushed.",
        href: "/vault",
        cta: "Open the Vault",
      };
    }
    return {
      variant: "info",
      icon: <CircleCheck />,
      title: `${loan.symbol} loan is healthy`,
      body: `Health factor ${formatHf(hf)}. Repay or borrow more in the Vault.`,
      href: "/vault",
      cta: "Manage in the Vault",
    };
  }

  const hasTokens = summary.holdings.some((h) => h.total > 0n);
  if (!hasTokens && summary.lenderValue === 0n) {
    return summary.usdc > 0n
      ? {
          variant: "default",
          icon: <Info />,
          title: "You do not hold any asset tokens yet",
          body: "Browse the Market to buy your first tokenized real-world asset with your USDC.",
          href: "/market",
          cta: "Browse the Market",
        }
      : {
          variant: "default",
          icon: <Info />,
          title: "Your wallet is empty",
          body: "Get test USDC and verify your identity, then buy asset tokens in the Market.",
          href: "/onboarding",
          cta: "Start onboarding",
        };
  }

  return null;
}

/** One next-action callout (an Alert), or nothing when the wallet has nothing to do right now. */
export function NextAction({ summary, loading }: { summary: PortfolioSummary; loading: boolean }) {
  if (loading) return null;
  const a = pickNextAction(summary);
  if (!a) return null;
  return (
    <Alert variant={a.variant} role={a.variant === "destructive" ? "alert" : "status"} data-testid="next-action">
      {a.icon}
      <AlertTitle>{a.title}</AlertTitle>
      <AlertDescription>
        {a.body}{" "}
        <Link href={a.href} className="inline-flex items-center gap-1 font-medium text-foreground">
          {a.cta}
          <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      </AlertDescription>
    </Alert>
  );
}
