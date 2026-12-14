import { describe, expect, it } from "vitest";
import type { Address } from "viem";

import { FX_DEBTOR, FX_ISSUER, makeApp } from "./onboarding.fixtures";
import type { IssuerProfile, OnboardingConfig } from "./onboarding";
import {
  allTransitions,
  buildGuardCtx,
  checkSubmitInput,
  guards,
  nextActionsFor,
  type BaseGuardCtx,
  type GuardCtx,
  type TokenState,
} from "./onboarding-guards";

const VALIDATOR = "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc" as Address;
const ADMIN = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266" as Address;
const OB = "0x59b670e9fA9D0A427751Af201D676719a970857b" as Address;
const TOKEN = "0x00000000000000000000000000000000000000AA" as Address;

const config: OnboardingConfig = {
  address: OB, paused: false, minTenor: 86_400n, maxTenor: 365n * 86_400n, defaultExposureLimit: 250_000_000_000n,
  servicer: ADMIN, tokenAdmin: ADMIN, applicationCount: 1n, selfAttestEnabled: true,
};

const profile = (status: IssuerProfile["status"], over: Partial<IssuerProfile> = {}): IssuerProfile => ({
  address: FX_ISSUER, status, appliedAt: 1n, decidedAt: 1n, profileHash: `0x${"aa".repeat(32)}`, exposure: 0n,
  limitOverride: 0n, writtenOff: 0n, effectiveLimit: 250_000_000_000n, companyName: "Harbor Metalworks Ltd", ...over,
});

const base = (over: Partial<BaseGuardCtx> = {}): BaseGuardCtx => ({
  account: FX_ISSUER, chainId: 31337, now: 500_000n, paused: false, kycVerified: true,
  isOnboardingAdmin: false, isValidator: false, isRiskAdmin: false, me: profile("Approved"), config, usdcBalance: 0n,
  isDeployed: true, ...over,
});

const ctx = (over: Partial<GuardCtx> = {}): GuardCtx => ({ ...base(), issuer: profile("Approved"), debtorVerified: true, issuerVerified: true, ...over });
const tokenState = (over: Partial<TokenState> = {}): TokenState => ({
  status: 0, graceEndsAt: 0n, fairValue: 980_000n, isOperator: false, isTokenAdmin: false, onboardingIsOperator: true, ...over,
});
const reason = (g: { ok: boolean; reason?: string }) => (g.ok ? "OK" : g.reason);

describe("common preconditions", () => {
  it("requires a wallet, a deployment and loaded context", () => {
    expect(reason(guards.submit(undefined, ctx({ account: undefined })))).toBe("Connect a wallet.");
    expect(reason(guards.submit(undefined, ctx({ isDeployed: false })))).toBe("Asset onboarding is not deployed on this network.");
    expect(reason(guards.submit(undefined, ctx({ loading: true })))).toBe("Loading…");
  });
});

