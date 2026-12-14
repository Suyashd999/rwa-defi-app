/**
 * Pure helpers for /journey (ONBOARDING-SPEC 6.6): next actions with their application, actor summaries,
 * role chips and the time-machine jump. No React, no I/O.
 */
import type { Address } from "viem";

import type { Application, IssuerStatus, StageTone } from "@/lib/onboarding";
import { allTransitions, type ActionId, type GuardCtx, type Transition } from "@/lib/onboarding-guards";

export const ACTOR_LABELS: Record<Transition["actor"], string> = {
  issuer: "Issuer",
  debtor: "Debtor",
  validator: "Validator",
  admin: "Platform admin",
  operator: "Operator / servicer",
  riskAdmin: "Risk admin",
  anyone: "Anyone",
};

/** Same exclusions as lib nextActionsFor: always-open actions that would flood the list. */
const NOT_A_NEXT_ACTION: readonly ActionId[] = ["buy", "borrow", "rerate", "redeem"];
/** Available, but housekeeping or the alternative branch: listed under "Other available actions". */
const SECONDARY: readonly ActionId[] = ["cancel", "withdraw", "release", "dispute", "expire"];

export type NextAction = { app: Application; transition: Transition; primary: boolean };

/** Every edge the connected wallet can take now, newest application first, primary actions first. */
export function nextActionItems(apps: Application[], ctxById: Map<bigint, GuardCtx>): NextAction[] {
  const out: NextAction[] = [];
  const sorted = [...apps].sort((a, b) => (a.id === b.id ? 0 : a.id > b.id ? -1 : 1));
  for (const app of sorted) {
    const ctx = ctxById.get(app.id);
    if (!ctx) continue;
    for (const t of allTransitions(app, ctx)) {
      if (!t.guard.ok || NOT_A_NEXT_ACTION.includes(t.action)) continue;
      out.push({ app, transition: t, primary: !SECONDARY.includes(t.action) });
    }
  }
  return out.sort((a, b) => Number(b.primary) - Number(a.primary));
}

/** "Debtor: Confirm / Dispute · Validator: Claim review" for an application card (who can move it next). */
export function actorSummary(transitions: Transition[]): { actor: Transition["actor"]; label: string; actions: string[] }[] {
  const order: Transition["actor"][] = ["debtor", "validator", "issuer", "admin", "operator", "riskAdmin", "anyone"];
  const by = new Map<Transition["actor"], string[]>();
  for (const t of transitions) {
    if (NOT_A_NEXT_ACTION.includes(t.action)) continue;
    by.set(t.actor, [...(by.get(t.actor) ?? []), t.label]);
  }
  return order.filter((a) => by.has(a)).map((a) => ({ actor: a, label: ACTOR_LABELS[a], actions: by.get(a) as string[] }));
}

const same = (a: string | null | undefined, b: string | null | undefined): boolean =>
  !!a && !!b && a.toLowerCase() === b.toLowerCase();

/** The wallet is a party: issuer, debtor, current claimer or approving validator. */
export function involves(app: Application, account: Address | undefined): boolean {
  if (!account) return false;
  return same(app.issuer, account) || same(app.debtor, account) || same(app.validator, account) || same(app.approvedBy, account);
}

export type RoleChipSpec = { label: string; tone: StageTone };

/** Acting-as chips (spec 6.6), in a fixed order; only roles actually held. */
export function roleChips(r: {
  platformAdmin: boolean; kycAdmin: boolean; riskAdmin: boolean; priceFeeder: boolean; operator: boolean;
  validator: boolean; issuerStatus: IssuerStatus; debtorCount: number; investor: boolean; borrower: boolean; lender: boolean;
}): RoleChipSpec[] {
  const out: RoleChipSpec[] = [];
  if (r.platformAdmin) out.push({ label: "Platform admin", tone: "emerald" });
  if (r.kycAdmin) out.push({ label: "KYC admin", tone: "neutral" });
  if (r.riskAdmin) out.push({ label: "Risk admin", tone: "neutral" });
  if (r.priceFeeder) out.push({ label: "Price feeder", tone: "neutral" });
  if (r.operator) out.push({ label: "Operator", tone: "neutral" });
  if (r.validator) out.push({ label: "Validator", tone: "emerald" });
  if (r.issuerStatus !== "None")
    out.push({ label: `Issuer (${r.issuerStatus})`, tone: r.issuerStatus === "Approved" ? "emerald" : r.issuerStatus === "Pending" ? "amber" : "red" });
  if (r.debtorCount > 0) out.push({ label: `Debtor (${r.debtorCount} work order${r.debtorCount === 1 ? "" : "s"})`, tone: "neutral" });
  if (r.investor) out.push({ label: "Investor", tone: "neutral" });
  if (r.borrower) out.push({ label: "Borrower", tone: "neutral" });
  if (r.lender) out.push({ label: "Lender", tone: "neutral" });
  return out;
}

/** Seconds to advance so the next block lands just past `dueDate` (60 s margin); undefined if already past. */
export function secondsToDue(dueDate: bigint, now: bigint | undefined): number | undefined {
  if (now === undefined || now >= dueDate) return undefined;
  return Number(dueDate - now + 60n);
}

/** Custom time-machine input: whole seconds 1..10 years. */
export function parseSeconds(text: string): number | undefined {
  const v = text.trim();
  if (!/^\d{1,9}$/.test(v)) return undefined;
  const n = Number(v);
  return n >= 1 && n <= 3650 * 86_400 ? n : undefined;
}
