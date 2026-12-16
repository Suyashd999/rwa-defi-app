"use client";

import Link from "next/link";
import { useMemo } from "react";
import { ArrowRight } from "lucide-react";
import { useAccount } from "wagmi";

import { Badge } from "@/components/ui/badge";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChainCountdown, RoleChip } from "@/components/onboarding-shared";
import { useAccountData, useKyc } from "@/hooks/use-account-data";
import { useAccountAssets, useAllAssets } from "@/hooks/use-all-assets";
import { useDeployment } from "@/hooks/use-deployment";
import { useBaseGuardCtx, useIssuers, useOnboardingRoles } from "@/hooks/use-onboarding";
import { useRoles } from "@/hooks/use-roles";
import { personaOf } from "@/lib/demo-wallets";
import { formatDate } from "@/lib/format";
import { tokenSymbolOf, type Application } from "@/lib/onboarding";
import { guards, type ActionId, type GuardCtx } from "@/lib/onboarding-guards";

import { nextActionItems, roleChips } from "./journey-logic";

/** Why an action is offered to this wallet (short, shown under the action). */
function reasonFor(action: ActionId, app: Application): string {
  switch (action) {
    case "confirm": return `You are the debtor; revision ${app.revision} awaits your response.`;
    case "dispute": return "Disagree with the terms? Dispute with a reason.";
    case "claim": return "Waiting in the validation queue.";
    case "approve": return `You claimed it and the debtor confirmed revision ${app.revision}.`;
    case "requestChanges": return "You claimed it: ask the issuer for changes.";
    case "reject": return "You claimed it: reject with a reason.";
    case "release": return "Claimed and not yet decided: put it back in the queue.";
    case "resubmit": return "The validator requested changes.";
    case "withdraw": return "Not approved yet: you can still withdraw.";
    case "tokenize": return "Approved: mint WO tokens before the due date.";
    case "list": return `You can sell ${tokenSymbolOf(app.id)} on the marketplace.`;
    case "pay": return "Due date reached (chain time): pay to settle.";
    case "reconcile": return "Token was settled outside the app.";
    case "cancel": return "Open application: admin can cancel with a reason.";
    case "expire": return "Past its due date (chain time).";
    case "enterGrace": return "Overdue and unpaid.";
    case "cure": return "In grace: cure if a payment plan was agreed.";
    case "markDefaulted": return "Grace period ended without payment.";
    case "writeOff": return "Token defaulted: close the application.";
    default: return "Available now.";
  }
}

type Item = { key: string; label: string; context?: string; reason: string; href: string; primary: boolean };

