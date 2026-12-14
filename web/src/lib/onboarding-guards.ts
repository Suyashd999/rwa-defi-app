/**
 * Pure action guards for the onboarding journey (ONBOARDING-SPEC 3, 6, 6.9).
 * Each guard evaluates the same conditions as the contract, in the same order where it matters,
 * and returns the UI message of the first failing check. No React, no I/O.
 */
import { zeroAddress, type Address } from "viem";

import { STATUS_LABELS, type AssetStatusCode } from "@/lib/assets";
import { formatDate, formatDuration, formatToken, formatUsdc, shortAddr } from "@/lib/format";
import {
  APP_STATE_LABELS,
  MAX_NAME_LENGTH,
  OPEN_STATES,
  byteLength,
  isValidNote,
  normalizeRef,
  tokenSymbolOf,
  validateRiskParams,
  type Application,
  type AppState,
  type IssuerProfile,
  type OnboardingConfig,
  type RiskParams,
  type SubmitInput,
} from "@/lib/onboarding";

export type Guard = { ok: true } | { ok: false; reason: string };

/** Wallet-level context, identical for every application (one per render). */
export type BaseGuardCtx = {
  account?: Address; chainId: number; now: bigint | undefined; paused: boolean;
  kycVerified: boolean; isOnboardingAdmin: boolean; isValidator: boolean; isRiskAdmin: boolean;
  /** connected wallet's issuer profile */
  me?: IssuerProfile;
  config: OnboardingConfig;
  usdcBalance?: bigint;
  /** true while config / roles / KYC are still loading: every guard is then disabled with "Loading…" */
  loading?: boolean;
  /** false when AssetOnboarding is not in the active deployment */
  isDeployed?: boolean;
};

export type TokenState = {
  status: AssetStatusCode; graceEndsAt: bigint; fairValue?: bigint;
  isOperator: boolean; isTokenAdmin: boolean; onboardingIsOperator: boolean;
};

export type ListingState = {
  id: bigint; seller: Address; remaining: bigint; pricePerToken: bigint; sellerBalance: bigint; sellerAllowance: bigint;
};

/** Per-application context = base + that application's issuer, debtor KYC, claimer role and token. */
export type GuardCtx = BaseGuardCtx & {
  /** the application's issuer profile */
  issuer?: IssuerProfile;
  /** registry.isVerified(app.debtor) now (C53) */
  debtorVerified?: boolean;
  /** registry.isVerified(app.issuer) now (C07 / C10 when someone other than the issuer acts) */
  issuerVerified?: boolean;
  /** hasRole(VALIDATOR_ROLE, app.validator) (C31 chip) */
  claimerIsValidator?: boolean;
  token?: TokenState;
  /** only for "buy" */
  listing?: ListingState;
  /** only for "buy" / "borrow" / "redeem" / "list" */
  amount?: bigint;
  /** connected wallet's token balance (18dp) for "list" / "redeem" */
  balance?: bigint;
  /** latest dispute reason for the current revision (C32 message) */
  disputeReason?: string;
  /** form inputs, checked only when provided */
  note?: string;
  riskParams?: RiskParams;
  debtorCheck?: string;
};

export type ActionId =
  | "applyAsIssuer" | "submit" | "resubmit" | "withdraw" | "tokenize" | "list"
  | "confirm" | "dispute" | "pay" | "reconcile"
  | "claim" | "release" | "requestChanges" | "approve" | "reject"
  | "cancel" | "expire" | "writeOff" | "approveIssuer" | "rejectIssuer" | "suspendIssuer" | "reinstateIssuer"
  | "enterGrace" | "cure" | "markDefaulted" | "rerate" | "buy" | "borrow" | "redeem";

/** "buy" and "borrow" may return { ok: true, warning } (6.8). */
export type GuardResult = Guard & { warning?: string };

export type Transition = {
  action: ActionId; label: string;
  actor: "issuer" | "debtor" | "validator" | "admin" | "operator" | "riskAdmin" | "anyone";
  actorAddress?: Address; href: string; guard: Guard;
};

/* ------------------------------------------------------------ messages */