describe("issuer guards", () => {
  it("applyAsIssuer: KYC, SoD, status, cooldown (chain time)", () => {
    const fresh = { me: profile("None") };
    expect(reason(guards.applyAsIssuer(undefined, ctx(fresh)))).toBe("OK");
    expect(reason(guards.applyAsIssuer(undefined, ctx({ ...fresh, kycVerified: false })))).toContain("Verify your wallet");
    expect(reason(guards.applyAsIssuer(undefined, ctx({ ...fresh, isValidator: true })))).toContain("Validators cannot be issuers");
    expect(reason(guards.applyAsIssuer(undefined, ctx({ ...fresh, isOnboardingAdmin: true })))).toBe("The platform admin cannot be an issuer.");
    expect(reason(guards.applyAsIssuer(undefined, ctx({ ...fresh, account: ADMIN })))).toBe("The servicer cannot be an issuer.");
    expect(reason(guards.applyAsIssuer(undefined, ctx({ me: profile("Pending") })))).toBe("Your issuer application is Pending.");
    const rejected = profile("Rejected", { decidedAt: 1_000n });
    expect(reason(guards.applyAsIssuer(undefined, ctx({ me: rejected, now: 1_000n + 86_399n })))).toContain("You can re-apply from");
    expect(reason(guards.applyAsIssuer(undefined, ctx({ me: rejected, now: 1_000n + 86_400n })))).toBe("OK");
    expect(reason(guards.applyAsIssuer(undefined, ctx({ me: rejected, now: undefined })))).toBe("Loading chain time");
    expect(reason(guards.applyAsIssuer(undefined, ctx({ ...fresh, paused: true })))).toBe("Onboarding is paused by the platform admin.");
  });

  it("submit: pause, issuer status, KYC", () => {
    expect(reason(guards.submit(undefined, ctx()))).toBe("OK");
    expect(reason(guards.submit(undefined, ctx({ paused: true })))).toBe("Onboarding is paused by the platform admin.");
    expect(reason(guards.submit(undefined, ctx({ me: profile("Suspended") })))).toBe("Issuer is Suspended; work orders are blocked.");
    expect(reason(guards.submit(undefined, ctx({ kycVerified: false })))).toBe("Issuer KYC expired: renew on the Onboarding tab.");
  });

  it("resubmit / withdraw / tokenize", () => {
    const changes = makeApp({ state: "ChangesRequested" });
    expect(reason(guards.resubmit(changes, ctx()))).toBe("OK");
    expect(reason(guards.resubmit(changes, ctx({ note: "" })))).toContain("A reason is required");
    expect(reason(guards.resubmit(makeApp(), ctx()))).toBe("Resubmission is only possible after a change request.");
    expect(reason(guards.resubmit(changes, ctx({ account: FX_DEBTOR })))).toBe("Only the issuer can do this.");

    expect(reason(guards.withdraw(makeApp({ state: "InReview" }), ctx()))).toBe("OK");
    expect(reason(guards.withdraw(makeApp({ state: "Approved" }), ctx()))).toBe("Approved applications can only be cancelled by the platform admin.");
    expect(reason(guards.withdraw(makeApp({ state: "Rejected" }), ctx()))).toBe("Application is Rejected.");

    const approved = makeApp({ state: "Approved", dueDate: 1_000_000n });
    expect(reason(guards.tokenize(approved, ctx()))).toBe("OK");
    expect(reason(guards.tokenize(approved, ctx({ account: ADMIN, isOnboardingAdmin: true })))).toBe("OK");
    expect(reason(guards.tokenize(approved, ctx({ account: ADMIN, isOnboardingAdmin: true, issuerVerified: false })))).toContain("Issuer KYC expired");
    expect(reason(guards.tokenize(approved, ctx({ account: VALIDATOR })))).toBe("Only the issuer or the platform admin can tokenize.");
    expect(reason(guards.tokenize(approved, ctx({ issuer: profile("Suspended") })))).toBe("Issuer is Suspended; work orders are blocked.");
    expect(reason(guards.tokenize(approved, ctx({ now: 1_000_000n })))).toBe("The due date has passed; request changes or reject.");
    expect(reason(guards.tokenize(approved, ctx({ paused: true })))).toBe("Onboarding is paused by the platform admin.");
  });
});

describe("debtor guards", () => {
  const d = { account: FX_DEBTOR };
  it("confirm / dispute", () => {
    expect(reason(guards.confirm(makeApp(), ctx(d)))).toBe("OK");
    expect(reason(guards.confirm(makeApp(), ctx()))).toContain("Only the debtor wallet");
    expect(reason(guards.confirm(makeApp({ debtorStatus: "Confirmed" }), ctx(d)))).toBe("You already confirmed revision 1.");
    expect(reason(guards.confirm(makeApp({ state: "Approved" }), ctx(d)))).toBe("This work order is no longer open for confirmation.");
    expect(reason(guards.confirm(makeApp(), ctx({ ...d, kycVerified: false })))).toBe("Verify your wallet on the Onboarding tab to confirm.");
    // dispute does not need KYC and works while paused (protective)
    expect(reason(guards.dispute(makeApp(), ctx({ ...d, kycVerified: false, paused: true })))).toBe("OK");
    expect(reason(guards.dispute(makeApp({ debtorStatus: "Disputed" }), ctx(d)))).toBe("You already disputed revision 1.");
  });

  it("pay: due date, token status, operator role, balance; never blocked by pause", () => {
    const app = makeApp({ state: "Tokenized", token: TOKEN, dueDate: 1_000n });
    const ok = ctx({ ...d, now: 1_000n, usdcBalance: app.faceAmount, token: tokenState(), paused: true });
    expect(reason(guards.pay(app, ok))).toBe("OK");
    expect(reason(guards.pay(app, { ...ok, now: 999n }))).toContain("Payable from");
    expect(reason(guards.pay(app, { ...ok, token: tokenState({ status: 2 }) }))).toBe("The asset was marked defaulted; on-chain payment is closed.");
    expect(reason(guards.pay(app, { ...ok, token: tokenState({ status: 3 }) }))).toBe("Settled outside the app: use Reconcile");
    expect(reason(guards.pay(app, { ...ok, token: tokenState({ onboardingIsOperator: false }) }))).toContain("lost OPERATOR_ROLE");
    expect(reason(guards.pay(app, { ...ok, usdcBalance: 1n }))).toContain("You need $50,000.00 USDC");
    expect(reason(guards.pay(app, { ...ok, token: tokenState({ status: 1 }) }))).toBe("OK"); // grace: pay cures
  });

  it("reconcile only when the token settled out of band", () => {
    const app = makeApp({ state: "Tokenized", token: TOKEN });
    expect(reason(guards.reconcile(app, ctx({ token: tokenState({ status: 3 }) })))).toBe("OK");
    expect(reason(guards.reconcile(app, ctx({ token: tokenState() })))).toContain("already Settled");
  });
});

