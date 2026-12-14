/**
 * Asset onboarding: shared types, enum labels and pure helpers (ONBOARDING-SPEC 6.1, 6.9).
 * No React, no I/O. Mirrors AssetOnboarding.sol exactly where it computes hashes or validates input.
 */
import { encodeAbiParameters, getAddress, keccak256, zeroAddress, type Address, type Hex } from "viem";

import type { AssetStatusCode } from "@/lib/assets";
import { formatDate, formatDuration, formatUsdc, shortAddr } from "@/lib/format";

/* ---------------------------------------------------------------- enums */

export const ISSUER_STATUSES = ["None", "Pending", "Approved", "Rejected", "Suspended"] as const;
export type IssuerStatus = (typeof ISSUER_STATUSES)[number];

export const APP_STATES = [
  "None", "Submitted", "InReview", "ChangesRequested", "Approved", "Rejected", "Withdrawn", "Cancelled",
  "Tokenized", "Repaid", "WrittenOff", "Expired",
] as const;
export type AppState = (typeof APP_STATES)[number];

export const DEBTOR_STATUSES = ["Pending", "Confirmed", "Disputed"] as const;
export type DebtorStatus = (typeof DEBTOR_STATUSES)[number];

export type DisplayStage =
  | "Submitted" | "In review" | "Changes requested" | "Approved" | "Rejected" | "Withdrawn" | "Cancelled"
  | "Expired" | "Tokenized" | "Overdue" | "Grace" | "Defaulted" | "Settled (reconcile)" | "Repaid" | "Written off";

/** Human label for each AppState (used where the raw enum name would read badly). */
export const APP_STATE_LABELS: Record<AppState, string> = {
  None: "None",
  Submitted: "Submitted",
  InReview: "In review",
  ChangesRequested: "Changes requested",
  Approved: "Approved",
  Rejected: "Rejected",
  Withdrawn: "Withdrawn",
  Cancelled: "Cancelled",
  Tokenized: "Tokenized",
  Repaid: "Repaid",
  WrittenOff: "Written off",
  Expired: "Expired",
};

/** States before tokenization in which the application is still open (cancel / expire allowed). */
export const OPEN_STATES: readonly AppState[] = ["Submitted", "InReview", "ChangesRequested", "Approved"];
/** States counted in the issuer's exposure (spec 2.4). */
export const EXPOSURE_STATES: readonly AppState[] = ["Submitted", "InReview", "ChangesRequested", "Approved", "Tokenized"];
/** Terminal states. */
export const TERMINAL_STATES: readonly AppState[] = ["Rejected", "Withdrawn", "Cancelled", "Expired", "Repaid", "WrittenOff"];

export function appStateFromCode(code: number | bigint): AppState {
  return APP_STATES[Number(code)] ?? "None";
}
export function issuerStatusFromCode(code: number | bigint): IssuerStatus {
  return ISSUER_STATUSES[Number(code)] ?? "None";
}
export function debtorStatusFromCode(code: number | bigint): DebtorStatus {
  return DEBTOR_STATUSES[Number(code)] ?? "Pending";
}

/* ---------------------------------------------------------------- risk */

export type RiskParams = {
  pdBps: number; lgdBps: number; discountRateBps: number;
  maxLtvBps: number; liqThresholdBps: number; liqBonusBps: number;
};

/** Mirrors the AssetOnboarding policy constants (inclusive bounds). */
export const RISK_BOUNDS: {
  pd: [number, number]; lgd: [number, number]; rate: [number, number]; ltv: [number, number];
  liqMax: number; bonus: [number, number];
} = {
  pd: [1, 5_000],
  lgd: [1_000, 10_000],
  rate: [100, 5_000],
  ltv: [1_000, 8_000],
  liqMax: 9_000,
  bonus: [100, 1_500],
};

export const DEFAULT_RISK_PARAMS: RiskParams = {
  pdBps: 300, lgdBps: 6_000, discountRateBps: 1_200, maxLtvBps: 7_000, liqThresholdBps: 8_000, liqBonusBps: 500,
};

const pct = (bps: number) => `${(bps / 100).toFixed(2).replace(/\.00$/, "")}%`;
const isInt = (n: number) => Number.isInteger(n);

