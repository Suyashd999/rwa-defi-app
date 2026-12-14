"use client";

import Link from "next/link";
import { Check, Circle } from "lucide-react";

import { Panel } from "@/components/app/panel";
import { Section } from "@/components/app/section";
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
        { label: "Admin → Cash flows → Fill 2,500", href: "#cash-flows" },
        { label: "Vault → Sync", href: "/vault", internal: true },
      ],
      live: { done: chain.invAccPerToken > 0n, text: chain.invAccPerToken > 0n ? "profit distributed" : "nothing distributed yet" },
    },
    {
      n: 6,
      title: "Risk admin downgrades the obligor: PD 50% (fair 0.70, HF ≈ 0.99)",
      who: "RISK_ADMIN",
      where: [{ label: "Admin → Risk config → PD 50% preset", href: "#risk" }],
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
        { label: "Admin → Lifecycle → Fill shortfall, Fund, Mark settled", href: "#lifecycle" },
        { label: "Vault / Portfolio → Settle & redeem", href: "/vault", internal: true },
      ],
      live: inv ? { done: inv.status === 3, text: `INV-ACME status: ${inv.statusLabel}` } : undefined,
    },
  ];

  return (
    <Section
      id="runbook"
      title="Demo runbook"
      description="The 8-step SPEC demo. Ticks are live chain state, not a record of who did what."
    >
      <ol className="grid gap-4 lg:grid-cols-2">
        {steps.map((s) => (
          <li key={s.n}>
            <Panel className="flex h-full gap-4">
              <span
                className={cn(
                  "flex size-6 shrink-0 items-center justify-center rounded-sm border text-xs font-medium tabular-nums",
                  s.live?.done ? "border-success text-success" : "border-line-strong text-foreground",
                )}
              >
                {s.live?.done ? (
                  <>
                    <Check className="size-3" aria-hidden />
                    <span className="sr-only">Step {s.n} done</span>
                  </>
                ) : (
                  <>
                    <span className="sr-only">Step </span>
                    {s.n}
                  </>
                )}
              </span>
              <div className="flex min-w-0 flex-col gap-2">
                <div className="space-y-1">
                  <p className="text-base font-medium text-foreground">{s.title}</p>
                  <p className="type-label">{s.who}</p>
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-6 py-2 text-sm">
                  {s.where.map((w) =>
                    w.internal ? (
                      <Link key={w.label} href={w.href} className="link relative inline-flex min-h-11 items-center sm:min-h-0 after:absolute after:inset-x-0 after:-inset-y-3 after:content-['']">
                        {w.label}
                      </Link>
                    ) : (
                      <a key={w.label} href={w.href} className="link relative inline-flex min-h-11 items-center sm:min-h-0 after:absolute after:inset-x-0 after:-inset-y-3 after:content-['']">
                        {w.label}
                      </a>
                    ),
                  )}
                </div>
                {s.live && (
                  <p className={cn("flex items-center gap-2 text-sm", s.live.done ? "text-success" : "text-foreground")}>
                    {s.live.done ? (
                      <Check className="size-4 shrink-0" aria-hidden />
                    ) : (
                      <Circle className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    )}
                    {s.live.text}
                  </p>
                )}
              </div>
            </Panel>
          </li>
        ))}
      </ol>
    </Section>
  );
}
