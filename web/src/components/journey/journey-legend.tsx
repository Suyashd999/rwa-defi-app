import { ArrowRight, CornerDownRight } from "lucide-react";

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TONE_CLASSES } from "@/components/onboarding-shared/badges";
import type { StageTone } from "@/lib/onboarding";
import { cn } from "@/lib/utils";

type Node = { label: string; actor?: string; tone?: StageTone };
type Branch = { from: string; action: string; actor: string; to: string; tone: StageTone; note?: string };
type Lane = { title: string; summary: string; main: Node[]; branches: Branch[] };

/** Static map of every path (ONBOARDING-SPEC 2.2, 6.6). Mirrors the contract state machine; no chain reads. */
const LANES: Lane[] = [
  {
    title: "1. Company onboarding",
    summary: "A company becomes an issuer before it can submit work orders.",
    main: [
      { label: "Verify wallet (KYC)", actor: "Company · Onboarding tab" },
      { label: "Apply as issuer", actor: "Company · Issuer tab" },
      { label: "Issuer Pending", tone: "amber" },
      { label: "Approve issuer", actor: "Platform admin · Admin tab" },
      { label: "Issuer Approved", tone: "emerald" },
    ],
    branches: [
      { from: "Pending", action: "Reject issuer (reason)", actor: "Platform admin", to: "Rejected", tone: "red", note: "can re-apply after 1 day of chain time" },
      { from: "Approved", action: "Suspend issuer (reason)", actor: "Platform admin", to: "Suspended", tone: "red", note: "blocks submit, resubmit, tokenize and validator claims / approvals" },
      { from: "Suspended", action: "Reinstate issuer", actor: "Platform admin", to: "Approved", tone: "emerald" },
    ],
  },
  {
    title: "2. Work-order validation",
    summary: "The issuer adds a work order another company (the debtor) owes it; the debtor confirms and the validation desk approves.",
    main: [
      { label: "Submitted", actor: "Issuer submits work order + document" },
      { label: "Debtor confirmed", actor: "Debtor confirms exact terms" },
      { label: "In review", actor: "Validator claims" },
      { label: "Approved", actor: "Validator approves with risk params + debtor check", tone: "emerald" },
    ],
    branches: [
      { from: "Submitted / In review", action: "Dispute (reason)", actor: "Debtor", to: "Disputed", tone: "red", note: "approval blocked until a resubmission" },
      { from: "In review", action: "Request changes (note)", actor: "Validator", to: "Changes requested", tone: "amber" },
      { from: "Changes requested", action: "Resubmit (new revision)", actor: "Issuer", to: "Submitted", tone: "neutral", note: "debtor must confirm the new revision again" },
      { from: "In review", action: "Release claim", actor: "Validator or admin", to: "Submitted", tone: "neutral" },
      { from: "In review", action: "Reject (reason)", actor: "Validator", to: "Rejected", tone: "red", note: "document and reference become free; history stays visible" },
      { from: "Submitted / In review / Changes requested", action: "Withdraw", actor: "Issuer", to: "Withdrawn", tone: "muted" },
      { from: "Any open state, incl. Approved", action: "Cancel (reason)", actor: "Platform admin", to: "Cancelled", tone: "muted" },
      { from: "Any open state past its due date", action: "Expire", actor: "Anyone", to: "Expired", tone: "muted" },
    ],
  },
  {
    title: "3. Tokenization and market",
    summary: "An approved work order becomes WO-<id> tokens that can be sold or borrowed against.",
    main: [
      { label: "Tokenize", actor: "Issuer or admin (before due date)" },
      { label: "Tokenized: WO-<id> minted", actor: "1 token = 1 USDC face", tone: "emerald" },
      { label: "Listed", actor: "Issuer lists on Market" },
      { label: "Sold", actor: "Investor buys (KYC)" },
      { label: "Borrowed against", actor: "Borrower posts collateral; lender supplies USDC" },
    ],
    branches: [
      { from: "Tokenized", action: "Re-rate PD", actor: "Risk admin", to: "New fair value", tone: "amber", note: "e.g. when the debtor is late" },
    ],
  },
  {
    title: "4. Repayment and servicing",
    summary: "From the due date (chain time) the debtor pays the face amount; holders redeem at par.",
    main: [
      { label: "Due", actor: "chain time reaches due date" },
      { label: "Pay face amount", actor: "Debtor · Debtor tab" },
      { label: "Repaid: token Settled", tone: "emerald" },
      { label: "Redeem at par / settle collateral", actor: "Holders and borrowers" },
    ],
    branches: [
      { from: "Overdue", action: "Enter grace", actor: "Operator / servicer", to: "Grace (48 h)", tone: "amber", note: "debtor can still pay: payment cures and settles" },
      { from: "Grace", action: "Cure", actor: "Operator / servicer", to: "Active (still overdue)", tone: "amber" },
      { from: "Grace ended", action: "Mark defaulted", actor: "Operator / servicer", to: "Defaulted", tone: "red", note: "fair value = face x (1 - LGD); on-chain payment closed" },
      { from: "Defaulted", action: "Write off (reason)", actor: "Platform admin", to: "Written off", tone: "red" },
      { from: "Unhealthy loan", action: "Liquidate", actor: "Liquidator", to: "Liquidated", tone: "red" },
      { from: "Settled outside the app", action: "Reconcile settlement", actor: "Anyone", to: "Repaid", tone: "emerald" },
    ],
  },
];

