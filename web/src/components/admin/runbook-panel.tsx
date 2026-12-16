"use client";

import Link from "next/link";
import { Check, Circle } from "lucide-react";

import type { AssetInfo } from "@/hooks/use-assets";
import { formatBps } from "@/lib/format";
import { cn } from "@/lib/utils";

import type { AdminChain } from "./use-admin-chain";

type Where = { label: string; href: string; internal?: boolean };
type Step = {
  n: number;
  title: string;
  who: string;
  where: Where[];
  /** live status derived from chain state, when cheaply derivable */
  live?: { done: boolean; text: string };
};

/** SPEC demo script: which tab / button performs each step, plus live ticks. Static guidance only. */
export function RunbookPanel({ inv, chain }: { inv: AssetInfo | undefined; chain: AdminChain }) {
  const pd = inv?.config.pdBps;
  const steps: Step[] = [
    {
      n: 1,
      title: "A and B: faucet 10,000 USDC each, then self-attest KYC",
      who: "Wallets A and B",
      where: [{ label: "Onboarding", href: "/onboarding", internal: true }],
    },
    {
      n: 2,
      title: "B supplies 5,000 USDC to the vault",
      who: "Wallet B",
      where: [{ label: "Vault → Supply", href: "/vault", internal: true }],
      live: { done: chain.vault.totalShares > 0n, text: chain.vault.totalShares > 0n ? "vault has lender shares" : "no lender shares yet" },
    },
    {
      n: 3,
      title: "A buys 4,000 INV-ACME at $0.98 from the SPV listing",
      who: "Wallet A",
      where: [{ label: "Market → Buy", href: "/market", internal: true }],
    },
    {
      n: 4,
      title: "A deposits 4,000 INV-ACME and borrows 2,500 USDC",
      who: "Wallet A",
      where: [{ label: "Vault → Deposit & borrow", href: "/vault", internal: true }],
      live: { done: chain.vault.totalScaledDebt > 0n, text: chain.vault.totalScaledDebt > 0n ? "vault has debt" : "no debt yet" },
    },
    {
      n: 5,
      title: "Operator distributes 2,500 USDC profit; A syncs (debt ≈ 2,400, HF ≈ 1.40)",
      who: "Operator, then A",
      where: [
        { label: "Admin → Cash flows → Fill 2,500", href: "/admin?tab=assets#cash-flows" },
        { label: "Vault → Sync", href: "/vault", internal: true },
      ],
      live: { done: chain.invAccPerToken > 0n, text: chain.invAccPerToken > 0n ? "profit distributed" : "nothing distributed yet" },
    },
    {
      n: 6,
      title: "Risk admin downgrades the obligor: PD 50% (fair 0.70, HF ≈ 0.99)",
      who: "RISK_ADMIN",
      where: [{ label: "Admin → Risk config → PD 50% preset", href: "/admin?tab=risk#risk" }],
      live:
        pd === undefined
          ? undefined
          : { done: pd === 5000n, text: `INV-ACME PD currently ${pd.toString()} bps (${formatBps(pd)})` },
    },
    {
      n: 7,
      title: "B liquidates A for 1,200 USDC and receives 1,800 INV-ACME",
      who: "Wallet B",
      where: [{ label: "Vault → Liquidation queue", href: "/vault", internal: true }],
    },
    {
      n: 8,
      title: "Operator funds settlement (100,000) and marks settled; A settles collateral; B redeems 1,800",
      who: "Operator, A, B",
      where: [
        { label: "Admin → Lifecycle → Fill shortfall, Fund, Mark settled", href: "/admin?tab=assets#lifecycle" },
        { label: "Vault / Portfolio → Settle & redeem", href: "/vault", internal: true },
      ],
      live: inv ? { done: inv.status === 3, text: `INV-ACME status: ${inv.statusLabel}` } : undefined,
    },
  ];

  // Plain panel (same look as a Card) on purpose: it quotes the card titles ("Cash flows", "Lifecycle"...) in its step
  // links, and the e2e card() helper picks the LAST [data-slot=card] containing a title.
  return (
    <div id="runbook" className="scroll-mt-24 space-y-4 rounded-xl border bg-card p-5 text-sm text-card-foreground shadow-xs">
      <div className="space-y-1">
        <h3 className="text-base leading-6 font-semibold">Demo runbook</h3>
        <p className="max-w-[70ch] text-[13px] leading-[18px] text-muted-foreground">
          The 8-step SPEC demo. Ticks are live chain state, not a record of who did what.
        </p>
      </div>
      <ol className="grid md:grid-cols-2 md:gap-x-8">
        {steps.map((s) => (
          <li key={s.n} className="flex gap-3 border-t border-border py-3.5">
            <span
              className={cn(
                "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums",
                s.live?.done ? "bg-positive-soft text-positive" : "bg-muted text-muted-foreground",
              )}
              aria-label={s.live?.done ? `Step ${s.n} done` : `Step ${s.n}`}
            >
              {s.live?.done ? <Check className="size-3.5" /> : s.n}
            </span>
            <div className="min-w-0 space-y-1">
              <p className="leading-snug font-medium">{s.title}</p>
              <p className="text-[13px] leading-[18px] text-muted-foreground">{s.who}</p>
              <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[13px] leading-[18px]">
                {s.where.map((w) => (
                  <Link key={w.label} href={w.href} className="text-primary underline-offset-2 hover:underline">
                    {w.label}
                  </Link>
                ))}
              </div>
              {s.live && (
                <p className={cn("flex items-center gap-1 text-[13px] leading-[18px]", s.live.done ? "text-positive" : "text-muted-foreground")}>
                  {s.live.done ? <Check className="size-3" /> : <Circle className="size-3" />}
                  {s.live.text}
                </p>
              )}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