export const MSG = {
  connect: "Connect a wallet.",
  loading: "Loading…",
  loadingTime: "Loading chain time",
  notDeployed: "Asset onboarding is not deployed on this network.",
  noApp: "Application not found.",
  paused: "Onboarding is paused by the platform admin.",
  verifyToApply: "Verify your wallet on the Onboarding tab before applying.",
  validatorCannotApply: "Validators cannot be issuers (separation of duties).",
  adminCannotApply: "The platform admin cannot be an issuer.",
  servicerCannotApply: "The servicer cannot be an issuer.",
  tokenAdminCannotApply: "The token admin cannot be an issuer.",
  issuerKycExpired: "Issuer KYC expired: renew on the Onboarding tab.",
  onlyIssuer: "Only the issuer can do this.",
  notAwaitingChanges: "Resubmission is only possible after a change request.",
  notOpenForConfirm: "This work order is no longer open for confirmation.",
  verifyToConfirm: "Verify your wallet on the Onboarding tab to confirm.",
  conflict: "You are the issuer or debtor on this work order.",
  onlyValidatorsClaim: "Only validators can claim",
  onlyValidators: "Only validators can review applications.",
  claimFirst: "Claim this application first",
  revokedValidator: "Your VALIDATOR_ROLE was revoked; an admin must release this claim.",
  releaseNotClaimer: "Only the claimer or an admin can release.",
  dueDatePassed: "The due date has passed; request changes or reject.",
  debtorKycExpired: "The debtor's KYC expired since it confirmed; ask it to renew on the Onboarding tab.",
  debtorCheckRequired: "Describe how you verified the debtor's identity off-chain (required; public on chain).",
  note: "A reason is required (max 280 characters). Do not include confidential data: notes are public on chain.",
  approvedWithdraw: "Approved applications can only be cancelled by the platform admin.",
  tokenizeWho: "Only the issuer or the platform admin can tokenize.",
  requiresAdmin: "Requires DEFAULT_ADMIN on AssetOnboarding",
  cannotCancel: "Only open applications (before tokenization) can be cancelled.",
  cannotExpire: "Only open applications (before tokenization) can expire.",
  assetDefaulted: "The asset was marked defaulted; on-chain payment is closed.",
  settledOutside: "Settled outside the app: use Reconcile",
  onboardingNotOperator: "Payment processing is disabled for this token (AssetOnboarding lost OPERATOR_ROLE); contact the platform admin.",
  reconcileOnly: "Only for a tokenized order whose token is already Settled.",
  writeOffOnly: "Write-off is only possible after the token is marked defaulted.",
  applicantKyc: "Applicant's KYC is missing or expired.",
  onlyDuringGrace: "Only during grace",
  requiresRiskAdmin: "Requires RISK_ADMIN",
  verifyWallet: "Verify your wallet on the Onboarding tab.",
  redeemAfterSettle: "Available after the debtor pays and the token settles.",
  enterAmount: "Enter an amount.",
  enterPrice: "Enter a price",
  amountExceedsBalance: "Amount exceeds your balance",
  pickListing: "Pick a listing on the Market.",
} as const;

const OK: GuardResult = { ok: true };
const no = (reason: string): GuardResult => ({ ok: false, reason });
const same = (a: string | null | undefined, b: string | null | undefined): boolean =>
  !!a && !!b && a.toLowerCase() === b.toLowerCase();

export const notAvailable = (state: AppState): string => `Not available while the application is ${APP_STATE_LABELS[state]}.`;
export const issuerBlocked = (status: string): string => `Issuer is ${status}; work orders are blocked.`;
export const onlyDebtor = (debtor: Address): string => `Only the debtor wallet ${shortAddr(debtor)} can do this.`;

/** Account connected, onboarding deployed, ctx loaded. */
function base(ctx: BaseGuardCtx): GuardResult | undefined {
  if (!ctx.account) return no(MSG.connect);
  if (ctx.isDeployed === false || ctx.config.address === zeroAddress) return no(MSG.notDeployed);
  if (ctx.loading) return no(MSG.loading);
  return undefined;
}

function noteGuard(ctx: GuardCtx): GuardResult | undefined {
  if (ctx.note !== undefined && !isValidNote(ctx.note)) return no(MSG.note);
  return undefined;
}

/** C08 for the application's issuer (ctx.issuer), or the connected wallet when acting as issuer. */
function issuerActive(p: IssuerProfile | undefined): GuardResult | undefined {
  if (!p) return no(MSG.loading);
  if (p.status !== "Approved") return no(issuerBlocked(p.status));
  return undefined;
}