/** Same checks, same order as AssetOnboarding.validateRiskParams; the reason is the inline UI message. */
export function validateRiskParams(
  p: RiskParams,
): { ok: true } | { ok: false; field: keyof RiskParams; reason: string } {
  const b = RISK_BOUNDS;
  const inRange = (v: number, [lo, hi]: [number, number]) => isInt(v) && v >= lo && v <= hi;
  if (!inRange(p.pdBps, b.pd)) return { ok: false, field: "pdBps", reason: `PD must be ${pct(b.pd[0])}-${pct(b.pd[1])}` };
  if (!inRange(p.lgdBps, b.lgd)) return { ok: false, field: "lgdBps", reason: `LGD must be ${pct(b.lgd[0])}-${pct(b.lgd[1])}` };
  if (!inRange(p.discountRateBps, b.rate))
    return { ok: false, field: "discountRateBps", reason: `Discount rate must be ${pct(b.rate[0])}-${pct(b.rate[1])}` };
  if (!inRange(p.maxLtvBps, b.ltv)) return { ok: false, field: "maxLtvBps", reason: `Max LTV must be ${pct(b.ltv[0])}-${pct(b.ltv[1])}` };
  if (!isInt(p.liqThresholdBps) || p.liqThresholdBps <= p.maxLtvBps || p.liqThresholdBps > b.liqMax)
    return { ok: false, field: "liqThresholdBps", reason: `Liquidation threshold must be above max LTV and at most ${pct(b.liqMax)}` };
  if (!inRange(p.liqBonusBps, b.bonus))
    return { ok: false, field: "liqBonusBps", reason: `Liquidation bonus must be ${pct(b.bonus[0])}-${pct(b.bonus[1])}` };
  if (p.liqThresholdBps * (10_000 + p.liqBonusBps) >= 10_000 * 10_000)
    return { ok: false, field: "liqBonusBps", reason: "Threshold x (1 + bonus) must stay below 100% (bonus unpayable)" };
  return { ok: true };
}

/* --------------------------------------------------------------- models */

export type Application = {
  id: bigint; issuer: Address; debtor: Address; validator: Address | null; approvedBy: Address | null;
  state: AppState; debtorStatus: DebtorStatus; revision: number;
  dueDate: bigint; submittedAt: bigint; decidedAt: bigint; tokenizedAt: bigint; repaidAt: bigint;
  faceAmount: bigint; documentHash: Hex; refKey: Hex; debtorTermsHash: Hex;
  /** 0n = none */
  priorDocApp: bigint;
  /** 0n = none */
  priorRefApp: bigint;
  risk: RiskParams | null; token: Address | null; workOrderRef: string; debtorName: string; debtorCheck: string;
  /** keccak of current terms, computed client-side exactly like termsHash(id) */
  termsHash: Hex;
};

export type IssuerProfile = {
  address: Address; status: IssuerStatus; appliedAt: bigint; decidedAt: bigint; profileHash: Hex;
  exposure: bigint; limitOverride: bigint; writtenOff: bigint; effectiveLimit: bigint; companyName: string;
};

export type SubmitInput = {
  debtor: Address; debtorName: string; workOrderRef: string; faceAmount: bigint; dueDate: bigint; documentHash: Hex;
};

/** AssetOnboarding settings + registry self-attest flag (read by useOnboardingConfig). */
export type OnboardingConfig = {
  address: Address; paused: boolean; minTenor: bigint; maxTenor: bigint; defaultExposureLimit: bigint;
  servicer: Address; tokenAdmin: Address; applicationCount: bigint;
  /** registry.testnetSelfAttest() */
  selfAttestEnabled: boolean;
};

/** Raw `getApplication` struct as decoded by viem (field names from the ABI). */
export type RawApplication = {
  id: bigint; issuer: Address; debtor: Address; validator: Address; approvedBy: Address;
  state: number; debtorStatus: number; revision: number; dueDate: bigint; submittedAt: bigint; decidedAt: bigint;
  tokenizedAt: bigint; repaidAt: bigint; faceAmount: bigint; documentHash: Hex; refKey: Hex; debtorTermsHash: Hex;
  priorDocApp: bigint; priorRefApp: bigint;
  risk: { pdBps: number; lgdBps: number; discountRateBps: number; maxLtvBps: number; liqThresholdBps: number; liqBonusBps: number };
  token: Address; workOrderRef: string; debtorName: string; debtorCheck: string;
};

