/** Pure helpers for the validator review desk (ONBOARDING-SPEC 6.4). No React, no I/O. */
import type { Application, AppState } from "@/lib/onboarding";
import { MSG, notAvailable, type GuardCtx, type GuardResult } from "@/lib/onboarding-guards";

export type ReviewTab = "queue" | "mine" | "all";

const same = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

/** C30 conflict: "the issuer" / "the debtor" of this work order, else undefined. */
export function isConflicted(app: Pick<Application, "issuer" | "debtor">, account: string | undefined): "the issuer" | "the debtor" | undefined {
  if (same(app.issuer, account)) return "the issuer";
  if (same(app.debtor, account)) return "the debtor";
  return undefined;
}

/** Queue = Submitted; Mine = InReview claimed by me; All = everything (optionally filtered by state). */
export function filterForTab(apps: Application[], tab: ReviewTab, account: string | undefined, stateFilter?: AppState): Application[] {
  switch (tab) {
    case "queue":
      return apps.filter((a) => a.state === "Submitted");
    case "mine":
      return apps.filter((a) => a.state === "InReview" && same(a.validator, account));
    default:
      return stateFilter ? apps.filter((a) => a.state === stateFilter) : apps;
  }
}

export function tabCounts(apps: Application[], account: string | undefined): Record<ReviewTab, number> {
  return {
    queue: filterForTab(apps, "queue", account).length,
    mine: filterForTab(apps, "mine", account).length,
    all: apps.length,
  };
}

/** Count per state (only states that occur), in enum order of first appearance in `order`. */
export function countByState(apps: Pick<Application, "state">[], order: readonly AppState[]): { state: AppState; count: number }[] {
  const m = new Map<AppState, number>();
  for (const a of apps) m.set(a.state, (m.get(a.state) ?? 0) + 1);
  return order.filter((s) => m.has(s)).map((s) => ({ state: s, count: m.get(s) as number }));
}

/** Claims held by `account` (InReview, validator == account): the revoked-validator banner counts these. */
export function claimsOf(apps: Application[], account: string | undefined): Application[] {
  return apps.filter((a) => a.state === "InReview" && same(a.validator, account));
}

/** Parses `?app=<id>`; undefined for anything that is not a positive integer. */
export function parseAppParam(v: string | null): bigint | undefined {
  if (!v || !/^\d{1,20}$/.test(v)) return undefined;
  const id = BigInt(v);
  return id > 0n ? id : undefined;
}

/**
 * Role before state for the validator decisions (approve / request changes / reject). The shared guard mirrors
 * the contract's C31 order (state first), so a wallet with no review role looking at a Submitted application would
 * be told "Not available while the application is Submitted." This swaps that state reason for the role reason
 * when the wallet is not a validator. Every other reason (connect, loading, revoked claimer, ...) passes through,
 * and the action stays blocked either way.
 */
export function roleBeforeState(g: GuardResult, app: Pick<Application, "state">, ctx: Pick<GuardCtx, "isValidator">): GuardResult {
  if (g.ok || ctx.isValidator) return g;
  return g.reason === notAvailable(app.state) ? { ok: false, reason: MSG.onlyValidators } : g;
}