/** C31 in contract order: state InReview, still a validator, the claimer. */
function claimedByMe(app: Application, ctx: GuardCtx): GuardResult | undefined {
  if (app.state !== "InReview") return no(notAvailable(app.state));
  if (!ctx.isValidator) return no(same(app.validator, ctx.account) ? MSG.revokedValidator : MSG.onlyValidators);
  if (!same(app.validator, ctx.account)) return no(app.validator ? `Claimed by ${shortAddr(app.validator)}.` : MSG.claimFirst);
  return undefined;
}

function tokenStatusName(s: AssetStatusCode): string {
  return STATUS_LABELS[s] ?? "Active";
}

/* -------------------------------------------------------------- guards */

type GuardFn = (app: Application | undefined, ctx: GuardCtx) => GuardResult;

const withApp = (fn: (app: Application, ctx: GuardCtx) => GuardResult): GuardFn => (app, ctx) => {
  const b = base(ctx);
  if (b) return b;
  if (!app) return no(MSG.noApp);
  return fn(app, ctx);
};

const applyAsIssuer: GuardFn = (_app, ctx) => {
  const b = base(ctx);
  if (b) return b;
  if (ctx.paused) return no(MSG.paused);
  if (!ctx.kycVerified) return no(MSG.verifyToApply);
  if (ctx.isValidator) return no(MSG.validatorCannotApply);
  if (ctx.isOnboardingAdmin) return no(MSG.adminCannotApply);
  if (same(ctx.account, ctx.config.servicer)) return no(MSG.servicerCannotApply);
  if (same(ctx.account, ctx.config.tokenAdmin)) return no(MSG.tokenAdminCannotApply);
  const status = ctx.me?.status ?? "None";
  if (status === "Pending" || status === "Approved" || status === "Suspended")
    return no(`Your issuer application is ${status}.`);
  if (status === "Rejected") {
    if (ctx.now === undefined) return no(MSG.loadingTime);
    const from = (ctx.me?.decidedAt ?? 0n) + 86_400n;
    if (ctx.now < from) return no(`You can re-apply from ${formatDate(from, { time: true })} (chain time).`);
  }
  return OK;
};

const submit: GuardFn = (_app, ctx) => {
  const b = base(ctx);
  if (b) return b;
  if (ctx.paused) return no(MSG.paused);
  if (!ctx.me || ctx.me.status !== "Approved") return no(issuerBlocked(ctx.me?.status ?? "None"));
  if (!ctx.kycVerified) return no(MSG.issuerKycExpired);
  return OK;
};

const resubmit = withApp((app, ctx) => {
  if (!same(app.issuer, ctx.account)) return no(MSG.onlyIssuer);
  if (app.state !== "ChangesRequested") return no(MSG.notAwaitingChanges);
  if (ctx.paused) return no(MSG.paused);
  const ia = issuerActive(ctx.issuer ?? ctx.me);
  if (ia) return ia;
  if (!ctx.kycVerified) return no(MSG.issuerKycExpired);
  return noteGuard(ctx) ?? OK;
});

const withdraw = withApp((app, ctx) => {
  if (!same(app.issuer, ctx.account)) return no(MSG.onlyIssuer);
  if (app.state === "Approved") return no(MSG.approvedWithdraw);
  if (!["Submitted", "InReview", "ChangesRequested"].includes(app.state)) return no(`Application is ${APP_STATE_LABELS[app.state]}.`);
  return OK;
});

const tokenize = withApp((app, ctx) => {
  if (app.state !== "Approved") return no(notAvailable(app.state));
  const isIssuer = same(app.issuer, ctx.account);
  if (!isIssuer && !ctx.isOnboardingAdmin) return no(MSG.tokenizeWho);
  if (ctx.paused) return no(MSG.paused);
  const ia = issuerActive(ctx.issuer ?? (isIssuer ? ctx.me : undefined));
  if (ia) return ia;
  const issuerKyc = isIssuer ? ctx.kycVerified : ctx.issuerVerified;
  if (issuerKyc === undefined) return no(MSG.loading);
  if (!issuerKyc) return no(MSG.issuerKycExpired);
  if (ctx.now === undefined) return no(MSG.loadingTime);
  if (ctx.now >= app.dueDate) return no(MSG.dueDatePassed);
  return OK;
});

const list = withApp((app, ctx) => {
  if (!app.token) return no(notAvailable(app.state));
  if (!ctx.kycVerified) return no("Verify your wallet");
  if (!ctx.token) return no(MSG.loading);
  if (ctx.token.status !== 0 && ctx.token.status !== 1) return no(`Token is ${tokenStatusName(ctx.token.status)}`);
  if (ctx.balance !== undefined && ctx.balance === 0n) return no("You hold none of this token.");
  if (ctx.amount !== undefined) {
    if (ctx.amount <= 0n) return no(MSG.enterAmount);
    if (ctx.balance !== undefined && ctx.amount > ctx.balance) return no(MSG.amountExceedsBalance);
  }
  return OK;
});