describe("validator guards", () => {
  const v = { account: VALIDATOR, isValidator: true };
  it("claim: role, state, conflict of interest, issuer active, pause", () => {
    expect(reason(guards.claim(makeApp(), ctx(v)))).toBe("OK");
    expect(reason(guards.claim(makeApp(), ctx()))).toBe("Only validators can claim");
    expect(reason(guards.claim(makeApp({ debtor: VALIDATOR }), ctx(v)))).toBe("You are the issuer or debtor on this work order.");
    expect(reason(guards.claim(makeApp(), ctx({ ...v, issuer: profile("Suspended") })))).toBe("Issuer is Suspended; work orders are blocked.");
    expect(reason(guards.claim(makeApp({ state: "InReview" }), ctx(v)))).toBe("Not available while the application is In review.");
  });

  it("C31 order for approve / reject / requestChanges", () => {
    const inReview = makeApp({ state: "InReview", validator: VALIDATOR });
    expect(reason(guards.reject(inReview, ctx({ ...v, note: "Debtor signature missing" })))).toBe("OK");
    expect(reason(guards.reject(inReview, ctx({ account: VALIDATOR, isValidator: false })))).toBe("Your VALIDATOR_ROLE was revoked; an admin must release this claim.");
    expect(reason(guards.requestChanges(makeApp({ state: "InReview", validator: ADMIN }), ctx(v)))).toMatch(/^Claimed by 0xf39F/);
    expect(reason(guards.requestChanges(makeApp({ state: "InReview" }), ctx(v)))).toBe("Claim this application first");
  });

  it("approve requires the current-revision confirmation, debtor KYC, due date, check note and risk bounds", () => {
    const a = makeApp({ state: "InReview", validator: VALIDATOR, debtorStatus: "Confirmed", debtorTermsHash: `0x${"33".repeat(32)}` });
    expect(reason(guards.approve(a, ctx(v)))).toBe("OK");
    expect(reason(guards.approve({ ...a, debtorStatus: "Pending", revision: 2 }, ctx(v)))).toBe("Waiting for the debtor to confirm revision 2");
    expect(reason(guards.approve({ ...a, debtorTermsHash: `0x${"44".repeat(32)}` }, ctx(v)))).toBe("Waiting for the debtor to confirm revision 1");
    expect(reason(guards.approve({ ...a, debtorStatus: "Disputed" }, ctx({ ...v, disputeReason: "We never ordered these items" })))).toBe("Debtor disputed: We never ordered these items.");
    expect(reason(guards.approve(a, ctx({ ...v, debtorVerified: false })))).toContain("debtor's KYC expired");
    expect(reason(guards.approve(a, ctx({ ...v, now: a.dueDate })))).toBe("The due date has passed; request changes or reject.");
    expect(reason(guards.approve(a, ctx({ ...v, debtorCheck: "  " })))).toContain("Describe how you verified");
    expect(reason(guards.approve(a, ctx({ ...v, riskParams: { pdBps: 0, lgdBps: 6000, discountRateBps: 1200, maxLtvBps: 7000, liqThresholdBps: 8000, liqBonusBps: 500 } })))).toBe("PD must be 0.01%-50%");
    expect(reason(guards.approve({ ...a, issuer: VALIDATOR }, ctx(v)))).toBe("You are the issuer or debtor on this work order.");
  });

  it("release: claimer or admin", () => {
    const a = makeApp({ state: "InReview", validator: VALIDATOR });
    expect(reason(guards.release(a, ctx(v)))).toBe("OK");
    expect(reason(guards.release(a, ctx({ account: ADMIN, isOnboardingAdmin: true })))).toBe("OK");
    expect(reason(guards.release(a, ctx()))).toBe("Only the claimer or an admin can release.");
  });
});

