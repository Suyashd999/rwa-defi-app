/**
 * Pure admin-console logic: parsing, contract-mirroring validation and previews.
 * No React / wagmi here so everything is unit-testable (see logic.test.ts).
 * Units: tokens 18dp, USDC 6dp, ratios in bps (UI shows percent), timestamps in unix seconds.
 */
import { isAddress, keccak256, toBytes, zeroHash, type Address, type Hex } from "viem";

import { parseUnitsStrict, USDC_DECIMALS } from "@/lib/format";
import { BPS, cashFlowFairValue, WAD } from "@/lib/risk";

/** RiskEngine.MAX_MOVE_BPS: per-push price move limit for non-RISK_ADMIN feeders. */
export const MAX_MOVE_BPS = 2_000n;
export const UINT16_MAX = 65_535n;
export const UINT32_MAX = 4_294_967_295n;
export const UINT64_MAX = 18_446_744_073_709_551_615n;
/** Demo step 5: operator pushes 2,500 USDC of invoice profit. */
export const DEMO_DISTRIBUTION_USDC = 2_500n * 10n ** BigInt(USDC_DECIMALS);
export const DAY_SECONDS = 86_400n;
export const DEFAULT_KYC_DAYS = 365;

/* ------------------------------------------------------------------ addresses / hashes */

export function parseAddress(text: string): Address | undefined {
  const t = text.trim();
  return isAddress(t, { strict: false }) ? (t as Address) : undefined;
}

const HEX32 = /^0x[0-9a-fA-F]{64}$/;

/** Empty -> zero hash; a 32-byte hex string is used verbatim; any other text is keccak256-hashed. */
export function resolveClaimHash(text: string): Hex {
  const t = text.trim();
  if (t === "") return zeroHash;
  if (HEX32.test(t)) return t as Hex;
  return keccak256(toBytes(t));
}

/* ------------------------------------------------------------------ risk config */

export const RISK_FIELDS = ["maxLtv", "liqThreshold", "bonus", "discountRate", "pd", "lgd", "maxPriceAge"] as const;
export type RiskField = (typeof RISK_FIELDS)[number];

/** Form text: percent for ratio fields (e.g. "80", "2.5"), plain seconds for maxPriceAge. */
export type RiskDraftText = Record<RiskField, string>;

export type RiskDraft = {
  maxLtvBps: bigint;
  liqThresholdBps: bigint;
  liqBonusBps: bigint;
  discountRateBps: bigint;
  pdBps: bigint;
  lgdBps: bigint;
  maxPriceAge: bigint;
};

export type ConfigLike = {
  maxLtvBps: bigint;
  liqThresholdBps: bigint;
  liqBonusBps: bigint;
  discountRateBps: bigint;
  pdBps: bigint;
  lgdBps: bigint;
  maxPriceAge: bigint;
};

export const RISK_FIELD_LABELS: Record<RiskField, string> = {
  maxLtv: "Max LTV",
  liqThreshold: "Liquidation threshold",
  bonus: "Liquidation bonus",
  discountRate: "Discount rate (annual)",
  pd: "Probability of default (PD)",
  lgd: "Loss given default (LGD)",
  maxPriceAge: "Max price age",
};

/** bps -> editable percent string ("8000" -> "80", "250" -> "2.5"). */
export function bpsToPercentText(bps: bigint): string {
  const int = bps / 100n;
  const frac = (bps % 100n).toString().padStart(2, "0").replace(/0+$/, "");
  return frac ? `${int}.${frac}` : int.toString();
}

export function configToDraftText(c: ConfigLike): RiskDraftText {
  return {
    maxLtv: bpsToPercentText(c.maxLtvBps),
    liqThreshold: bpsToPercentText(c.liqThresholdBps),
    bonus: bpsToPercentText(c.liqBonusBps),
    discountRate: bpsToPercentText(c.discountRateBps),
    pd: bpsToPercentText(c.pdBps),
    lgd: bpsToPercentText(c.lgdBps),
    maxPriceAge: c.maxPriceAge.toString(),
  };
}

/** "50" / "2.5" / "50%" -> bps. undefined when not a valid non-negative number with <= 2 decimals. */
export function parsePercentToBps(text: string): bigint | undefined {
  return parseUnitsStrict(text.replace(/%\s*$/, ""), 2);
}

export type ParsedRisk = {
  draft: RiskDraft | undefined;
  /** per-field parse / range errors (type overflow, bad number) */
  fieldErrors: Partial<Record<RiskField, string>>;
};

/** Parse the form text into bps/seconds, flagging uint16 / uint32 overflow like the ABI would. */
export function parseRiskDraft(text: RiskDraftText): ParsedRisk {
  const fieldErrors: Partial<Record<RiskField, string>> = {};
  const bps = (f: Exclude<RiskField, "maxPriceAge">): bigint => {
    const v = parsePercentToBps(text[f]);
    if (v === undefined) {
      fieldErrors[f] = "Enter a percentage (max 2 decimals)";
      return 0n;
    }
    if (v > UINT16_MAX) fieldErrors[f] = "Too large (max 655.35%)";
    return v;
  };
  const maxLtvBps = bps("maxLtv");
  const liqThresholdBps = bps("liqThreshold");
  const liqBonusBps = bps("bonus");
  const discountRateBps = bps("discountRate");
  const pdBps = bps("pd");
  const lgdBps = bps("lgd");
  const ageText = text.maxPriceAge.trim();
  let maxPriceAge = 0n;
  if (!/^\d+$/.test(ageText)) fieldErrors.maxPriceAge = "Whole seconds, e.g. 86400";
  else {
    maxPriceAge = BigInt(ageText);
    if (maxPriceAge > UINT32_MAX) fieldErrors.maxPriceAge = "Too large (max 4,294,967,295 s)";
  }
  if (Object.keys(fieldErrors).length > 0) return { draft: undefined, fieldErrors };
  return {
    draft: { maxLtvBps, liqThresholdBps, liqBonusBps, discountRateBps, pdBps, lgdBps, maxPriceAge },
    fieldErrors,
  };
}

