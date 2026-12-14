import { describe, expect, it } from "vitest";
import type { Address } from "viem";

import { FX_DEBTOR, FX_ISSUER, makeApp } from "@/lib/onboarding.fixtures";
import type { IssuerProfile, OnboardingConfig } from "@/lib/onboarding";
import { allTransitions, type GuardCtx } from "@/lib/onboarding-guards";

import { actorSummary, involves, nextActionItems, parseSeconds, roleChips, secondsToDue } from "./journey-logic";

const VALIDATOR = "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc" as Address;
const ADMIN = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266" as Address;
const OB = "0x59b670e9fA9D0A427751Af201D676719a970857b" as Address;

const config: OnboardingConfig = {
  address: OB, paused: false, minTenor: 86_400n, maxTenor: 365n * 86_400n, defaultExposureLimit: 250_000_000_000n,
  servicer: ADMIN, tokenAdmin: ADMIN, applicationCount: 2n, selfAttestEnabled: true,
};
const profile: IssuerProfile = {
  address: FX_ISSUER, status: "Approved", appliedAt: 1n, decidedAt: 1n, profileHash: `0x${"aa".repeat(32)}`, exposure: 0n,
  limitOverride: 0n, writtenOff: 0n, effectiveLimit: 250_000_000_000n, companyName: "Harbor Metalworks Ltd",
};
const ctx = (over: Partial<GuardCtx> = {}): GuardCtx => ({
  account: FX_DEBTOR, chainId: 31337, now: 500_000n, paused: false, kycVerified: true, isOnboardingAdmin: false,
  isValidator: false, isRiskAdmin: false, config, usdcBalance: 0n, isDeployed: true, issuer: profile,
  debtorVerified: true, issuerVerified: true, ...over,
});

describe("nextActionItems", () => {
  it("keeps the application, lists primary actions first and secondary ones after", () => {
    const a1 = makeApp({ id: 1n });
    const a2 = makeApp({ id: 2n, state: "Approved" });
    const items = nextActionItems([a1, a2], new Map([[1n, ctx()], [2n, ctx()]]));
    // Debtor on a Submitted, Pending app: Confirm (primary) and Dispute (secondary); nothing on the Approved app.
    expect(items.map((i) => [i.app.id, i.transition.action, i.primary])).toEqual([
      [1n, "confirm", true],
      [1n, "dispute", false],
    ]);
  });

  it("validator sees Claim; conflicted validator does not", () => {
    const app = makeApp({ id: 3n });
    expect(nextActionItems([app], new Map([[3n, ctx({ account: VALIDATOR, isValidator: true })]])).map((i) => i.transition.action)).toEqual(["claim"]);
    const own = makeApp({ id: 4n, debtor: VALIDATOR });
    // as the debtor it may confirm / dispute, but never claim its own work order (C30)
    expect(nextActionItems([own], new Map([[4n, ctx({ account: VALIDATOR, isValidator: true })]])).map((i) => i.transition.action)).toEqual(["confirm", "dispute"]);
  });

  it("skips applications without a context", () => {
    expect(nextActionItems([makeApp()], new Map())).toEqual([]);
  });
});

describe("actorSummary", () => {
  it("groups the edges from the current state by actor, debtor first", () => {
    const s = actorSummary(allTransitions(makeApp(), ctx()));
    expect(s.map((x) => x.actor)).toEqual(["debtor", "validator", "issuer", "admin", "anyone"]);
    expect(s[0].actions).toEqual(["Confirm work order", "Dispute work order"]);
  });
  it("omits buy / borrow / re-rate / redeem", () => {
    const s = actorSummary(allTransitions(makeApp({ state: "Tokenized", token: OB }), ctx()));
    expect(s.flatMap((x) => x.actions)).not.toContain("Buy on the market");
    expect(s.flatMap((x) => x.actions)).not.toContain("Re-rate PD");
  });
});

describe("helpers", () => {
  it("involves", () => {
    expect(involves(makeApp(), FX_ISSUER)).toBe(true);
    expect(involves(makeApp({ approvedBy: VALIDATOR }), VALIDATOR)).toBe(true);
    expect(involves(makeApp(), ADMIN)).toBe(false);
    expect(involves(makeApp(), undefined)).toBe(false);
  });
  it("roleChips in fixed order", () => {
    const chips = roleChips({
      platformAdmin: true, kycAdmin: true, riskAdmin: false, priceFeeder: false, operator: true, validator: false,
      issuerStatus: "Pending", debtorCount: 1, investor: false, borrower: false, lender: true,
    });
    expect(chips.map((c) => c.label)).toEqual(["Platform admin", "KYC admin", "Operator", "Issuer (Pending)", "Debtor (1 work order)", "Lender"]);
  });
  it("secondsToDue lands past the due date, chain time only", () => {
    expect(secondsToDue(1_000n, 400n)).toBe(660);
    expect(secondsToDue(1_000n, 1_000n)).toBeUndefined();
    expect(secondsToDue(1_000n, undefined)).toBeUndefined();
  });
  it("parseSeconds", () => {
    expect(parseSeconds("3600")).toBe(3600);
    expect(parseSeconds("0")).toBeUndefined();
    expect(parseSeconds("1.5")).toBeUndefined();
    expect(parseSeconds("999999999")).toBeUndefined();
  });
});