describe("admin and housekeeping guards", () => {
  const admin = { account: ADMIN, isOnboardingAdmin: true };
  it("cancel / expire / writeOff", () => {
    expect(reason(guards.cancel(makeApp({ state: "Approved" }), ctx({ ...admin, paused: true })))).toBe("OK");
    expect(reason(guards.cancel(makeApp({ state: "Tokenized" }), ctx(admin)))).toBe("Only open applications (before tokenization) can be cancelled.");
    expect(reason(guards.cancel(makeApp(), ctx()))).toBe("Requires DEFAULT_ADMIN on AssetOnboarding");
    expect(reason(guards.expire(makeApp({ dueDate: 10n }), ctx({ now: 10n })))).toBe("OK");
    expect(reason(guards.expire(makeApp({ dueDate: 10n }), ctx({ now: 9n })))).toContain("Can expire from");
    const t = makeApp({ state: "Tokenized", token: TOKEN });
    expect(reason(guards.writeOff(t, ctx({ ...admin, token: tokenState({ status: 2 }) })))).toBe("OK");
    expect(reason(guards.writeOff(t, ctx({ ...admin, token: tokenState() })))).toBe("Only after Mark defaulted");
  });

  it("issuer admin actions", () => {
    expect(reason(guards.approveIssuer(undefined, ctx({ ...admin, issuer: profile("Pending") })))).toBe("OK");
    expect(reason(guards.approveIssuer(undefined, ctx({ ...admin, issuer: profile("Pending"), issuerVerified: false })))).toBe("Applicant's KYC is missing or expired.");
    expect(reason(guards.suspendIssuer(undefined, ctx({ ...admin, issuer: profile("Pending") })))).toBe("Not available while the issuer is Pending.");
    expect(reason(guards.reinstateIssuer(undefined, ctx({ ...admin, issuer: profile("Suspended") })))).toBe("OK");
  });

  it("servicing: enter grace, cure, mark defaulted", () => {
    const t = makeApp({ state: "Tokenized", token: TOKEN, dueDate: 100n });
    const op = (s: Partial<TokenState>, now = 100n) => ctx({ now, token: tokenState({ isOperator: true, ...s }) });
    expect(reason(guards.enterGrace(t, op({})))).toBe("OK");
    expect(reason(guards.enterGrace(t, op({}, 99n)))).toContain("Not overdue yet");
    expect(reason(guards.enterGrace(t, ctx({ now: 100n, token: tokenState() })))).toBe("Requires OPERATOR_ROLE on WO-1");
    expect(reason(guards.cure(t, op({ status: 1 })))).toBe("OK");
    expect(reason(guards.cure(t, op({})))).toBe("Only during grace");
    expect(reason(guards.markDefaulted(t, op({ status: 1, graceEndsAt: 200n }, 199n)))).toContain("Grace runs until");
    expect(reason(guards.markDefaulted(t, op({ status: 1, graceEndsAt: 200n }, 200n)))).toBe("OK");
  });
});

describe("buy / borrow (onboarded assets)", () => {
  const app = makeApp({ state: "Tokenized", token: TOKEN, dueDate: 1_000n });
  const listing = { id: 0n, seller: FX_ISSUER, remaining: 20_000n * 10n ** 18n, pricePerToken: 960_000n, sellerBalance: 50_000n * 10n ** 18n, sellerAllowance: 20_000n * 10n ** 18n };
  const buyer = (over: Partial<GuardCtx> = {}) => ctx({ account: FX_DEBTOR, now: 500n, usdcBalance: 10_000_000_000n, token: tokenState(), listing, amount: 5_000n * 10n ** 18n, ...over });

  it("blocks stale or unfillable listings", () => {
    expect(reason(guards.buy(app, buyer()))).toBe("OK");
    expect(reason(guards.buy(app, buyer({ token: tokenState({ status: 3 }) })))).toBe("Token settled: holders redeem at par; this listing is stale");
    expect(reason(guards.buy(app, buyer({ token: tokenState({ status: 2, fairValue: 400_000n }) })))).toBe("Token defaulted: fair value $0.4000; this listing is stale");
    expect(reason(guards.buy(app, buyer({ listing: { ...listing, sellerBalance: 1n } })))).toContain("Seller holds only");
    expect(reason(guards.buy(app, buyer({ listing: { ...listing, sellerAllowance: 1n } })))).toBe("Seller's approval is below this amount; listing cannot be filled");
    expect(reason(guards.buy(app, buyer({ usdcBalance: 1n })))).toContain("You need $4,800.00 USDC");
  });

  it("warns on premium, overdue and grace", () => {
    expect(guards.buy(app, buyer({ listing: { ...listing, pricePerToken: 990_000n } }))).toMatchObject({ ok: true, warning: expect.stringContaining("above fair value") });
    expect(guards.buy(app, buyer({ now: 1_000n }))).toMatchObject({ ok: true, warning: "Past due date and unpaid" });
    expect(guards.buy(app, buyer({ token: tokenState({ status: 1 }) }))).toMatchObject({ ok: true, warning: "In grace period: default risk" });
    expect(guards.borrow(app, buyer({ token: tokenState({ status: 3 }) }))).toMatchObject({ ok: false, reason: "Settled: use Settle collateral at par" });
    expect(guards.borrow(app, buyer({ token: tokenState({ status: 2 }) }))).toMatchObject({ ok: false, reason: "Defaulted: no new borrowing" });
    expect(guards.borrow(app, buyer({ now: 1_000n }))).toMatchObject({ ok: true, warning: expect.stringContaining("Past due date") });
  });
});

