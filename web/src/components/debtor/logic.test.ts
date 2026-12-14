import { describe, expect, it } from "vitest";

import { makeApp } from "@/lib/onboarding.fixtures";
import type { TokenState } from "@/lib/onboarding-guards";

import { debtorStatusNote, needsDebtorAction, payLabel, payStep } from "./logic";

const token = (over: Partial<TokenState> = {}): TokenState => ({
  status: 0, graceEndsAt: 0n, fairValue: 980_000n, isOperator: false, isTokenAdmin: false, onboardingIsOperator: true, ...over,
});

describe("payLabel", () => {
  it("shows the amount due in USDC", () => {
    expect(payLabel(50_000_000_000n)).toBe("Pay 50,000.00 USDC");
  });
});

describe("payStep", () => {
  const app = makeApp({ state: "Tokenized", faceAmount: 1_000_000n });
  it("asks for approval first when the allowance is missing or too low", () => {
    expect(payStep(app, undefined)).toBe("approve");
    expect(payStep(app, 999_999n)).toBe("approve");
  });
  it("goes straight to pay when the allowance covers the amount", () => {
    expect(payStep(app, 1_000_000n)).toBe("pay");
  });
  it("is done after repayment", () => {
    expect(payStep({ ...app, state: "Repaid" }, 0n)).toBe("done");
  });
});

describe("debtorStatusNote", () => {
  it("asks a pending debtor to respond to the current revision", () => {
    expect(debtorStatusNote(makeApp({ revision: 2 }), undefined, 10n)?.text).toMatch(/confirm or dispute revision 2/);
  });
  it("uses chain time for not-yet-due tokenized orders", () => {
    const n = debtorStatusNote(makeApp({ state: "Tokenized", dueDate: 1_000n }), token(), 400n);
    expect(n?.tone).toBe("info");
    expect(n?.text).toMatch(/in 10m 0s, chain time/);
  });
  it("flags overdue orders", () => {
    expect(debtorStatusNote(makeApp({ state: "Tokenized", dueDate: 1_000n }), token(), 4_600n)?.text).toMatch(/^Overdue by 1h 0m/);
  });
  it("distinguishes grace from grace ended", () => {
    const app = makeApp({ state: "Tokenized", dueDate: 1_000n });
    expect(debtorStatusNote(app, token({ status: 1, graceEndsAt: 5_000n }), 2_000n)?.text).toMatch(/^In grace until .*pay now to cure/);
    expect(debtorStatusNote(app, token({ status: 1, graceEndsAt: 5_000n }), 6_000n)?.text).toBe(
      "Grace ended; you can still pay until the servicer marks the asset defaulted.",
    );
  });
  it("reports default and out-of-band settlement", () => {
    const app = makeApp({ state: "Tokenized" });
    expect(debtorStatusNote(app, token({ status: 2 }), 1n)?.text).toBe("The asset was marked defaulted; on-chain payment is closed.");
    expect(debtorStatusNote(app, token({ status: 3 }), 1n)?.text).toMatch(/reconcile/);
  });
  it("shows the status after payment", () => {
    expect(debtorStatusNote(makeApp({ state: "Repaid", repaidAt: 1_700_000_000n }), token({ status: 3 }), 1n)?.text).toMatch(
      /^Paid on .*token settled; holders can redeem at par\.$/,
    );
  });
  it("waits for chain time instead of guessing", () => {
    expect(debtorStatusNote(makeApp({ state: "Tokenized" }), token(), undefined)?.text).toBe("Loading chain time");
  });
});

describe("needsDebtorAction", () => {
  it("is true for a pending response and for a due, unpaid order", () => {
    expect(needsDebtorAction(makeApp(), undefined, 1n)).toBe(true);
    expect(needsDebtorAction(makeApp({ state: "Tokenized", dueDate: 10n }), token(), 10n)).toBe(true);
    expect(needsDebtorAction(makeApp({ state: "Tokenized", dueDate: 10n }), token({ status: 1 }), 11n)).toBe(true);
  });
  it("is false once responded, before due, after default or repayment", () => {
    expect(needsDebtorAction(makeApp({ debtorStatus: "Confirmed" }), undefined, 1n)).toBe(false);
    expect(needsDebtorAction(makeApp({ state: "Tokenized", dueDate: 10n }), token(), 9n)).toBe(false);
    expect(needsDebtorAction(makeApp({ state: "Tokenized", dueDate: 10n }), token({ status: 2 }), 11n)).toBe(false);
    expect(needsDebtorAction(makeApp({ state: "Repaid" }), token({ status: 3 }), 11n)).toBe(false);
  });
});