/** Connected wallet, its roles, and the exact next actions it can take across all applications (spec 6.6). */
export function ActingAsPanel({ applications, ctxById }: { applications: Application[]; ctxById: Map<bigint, GuardCtx> }) {
  const { address } = useAccount();
  const { chainId } = useDeployment();
  const base = useBaseGuardCtx();
  const { kyc } = useKyc();
  const roles = useRoles();
  const ob = useOnboardingRoles();
  const { assets } = useAllAssets();
  const holdings = useAccountAssets();
  const { lender } = useAccountData();
  const { issuers: pendingIssuers } = useIssuers({ status: "Pending", pageSize: 100 });

  const chips = useMemo(() => {
    const accts = Object.values(holdings.byAddress);
    return roleChips({
      platformAdmin: ob.isOnboardingAdmin || roles.defaultAdmin,
      kycAdmin: roles.kycAdmin,
      riskAdmin: roles.riskAdmin,
      priceFeeder: roles.priceFeeder,
      operator: roles.operator || assets.some((a) => a.isOperator),
      validator: ob.isValidator,
      issuerStatus: ob.issuerStatus,
      debtorCount: ob.debtorApplicationCount,
      investor: accts.some((a) => a.walletBalance > 0n || a.collateral > 0n),
      borrower: accts.some((a) => a.debt > 0n),
      lender: lender.shares > 0n,
    });
  }, [holdings.byAddress, ob, roles, assets, lender.shares]);

  const items = useMemo<Item[]>(() => {
    const out: Item[] = [];
    if (address && kyc && !kyc.isVerified)
      out.push({ key: "kyc", label: "Verify your wallet", reason: "KYC is required to apply, confirm, buy or borrow.", href: "/onboarding", primary: true });
    if (ob.issuerStatus === "Approved" && guards.submit(undefined, base).ok)
      out.push({ key: "submit", label: "Submit a new work order", reason: "You are an approved issuer.", href: "/issuer", primary: true });
    if (base.isOnboardingAdmin) {
      for (const p of pendingIssuers)
        out.push({
          key: `issuer-${p.address}`,
          label: "Review issuer application",
          context: p.companyName || p.address,
          reason: `Applied ${formatDate(p.appliedAt, { time: true })} (chain time).`,
          href: "/admin#onboarding",
          primary: true,
        });
    }
    for (const n of nextActionItems(applications, ctxById)) {
      out.push({
        key: `${n.app.id}-${n.transition.action}`,
        label: n.transition.label,
        context: `#${n.app.id} ${n.app.workOrderRef}`,
        reason: reasonFor(n.transition.action, n.app),
        href: n.transition.href,
        primary: n.primary,
      });
    }
    return out;
  }, [address, kyc, ob.issuerStatus, base, pendingIssuers, applications, ctxById]);

  const primary = items.filter((i) => i.primary);
  const secondary = items.filter((i) => !i.primary);
  const persona = personaOf(address, chainId);
  // ComplianceRegistry.isVerified already checks expiry against block.timestamp; isExpired is the chain-time view.
  const needsKyc = !kyc || !kyc.isVerified || kyc.isExpired;

  return (
    <Card data-testid="acting-as" className="gap-0 py-0">
      <CardHeader className="gap-3 pt-5 pb-4">
        <div className="space-y-0.5">
          <CardTitle>Acting as</CardTitle>
          <CardDescription>{persona ?? "Connected wallet"}</CardDescription>
        </div>
        <div className="flex flex-wrap gap-1.5" aria-label="Roles held">
          {chips.length === 0 ? (
            <span className="text-[13px] text-muted-foreground">No roles yet.</span>
          ) : (
            chips.map((c) => <RoleChip key={c.label} label={c.label} tone={c.tone} />)
          )}
        </div>
      </CardHeader>

      <section className="border-t" aria-labelledby="next-actions-title">
        <div className="flex items-center justify-between gap-2 px-5 pt-4 pb-3">
          <h2 id="next-actions-title" className="text-sm leading-5 font-semibold">Your next actions</h2>
          {items.length > 0 && <Badge className="tabular-nums">{items.length}</Badge>}
        </div>
        {items.length === 0 ? (
          <div className="space-y-3">
            <p className="px-5 text-[13px] leading-[18px] text-muted-foreground">Nothing is waiting on this wallet.</p>
            <ul className="divide-y border-t" data-testid="next-actions">
              {(ob.issuerStatus === "None" || ob.issuerStatus === "Rejected") && (
                <EntryLink href="/issuer" label="Apply as issuer" reason="Companies with a work order owed to them start here." />
              )}
              {needsKyc && (
                <EntryLink href="/onboarding" label="Verify wallet" reason="KYC (testnet self-attest) unlocks every role." />
              )}
              <EntryLink href="/market" label="Browse market" reason="Buy tokenized work orders at a discount." />
            </ul>
          </div>
        ) : primary.length === 0 ? (
          <p className="px-5 pb-4 text-[13px] leading-[18px] text-muted-foreground">No primary actions.</p>
        ) : (
          <ul className="divide-y border-t" data-testid="next-actions">
            {primary.map((i) => (
              <ActionLink key={i.key} item={i} />
            ))}
          </ul>
        )}
        {secondary.length > 0 && (
          <details className="group border-t">
            <summary className="cursor-pointer px-5 py-3 text-[13px] text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset">
              Other available actions ({secondary.length})
            </summary>
            <ul className="divide-y border-t">
              {secondary.map((i) => (
                <ActionLink key={i.key} item={i} />
              ))}
            </ul>
          </details>
        )}
      </section>

      <dl className="border-t px-5 py-4 text-[13px] leading-[18px]">
        <div className="flex items-center justify-between gap-3">
          <dt className="text-muted-foreground">Compliance</dt>
          <dd className="text-right">
            {kyc === undefined ? (
              <span className="text-muted-foreground">Checking KYC…</span>
            ) : kyc.isVerified ? (
              <span className="text-positive">
                KYC verified
                {!kyc.isSystem && kyc.expiresAt > 0n && (
                  <span className="text-muted-foreground">
                    {" "}· expires <ChainCountdown target={kyc.expiresAt} />
                  </span>
                )}
              </span>
            ) : (
              <span className="text-caution">{kyc.isExpired ? "KYC expired" : "Not verified"}</span>
            )}
          </dd>
        </div>
      </dl>
    </Card>
  );
}

function ActionLink({ item }: { item: Item }) {
  return (
    <li data-testid="next-action">
      <Link
        href={item.href}
        className="group flex items-start justify-between gap-3 px-5 py-3 transition-colors duration-150 outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <span className="min-w-0 space-y-0.5">
          <span className="block text-sm leading-5 font-medium text-foreground">
            {item.label}
            {item.context && <span className="ml-1.5 font-normal text-muted-foreground">{item.context}</span>}
          </span>
          <span className="block text-[13px] leading-[18px] text-muted-foreground">{item.reason}</span>
        </span>
        <ArrowRight className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
      </Link>
    </li>
  );
}

function EntryLink({ href, label, reason }: { href: string; label: string; reason: string }) {
  return <ActionLink item={{ key: href, href, label, reason, primary: true }} />;
}