describe("form checks", () => {
  it("checkSubmitInput follows contract order and uses chain time", () => {
    const b = base();
    const good = {
      debtor: FX_DEBTOR, debtorName: "Summit Construction Co", workOrderRef: "SC-2026-0142", faceAmount: 50_000_000_000n,
      dueDate: 500_000n + 7n * 86_400n, documentHash: `0x${"11".repeat(32)}` as const, docOwner: 0n, refOwner: 0n, docTokenized: false,
    };
    expect(reason(checkSubmitInput(good, b))).toBe("OK");
    expect(reason(checkSubmitInput({ ...good, debtor: FX_ISSUER }, b))).toBe("The debtor must be a different company wallet.");
    expect(reason(checkSubmitInput({ ...good, workOrderRef: "sc 1" }, b))).toContain("Reference:");
    expect(reason(checkSubmitInput({ ...good, faceAmount: 300_000_000_000n }, b))).toContain("Exceeds your exposure limit");
    expect(reason(checkSubmitInput({ ...good, dueDate: 500_000n + 3_600n }, b))).toContain("Due date must be at least");
    expect(reason(checkSubmitInput({ ...good, docOwner: 4n }, b))).toBe("This document is already attached to application #4.");
    expect(reason(checkSubmitInput({ ...good, docOwner: 4n, selfId: 4n }, b))).toBe("OK");
    expect(reason(checkSubmitInput({ ...good, docTokenized: true }, b))).toBe("This document has already been tokenized.");
    expect(reason(checkSubmitInput({ ...good, refOwner: 2n }, b))).toBe("Work order SC-2026-0142 for this debtor already exists (#2).");
  });
});

describe("transitions and next actions", () => {
  it("buildGuardCtx picks the application's issuer and token", () => {
    const app = makeApp({ token: TOKEN });
    const c = buildGuardCtx(base(), app, new Map([[FX_ISSUER.toLowerCase(), profile("Suspended")]]), new Map([[TOKEN.toLowerCase(), tokenState({ status: 1 })]]), { debtorVerified: false });
    expect(c.issuer?.status).toBe("Suspended");
    expect(c.token?.status).toBe(1);
    expect(c.debtorVerified).toBe(false);
  });

  it("allTransitions lists every edge from InReview with the right actors", () => {
    const a = makeApp({ state: "InReview", validator: VALIDATOR });
    const t = allTransitions(a, ctx());
    expect(t.map((x) => x.action)).toEqual(["confirm", "dispute", "approve", "requestChanges", "reject", "release", "withdraw", "cancel", "expire"]);
    expect(t.find((x) => x.action === "approve")?.actorAddress).toBe(VALIDATOR);
    expect(t.find((x) => x.action === "withdraw")?.guard.ok).toBe(true); // connected wallet = issuer
    expect(t.find((x) => x.action === "approve")?.guard.ok).toBe(false);
  });

  it("nextActionsFor returns only what each persona can do now, newest first", () => {
    const a1 = makeApp({ id: 1n }); // Submitted, debtor pending
    const a2 = makeApp({ id: 2n, state: "Approved" });
    const forIssuer = new Map([[1n, ctx()], [2n, ctx()]]);
    expect(nextActionsFor([a1, a2], forIssuer).map((t) => `${t.action}#${t.href}`)).toEqual([
      "tokenize#/issuer?app=2",
      "withdraw#/issuer?app=1",
    ]);
    const forDebtor = new Map([[1n, ctx({ account: FX_DEBTOR })], [2n, ctx({ account: FX_DEBTOR })]]);
    expect(nextActionsFor([a1, a2], forDebtor).map((t) => t.action)).toEqual(["confirm", "dispute"]);
    const forValidator = new Map([[1n, ctx({ account: VALIDATOR, isValidator: true })]]);
    expect(nextActionsFor([a1, a2], forValidator).map((t) => t.action)).toEqual(["claim"]);
  });
});