const confirm = withApp((app, ctx) => {
  if (!same(app.debtor, ctx.account)) return no(onlyDebtor(app.debtor));
  if (app.state !== "Submitted" && app.state !== "InReview") return no(MSG.notOpenForConfirm);
  if (app.debtorStatus !== "Pending")
    return no(`You already ${app.debtorStatus === "Confirmed" ? "confirmed" : "disputed"} revision ${app.revision}.`);
  if (ctx.paused) return no(MSG.paused);
  if (!ctx.kycVerified) return no(MSG.verifyToConfirm);
  return OK;
});

const dispute = withApp((app, ctx) => {
  if (!same(app.debtor, ctx.account)) return no(onlyDebtor(app.debtor));
  if (app.state !== "Submitted" && app.state !== "InReview") return no(MSG.notOpenForConfirm);
  if (app.debtorStatus !== "Pending")
    return no(`You already ${app.debtorStatus === "Confirmed" ? "confirmed" : "disputed"} revision ${app.revision}.`);
  return noteGuard(ctx) ?? OK;
});

/** Pay is never gated by pause (spec 2.3 payOrder). */
const pay = withApp((app, ctx) => {
  if (!same(app.debtor, ctx.account)) return no(onlyDebtor(app.debtor));
  if (app.state === "Repaid") return no("Already paid.");
  if (app.state !== "Tokenized") return no(notAvailable(app.state));
  if (!ctx.token) return no(MSG.loading);
  if (ctx.token.status === 2) return no(MSG.assetDefaulted);
  if (ctx.token.status === 3) return no(MSG.settledOutside);
  if (ctx.now === undefined) return no(MSG.loadingTime);
  if (ctx.now < app.dueDate)
    return no(`Payable from ${formatDate(app.dueDate, { time: true })} (in ${formatDuration(app.dueDate - ctx.now)}, chain time).`);
  if (!ctx.token.onboardingIsOperator) return no(MSG.onboardingNotOperator);
  if (ctx.usdcBalance === undefined) return no(MSG.loading);
  if (ctx.usdcBalance < app.faceAmount)
    return no(`You need ${formatUsdc(app.faceAmount)} USDC (balance ${formatUsdc(ctx.usdcBalance)}).`);
  return OK;
});

const reconcile = withApp((app, ctx) => {
  if (app.state !== "Tokenized") return no(MSG.reconcileOnly);
  if (!ctx.token) return no(MSG.loading);
  if (ctx.token.status !== 3) return no(MSG.reconcileOnly);
  return OK;
});

const claim = withApp((app, ctx) => {
  if (!ctx.isValidator) return no(MSG.onlyValidatorsClaim);
  if (app.state !== "Submitted") return no(notAvailable(app.state));
  if (ctx.paused) return no(MSG.paused);
  if (same(app.issuer, ctx.account) || same(app.debtor, ctx.account)) return no(MSG.conflict);
  return issuerActive(ctx.issuer) ?? OK;
});

const release = withApp((app, ctx) => {
  if (app.state !== "InReview") return no(notAvailable(app.state));
  if (!same(app.validator, ctx.account) && !ctx.isOnboardingAdmin) return no(MSG.releaseNotClaimer);
  return OK;
});

const requestChanges = withApp((app, ctx) => {
  const c = claimedByMe(app, ctx);
  if (c) return c;
  if (ctx.paused) return no(MSG.paused);
  return noteGuard(ctx) ?? OK;
});