/** Raw `getIssuer` struct as decoded by viem. */
export type RawIssuerProfile = {
  status: number; appliedAt: bigint; decidedAt: bigint; profileHash: Hex; exposure: bigint;
  limitOverride: bigint; writtenOff: bigint; companyName: string;
};

const nz = (a: Address): Address | null => (a.toLowerCase() === zeroAddress ? null : getAddress(a));

/** Decoded contract struct -> UI model (checksummed addresses, enum names, client-side termsHash). */
export function toApplication(raw: RawApplication, chainId: number, onboarding: Address): Application {
  const base = {
    id: BigInt(raw.id),
    issuer: getAddress(raw.issuer),
    debtor: getAddress(raw.debtor),
    validator: nz(raw.validator),
    approvedBy: nz(raw.approvedBy),
    state: appStateFromCode(raw.state),
    debtorStatus: debtorStatusFromCode(raw.debtorStatus),
    revision: Number(raw.revision),
    dueDate: BigInt(raw.dueDate),
    submittedAt: BigInt(raw.submittedAt),
    decidedAt: BigInt(raw.decidedAt),
    tokenizedAt: BigInt(raw.tokenizedAt),
    repaidAt: BigInt(raw.repaidAt),
    faceAmount: BigInt(raw.faceAmount),
    documentHash: raw.documentHash,
    refKey: raw.refKey,
    debtorTermsHash: raw.debtorTermsHash,
    priorDocApp: BigInt(raw.priorDocApp),
    priorRefApp: BigInt(raw.priorRefApp),
    risk: raw.risk && raw.risk.pdBps !== 0
      ? {
          pdBps: Number(raw.risk.pdBps), lgdBps: Number(raw.risk.lgdBps), discountRateBps: Number(raw.risk.discountRateBps),
          maxLtvBps: Number(raw.risk.maxLtvBps), liqThresholdBps: Number(raw.risk.liqThresholdBps), liqBonusBps: Number(raw.risk.liqBonusBps),
        }
      : null,
    token: nz(raw.token),
    workOrderRef: raw.workOrderRef,
    debtorName: raw.debtorName,
    debtorCheck: raw.debtorCheck,
  };
  return { ...base, termsHash: termsHashOf(chainId, onboarding, base) };
}

export function toIssuerProfile(address: Address, raw: RawIssuerProfile, defaultExposureLimit: bigint): IssuerProfile {
  const limitOverride = BigInt(raw.limitOverride);
  return {
    address: getAddress(address),
    status: issuerStatusFromCode(raw.status),
    appliedAt: BigInt(raw.appliedAt),
    decidedAt: BigInt(raw.decidedAt),
    profileHash: raw.profileHash,
    exposure: BigInt(raw.exposure),
    limitOverride,
    writtenOff: BigInt(raw.writtenOff),
    effectiveLimit: limitOverride !== 0n ? limitOverride : defaultExposureLimit,
    companyName: raw.companyName,
  };
}

/* --------------------------------------------------------------- hashes */

/** keccak256(abi.encode(debtor, workOrderRef)) — identical to AssetOnboarding.refKeyOf. */
export function refKeyOf(debtor: Address, workOrderRef: string): Hex {
  return keccak256(encodeAbiParameters([{ type: "address" }, { type: "string" }], [debtor, workOrderRef]));
}

/** Identical to AssetOnboarding.termsHash(id) for the application's current revision. */
export function termsHashOf(
  chainId: number,
  onboarding: Address,
  app: Pick<Application, "id" | "revision" | "issuer" | "debtor" | "faceAmount" | "dueDate" | "documentHash" | "refKey">,
): Hex {
  return keccak256(
    encodeAbiParameters(
      [
        { type: "uint256" }, { type: "address" }, { type: "uint256" }, { type: "uint32" }, { type: "address" },
        { type: "address" }, { type: "uint256" }, { type: "uint64" }, { type: "bytes32" }, { type: "bytes32" },
      ],
      [
        BigInt(chainId), onboarding, app.id, app.revision, app.issuer,
        app.debtor, app.faceAmount, app.dueDate, app.documentHash, app.refKey,
      ],
    ),
  );
}

export const MAX_REF_LENGTH = 32;
export const MAX_NAME_LENGTH = 64;
export const MAX_NOTE_LENGTH = 280;
const REF_DISALLOWED = /[^A-Z0-9\-_/.]/g;

/** Uppercase, strip characters outside [A-Z0-9-_/.], cap at 32 (C14). */
export function normalizeRef(input: string): string {
  return input.toUpperCase().replace(REF_DISALLOWED, "").slice(0, MAX_REF_LENGTH);
}