const ROLES: { role: string; who: string; where: string }[] = [
  { role: "Platform admin", who: "DEFAULT_ADMIN on AssetOnboarding", where: "Admin > Asset onboarding: issuers, roles, limits, cancel, write-off, pause" },
  { role: "Validator (validation desk)", who: "VALIDATOR_ROLE; never an admin or issuer", where: "Review: claim, request changes, approve, reject" },
  { role: "Issuer", who: "Approved company", where: "Issuer: submit, resubmit, withdraw, tokenize, list, redeem" },
  { role: "Debtor", who: "Wallet named on the work order", where: "Debtor: confirm, dispute, pay" },
  { role: "Operator / servicer", who: "OPERATOR_ROLE on the token", where: "Admin > Onboarded asset servicing: grace, cure, default" },
  { role: "Investor / lender / borrower", who: "Any KYC-verified wallet", where: "Market, Vault, Portfolio" },
  { role: "Anyone", who: "Any wallet", where: "Journey: expire past-due applications, reconcile out-of-band settlement" },
];

function Chip({ node }: { node: Node }) {
  return (
    <div className={cn("rounded-md border px-2 py-1", node.tone ? TONE_CLASSES[node.tone] : "border-border bg-card text-foreground")}>
      <p className="text-[13px] leading-[18px] font-medium">{node.label}</p>
      {node.actor && <p className="text-xs leading-4 text-muted-foreground">{node.actor}</p>}
    </div>
  );
}

/** Static legend of the whole journey so a human understands every path before acting. Reference material, shown in the "How it works" tab. */
export function JourneyLegend() {
  return (
    <section id="legend" aria-labelledby="legend-title" className="scroll-mt-24">
      <div className="space-y-6">
        <h2 id="legend-title" className="sr-only">How the journey works</h2>
        <p className="max-w-[70ch] text-[13px] leading-[18px] text-muted-foreground">
          The main line is the happy path; the rows beneath it are the branches. All dates are chain time.
        </p>

        <div className="grid gap-x-10 gap-y-8 lg:grid-cols-2">
          {LANES.map((lane) => (
            <section key={lane.title} aria-label={lane.title} className="min-w-0 space-y-3">
              <div className="space-y-0.5">
                <h3 className="text-sm leading-5 font-medium">{lane.title}</h3>
                <p className="max-w-[70ch] text-[13px] leading-[18px] text-muted-foreground">{lane.summary}</p>
              </div>
              <ol className="flex flex-wrap items-center gap-1.5">
                {lane.main.map((n, i) => (
                  <li key={n.label} className="flex items-center gap-1.5">
                    <Chip node={n} />
                    {i < lane.main.length - 1 && <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />}
                  </li>
                ))}
              </ol>
              <ul className="divide-y border-y">
                {lane.branches.map((b) => (
                  <li key={`${b.from}-${b.action}`} className="flex flex-wrap items-center gap-x-1.5 gap-y-1 py-2 text-[13px] leading-[18px]">
                    <CornerDownRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                    <span className="text-muted-foreground">{b.from}</span>
                    <ArrowRight className="size-3 shrink-0 text-muted-foreground" aria-hidden />
                    <span className="font-medium">{b.action}</span>
                    <span className="text-muted-foreground">({b.actor})</span>
                    <ArrowRight className="size-3 shrink-0 text-muted-foreground" aria-hidden />
                    <span className={cn("rounded-md border px-1.5 text-xs leading-5 font-medium", TONE_CLASSES[b.tone])}>{b.to}</span>
                    {b.note && <span className="text-muted-foreground">· {b.note}</span>}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        <section aria-label="Who does what" className="space-y-3">
          <h3 className="text-sm leading-5 font-medium">Who does what</h3>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Role</TableHead>
                <TableHead>Who</TableHead>
                <TableHead>Where</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {ROLES.map((r) => (
                <TableRow key={r.role}>
                  <TableCell className="font-medium whitespace-normal">{r.role}</TableCell>
                  <TableCell className="text-[13px] whitespace-normal text-muted-foreground">{r.who}</TableCell>
                  <TableCell className="text-[13px] whitespace-normal">{r.where}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="max-w-[70ch] text-[13px] leading-[18px] text-muted-foreground">
            Separation of duties is enforced on chain: an address cannot be both validator and issuer, or validator and
            admin; a validator can never claim a work order where it is the issuer or the debtor.
          </p>
        </section>
      </div>
    </section>
  );
}