const approve = withApp((app, ctx) => {
  const c = claimedByMe(app, ctx);
  if (c) return c;
  if (ctx.paused) return no(MSG.paused);
  if (same(app.issuer, ctx.account) || same(app.debtor, ctx.account)) return no(MSG.conflict);
  const ia = issuerActive(ctx.issuer);
  if (ia) return ia;
  if (app.debtorStatus === "Disputed")
    return no(ctx.disputeReason ? `Debtor disputed: ${ctx.disputeReason}.` : "Debtor disputed this revision.");
  if (app.debtorStatus !== "Confirmed" || app.debtorTermsHash.toLowerCase() !== app.termsHash.toLowerCase())
    return no(`Waiting for the debtor to confirm revision ${app.revision}`);
  if (ctx.debtorVerified === undefined) return no(MSG.loading);
  if (!ctx.debtorVerified) return no(MSG.debtorKycExpired);
  if (ctx.now === undefined) return no(MSG.loadingTime);
  if (ctx.now >= app.dueDate) return no(MSG.dueDatePassed);
  if (ctx.debtorCheck !== undefined) {
    if (ctx.debtorCheck.trim() === "" || byteLength(ctx.debtorCheck) > 280) return no(MSG.debtorCheckRequired);
  }
  if (ctx.riskParams) {
    const v = validateRiskParams(ctx.riskParams);
    if (!v.ok) return no(v.reason);
  }
  return OK;
});

const reject = withApp((app, ctx) => {
  const c = claimedByMe(app, ctx);
  if (c) return c;
  if (ctx.paused) return no(MSG.paused);
  return noteGuard(ctx) ?? OK;
});

/** Allowed while paused. */
const cancel = withApp((app, ctx) => {
  if (!ctx.isOnboardingAdmin) return no(MSG.requiresAdmin);
  if (!OPEN_STATES.includes(app.state)) return no(MSG.cannotCancel);
  return noteGuard(ctx) ?? OK;
});

/** Anyone; allowed while paused. */
const expire = withApp((app, ctx) => {
  if (!OPEN_STATES.includes(app.state)) return no(MSG.cannotExpire);
  if (ctx.now === undefined) return no(MSG.loadingTime);
  if (ctx.now < app.dueDate) return no(`Can expire from ${formatDate(app.dueDate, { time: true })} (chain time).`);
  return OK;
});

const writeOff = withApp((app, ctx) => {
  if (!ctx.isOnboardingAdmin) return no(MSG.requiresAdmin);
  if (app.state !== "Tokenized") return no(notAvailable(app.state));
  if (!ctx.token) return no(MSG.loading);
  if (ctx.token.status !== 2) return no("Only after Mark defaulted");
  return noteGuard(ctx) ?? OK;
});

/** Issuer admin guards: ctx.issuer is the target issuer, ctx.issuerVerified its KYC. */
const issuerAdmin = (from: IssuerProfile["status"], needKyc: boolean, needNote: boolean): GuardFn => (_app, ctx) => {
  const b = base(ctx);
  if (b) return b;
  if (!ctx.isOnboardingAdmin) return no(MSG.requiresAdmin);
  if (!ctx.issuer) return no(MSG.loading);
  if (ctx.issuer.status !== from) return no(`Not available while the issuer is ${ctx.issuer.status}.`);
  if (needKyc) {
    if (ctx.issuerVerified === undefined) return no(MSG.loading);
    if (!ctx.issuerVerified) return no(MSG.applicantKyc);
  }
  if (needNote) return noteGuard(ctx) ?? OK;
  return OK;
};

const tokenOp = (fn: (app: Application, ctx: GuardCtx, t: TokenState) => GuardResult) =>
  withApp((app, ctx) => {
    if (!app.token) return no(notAvailable(app.state));
    if (!ctx.token) return no(MSG.loading);
    if (!ctx.token.isOperator) return no(`Requires OPERATOR_ROLE on ${tokenSymbolOf(app.id)}`);
    return fn(app, ctx, ctx.token);
  });

const enterGrace = tokenOp((app, ctx, t) => {
  if (app.state !== "Tokenized") return no(notAvailable(app.state));
  if (t.status !== 0) return no(`Token is ${tokenStatusName(t.status)}`);
  if (ctx.now === undefined) return no(MSG.loadingTime);
  if (ctx.now < app.dueDate) return no(`Not overdue yet (due ${formatDate(app.dueDate, { time: true })})`);
  return OK;
});

const cure = tokenOp((_app, _ctx, t) => (t.status === 1 ? OK : no(MSG.onlyDuringGrace)));

const markDefaulted = tokenOp((_app, ctx, t) => {
  if (t.status !== 1) return no(MSG.onlyDuringGrace);
  if (ctx.now === undefined) return no(MSG.loadingTime);
  if (ctx.now < t.graceEndsAt) return no(`Grace runs until ${formatDate(t.graceEndsAt, { time: true })} (chain time)`);
  return OK;
});