/** UTF-8 byte length (the contract checks bytes, not characters). */
export function byteLength(s: string): number {
  return new TextEncoder().encode(s).length;
}

/** C28: note / reason 1..280 bytes. */
export function isValidNote(note: string | undefined): boolean {
  if (note === undefined) return false;
  const n = byteLength(note);
  return n >= 1 && n <= MAX_NOTE_LENGTH;
}

/* -------------------------------------------------------------- display */

/** Display stage from state, token status and chain time (spec 6.1). */
export function displayStage(app: Application, tokenStatus: AssetStatusCode | undefined, now: bigint): DisplayStage {
  switch (app.state) {
    case "Submitted": return "Submitted";
    case "InReview": return "In review";
    case "ChangesRequested": return "Changes requested";
    case "Approved": return "Approved";
    case "Rejected": return "Rejected";
    case "Withdrawn": return "Withdrawn";
    case "Cancelled": return "Cancelled";
    case "Expired": return "Expired";
    case "Repaid": return "Repaid";
    case "WrittenOff": return "Written off";
    case "Tokenized":
      if (tokenStatus === 3) return "Settled (reconcile)";
      if (tokenStatus === 2) return "Defaulted";
      if (tokenStatus === 1) return "Grace";
      if (tokenStatus === 0 && now >= app.dueDate) return "Overdue";
      return "Tokenized";
    default:
      return "Submitted";
  }
}

/** Pre-tokenization application whose due date passed: shows the amber "can be expired" chip. */
export function isExpirable(app: Pick<Application, "state" | "dueDate">, now: bigint | undefined): boolean {
  return now !== undefined && OPEN_STATES.includes(app.state) && now >= app.dueDate;
}

export type StageTone = "neutral" | "amber" | "emerald" | "red" | "muted";

export const STAGE_TONES: Record<DisplayStage, StageTone> = {
  Submitted: "neutral",
  "In review": "neutral",
  "Changes requested": "amber",
  Overdue: "amber",
  Grace: "amber",
  "Settled (reconcile)": "amber",
  Approved: "emerald",
  Tokenized: "emerald",
  Repaid: "emerald",
  Rejected: "red",
  Defaulted: "red",
  "Written off": "red",
  Withdrawn: "muted",
  Cancelled: "muted",
  Expired: "muted",
};

/** Work-order token symbol, generated on chain as `WO-<id>`. */
export const tokenSymbolOf = (id: bigint): string => `WO-${id.toString()}`;

/** Due countdown text against chain time, e.g. "due in 6d 23h" / "due 2h 10m ago". */
export function dueText(dueDate: bigint, now: bigint | undefined): string {
  if (now === undefined) return "Loading chain time";
  return now >= dueDate ? `due ${formatDuration(now - dueDate)} ago` : `due in ${formatDuration(dueDate - now)}`;
}

/* -------------------------------------------------------- revert messages */