/** Mirrors RiskEngine.setConfig requires. Returns human-readable violations (empty = would pass). */
export function validateRiskDraft(d: RiskDraft): string[] {
  const errs: string[] = [];
  if (!(d.liqThresholdBps > d.maxLtvBps)) errs.push("Liquidation threshold must be greater than max LTV (contract: threshold <= LTV).");
  if (d.pdBps > BPS || d.lgdBps > BPS) errs.push("PD and LGD must each be at most 100% (10000 bps).");
  if (!(d.liqThresholdBps * (BPS + d.liqBonusBps) < BPS * BPS)) {
    errs.push("Liquidation bonus unpayable: threshold x (1 + bonus) must stay below 100% (contract: bonus unpayable).");
  }
  return errs;
}

export function riskDraftEquals(a: RiskDraft, c: ConfigLike): boolean {
  return (
    a.maxLtvBps === c.maxLtvBps && a.liqThresholdBps === c.liqThresholdBps && a.liqBonusBps === c.liqBonusBps &&
    a.discountRateBps === c.discountRateBps && a.pdBps === c.pdBps && a.lgdBps === c.lgdBps &&
    a.maxPriceAge === c.maxPriceAge
  );
}

/** Fair value (USDC 6dp) a cash-flow asset would have under `draft` right now. */
export function previewFairValue(args: {
  draft: RiskDraft;
  face: bigint;
  status: number;
  maturity: bigint;
  now: bigint;
}): bigint {
  return cashFlowFairValue({
    face: args.face,
    pdBps: args.draft.pdBps,
    lgdBps: args.draft.lgdBps,
    discountRateBps: args.draft.discountRateBps,
    status: args.status,
    maturity: args.maturity,
    now: args.now,
  });
}

/* ------------------------------------------------------------------ cash flows / settlement */

/** Per-token payout of a distribution, USDC 6dp per 1 token (amount 6dp / supply 18dp). undefined if no supply. */
export function payoutPerToken(amount: bigint, totalSupply: bigint): bigint | undefined {
  if (totalSupply === 0n) return undefined;
  return (amount * WAD) / totalSupply;
}

/** USDC owed to all holders at par: totalSupply x face / 1e18 (matches markSettled's requirement). */
export function settlementRequired(totalSupply: bigint, face: bigint): bigint {
  return (totalSupply * face) / WAD;
}

/** Quick-fill for fundSettlement: required - pool, floored at 0. */
export function settlementShortfall(totalSupply: bigint, face: bigint, pool: bigint): bigint {
  const req = settlementRequired(totalSupply, face);
  return req > pool ? req - pool : 0n;
}

/** Why markSettled would revert right now (empty = callable). */
export function settleBlockers(a: {
  status: number;
  maturity: bigint;
  now: bigint;
  pool: bigint;
  required: bigint;
}): string[] {
  const out: string[] = [];
  if (a.status !== 0) out.push("Asset must be Active (not Grace / Defaulted / already Settled).");
  if (a.now < a.maturity) out.push("Maturity not reached yet.");
  if (a.pool < a.required) out.push("Settlement pool is underfunded.");
  return out;
}

/* ------------------------------------------------------------------ price feed */

export type PriceMove = { diffBps: bigint; negative: boolean; exceedsGuard: boolean };

/** Move vs the last pushed price; exceedsGuard mirrors `diff * BPS <= old * MAX_MOVE_BPS` (false when old = 0). */
export function priceMove(oldPrice: bigint, next: bigint): PriceMove | undefined {
  if (oldPrice === 0n) return undefined;
  const negative = next < oldPrice;
  const diff = negative ? oldPrice - next : next - oldPrice;
  return {
    diffBps: (diff * BPS) / oldPrice,
    negative,
    exceedsGuard: !(diff * BPS <= oldPrice * MAX_MOVE_BPS),
  };
}

/** Commodity price freshness: stale iff age > maxPriceAge (RiskEngine.fairValue). */
export function priceAge(now: bigint, updatedAt: bigint): bigint {
  if (updatedAt === 0n) return 0n;
  return now > updatedAt ? now - updatedAt : 0n;
}

/* ------------------------------------------------------------------ compliance */

/** Expiry timestamp for setKYC: now + days. undefined when days is not a positive whole number. */
export function kycExpiry(now: bigint, daysText: string): bigint | undefined {
  const t = daysText.trim();
  if (!/^\d+$/.test(t)) return undefined;
  const days = BigInt(t);
  if (days === 0n) return undefined;
  const exp = now + days * DAY_SECONDS;
  return exp > UINT64_MAX ? undefined : exp;
}