const rerate = withApp((app, ctx) => {
  if (!app.token) return no(notAvailable(app.state));
  if (!ctx.isRiskAdmin) return no(MSG.requiresRiskAdmin);
  if (ctx.riskParams) {
    const v = validateRiskParams(ctx.riskParams);
    if (!v.ok) return no(v.reason);
  }
  return OK;
});

/** Warnings shared by buy / borrow on onboarded assets. */
function riskWarning(app: Application, ctx: GuardCtx, kind: "buy" | "borrow"): string | undefined {
  const t = ctx.token;
  if (!t) return undefined;
  if (t.status === 1)
    return kind === "buy"
      ? "In grace period: default risk"
      : "In grace period: may default; fair value would drop to face x (1 - LGD)";
  if (t.status === 0 && ctx.now !== undefined && ctx.now >= app.dueDate)
    return kind === "buy"
      ? "Past due date and unpaid"
      : "Past due date and unpaid: the fair value no longer discounts time (about face x (1 - PD x LGD)) although payment has not arrived; borrowing against it is risky";
  return undefined;
}

/** Onboarded assets only (seed assets keep their existing buy dialog). */
const buy = withApp((app, ctx) => {
  const t = ctx.token;
  if (!t) return no(MSG.loading);
  if (t.status === 3) return no("Token settled: holders redeem at par; this listing is stale");
  if (t.status === 2) return no(`Token defaulted: fair value ${formatUsdc(t.fairValue, 4)}; this listing is stale`);
  const l = ctx.listing;
  if (!l) return no(MSG.pickListing);
  if (!ctx.kycVerified) return no(MSG.verifyWallet);
  if (ctx.amount === undefined || ctx.amount <= 0n) return no(MSG.enterAmount);
  if (ctx.amount > l.remaining) return no(`Only ${formatToken(l.remaining)} left in this listing`);
  if (l.sellerBalance < ctx.amount) return no(`Seller holds only ${formatToken(l.sellerBalance)}; listing cannot be filled`);
  if (l.sellerAllowance < ctx.amount) return no("Seller's approval is below this amount; listing cannot be filled");
  const cost = (ctx.amount * l.pricePerToken + 10n ** 18n - 1n) / 10n ** 18n;
  if (ctx.usdcBalance !== undefined && ctx.usdcBalance < cost)
    return no(`You need ${formatUsdc(cost)} USDC (balance ${formatUsdc(ctx.usdcBalance)}).`);
  let warning = riskWarning(app, ctx, "buy");
  if (!warning && t.fairValue !== undefined && t.fairValue > 0n && l.pricePerToken > t.fairValue) {
    const pctAbove = Number(((l.pricePerToken - t.fairValue) * 10_000n) / t.fairValue) / 100;
    warning = `Price is ${pctAbove.toFixed(2)}% above fair value`;
  }
  return warning ? { ok: true, warning } : OK;
});

const borrow = withApp((app, ctx) => {
  const t = ctx.token;
  if (!t) return no(MSG.loading);
  if (t.status === 3) return no("Settled: use Settle collateral at par");
  if (t.status === 2) return no("Defaulted: no new borrowing");
  if (!ctx.kycVerified) return no(MSG.verifyWallet);
  const warning = riskWarning(app, ctx, "borrow");
  return warning ? { ok: true, warning } : OK;
});

const redeem = withApp((app, ctx) => {
  if (!app.token) return no(notAvailable(app.state));
  if (!ctx.token) return no(MSG.loading);
  if (ctx.token.status !== 3) return no(MSG.redeemAfterSettle);
  if (ctx.balance !== undefined && ctx.balance === 0n) return no("You hold none of this token.");
  if (ctx.amount !== undefined) {
    if (ctx.amount <= 0n) return no(MSG.enterAmount);
    if (ctx.balance !== undefined && ctx.amount > ctx.balance) return no(MSG.amountExceedsBalance);
  }
  return OK;
});

export const guards: Record<ActionId, (app: Application | undefined, ctx: GuardCtx) => GuardResult> = {
  applyAsIssuer, submit, resubmit, withdraw, tokenize, list,
  confirm, dispute, pay, reconcile,
  claim, release, requestChanges, approve, reject,
  cancel, expire, writeOff,
  approveIssuer: issuerAdmin("Pending", true, false),
  rejectIssuer: issuerAdmin("Pending", false, true),
  suspendIssuer: issuerAdmin("Approved", false, true),
  reinstateIssuer: issuerAdmin("Suspended", true, false),
  enterGrace, cure, markDefaulted, rerate, buy, borrow, redeem,
};

/* ---------------------------------------------------- form-level checks */