/** Revert string -> UI message (spec section 3). Placeholders are filled generically. */
export const REVERT_MESSAGES: Record<string, string> = {
  "not verified": "Verify your wallet on the Onboarding tab first.",
  "validator cannot be issuer": "Validators cannot be issuers (separation of duties).",
  "admin cannot be issuer": "The platform admin cannot be an issuer.",
  "already applied": "You already have an issuer application.",
  "bad name": "Name is required (max 64 characters).",
  "missing document": "Upload the document first.",
  "issuer not verified": "Issuer KYC is missing or expired.",
  "issuer not active": "Issuer is not active; work orders are blocked.",
  "bad debtor": "Enter the debtor's wallet address.",
  "debtor is issuer": "The debtor must be a different company wallet.",
  "bad reference": "Reference: 1-32 characters, A-Z 0-9 - _ / . (auto-uppercased).",
  "zero amount": "Amount must be greater than 0.",
  "exposure limit": "Exceeds your exposure limit.",
  "due date too soon": "Due date is earlier than the minimum tenor (chain time).",
  "due date too far": "Due date is beyond the maximum tenor (chain time).",
  "document in use": "This document is already attached to another open application.",
  "document already tokenized": "This document has already been tokenized.",
  "reference in use": "This work-order reference already exists for this debtor.",
  "not issuer": "Only the issuer can do this.",
  "not awaiting changes": "Resubmission is only possible after a change request.",
  "not debtor": "Only the debtor wallet can do this.",
  "not open": "This work order is no longer open for confirmation.",
  "already responded": "The debtor already responded to this revision.",
  "debtor not verified": "The debtor's KYC is missing or expired; renew it on the Onboarding tab.",
  "bad note": "A reason is required (max 280 characters). Do not include confidential data: notes are public on chain.",
  "terms changed": "The terms changed since you loaded them; reload and review again.",
  "conflict of interest": "You are the issuer or debtor on this work order.",
  "not in review": "The application is not in review.",
  "not validator": "Your VALIDATOR_ROLE was revoked; an admin must release this claim.",
  "not claimer": "Only the claimer (or an admin, for release) can do this.",
  "debtor not confirmed": "Waiting for the debtor to confirm the current revision.",
  "due date passed": "The due date has passed; request changes or reject.",
  "issuer cannot be validator": "This address is an issuer and cannot be a validator.",
  "not due yet": "Not payable before the due date (chain time).",
  "asset defaulted": "The asset was marked defaulted; on-chain payment is closed.",
  "already settled": "Already settled.",
  "not claimable": "Only submitted applications can be claimed.",
  "cannot withdraw": "Approved applications can only be cancelled by the platform admin.",
  "not approved": "The application is not approved.",
  "cannot cancel": "Only open applications (before tokenization) can be cancelled.",
  "cannot expire": "Only open applications (before tokenization) can expire.",
  "not expired": "The due date has not passed yet (chain time).",
  "not tokenized": "The application is not tokenized.",
  "not payable": "This work order is not payable.",
  "bad issuer status": "Not available for this issuer status.",
  "not issuer or admin": "Only the issuer or the platform admin can tokenize.",
  "unknown application": "Application not found.",
  "bad tenor bounds": "Min tenor must be > 0 and <= max tenor (max 10 years).",
  "zero limit": "Default limit must be greater than 0.",
  "zero address": "Enter a valid address.",
  "issuer cannot be admin": "This address is an issuer and cannot be an onboarding admin.",
  "validator cannot be admin": "Revoke VALIDATOR_ROLE first: validators cannot be admins.",
  "admin cannot be validator": "Admins cannot approve credit (four-eyes rule). Use the Platform validation desk wallet.",
  "servicer cannot be issuer": "The servicer cannot be an issuer.",
  "token admin cannot be issuer": "The token admin cannot be an issuer.",
  "debtor check required": "Describe how you verified the debtor's identity off-chain (required; public on chain).",
  "not settled": "Only for a tokenized order whose token is already Settled.",
  "not defaulted": "Write-off is only possible after the token is marked defaulted.",
  "onboarding not operator": "Payment processing is disabled for this token (AssetOnboarding lost OPERATOR_ROLE); contact the platform admin.",
  "reapply cooldown": "You can re-apply 1 day (chain time) after the rejection.",
  "range too large": "Requested page is too large.",
  "bad PD": "PD must be 0.01%-50%",
  "bad LGD": "LGD must be 10%-100%",
  "bad rate": "Discount rate must be 1%-50%",
  "bad LTV": "Max LTV must be 10%-80%",
  "bad threshold": "Liquidation threshold must be above max LTV and at most 90%",
  "bad bonus": "Liquidation bonus must be 1%-15%",
  "bonus unpayable": "Threshold x (1 + bonus) must stay below 100% (bonus unpayable)",
  "EnforcedPause()": "Onboarding is paused by the platform admin.",
  EnforcedPause: "Onboarding is paused by the platform admin.",
};

/** UI message for a decoded revert reason (falls back to the reason itself). */
export function revertMessage(reason: string): string {
  return REVERT_MESSAGES[reason] ?? reason;
}

/* ---------------------------------------------------------- formatting */

/** "WO SC-2026-0142 · $50,000.00 · due Jan 12, 2027" — compact one-line summary. */
export function applicationSummary(app: Pick<Application, "workOrderRef" | "faceAmount" | "dueDate">): string {
  return `${app.workOrderRef} · ${formatUsdc(app.faceAmount)} · due ${formatDate(app.dueDate)}`;
}

export function issuerLabel(p: Pick<IssuerProfile, "companyName" | "address"> | undefined, fallback?: Address): string {
  if (p?.companyName) return p.companyName;
  return shortAddr(p?.address ?? fallback);
}