export type SubmitCheckInput = Partial<SubmitInput> & {
  /** resubmit: the application being changed (locks held by it are not conflicts; exposure delta uses its face) */
  selfId?: bigint;
  oldFaceAmount?: bigint;
  /** from useUniquenessCheck */
  docOwner?: bigint;
  refOwner?: bigint;
  docTokenized?: boolean;
};

/**
 * Field checks C11-C21 for the submit / resubmit form, in contract order. `ctx.me` is the issuer.
 * Due date is checked against chain time (ctx.now) and the tenor bounds of ctx.config.
 */
export function checkSubmitInput(input: SubmitCheckInput, ctx: BaseGuardCtx): Guard {
  const me = ctx.me;
  if (!input.debtor || same(input.debtor, zeroAddress)) return no("Enter the debtor's wallet address.");
  if (same(input.debtor, ctx.account)) return no("The debtor must be a different company wallet.");
  const dn = byteLength(input.debtorName ?? "");
  if (dn < 1 || dn > MAX_NAME_LENGTH) return no("Debtor company name is required (max 64 characters).");
  const ref = input.workOrderRef ?? "";
  if (ref.length < 1 || ref !== normalizeRef(ref)) return no("Reference: 1-32 characters, A-Z 0-9 - _ / . (auto-uppercased).");
  if (input.faceAmount === undefined || input.faceAmount <= 0n) return no("Amount must be greater than 0.");
  if (!me) return no(MSG.loading);
  const exposureAfter = me.exposure - (input.oldFaceAmount ?? 0n) + input.faceAmount;
  if (exposureAfter > me.effectiveLimit)
    return no(`Exceeds your exposure limit: ${formatUsdc(me.exposure)} of ${formatUsdc(me.effectiveLimit)} used.`);
  if (ctx.now === undefined) return no(MSG.loadingTime);
  if (input.dueDate === undefined) return no("Choose a due date.");
  if (input.dueDate < ctx.now + ctx.config.minTenor)
    return no(`Due date must be at least ${formatDuration(ctx.config.minTenor)} from now (chain time).`);
  if (input.dueDate > ctx.now + ctx.config.maxTenor)
    return no(`Due date must be within ${formatDuration(ctx.config.maxTenor)} (chain time).`);
  if (!input.documentHash || /^0x0{64}$/i.test(input.documentHash)) return no("Upload the work-order document first.");
  const free = (owner: bigint | undefined) => owner === undefined || owner === 0n || owner === input.selfId;
  if (input.docOwner === undefined || input.refOwner === undefined || input.docTokenized === undefined)
    return no("Checking document and reference…");
  if (!free(input.docOwner)) return no(`This document is already attached to application #${input.docOwner}.`);
  if (input.docTokenized) return no("This document has already been tokenized.");
  if (!free(input.refOwner)) return no(`Work order ${ref} for this debtor already exists (#${input.refOwner}).`);
  return OK;
}

/** Name / document checks for applyAsIssuer (C05, C06). */
export function checkIssuerApplication(companyName: string, profileHash: string | undefined): Guard {
  const n = byteLength(companyName);
  if (n < 1 || n > MAX_NAME_LENGTH) return no("Company name is required (max 64 characters).");
  if (!profileHash || /^0x0{64}$/i.test(profileHash)) return no("Upload your company profile document first.");
  return OK;
}

/* ------------------------------------------------- context + transitions */

/** Pure: assembles one application's ctx from already-fetched data (no hooks; safe in loops). */
export function buildGuardCtx(
  base: BaseGuardCtx,
  app: Application,
  issuerByAddr: Map<string, IssuerProfile>,
  tokenByAddr: Map<string, TokenState>,
  extra?: { debtorVerified?: boolean; claimerIsValidator?: boolean; issuerVerified?: boolean },
): GuardCtx {
  return {
    ...base,
    issuer: issuerByAddr.get(app.issuer.toLowerCase()),
    token: app.token ? tokenByAddr.get(app.token.toLowerCase()) : undefined,
    ...extra,
  };
}

const hrefs = (id: bigint) => ({
  issuer: `/issuer?app=${id}`,
  debtor: `/debtor?app=${id}`,
  validator: `/review?app=${id}`,
  admin: "/admin#onboarding",
  journey: `/journey/${id}`,
});

/** Every edge from the current state, whoever may act; the guard says whether the connected wallet can. */
export function allTransitions(app: Application, ctx: GuardCtx): Transition[] {
  const h = hrefs(app.id);
  const out: Transition[] = [];
  const add = (action: ActionId, label: string, actor: Transition["actor"], href: string, actorAddress?: Address) =>
    out.push({ action, label, actor, href, actorAddress, guard: guards[action](app, ctx) });
  const debtorPending = app.debtorStatus === "Pending";

  switch (app.state) {
    case "Submitted":
      if (debtorPending) {
        add("confirm", "Confirm work order", "debtor", h.debtor, app.debtor);
        add("dispute", "Dispute work order", "debtor", h.debtor, app.debtor);
      }
      add("claim", "Claim review", "validator", h.validator);
      add("withdraw", "Withdraw application", "issuer", h.issuer, app.issuer);
      add("cancel", "Cancel application", "admin", h.admin);
      add("expire", "Expire application", "anyone", h.journey);
      break;
    case "InReview":
      if (debtorPending) {
        add("confirm", "Confirm work order", "debtor", h.debtor, app.debtor);
        add("dispute", "Dispute work order", "debtor", h.debtor, app.debtor);
      }
      add("approve", "Approve application", "validator", h.validator, app.validator ?? undefined);
      add("requestChanges", "Request changes", "validator", h.validator, app.validator ?? undefined);
      add("reject", "Reject application", "validator", h.validator, app.validator ?? undefined);
      add("release", "Release review", "validator", h.validator, app.validator ?? undefined);
      add("withdraw", "Withdraw application", "issuer", h.issuer, app.issuer);
      add("cancel", "Cancel application", "admin", h.admin);
      add("expire", "Expire application", "anyone", h.journey);
      break;
    case "ChangesRequested":
      add("resubmit", "Resubmit application", "issuer", h.issuer, app.issuer);
      add("withdraw", "Withdraw application", "issuer", h.issuer, app.issuer);
      add("cancel", "Cancel application", "admin", h.admin);
      add("expire", "Expire application", "anyone", h.journey);
      break;
    case "Approved":
      add("tokenize", "Tokenize", "issuer", h.issuer, app.issuer);
      add("cancel", "Cancel application", "admin", h.admin);
      add("expire", "Expire application", "anyone", h.journey);
      break;
    case "Tokenized": {
      const asset = app.token ?? "";
      add("pay", `Pay ${formatUsdc(app.faceAmount)} USDC`, "debtor", h.debtor, app.debtor);
      add("list", "List on marketplace", "issuer", h.issuer, app.issuer);
      add("buy", "Buy on the market", "anyone", `/market?asset=${asset}`);
      add("borrow", "Borrow against it", "anyone", `/vault?asset=${asset}`);
      add("enterGrace", "Enter grace", "operator", h.admin);
      add("cure", "Cure", "operator", h.admin);
      add("markDefaulted", "Mark defaulted", "operator", h.admin);
      add("rerate", "Re-rate PD", "riskAdmin", h.admin);
      add("reconcile", "Reconcile settlement", "anyone", h.debtor);
      add("writeOff", "Write off", "admin", h.admin);
      break;
    }
    case "Repaid":
      add("redeem", `Redeem ${tokenSymbolOf(app.id)}`, "anyone", h.issuer);
      break;
    default:
      break;
  }
  return out;
}

/** Recovery path text shown when the debtor already responded to the current revision (spec 2.2). */
export function recoveryHint(app: Application): string | undefined {
  if ((app.state === "Submitted" || app.state === "InReview") && app.debtorStatus !== "Pending")
    return "Debtor wants to change its response: Validator Request changes -> Issuer Resubmit (unchanged terms) -> Debtor responds again";
  return undefined;
}

/** Actions that are informational for anyone and would flood the next-actions list. */
const NOT_A_NEXT_ACTION: readonly ActionId[] = ["buy", "borrow", "rerate", "redeem"];

/** Only edges the connected wallet can take now, newest application first. */
export function nextActionsFor(apps: Application[], ctxById: Map<bigint, GuardCtx>): Transition[] {
  const out: Transition[] = [];
  const sorted = [...apps].sort((a, b) => (a.id === b.id ? 0 : a.id > b.id ? -1 : 1));
  for (const app of sorted) {
    const ctx = ctxById.get(app.id);
    if (!ctx) continue;
    for (const t of allTransitions(app, ctx)) {
      if (t.guard.ok && !NOT_A_NEXT_ACTION.includes(t.action)) out.push(t);
    }
  }
  return out;
}
